// Importazione di diario e voti da Letterboxd e IMDb (PIANO.md, Fase 5). Usa lo stesso abbinamento dei titoli
// della watchlist (watchlist-import.js): qui si leggono i file e si trasformano le righe in visioni.
//
// Letterboxd (lo zip di "Export your data", o uno dei suoi CSV):
// - diary.csv    una riga per visione: Date, Name, Year, Letterboxd URI, Rating (0,5–5 stelle), Rewatch, Tags, Watched Date
// - reviews.csv  come diary.csv più Review: il testo diventa la nota della visione dello stesso giorno
// - ratings.csv  il voto per film (Date = quando l'hai dato): finisce sulla visione più recente senza voto,
//                o diventa una visione se il film non è nel diario
// - watched.csv  i film segnati come visti senza diario: una visione con la data in cui li hai segnati
// Le stelle diventano spipe raddoppiandole (3,5 stelle → 7 spipe). I tag del diario finiscono in fondo alla nota come
// hashtag (#visto-al-cinema). Lo zip intero, con watchlist e cuori, lo legge letterboxd-import.js.
//
// IMDb (i nomi dei file sono a caso: si riconoscono dalle colonne, watchlist-import.js imdbFileKind):
// - il file dei voti ("Your Ratings" → ⋯ → Export): Const, Your Rating (1–10), Date Rated, Title, Title Type, Year…
// - una lista di film visti (stesse colonne della watchlist, quasi tutti con il tuo voto): aggiunge i titoli che non
//   hanno un voto, con la data in cui li hai messi nella lista
// Ogni voto diventa una visione; per le serie è il voto alla serie.
//
// Date "segnate" (`marked`): quella del voto o di quando hai segnato il film come visto, non per forza quella della
// visione. Su IMDb capita di votare in un giorno solo decine di film visti negli anni. Prima di salvare si sceglie
// giorno per giorno, per i giorni con almeno BUSY_DAY titoli, se tenere la data (di partenza no: visti senza data,
// store.js); le date degli altri giorni si tengono, a meno di toglierle tutte insieme (keepsDate).
import { csvRecords as records, imdbFacts, imdbFileKind, imdbTitleType, letterboxdKind, normalizeTitle } from './watchlist-import.js';
import { isZip, readZipEntry, zipEntries } from './zip.js';
import { t } from './i18n.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TITLES = 5000;
// Da questi titoli segnati nello stesso giorno in su, quel giorno è probabilmente di recupero: la data si tiene solo
// se lo dice chi importa.
export const BUSY_DAY = 5;

const stars = value => {
	const number = Number(value);
	return Number.isFinite(number) && number > 0 ? Math.min(10, Math.max(0.5, Math.round(number * 4) / 2)) : null;
};
const tenScale = value => {
	const number = Number(value);
	return Number.isFinite(number) && number >= 1 && number <= 10 ? Math.round(number * 2) / 2 : null;
};

// Testo di una recensione di Letterboxd in HTML per l'editor delle note (che lo filtra comunque con sanitize.js).
export function reviewToHtml(text) {
	const value = String(text || '').trim();
	if (!value) return '';
	if (/<(p|br|i|em|b|strong|blockquote)\b/i.test(value)) return value;
	const escape = part => part.replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);
	return value.split(/\n{2,}/).map(paragraph => `<p>${escape(paragraph).replace(/\n/g, '<br>')}</p>`).join('');
}

// I tag di una visione ("visto al cinema, con Anna") come hashtag, alla maniera di Letterboxd: #visto-al-cinema #con-anna.
export const tagsOf = value => String(value || '').split(',').map(tag => tag.trim()).filter(Boolean);
export function tagsToHtml(tags) {
	const escape = part => part.replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);
	return tags.length ? `<p>${tags.map(tag => `#${escape(tag.replace(/\s+/g, '-'))}`).join(' ')}</p>` : '';
}

// Solo i link di Letterboxd: si aprono dalla finestra dell'importazione ("Vedi su Letterboxd").
const LETTERBOXD_URL = /^https:\/\/(boxd\.it|letterboxd\.com)\/[^\s"<>]+$/;

// Dai file di Letterboxd (per nome: watchlist, diary, reviews, ratings, watched, likes) ai film, uno per titolo e anno:
// { key, title, year, url, inWatchlist, addedAt, liked, likedAt, viewings }. `url`: il link del film su Letterboxd
// (quello di diario e recensioni porta alla visione, e vale solo se manca l'altro).
export function letterboxdFilms(files) {
	const films = new Map();
	const film = row => {
		const year = String(row.Year || '').slice(0, 4);
		const key = `${normalizeTitle(row.Name)}|${year}`;
		if (!films.has(key)) films.set(key, { key, title: row.Name, year, url: '', filmUrl: false, inWatchlist: false, addedAt: null, liked: false, likedAt: null, viewings: [] });
		return films.get(key);
	};
	const link = (entry, row, ofFilm) => {
		const url = String(row['Letterboxd URI'] || '').trim();
		if (!LETTERBOXD_URL.test(url) || (entry.filmUrl && !ofFilm) || (entry.url && !ofFilm)) return;
		entry.url = url;
		entry.filmUrl = ofFilm;
	};
	const dateOf = row => (DATE.test(row['Watched Date'] || '') ? row['Watched Date'] : DATE.test(row.Date || '') ? row.Date : null);
	for (const row of files.diary || []) {
		const date = dateOf(row);
		if (!row.Name || !date) continue;
		const entry = film(row);
		link(entry, row, false);
		entry.viewings.push({ date, rating: stars(row.Rating), review: '', tags: tagsOf(row.Tags) });
	}
	for (const row of files.reviews || []) {
		const date = dateOf(row);
		if (!row.Name || !date) continue;
		const entry = film(row);
		link(entry, row, false);
		const same = entry.viewings.find(viewing => viewing.date === date && !viewing.review);
		if (same) {
			same.review = row.Review;
			same.tags = [...new Set([...same.tags, ...tagsOf(row.Tags)])];
		} else entry.viewings.push({ date, rating: stars(row.Rating), review: row.Review, tags: tagsOf(row.Tags) });
	}
	for (const row of files.ratings || []) {
		const rating = stars(row.Rating);
		if (!row.Name || rating === null) continue;
		const entry = film(row);
		link(entry, row, true);
		const unrated = [...entry.viewings].sort((a, b) => b.date.localeCompare(a.date)).find(viewing => viewing.rating === null);
		if (unrated) unrated.rating = rating;
		else if (!entry.viewings.length && DATE.test(row.Date || '')) entry.viewings.push({ date: row.Date, rating, review: '', tags: [], marked: true });
	}
	for (const row of files.watched || []) {
		if (!row.Name || !DATE.test(row.Date || '')) continue;
		const entry = film(row);
		link(entry, row, true);
		if (!entry.viewings.length) entry.viewings.push({ date: row.Date, rating: null, review: '', tags: [], marked: true });
	}
	for (const row of files.watchlist || []) {
		if (!row.Name) continue;
		const entry = film(row);
		link(entry, row, true);
		entry.inWatchlist = true;
		entry.addedAt = DATE.test(row.Date || '') ? row.Date : null;
	}
	for (const row of files.likes || []) {
		if (!row.Name) continue;
		const entry = film(row);
		link(entry, row, true);
		entry.liked = true;
		entry.likedAt = DATE.test(row.Date || '') ? row.Date : null;
	}
	return [...films.values()].map(({ filmUrl, viewings, ...entry }) => ({
		...entry,
		viewings: viewings.map(({ review, tags, ...viewing }) => ({ ...viewing, notes: `${reviewToHtml(review)}${tagsToHtml(tags)}` }))
	}));
}

// Il diario di Letterboxd come voci da abbinare, una per film, ciascuna con le sue visioni.
export const letterboxdHistory = files => letterboxdFilms({ diary: files.diary, reviews: files.reviews, ratings: files.ratings, watched: files.watched })
	.filter(entry => entry.viewings.length)
	.map(entry => ({ imdbId: '', title: entry.title, year: entry.year, type: 'movie', addedAt: null, viewings: entry.viewings }));

// Dai voti e dalle liste di film visti di IMDb alle voci da abbinare, una per titolo: prima i voti, poi dalle liste i
// titoli che nei voti non ci sono (con il voto della lista, se c'è, e la data in cui li hai votati o messi nella lista).
export function imdbHistory(ratings = [], lists = []) {
	const titles = new Map();
	const title = row => {
		if (!titles.has(row.Const)) titles.set(row.Const, { imdbId: /^tt\d{1,20}$/.test(row.Const || '') ? row.Const : '', title: row.Title, year: String(row.Year || '').slice(0, 4), type: imdbTitleType(row['Title Type']), facts: imdbFacts(row), addedAt: null, viewings: [] });
		return titles.get(row.Const);
	};
	for (const row of ratings) {
		const rating = tenScale(row['Your Rating']);
		if (rating !== null && DATE.test(row['Date Rated'] || '') && !title(row).viewings.length) title(row).viewings.push({ date: row['Date Rated'], rating, notes: '', marked: true });
	}
	for (const row of lists) {
		const date = [row['Date Rated'], row.Created].find(value => DATE.test(value || ''));
		if (date && !title(row).viewings.length) title(row).viewings.push({ date, rating: tenScale(row['Your Rating']), notes: '', marked: true });
	}
	return [...titles.values()].filter(entry => entry.imdbId && entry.title && !['episode', 'other'].includes(entry.type) && entry.viewings.length);
}

const finish = (source, entries) => {
	if (!entries.length) throw new Error(t('Nel file non ci sono visioni o voti da importare.'));
	if (entries.length > MAX_TITLES) throw new Error(t('Ci sono più di {count} titoli: è troppo da importare in una volta.', { count: MAX_TITLES }));
	return { source, entries };
};

const WRONG_FILE = {
	imdbWatchlist: t('Questa è una watchlist di IMDb: per il diario scegli il file dei voti (pagina "Your Ratings" → ⋯ → Export), o una lista dei film che hai visto.'),
	letterboxdWatchlist: t('Questa è la watchlist di Letterboxd: per il diario scegli lo zip intero, oppure diary.csv.'),
	unknown: t('Il file non sembra un diario o dei voti di Letterboxd o di IMDb: controlla di aver scelto il file giusto.')
};

// Da uno o più CSV, anche di tutti e due i servizi: [{ text, name }]. Con più file, quelli che non portano visioni (una
// watchlist scelta insieme ai voti) si lasciano stare; con uno solo si dice perché non va.
export function historyFromCsvs(files) {
	const letterboxd = {};
	const imdb = { ratings: [], lists: [] };
	const sources = [];
	const refuse = message => {
		if (files.length === 1) throw new Error(message);
	};
	for (const { text, name = '' } of files) {
		const { columns, rows } = records(text);
		const imdbKind = imdbFileKind(columns, rows);
		if (imdbKind === 'watchlist' || (!imdbKind && columns.includes('Const'))) {
			refuse(WRONG_FILE.imdbWatchlist);
			continue;
		}
		if (imdbKind) {
			(imdbKind === 'ratings' ? imdb.ratings : imdb.lists).push(...rows);
			sources.push('imdb');
			continue;
		}
		const kind = letterboxdKind(columns, name, 'watched');
		if (kind === 'watchlist' || !kind) {
			refuse(kind ? WRONG_FILE.letterboxdWatchlist : WRONG_FILE.unknown);
			continue;
		}
		(letterboxd[kind] ||= []).push(...rows);
		sources.push('letterboxd');
	}
	if (!sources.length) throw new Error(WRONG_FILE.unknown);
	return finish(sources[0], [...letterboxdHistory(letterboxd), ...imdbHistory(imdb.ratings, imdb.lists)]);
}

// Da un file di testo (un CSV qualsiasi dei due servizi).
export const historyFromCsv = (text, fileName = '') => historyFromCsvs([{ text, name: fileName }]);

// I CSV dentro un file scelto: lo zip di Letterboxd (solo diario, recensioni, voti e film visti) o il CSV stesso.
async function csvTexts(file) {
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!isZip(bytes)) return [{ text: new TextDecoder().decode(bytes), name: file.name || '' }];
	const entries = zipEntries(bytes);
	const texts = [];
	for (const kind of ['diary', 'reviews', 'ratings', 'watched']) {
		const entry = entries.find(item => item.name === `${kind}.csv`);
		if (entry) texts.push({ text: new TextDecoder().decode(await readZipEntry(bytes, entry)), name: entry.name });
	}
	if (!texts.length) throw new Error(t('Nello zip non ci sono diary.csv, ratings.csv o watched.csv: è l’esportazione di Letterboxd?'));
	return texts;
}

export const readHistoryFile = file => readHistoryFiles([file]);

// Più file insieme: lo zip di Letterboxd, oppure i voti e le liste di film visti di IMDb.
export async function readHistoryFiles(files) {
	const texts = [];
	for (const file of files) texts.push(...await csvTexts(file));
	return historyFromCsvs(texts);
}

// Giorni con almeno BUSY_DAY titoli segnati (votati o messi tra i visti), dal più affollato: { date, count, titles }.
// Contano i titoli abbinati, quelli che si importano.
export function busyDays(job) {
	const days = new Map();
	for (const item of job.items) {
		if (item.status !== 'matched') continue;
		for (const viewing of item.viewings || []) {
			if (!viewing.marked) continue;
			if (!days.has(viewing.date)) days.set(viewing.date, []);
			days.get(viewing.date).push(item.title || item.movie?.title || '');
		}
	}
	return [...days]
		.filter(([, titles]) => titles.length >= BUSY_DAY)
		.map(([date, titles]) => ({ date, count: titles.length, titles }))
		.sort((first, second) => second.count - first.count || second.date.localeCompare(first.date));
}

// Le visioni con una data segnata, tra i titoli abbinati.
export const markedCount = job => job.items.filter(item => item.status === 'matched').reduce((sum, item) => sum + (item.viewings || []).filter(viewing => viewing.marked).length, 0);

// Le scelte sulle date, salvate nel lavoro di importazione: `keepDays` { giorno: true } per i giorni affollati di cui
// tenere la data (di partenza nessuno), `keepOtherDays` false per togliere anche quelle degli altri giorni.
export function keepsDate(job, viewing, busy = new Set(busyDays(job).map(day => day.date))) {
	if (!viewing.marked) return true;
	return busy.has(viewing.date) ? job.keepDays?.[viewing.date] === true : job.keepOtherDays !== false;
}

// Visioni da salvare: per ogni titolo abbinato, le sue visioni, con le date segnate tenute o tolte (keepsDate;
// null = visto senza data). Le serie di IMDb hanno il voto alla serie.
export function viewingsToImport(job) {
	const busy = new Set(busyDays(job).map(day => day.date));
	return job.items
		.filter(item => item.status === 'matched')
		.map(item => ({
			movie: item.movie,
			viewings: item.viewings.map(({ marked, ...viewing }) => ({
				...viewing,
				date: keepsDate(job, { ...viewing, marked }, busy) ? viewing.date : null,
				...((item.movie.type || item.type) === 'series' ? { scope: 'series', round: 1 } : {})
			}))
		}));
}

// Quante visioni dell'importazione restano senza data, con la scelta fatta.
export const undatedCount = job => viewingsToImport(job).reduce((sum, item) => sum + item.viewings.filter(viewing => !viewing.date).length, 0);

export const viewingCount = job => job.items.filter(item => item.status === 'matched').reduce((sum, item) => sum + (item.viewings?.length || 0), 0);
