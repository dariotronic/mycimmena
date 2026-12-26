// Importazione della watchlist da Letterboxd e IMDb (PIANO.md, §9): lettura del file, riconoscimento del formato
// dalle colonne, abbinamento dei titoli con la ricerca di IMDb. Qui solo la logica; la finestra sta in import-ui.js.
// I file di IMDb hanno già l'id e tutto il resto (titolo, anno, tipo, generi, regista, durata, voto IMDb): i loro titoli
// non si cercano, si salvano subito con il titolo del file. Locandina e attori arrivano dopo (title-lookups.js).
//
// Un'importazione in corso è un "lavoro" salvato nel negozio dati (store.getImportJob), così si può interrompere
// e riprendere: { source, fileName, startedAt, items: [{ key, title, year, type, imdbId, addedAt, status, movie, candidates }] }
// status: 'pending' (da abbinare) | 'matched' | 'doubt' (da controllare) | 'duplicate' (già nella watchlist) | 'skipped'
// | 'seen' (nella watchlist di IMDb ma con il tuo voto: l'hai già visto, resta fuori)
import { isZip, readZipEntry, zipEntries } from './zip.js';
import { t } from './i18n.js';

export const IMPORT_SOURCES = { letterboxd: 'Letterboxd', imdb: 'IMDb' };
const DATE = /^\d{4}-\d{2}-\d{2}/;
const MAX_ITEMS = 5000;

// CSV come lo scrivono Letterboxd e IMDb (RFC 4180): virgole, virgolette doppie, a capo dentro i campi tra virgolette.
export function parseCsv(text) {
	const rows = [];
	let row = [];
	let field = '';
	let quoted = false;
	const source = String(text).replace(/^﻿/, '');
	for (let i = 0; i < source.length; i += 1) {
		const char = source[i];
		if (quoted) {
			if (char === '"' && source[i + 1] === '"') { field += '"'; i += 1; }
			else if (char === '"') quoted = false;
			else field += char;
		} else if (char === '"') quoted = true;
		else if (char === ',') { row.push(field); field = ''; }
		else if (char === '\n' || char === '\r') {
			if (char === '\r' && source[i + 1] === '\n') i += 1;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else field += char;
	}
	if (field || row.length) { row.push(field); rows.push(row); }
	return rows.filter(cells => cells.some(cell => cell.trim()));
}

// La data di un file ("2024-01-05") come data di aggiunta, a mezzogiorno.
export const addedAt = value => (DATE.test(String(value || '')) ? `${String(value).slice(0, 10)}T12:00:00.000Z` : null);

// Le righe di un CSV come oggetti, per nome di colonna (spazi tolti).
export function csvRecords(text) {
	const [header = [], ...rows] = parseCsv(text);
	const columns = header.map(name => name.trim());
	return { columns, rows: rows.map(cells => Object.fromEntries(columns.map((name, index) => [name, String(cells[index] ?? '').trim()]))) };
}

// Tipo di un titolo dalla colonna "Title Type" di IMDb. Le esportazioni di oggi la scrivono nella lingua del profilo
// ("Serie TV", "Mini serie TV", "Corto", "Speciale TV"; in inglese "TV Series", "TV Episode"), quelle di una volta in
// codice ("tvMiniSeries"). Videogiochi e podcast non sono cose da vedere: 'other', e restano fuori.
export function imdbTitleType(value) {
	const type = String(value || '').toLowerCase();
	if (/game|gioco|jeu|spiel|juego|podcast/.test(type)) return 'other';
	if (/[eé]pisod|folge/.test(type)) return 'episode';
	if (/s[eé]rie|serial/.test(type)) return 'series';
	return 'movie';
}

// Quello che una riga di IMDb sa di un titolo oltre a titolo, anno e tipo, per la scheda e le statistiche anche senza
// OMDb: { genre, director, runtime ('148 min'), imdbRating ('7.6'), originalTitle (se è diverso dal titolo) }.
// Generi e registi: nei file di IMDb a volte senza lo spazio dopo la virgola ("Regista Uno,Regista Due").
export const listText = value => String(value || '').split(',').map(item => item.trim()).filter(Boolean).join(', ');

export function imdbFacts(row) {
	const minutes = Number.parseInt(row['Runtime (mins)'], 10);
	const rating = Number.parseFloat(String(row['IMDb Rating'] || '').replace(',', '.'));
	const original = String(row['Original Title'] || '').trim();
	return {
		genre: listText(row.Genres),
		director: listText(row.Directors),
		runtime: minutes > 0 && minutes < 10000 ? `${minutes} min` : '',
		imdbRating: rating > 0 && rating <= 10 ? String(rating) : '',
		originalTitle: original && original !== String(row.Title || '').trim() ? original : ''
	};
}

// Il titolo come lo dà il file di IMDb, pronto da salvare: il titolo del file (nella lingua del profilo di IMDb) resta
// anche in `fileTitle`, per tornarci dopo aver uniformato i titoli; `lookup`: locandina e attori da cercare.
export const fileMovie = entry => ({ id: entry.imdbId, title: entry.title, year: entry.year, type: entry.type, poster: '', stars: '', fileTitle: entry.title, facts: entry.facts || null, lookup: true });

// Quota di titoli con il tuo voto oltre la quale una lista di IMDb è di film visti.
export const IMDB_SEEN_SHARE = 0.5;

// Che file di IMDb è, dalle colonne e dal contenuto: i nomi non aiutano (le esportazioni di oggi hanno nomi a caso).
// - 'ratings'   il file dei voti ("Your Ratings" → ⋯ → Export): niente "Position"
// - 'seen'      una lista (stesse colonne della watchlist) in cui quasi tutti i titoli hanno il tuo voto: film visti,
//               come la lista "watched" che si fanno in tanti. Va nel diario, non nella watchlist
// - 'watchlist' la Watchlist, o una lista di titoli ancora da vedere
// null se non è un file di IMDb.
export function imdbFileKind(columns, rows) {
	if (!columns.includes('Const') || !columns.includes('Title')) return null;
	if (!columns.includes('Position')) return columns.includes('Your Rating') ? 'ratings' : null;
	const rated = rows.filter(row => row['Your Rating']).length;
	return rows.length && rated / rows.length > IMDB_SEEN_SHARE ? 'seen' : 'watchlist';
}

// Che file di Letterboxd è, dalle colonne; watchlist.csv e watched.csv hanno le stesse e si distinguono solo dal nome
// (`fallback` se il nome non lo dice: dipende da cosa si sta importando).
export function letterboxdKind(columns, fileName = '', fallback = 'watchlist') {
	if (!columns.includes('Name') || !columns.includes('Letterboxd URI')) return null;
	if (columns.includes('Review')) return 'reviews';
	if (columns.includes('Watched Date')) return 'diary';
	if (columns.includes('Rating')) return 'ratings';
	if (/watchlist/i.test(fileName)) return 'watchlist';
	return /watched/i.test(fileName) ? 'watched' : fallback;
}

// Dal testo del CSV alle voci da abbinare. Il formato si riconosce dalle colonne, non dal nome del file.
export function entriesFromCsv(text, fileName = '') {
	const { columns, rows } = csvRecords(text);
	let source;
	let entries;
	const imdbKind = imdbFileKind(columns, rows);
	if (imdbKind) {
		if (imdbKind === 'ratings') throw new Error(t('Questo è il file dei voti di IMDb: va nel diario, da "Importa diario e voti".'));
		if (imdbKind === 'seen') throw new Error(t('In questa lista di IMDb quasi tutti i titoli hanno il tuo voto: sono film visti, vanno nel diario da "Importa diario e voti".'));
		source = 'imdb';
		entries = rows.map(row => ({
			imdbId: /^tt\d{1,20}$/.test(row.Const) ? row.Const : '',
			title: row.Title,
			year: String(row.Year || '').slice(0, 4),
			type: imdbTitleType(row['Title Type']),
			addedAt: addedAt(row.Created),
			facts: imdbFacts(row),
			// Con il tuo voto: l'hai già visto (il voto arriva nel diario con il file dei voti).
			...(row['Your Rating'] ? { seen: true } : {})
		})).filter(entry => entry.imdbId && entry.title && entry.type !== 'other');
	} else if (letterboxdKind(columns, fileName)) {
		if (letterboxdKind(columns, fileName) !== 'watchlist') throw new Error(t('Questo file di Letterboxd contiene voti, diario o film visti: per la watchlist scegli watchlist.csv, o lo zip intero.'));
		source = 'letterboxd';
		entries = rows.map(row => ({
			imdbId: '',
			title: row.Name,
			year: String(row.Year || '').slice(0, 4),
			type: 'movie',
			addedAt: addedAt(row.Date)
		})).filter(entry => entry.title);
	} else {
		throw new Error(t('Il file non sembra una watchlist di Letterboxd o di IMDb: controlla di aver scelto il file giusto.'));
	}
	if (!entries.length) throw new Error(t('La watchlist nel file è vuota.'));
	if (entries.length > MAX_ITEMS) throw new Error(t('La watchlist ha più di {count} titoli: è troppo grande da importare in una volta.', { count: MAX_ITEMS }));
	return { source, entries };
}

// Legge il file scelto (CSV o zip di Letterboxd) e restituisce { source, entries }.
export async function readWatchlistFile(file) {
	const bytes = new Uint8Array(await file.arrayBuffer());
	let text;
	let name = file.name || '';
	if (isZip(bytes)) {
		const entries = zipEntries(bytes);
		const watchlist = entries.find(entry => entry.name === 'watchlist.csv') || entries.find(entry => /(^|\/)watchlist\.csv$/i.test(entry.name));
		if (!watchlist) throw new Error(t('Nello zip non c’è watchlist.csv: è l’esportazione di Letterboxd?'));
		text = new TextDecoder().decode(await readZipEntry(bytes, watchlist));
		name = watchlist.name;
	} else {
		text = new TextDecoder().decode(bytes);
		if (text.includes('\u0000')) throw new Error(t('Il file non è un CSV o uno zip: controlla di aver scelto il file giusto.'));
	}
	return entriesFromCsv(text, name);
}

// Cosa porta un file scelto per l'importazione: 'watchlist', 'diary' (diario, voti, film visti) o 'both' (lo zip di
// Letterboxd, che ha tutto); null se non è un file di Letterboxd o di IMDb. Serve a smistare più file scelti insieme.
export async function importFileKind(file) {
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (isZip(bytes)) {
		const names = zipEntries(bytes).map(entry => entry.name);
		const watchlist = names.some(name => /(^|\/)watchlist\.csv$/i.test(name));
		const diary = ['diary', 'reviews', 'ratings', 'watched'].some(kind => names.includes(`${kind}.csv`));
		return watchlist && diary ? 'both' : watchlist ? 'watchlist' : diary ? 'diary' : null;
	}
	const { columns, rows } = csvRecords(new TextDecoder().decode(bytes));
	const imdb = imdbFileKind(columns, rows);
	if (imdb) return imdb === 'watchlist' ? 'watchlist' : 'diary';
	const letterboxd = letterboxdKind(columns, file.name || '');
	return letterboxd ? (letterboxd === 'watchlist' ? 'watchlist' : 'diary') : null;
}

// Più file scelti insieme, smistati: { watchlist, diary, unknown } (lo zip di Letterboxd sta in tutti e due).
export async function sortImportFiles(files) {
	const sorted = { watchlist: [], diary: [], unknown: [] };
	for (const file of files) {
		const kind = await importFileKind(file);
		if (kind === 'both' || kind === 'watchlist') sorted.watchlist.push(file);
		if (kind === 'both' || kind === 'diary') sorted.diary.push(file);
		if (!kind) sorted.unknown.push(file);
	}
	return sorted;
}

// Più file insieme (IMDb esporta la Watchlist e ogni lista a parte): le voci di tutti, nell'ordine. I doppioni tra un
// file e l'altro li segna createJob.
export async function readWatchlistFiles(files) {
	const parsed = [];
	for (const file of files) parsed.push(await readWatchlistFile(file));
	return { source: parsed[0].source, entries: parsed.flatMap(item => item.entries) };
}

// Nuovo lavoro di importazione. I titoli già nella watchlist (per id, quando c'è) e quelli ripetuti nel file
// si segnano subito, senza cercarli. Quelli di IMDb, con l'id, sono già abbinati: si salvano come nel file
// (fileMovie). `seenIds`: i titoli già visti nei file del diario scelti insieme (i voti e le liste di film visti di
// IMDb), che nella watchlist non vanno, come quelli che nella watchlist hanno il tuo voto.
export function createJob({ source, entries }, { fileName = '', watchlistIds = new Set(), seenIds = new Set(), now = new Date() } = {}) {
	const seen = new Set();
	const items = entries.map((entry, index) => {
		const key = entry.imdbId || `${normalizeTitle(entry.title)}|${entry.year}`;
		let status = entry.seen || (entry.imdbId && seenIds.has(entry.imdbId)) ? 'seen' : 'pending';
		if (seen.has(key)) status = 'skipped';
		else if (entry.imdbId && watchlistIds.has(entry.imdbId)) status = 'duplicate';
		seen.add(key);
		if (status === 'pending' && entry.imdbId) return { key: `${index}`, ...entry, status: 'matched', movie: fileMovie(entry), candidates: [] };
		return { key: `${index}`, ...entry, status, movie: null, candidates: [] };
	});
	return { source, fileName, startedAt: now.toISOString(), items };
}

// Titolo confrontabile: senza accenti, punteggiatura, maiuscole e articolo iniziale inglese.
export function normalizeTitle(title) {
	return String(title || '')
		.normalize('NFD').replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim()
		.replace(/^(the|a|an) /, '');
}

const MAX_CANDIDATES = 5;
// Quante volte più in alto nella classifica di popolarità di IMDb deve stare un titolo, tra più titoli con lo stesso
// nome e anno, per sceglierlo da solo (un film molto atteso sta fra i primi cento, un omonimo dello stesso anno oltre il
// millesimo posto).
export const POPULARITY_GAP = 10;
const byRank = (first, second) => (first.rank ?? Infinity) - (second.rank ?? Infinity);

// Tra più titoli con lo stesso nome e anno, quello che non lascia dubbi: l'unico film vero (gli altri sono video,
// corti, film per la TV…), oppure quello di gran lunga più popolare su IMDb. null se non ce n'è uno così.
export function clearChoice(results) {
	if (results.length === 1) return results[0];
	const features = results.filter(result => result.kind === 'movie');
	if (features.length === 1) return features[0];
	const pool = [...(features.length ? features : results)].sort(byRank);
	const [best, next] = pool;
	return best?.rank && (!next.rank || best.rank * POPULARITY_GAP <= next.rank) ? best : null;
}

// Abbinamento di una voce con i risultati della ricerca IMDb (già nel formato di parseImdbResults).
// Restituisce { status: 'matched', movie } oppure { status: 'doubt', candidates } (anche vuoto: nessun risultato),
// con i candidati dal più popolare.
export function matchEntry(entry, results) {
	const usable = results.filter(result => result.type !== 'episode');
	if (entry.imdbId) {
		const found = results.find(result => result.id === entry.imdbId);
		// Con IMDb l'id è sicuro: se la ricerca non lo trova si usano titolo, anno e tipo del CSV (senza locandina).
		return { status: 'matched', movie: found ? { ...found, type: found.type || entry.type } : { id: entry.imdbId, title: entry.title, year: entry.year, type: entry.type, poster: '', stars: '' } };
	}
	const wanted = normalizeTitle(entry.title);
	const year = Number(entry.year) || 0;
	const sameTitle = usable.filter(result => normalizeTitle(result.title) === wanted);
	const exact = sameTitle.filter(result => year && Number(result.year) === year);
	const close = sameTitle.filter(result => year && Math.abs(Number(result.year) - year) <= 1);
	const clear = exact.length ? clearChoice(exact) : close.length ? clearChoice(close) : !year && sameTitle.length ? clearChoice(sameTitle) : null;
	if (clear) return { status: 'matched', movie: clear };
	const candidates = [...(exact.length ? exact : close.length ? close : sameTitle.length ? sameTitle : usable)].sort(byRank).slice(0, MAX_CANDIDATES);
	return { status: 'doubt', candidates };
}

// Ricerche da fare per una voce, nell'ordine: con IMDb l'id; con Letterboxd titolo e anno, poi solo il titolo.
export const queriesFor = entry => (entry.imdbId ? [entry.imdbId] : [entry.year ? `${entry.title} ${entry.year}` : '', entry.title].filter(Boolean));

// Abbina le voci ancora da fare, `parallel` ricerche alla volta con una pausa tra l'una e l'altra. `only`: le voci
// che servono (Letterboxd: quelle delle parti scelte); conta solo quelle anche l'avanzamento.
// Si ferma quando shouldStop() risponde true o se la rete non va: il lavoro resta salvato e si riprende dopo.
export async function runMatching(job, { search, wait, delayMs = 500, watchlistIds = new Set(), shouldStop = () => false, onProgress = () => {}, save = async () => {}, only = () => true, parallel = 1 }) {
	const scope = job.items.filter(only);
	const total = scope.length;
	const finished = () => scope.filter(item => item.status !== 'pending').length;
	const queue = scope.filter(item => item.status === 'pending');
	let sinceSave = 0;
	let failure = null;
	const worker = async () => {
		while (queue.length && !failure && !shouldStop()) {
			const item = queue.shift();
			let outcome = null;
			try {
				for (const query of queriesFor(item)) {
					const attempt = matchEntry(item, await search(query));
					// Tra due ricerche senza un risultato certo si tengono i candidati della prima che ne ha.
					if (attempt.status === 'matched' || !outcome?.candidates?.length) outcome = attempt;
					if (outcome.status === 'matched') break;
					await wait(delayMs);
				}
			} catch (error) {
				// La voce resta da abbinare; gli altri che lavorano si fermano dopo la loro.
				failure ||= error;
				return;
			}
			Object.assign(item, outcome);
			if (item.status === 'doubt') item.wasDoubt = true;
			if (item.status === 'matched') markDuplicate(job, item, watchlistIds);
			onProgress({ done: finished(), total });
			sinceSave += 1;
			if (sinceSave >= 10) {
				sinceSave = 0;
				await save(job);
			}
			await wait(delayMs);
		}
	};
	try {
		await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
	} finally {
		// Anche quando la rete si interrompe: quello già abbinato resta.
		await save(job);
	}
	if (failure) throw failure;
	return job;
}

// Un titolo abbinato che è già nella watchlist, o già abbinato a un'altra riga del file, non si importa due volte.
function markDuplicate(job, item, watchlistIds) {
	if (watchlistIds.has(item.movie.id)) item.status = 'duplicate';
	else if (job.items.some(other => other !== item && other.status === 'matched' && other.movie?.id === item.movie.id)) item.status = 'skipped';
}

// Scelta fatta dall'utente per un titolo dubbio: un candidato (per id) oppure null per saltarlo.
export function resolveDoubt(job, key, candidateId, { watchlistIds = new Set() } = {}) {
	const item = job.items.find(entry => entry.key === key);
	if (!item) return job;
	const chosen = item.candidates.find(candidate => candidate.id === candidateId);
	if (chosen) {
		item.status = 'matched';
		item.movie = chosen;
		markDuplicate(job, item, watchlistIds);
	} else item.status = 'skipped';
	return job;
}

export function jobSummary(job) {
	const count = status => job.items.filter(item => item.status === status).length;
	return { total: job.items.length, pending: count('pending'), matched: count('matched'), doubts: count('doubt'), duplicates: count('duplicate'), skipped: count('skipped'), seen: count('seen') };
}

// Titoli da salvare nella watchlist, con la data di aggiunta originale e la provenienza.
export const moviesToImport = job => job.items
	.filter(item => item.status === 'matched')
	.map(item => ({ ...item.movie, addedAt: item.addedAt, source: job.source }));
