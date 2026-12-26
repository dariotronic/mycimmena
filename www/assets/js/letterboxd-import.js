// Importazione guidata da Letterboxd (PIANO.md, §9): lo zip di "Export your data" così com'è, in un percorso a passi.
// Qui solo la logica; i passi li disegna import-ui.js.
//
// Dallo zip si leggono (le cartelle deleted/ e orphaned/, i commenti, il profilo e le liste restano fuori):
// - watchlist.csv     i film da vedere (Date = quando li hai aggiunti)
// - diary.csv, reviews.csv, ratings.csv, watched.csv   visioni, voti e note (history-import.js letterboxdFilms)
// - likes/films.csv   i film con il cuore: quelli che non sono né tra i visti né nella watchlist li metti tu, uno per uno,
//                     nella watchlist o nel diario (visti senza data)
// I file non hanno l'id di IMDb: ogni film si cerca su IMDb per titolo e anno (watchlist-import.js matchEntry), una sola
// volta anche se sta in più file.
//
// I passi: cosa c'è nel file e cosa portare (found), ricerca su IMDb (search), i dubbi (doubts), i film con il cuore
// (likes), le date (dates), riepilogo (summary). Quelli che non servono si saltano (letterboxdSteps).
// Il lavoro si salva come gli altri (store.saveImportJob), con il passo a cui si è arrivati:
// { kind: 'letterboxd', source, fileName, startedAt, step, parts: { watchlist, diary, likes }, keepDays, keepOtherDays,
//   items: [{ key, title, year, type, url, inWatchlist, addedAt, liked, likedAt, viewings, status, movie, candidates,
//   wasDoubt, choice }] }
// choice, per i film con il cuore e basta: 'watchlist' | 'diary' | null (restano fuori).
import { addedAt as isoDate, csvRecords, letterboxdKind } from './watchlist-import.js';
import { letterboxdFilms, viewingsToImport } from './history-import.js';
import { isZip, readZipEntry, zipEntries } from './zip.js';
import { t } from './i18n.js';

const MAX_FILMS = 5000;
const ZIP_PATHS = { watchlist: 'watchlist.csv', watched: 'watched.csv', ratings: 'ratings.csv', diary: 'diary.csv', reviews: 'reviews.csv', likes: 'likes/films.csv' };
const decode = bytes => new TextDecoder().decode(bytes);

// Il file di una parte nello zip: nella cartella principale, o dentro una sola cartella se lo zip è stato rifatto
// (mai in deleted/, orphaned/, lists/ o likes/, che hanno file con gli stessi nomi).
function zipPath(names, path) {
	const depth = path.split('/').length + 1;
	return names.find(name => name === path) || names.find(name => name.endsWith(`/${path}`) && name.split('/').length === depth && !/^(deleted|orphaned|lists|likes)\//.test(name));
}

// Un CSV preso da solo (lo zip aperto sul computer): la parte si riconosce dalle colonne, e watchlist.csv, watched.csv e
// films.csv (i cuori), che hanno le stesse, dal nome.
function csvKind(columns, name) {
	if (!columns.includes('Letterboxd URI')) return null;
	return letterboxdKind(columns, name, null) || (/(^|[\\/])films\.csv$/i.test(name) ? 'likes' : null);
}

// Le righe dei file di Letterboxd tra quelli scelti, per parte: { watchlist: [...], diary: [...], likes: [...], … }.
// null se tra i file non ce n'è nessuno di Letterboxd.
export async function readLetterboxdExport(files) {
	const parts = {};
	const add = (kind, rows) => { (parts[kind] ||= []).push(...rows); };
	for (const file of files) {
		const bytes = new Uint8Array(await file.arrayBuffer());
		if (isZip(bytes)) {
			const entries = zipEntries(bytes);
			const names = entries.map(entry => entry.name);
			for (const [kind, path] of Object.entries(ZIP_PATHS)) {
				const name = zipPath(names, path);
				if (name) add(kind, csvRecords(decode(await readZipEntry(bytes, entries.find(entry => entry.name === name)))).rows);
			}
			continue;
		}
		const { columns, rows } = csvRecords(decode(bytes));
		const kind = csvKind(columns, file.name || '');
		if (kind) add(kind, rows);
	}
	return Object.keys(parts).length ? parts : null;
}

// Un film con il cuore che non è né tra i visti né nella watchlist: dove va lo decidi tu.
export const likedOnly = item => item.liked && !item.viewings.length && !item.inWatchlist;

// Il lavoro nuovo: un elemento per film, con tutto quello che i file dicono di lui. Di partenza si porta tutto quello
// che c'è.
export function createLetterboxdJob(parts, { fileName = '', now = new Date() } = {}) {
	const films = letterboxdFilms(parts);
	if (!films.length) throw new Error(t('Nell’esportazione di Letterboxd non ci sono film da importare.'));
	if (films.length > MAX_FILMS) throw new Error(t('Ci sono più di {count} titoli: è troppo da importare in una volta.', { count: MAX_FILMS }));
	const items = films.map((film, index) => ({
		key: String(index),
		title: film.title,
		year: film.year,
		type: 'movie',
		url: film.url,
		inWatchlist: film.inWatchlist,
		addedAt: isoDate(film.addedAt),
		liked: film.liked,
		likedAt: isoDate(film.likedAt),
		viewings: film.viewings,
		status: 'pending',
		movie: null,
		candidates: [],
		choice: null
	}));
	return {
		kind: 'letterboxd',
		source: 'letterboxd',
		fileName,
		startedAt: now.toISOString(),
		step: 'found',
		parts: { watchlist: items.some(item => item.inWatchlist), diary: items.some(item => item.viewings.length), likes: items.some(likedOnly) },
		items
	};
}

// I film che servono con le parti scelte: si cercano su IMDb e compaiono nei passi.
export function wanted(job, item) {
	const { watchlist, diary, likes } = job.parts;
	return Boolean((watchlist && item.inWatchlist) || (diary && item.viewings.length) || (likes && likedOnly(item)));
}

// Quanto c'è nel file, per il primo passo.
export function exportCounts(job) {
	const seen = job.items.filter(item => item.viewings.length);
	const viewings = seen.flatMap(item => item.viewings);
	return {
		watchlist: job.items.filter(item => item.inWatchlist).length,
		films: seen.length,
		viewings: viewings.length,
		ratings: viewings.filter(viewing => viewing.rating !== null).length,
		notes: viewings.filter(viewing => viewing.notes).length,
		likes: job.items.filter(likedOnly).length
	};
}

// I film da cercare con le parti scelte, e quanti sono ancora da cercare.
export function searchCounts(job) {
	const items = job.items.filter(item => wanted(job, item));
	return { total: items.length, pending: items.filter(item => item.status === 'pending').length };
}

// Le visioni come un lavoro del diario (history-import.js), per le date: i film visti abbinati, con le scelte sulle date.
export const diaryView = job => ({
	source: 'letterboxd',
	kind: 'diary',
	keepDays: job.keepDays,
	keepOtherDays: job.keepOtherDays,
	items: job.parts.diary ? job.items.filter(item => item.status === 'matched' && item.viewings.length) : []
});

// Ancora in gioco: da cercare, trovato, o da controllare (si può ancora scegliere).
const open = item => ['pending', 'matched', 'doubt'].includes(item.status);

// I passi che servono, nell'ordine. Prima della ricerca non si sa se ci saranno dubbi: il passo compare dopo, e resta
// anche quando sono stati risolti (per tornarci).
export function letterboxdSteps(job) {
	const items = job.items.filter(item => wanted(job, item));
	const steps = ['found', 'search'];
	if (items.some(item => item.wasDoubt)) steps.push('doubts');
	if (job.parts.likes && items.some(item => likedOnly(item) && open(item))) steps.push('likes');
	if (job.parts.diary && items.some(item => open(item) && item.viewings.some(viewing => viewing.marked))) steps.push('dates');
	steps.push('summary');
	return steps;
}

// Il passo dopo e quello prima di `step`; tornando indietro la ricerca, già fatta, si salta.
export function nextStep(job, step = job.step) {
	const steps = letterboxdSteps(job);
	return steps[Math.min(steps.length - 1, steps.indexOf(step) + 1)] || 'summary';
}
export function previousStep(job, step = job.step) {
	const steps = letterboxdSteps(job).filter(id => id !== 'search');
	const index = steps.indexOf(step);
	return index > 0 ? steps[index - 1] : 'found';
}

// I film con il cuore da sistemare: quelli trovati su IMDb.
export const likedItems = job => (job.parts.likes ? job.items.filter(item => likedOnly(item) && item.status === 'matched') : []);

// Cosa si salva, con le scelte fatte: i titoli per la watchlist (quelli già visti restano fuori, se arriva anche il
// diario, e così quelli già nel tuo diario, `seenIds`, contati in `seen`; quelli già nella tua watchlist si contano in
// `already`), le visioni per il diario (le date come scelto, e i film con il cuore messi nel diario come visti senza
// data), e quanti film restano fuori (non trovati o saltati, cuori senza una scelta). Un cuore messo nella watchlist
// a mano ci va comunque.
export function letterboxdPlan(job, { watchlistIds = new Set(), seenIds = new Set() } = {}) {
	const { watchlist: wantsWatchlist, diary, likes } = job.parts;
	const matched = job.items.filter(item => item.status === 'matched');
	const watchlist = [];
	const ids = new Set();
	let already = 0;
	let seen = 0;
	let fromLikes = 0;
	const toWatchlist = (item, at, liked = false) => {
		if (ids.has(item.movie.id)) return;
		ids.add(item.movie.id);
		if (watchlistIds.has(item.movie.id)) {
			already += 1;
			return;
		}
		if (!liked && seenIds.has(item.movie.id)) {
			seen += 1;
			return;
		}
		watchlist.push({ ...item.movie, addedAt: at, source: 'letterboxd' });
		if (liked) fromLikes += 1;
	};
	for (const item of matched) {
		if (wantsWatchlist && item.inWatchlist && !(diary && item.viewings.length)) toWatchlist(item, item.addedAt);
		if (likes && likedOnly(item) && item.choice === 'watchlist') toWatchlist(item, item.likedAt, true);
	}
	const viewings = viewingsToImport(diaryView(job));
	const likedSeen = likes ? matched.filter(item => likedOnly(item) && item.choice === 'diary') : [];
	for (const item of likedSeen) {
		viewings.push({ movie: item.movie, viewings: [{ date: null, rating: null, notes: '', ...(item.movie.type === 'series' ? { scope: 'series', round: 1 } : {}) }] });
	}
	const all = viewings.flatMap(item => item.viewings);
	const left = job.items.filter(item => wanted(job, item) && (item.status !== 'matched' || (likedOnly(item) && !item.choice)) && item.status !== 'duplicate').length;
	return { watchlist, already, seen, fromLikes, viewings, viewingCount: all.length, undated: all.filter(viewing => !viewing.date).length, likedSeen: likedSeen.length, left };
}
