// Negozio dati dell'app: tutto quello che l'utente salva sta qui, in IndexedDB, sul telefono (PIANO.md, §2 e §3).
// Le viste non toccano mai IndexedDB: chiamano queste funzioni, che restituiscono promesse.
//
// Store (versione 2 dello schema):
// - movies     catalogo dei titoli conosciuti, per id IMDb: { id, title, year, type, posterUrl, stars, details (OMDb),
//              detailsFetchedAt, seasons (struttura delle stagioni delle serie, vedi series.js), seenHype (l'Hypometro che
//              aveva quando lo si è visto: la voce della watchlist sparisce, il voto resta qui per "Hype e realtà") }.
//              Dai file di IMDb (2.0): fileTitle (il titolo del file, nella lingua del profilo di IMDb), imdbTitle (quello
//              internazionale, dalla ricerca), facts ({ genre, director, runtime, imdbRating, originalTitle } del file) e
//              lookup (true: locandina e attori ancora da cercare, title-lookups.js)
// - watchlist  { movieId, addedAt, hype (0–5 o null), note, source ('app' | 'letterboxd' | 'imdb'), updatedAt }
// - viewings   il diario: { id, movieId, date, rating (0,5–10 o null), notes (HTML filtrato), createdAt, updatedAt;
//              per le serie anche episodes [{ s, e }], scope ('episodes' | 'season' | 'series'), season, round }
// - posters    locandine salvate per vederle offline: { movieId, blob, savedAt }
// - kv         record singoli per chiave: 'planned' (la serata in programma), 'profile', 'settings', 'onboarding', 'meta',
//              'import' (l'importazione della watchlist in corso, vedi watchlist-import.js)
// - series     avanzamento delle serie (dalla versione 2): { movieId, status, notes, startedAt, updatedAt } (round, dei
//              giri fino alla 1.0, non si usa più)
import { sanitizeNotes } from './sanitize.js';
import { escapeHtml as escapeText, formatDate as italianDate, today as localToday } from './domain.js';
import { formatEpisodes, normalizeEpisodes, SERIES_STATUSES } from './series.js';
import { t } from './i18n.js';

export const DB_NAME = 'mycimmena';
export const SCHEMA_VERSION = 2;

// Migrazioni in ordine: la funzione di indice N porta lo schema dalla versione N alla N+1.
// Per cambiare lo schema si aggiunge una funzione in fondo e si alza SCHEMA_VERSION; quelle vecchie non si toccano.
const MIGRATIONS = [
	db => {
		db.createObjectStore('movies', { keyPath: 'id' });
		db.createObjectStore('watchlist', { keyPath: 'movieId' });
		const viewings = db.createObjectStore('viewings', { keyPath: 'id' });
		viewings.createIndex('movieId', 'movieId');
		viewings.createIndex('date', 'date');
		db.createObjectStore('posters', { keyPath: 'movieId' });
		db.createObjectStore('kv', { keyPath: 'key' });
	},
	// 1 → 2: avanzamento delle serie TV (Fase 2).
	db => {
		db.createObjectStore('series', { keyPath: 'movieId' });
	}
];

const STORES = ['movies', 'watchlist', 'viewings', 'posters', 'kv', 'series'];
const IMDB_ID = /^tt[0-9]{1,20}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const request = req => new Promise((resolve, reject) => {
	req.onsuccess = () => resolve(req.result);
	req.onerror = () => reject(req.error);
});
const done = tx => new Promise((resolve, reject) => {
	tx.oncomplete = () => resolve();
	tx.onerror = () => reject(tx.error);
	tx.onabort = () => reject(tx.error || new Error(t('Salvataggio annullato.')));
});

export const newId = () => (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
const nowIso = () => new Date().toISOString();

const FACTS = ['genre', 'director', 'runtime', 'imdbRating', 'originalTitle'];
// I dati di un file di IMDb (watchlist-import.js, imdbFacts): solo testi brevi; null se non c'è niente.
function cleanFacts(facts) {
	if (!facts || typeof facts !== 'object') return null;
	const clean = Object.fromEntries(FACTS.map(name => [name, String(facts[name] ?? '').trim().slice(0, 300)]).filter(([, value]) => value));
	return Object.keys(clean).length ? clean : null;
}
const shortText = value => String(value || '').trim().slice(0, 300);

// Dati di un titolo da salvare nel catalogo, presi da un risultato di ricerca o da un import: solo i campi noti.
export function normalizeMovie(movie) {
	if (!IMDB_ID.test(String(movie?.id || ''))) throw new Error(t('Titolo senza un ID IMDb valido.'));
	const title = String(movie.title || '').trim();
	if (!title) throw new Error(t('Titolo senza nome.'));
	const year = String(movie.year ?? '').trim();
	return {
		id: movie.id,
		title: title.slice(0, 300),
		year: /^\d{4}/.test(year) ? year.slice(0, 20) : '',
		type: ['movie', 'series', 'episode'].includes(movie.type) ? movie.type : '',
		posterUrl: /^https:\/\//.test(String(movie.posterUrl || movie.poster || '')) ? String(movie.posterUrl || movie.poster) : '',
		stars: String(movie.stars || '').slice(0, 300),
		details: movie.details && typeof movie.details === 'object' ? movie.details : null,
		detailsFetchedAt: movie.detailsFetchedAt || null,
		seasons: movie.seasons && typeof movie.seasons === 'object' ? movie.seasons : null,
		...(Number.isInteger(movie.seenHype) && movie.seenHype >= 0 && movie.seenHype <= 5 ? { seenHype: movie.seenHype } : {}),
		...(shortText(movie.fileTitle) ? { fileTitle: shortText(movie.fileTitle) } : {}),
		...(shortText(movie.imdbTitle) ? { imdbTitle: shortText(movie.imdbTitle) } : {}),
		...(cleanFacts(movie.facts) ? { facts: cleanFacts(movie.facts) } : {}),
		...(movie.lookup === true ? { lookup: true } : {})
	};
}

// Un titolo già nel catalogo che arriva di nuovo (una ricerca, un'importazione, il film del cuore): i dati nuovi
// prendono il posto dei vecchi, ma niente si perde per uno più povero. Restano i dettagli di OMDb e le stagioni già
// scaricati, la locandina e gli attori se il nuovo non li ha, e il titolo del file di IMDb (o quello uniformato) se il
// nuovo viene da una ricerca. Un'importazione da IMDb porta il titolo del file e si ricorda quello di prima come titolo
// internazionale. `lookup` resta solo se manca ancora qualcosa da cercare.
export function withKnown(known, fields) {
	if (!known) return fields;
	const fromFile = Boolean(fields.fileTitle);
	const next = {
		...known,
		...fields,
		title: fromFile || !known.fileTitle ? fields.title : known.title,
		posterUrl: fields.posterUrl || known.posterUrl || '',
		stars: fields.stars || known.stars || '',
		details: known.details || fields.details,
		detailsFetchedAt: known.detailsFetchedAt || fields.detailsFetchedAt,
		seasons: known.seasons || fields.seasons
	};
	const imdbTitle = fields.imdbTitle || known.imdbTitle || (fromFile && !known.fileTitle ? known.title : '');
	if (imdbTitle) next.imdbTitle = imdbTitle;
	const fileTitle = fields.fileTitle || known.fileTitle;
	if (fileTitle) next.fileTitle = fileTitle;
	const facts = fields.facts || known.facts;
	if (facts) next.facts = facts;
	if ((fields.lookup || known.lookup) && !(next.posterUrl && next.stars && (next.imdbTitle || !next.fileTitle))) next.lookup = true;
	else delete next.lookup;
	return next;
}

// Il titolo da mostrare per un titolo del file di IMDb: quello del file, o quello internazionale se si sono uniformati
// i titoli (impostazione importedTitles 'imdb') e si conosce già.
const titleFor = (movie, mode) => (mode === 'imdb' ? movie.imdbTitle || movie.title : movie.fileTitle || movie.title);

const validRating = value => (value === null || value === undefined || value === '' ? null
	: (Number.isFinite(Number(value)) && Number(value) >= 0.5 && Number(value) <= 10 && Number(value) * 2 === Math.round(Number(value) * 2) ? Number(value) : undefined));
const validHype = value => (value === null || value === undefined ? null
	: (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 5 ? Number(value) : undefined));
const cleanText = (value, max) => String(value ?? '').trim().slice(0, max) || null;
const SCOPES = ['episodes', 'season', 'series'];
// Etichetta di una nota spostata nella nota della serie (simplifySeries).
const noteLabel = (viewing, seasons) => (viewing.scope === 'episodes' ? formatEpisodes(viewing.episodes, seasons) || t('Episodi') : viewing.scope === 'season' ? t('Stagione {season}', { season: viewing.season }) : t('La serie'));
// Un titolo del catalogo è una serie: dal tipo della ricerca o da quello di OMDb (come viewMovie in app-data.js).
const isSeriesMovie = movie => (movie?.type || movie?.details?.type) === 'series';
const positiveInt = value => (Number.isInteger(Number(value)) && Number(value) >= 1 ? Number(value) : null);

// Visione pronta da salvare, con i controlli che il server del sito faceva sulle recensioni.
// La data è quella della visione, oppure null: visto, ma non si sa quando (i film importati con la data del voto,
// history-import.js, o la data tolta nel modulo). Gli episodi no: hanno sempre il loro giorno.
export function normalizeViewing(input, existing = null) {
	const date = input.date ? String(input.date) : null;
	const scope = SCOPES.includes(input.scope) ? input.scope : (existing?.scope || null);
	if (date === null ? scope === 'episodes' : !DATE.test(date)) throw new Error(t('Indica la data della visione.'));
	if (!IMDB_ID.test(String(input.movieId || existing?.movieId || ''))) throw new Error(t('Visione senza un titolo valido.'));
	const rating = validRating(input.rating);
	if (rating === undefined) throw new Error(t('Il voto va da mezza spipa a dieci spipe, a passi di mezza.'));
	const notes = sanitizeNotes(String(input.notes || ''));
	if (notes.text.length > 20000) throw new Error(t('Le note superano il limite di 20.000 caratteri.'));
	const stamp = nowIso();
	return {
		id: existing?.id || input.id || newId(),
		movieId: existing?.movieId || input.movieId,
		date,
		// Dove e con chi: dalla 2.0 non si chiedono né si mostrano più. Quelli delle visioni vecchie restano nei dati.
		...(cleanText(input.place, 120) ? { place: cleanText(input.place, 120) } : {}),
		...(cleanText(input.withWhom, 120) ? { withWhom: cleanText(input.withWhom, 120) } : {}),
		rating,
		notes: notes.html,
		...seriesFields(input, existing),
		createdAt: existing?.createdAt || input.createdAt || stamp,
		updatedAt: stamp
	};
}


// Campi delle visioni delle serie: solo se ci sono (i film non li hanno).
function seriesFields(input, existing) {
	const scope = SCOPES.includes(input.scope) ? input.scope : (existing?.scope || null);
	if (!scope) return {};
	const episodes = normalizeEpisodes(input.episodes ?? existing?.episodes);
	return {
		scope,
		episodes: scope === 'episodes' ? episodes : [],
		season: scope === 'season' ? positiveInt(input.season ?? existing?.season) : null,
		round: positiveInt(input.round ?? existing?.round) || 1
	};
}

// Unione di un titolo presente sia sul telefono sia nel backup: dettagli e stagioni più recenti; i dati di base
// del telefono, completati con quelli del backup dove mancano.
export function mergeMovie(local, incoming) {
	const localNewer = (a, b) => String(a || '') >= String(b || '');
	const keepLocalDetails = Boolean(local.details) && localNewer(local.detailsFetchedAt, incoming.detailsFetchedAt);
	const keepLocalSeasons = Boolean(local.seasons) && localNewer(local.seasons?.updatedAt, incoming.seasons?.updatedAt);
	return {
		...incoming,
		...Object.fromEntries(Object.entries(local).filter(([, value]) => value !== '' && value !== null && value !== undefined)),
		details: keepLocalDetails ? local.details : (incoming.details || local.details || null),
		detailsFetchedAt: keepLocalDetails ? local.detailsFetchedAt : (incoming.detailsFetchedAt || local.detailsFetchedAt || null),
		seasons: keepLocalSeasons ? local.seasons : (incoming.seasons || local.seasons || null)
	};
}

export function createStore({ indexedDB = globalThis.indexedDB, name = DB_NAME } = {}) {
	let dbPromise = null;

	function open() {
		if (!indexedDB) return Promise.reject(new Error(t('Questo dispositivo non permette di salvare i dati (IndexedDB non disponibile).')));
		dbPromise ||= new Promise((resolve, reject) => {
			const req = indexedDB.open(name, SCHEMA_VERSION);
			req.onupgradeneeded = event => {
				const db = req.result;
				for (let version = event.oldVersion; version < SCHEMA_VERSION; version += 1) MIGRATIONS[version](db, req.transaction);
			};
			req.onsuccess = () => {
				const db = req.result;
				// Un'altra copia dell'app (per esempio dopo un aggiornamento) chiede uno schema nuovo: si chiude per lasciarla fare.
				db.onversionchange = () => db.close();
				resolve(db);
			};
			req.onerror = () => reject(req.error);
			req.onblocked = () => reject(new Error(t('Chiudi le altre schede di myCimmena e riprova.')));
		});
		return dbPromise;
	}

	async function transaction(storeNames, mode, work) {
		const db = await open();
		const tx = db.transaction(storeNames, mode);
		// Si ascolta la fine della transazione da subito, per non perdere l'evento se arriva prima del previsto.
		const finished = done(tx);
		const stores = Object.fromEntries([storeNames].flat().map(storeName => [storeName, tx.objectStore(storeName)]));
		let result;
		try {
			result = await work(stores, tx);
		} catch (error) {
			try { tx.abort(); } catch { /* già chiusa */ }
			finished.catch(() => {});
			throw error;
		}
		await finished;
		return result;
	}

	const getKv = (kv, key) => request(kv.get(key)).then(record => record?.value ?? null);
	const putKv = (kv, key, value) => request(kv.put({ key, value }));

	// Tutto quello che serve alle viste, in una lettura sola. Le locandine restano fuori: le carica posters.js.
	async function loadAll() {
		return transaction(['movies', 'watchlist', 'viewings', 'kv', 'series'], 'readonly', async ({ movies, watchlist, viewings, kv, series }) => {
			const [movieList, watchlistEntries, viewingList, seriesList, planned, meta, profile, settings, onboarding, importJob] = await Promise.all([
				request(movies.getAll()), request(watchlist.getAll()), request(viewings.getAll()), request(series.getAll()),
				getKv(kv, 'planned'), getKv(kv, 'meta'), getKv(kv, 'profile'), getKv(kv, 'settings'), getKv(kv, 'onboarding'), getKv(kv, 'import')
			]);
			return {
				movies: new Map(movieList.map(movie => [movie.id, movie])),
				watchlist: watchlistEntries,
				viewings: viewingList,
				series: new Map(seriesList.map(record => [record.movieId, record])),
				planned, meta, profile, settings, onboarding, importJob
			};
		});
	}

	// Record singoli: profilo, impostazioni, stato dell'onboarding. `patch` si unisce al valore salvato.
	const KV_KEYS = ['profile', 'settings', 'onboarding', 'meta'];
	async function updateKv(key, patch) {
		if (!KV_KEYS.includes(key)) throw new Error(`Chiave sconosciuta: ${key}`);
		return transaction('kv', 'readwrite', async ({ kv }) => {
			// updatedAt serve all'unione dei backup (vince la versione modificata più di recente); meta resta solo qui.
			const next = { ...(await getKv(kv, key) || {}), ...patch, ...(key === 'meta' ? {} : { updatedAt: nowIso() }) };
			await putKv(kv, key, next);
			return next;
		});
	}

	// Titolo nel catalogo senza aggiungerlo alla watchlist (per esempio il film del cuore).
	async function saveMovie(movie) {
		const item = normalizeMovie(movie);
		return transaction('movies', 'readwrite', async ({ movies }) => {
			const known = await request(movies.get(item.id));
			const next = withKnown(known, item);
			await request(movies.put(next));
			return next;
		});
	}

	// Quello che la ricerca di IMDb sa di un titolo arrivato da un file (title-lookups.js): locandina, attori, titolo
	// internazionale e tipo, se mancava. Senza risultato resta com'è. Dopo, non c'è più niente da cercare.
	// `useImdbTitle`: i titoli sono uniformati (importedTitles 'imdb'), quindi si mostra subito quello internazionale.
	async function saveLookup(movieId, { posterUrl = '', stars = '', imdbTitle = '', type = '', useImdbTitle = false } = {}) {
		return transaction('movies', 'readwrite', async ({ movies }) => {
			const movie = await request(movies.get(movieId));
			if (!movie) return null;
			const next = { ...movie };
			delete next.lookup;
			if (/^https:\/\//.test(String(posterUrl)) && !next.posterUrl) next.posterUrl = String(posterUrl);
			if (shortText(stars) && !next.stars) next.stars = shortText(stars);
			if (shortText(imdbTitle)) next.imdbTitle = shortText(imdbTitle);
			if (!next.type && ['movie', 'series'].includes(type)) next.type = type;
			if (useImdbTitle && next.fileTitle) next.title = titleFor(next, 'imdb');
			await request(movies.put(next));
			return next;
		});
	}

	// "Uniforma i titoli" (Impostazioni): i titoli arrivati dai file di IMDb prendono il nome internazionale di IMDb
	// ('imdb'), come quelli aggiunti cercando, o tornano come nel file ('file'). Restituisce quanti sono cambiati.
	async function setImportedTitles(mode) {
		return transaction('movies', 'readwrite', async ({ movies }) => {
			let changed = 0;
			for (const movie of await request(movies.getAll())) {
				if (!movie.fileTitle) continue;
				const title = titleFor(movie, mode);
				if (title === movie.title) continue;
				await request(movies.put({ ...movie, title }));
				changed += 1;
			}
			return changed;
		});
	}

	// Dettagli di OMDb (omdb.js li normalizza). Se OMDb dice che è una serie, il tipo si aggiorna.
	async function saveDetails(movieId, details) {
		return transaction('movies', 'readwrite', async ({ movies }) => {
			const movie = await request(movies.get(movieId));
			if (!movie) return null;
			const next = { ...movie, details, detailsFetchedAt: new Date().toISOString(), type: details?.type || movie.type };
			await request(movies.put(next));
			return next;
		});
	}

	async function saveSeasons(movieId, seasons) {
		return transaction('movies', 'readwrite', async ({ movies }) => {
			const movie = await request(movies.get(movieId));
			if (!movie) throw new Error(t('Titolo sconosciuto.'));
			await request(movies.put({ ...movie, seasons }));
			return seasons;
		});
	}

	// Un titolo visto: l'Hypometro che aveva in watchlist passa al catalogo, così si può confrontare con il voto.
	async function keepHype({ movies, watchlist }, movieId) {
		const hype = validHype((await request(watchlist.get(movieId)))?.hype) ?? null;
		const movie = hype === null ? null : await request(movies.get(movieId));
		if (movie) await request(movies.put({ ...movie, seenHype: hype }));
	}

	async function currentSeries(series, movieId) {
		return await request(series.get(movieId)) || null;
	}

	// Dopo un episodio segnato la serie passa "in corso" (anche se era finita e sono arrivate stagioni nuove: se con
	// questo è finita davvero, la scheda la segna "Finita" subito dopo, series-ui.js) ed esce dalla watchlist. Dalla
	// serata in programma no: una serie in corso può stare in una serata (la prossima puntata), e a fine serata si dice
	// quali episodi si sono visti (completePlanned).
	async function startWatching({ movies, series, watchlist }, movieId) {
		const stamp = new Date().toISOString();
		const record = await currentSeries(series, movieId) || { movieId, round: 1, startedAt: stamp };
		const nextRecord = { ...record, status: 'watching', round: record.round || 1, updatedAt: stamp };
		await request(series.put(nextRecord));
		await keepHype({ movies, watchlist }, movieId);
		await request(watchlist.delete(movieId));
		return nextRecord;
	}

	// Una serie in corso o in pausa: fuori dalla watchlist, ma la si può mettere in una serata.
	const isOngoing = record => ['watching', 'paused'].includes(record?.status);

	// Visioni degli episodi di una serie (di tutte le volte che la si è vista).
	async function episodeSessions(viewings, movieId) {
		return (await request(viewings.index('movieId').getAll(movieId))).filter(viewing => viewing.scope === 'episodes');
	}

	// Le visioni degli episodi, una per episodio, in una transazione già aperta. Gli episodi già segnati si saltano.
	async function addEpisodeViewings({ viewings }, movieId, list, { date }) {
		const sessions = await episodeSessions(viewings, movieId);
		const watched = new Set(sessions.flatMap(viewing => (viewing.episodes || []).map(({ s, e }) => `${s}-${e}`)));
		const created = [];
		for (const episode of list) {
			if (watched.has(`${episode.s}-${episode.e}`)) continue;
			const viewing = normalizeViewing({ movieId, date, scope: 'episodes', episodes: [episode] });
			await request(viewings.put(viewing));
			created.push(viewing);
		}
		return created;
	}

	// Una visione "da film" di una serie (le serate fino alla 1.1 le salvavano così, senza dire quali episodi) lascia
	// il posto agli episodi: il voto diventa il voto alla serie, se non ne ha già uno, e la nota finisce in fondo alla
	// nota della serie. Poi la visione si cancella.
	async function absorbSeriesViewing({ viewings, series }, viewing, seasons) {
		const own = await request(viewings.index('movieId').getAll(viewing.movieId));
		const hasRating = viewing.rating !== null && viewing.rating !== undefined;
		if (hasRating && !own.some(item => item.scope === 'series' && item.rating !== null && item.rating !== undefined)) {
			await request(viewings.put(normalizeViewing({ movieId: viewing.movieId, date: viewing.date, scope: 'series', rating: viewing.rating })));
		}
		const note = sanitizeNotes(String(viewing.notes || ''));
		if (note.text.trim()) {
			const record = await currentSeries(series, viewing.movieId) || { movieId: viewing.movieId, status: null, startedAt: null, notes: '' };
			const current = String(record.notes || '');
			if (!current.includes(note.html)) {
				const added = `<p><strong>${escapeText(noteLabel(viewing, seasons) || t('La serie'))}</strong> · ${escapeText(italianDate(viewing.date))}</p>${note.html}`;
				await request(series.put({ ...record, notes: sanitizeNotes(current + added).html, updatedAt: nowIso() }));
			}
		}
		await request(viewings.delete(viewing.id));
	}

	// Segna episodi visti in una data: ognuno diventa una visione a sé nel diario (con la sua data; voto e note
	// sono della stagione e della serie). Gli episodi già segnati si saltano.
	async function markEpisodes(movieId, episodes, { date }) {
		if (!DATE.test(String(date || ''))) throw new Error(t('Data non valida.'));
		const list = normalizeEpisodes(episodes);
		if (!list.length) throw new Error(t('Nessun episodio da segnare.'));
		return transaction(['movies', 'viewings', 'series', 'watchlist'], 'readwrite', async ({ movies, viewings, series, watchlist }) => {
			if (!(await request(movies.get(movieId)))) throw new Error(t('Titolo sconosciuto.'));
			const created = await addEpisodeViewings({ viewings }, movieId, list, { date });
			const record = await startWatching({ movies, series, watchlist }, movieId);
			return { viewings: created, series: record };
		});
	}

	// "Quali episodi?" su una visione "da film" di una serie (nel diario): gli episodi scelti entrano con la sua data;
	// la visione lascia il posto a loro (absorbSeriesViewing). Senza episodi resta solo il voto o la nota.
	async function resolveSeriesViewing(viewingId, episodes) {
		const list = normalizeEpisodes(episodes);
		return transaction(['movies', 'viewings', 'series', 'watchlist'], 'readwrite', async ({ movies, viewings, series, watchlist }) => {
			const viewing = await request(viewings.get(viewingId));
			if (!viewing) throw new Error(t('Questa visione non esiste più.'));
			const movie = await request(movies.get(viewing.movieId));
			if (!movie) throw new Error(t('Titolo sconosciuto.'));
			const created = list.length
				? await addEpisodeViewings({ viewings }, viewing.movieId, list, { date: viewing.date })
				: [];
			await absorbSeriesViewing({ viewings, series }, viewing, movie.seasons);
			if (list.length) await startWatching({ movies, series, watchlist }, viewing.movieId);
			return created;
		});
	}

	// Toglie il segno a degli episodi: le loro visioni spariscono dal diario (quelle di più episodi insieme, delle
	// versioni fino alla 0.5, perdono solo quegli episodi).
	async function unmarkEpisodes(movieId, episodes) {
		const keys = new Set(normalizeEpisodes(episodes).map(({ s, e }) => `${s}-${e}`));
		return transaction(['viewings', 'series'], 'readwrite', async ({ viewings, series }) => {
			const record = await currentSeries(series, movieId);
			for (const viewing of await episodeSessions(viewings, movieId)) {
				const remaining = (viewing.episodes || []).filter(({ s, e }) => !keys.has(`${s}-${e}`));
				if (remaining.length === (viewing.episodes || []).length) continue;
				if (!remaining.length) await request(viewings.delete(viewing.id));
				else await request(viewings.put({ ...viewing, episodes: remaining, updatedAt: nowIso() }));
			}
			// Con un episodio in meno la serie non è più finita.
			if (record?.status === 'finished') await request(series.put({ ...record, status: 'watching', updatedAt: nowIso() }));
		});
	}

	// Un giorno di episodi di una serie (il diario li mostra insieme): la data vale per tutti.
	async function updateEpisodeDay(movieId, date, input) {
		const nextDate = String(input.date || '');
		if (!DATE.test(nextDate)) throw new Error(t('Indica la data della visione.'));
		return transaction('viewings', 'readwrite', async ({ viewings }) => {
			let changed = 0;
			for (const viewing of await episodeSessions(viewings, movieId)) {
				if (viewing.date !== date) continue;
				await request(viewings.put(normalizeViewing({ ...viewing, date: nextDate }, viewing)));
				changed += 1;
			}
			return changed;
		});
	}

	// Voto a una stagione (scope 'season', con season) o a tutta la serie (scope 'series'): uno solo per ciascuna, nel
	// diario come voto (non come visione). rating null lo toglie.
	async function setSeriesVote(movieId, { scope, season = null, rating }) {
		if (!['season', 'series'].includes(scope)) throw new Error(t('Voto della serie non valido.'));
		const value = validRating(rating);
		if (value === undefined) throw new Error(t('Il voto va da mezza spipa a dieci spipe, a passi di mezza.'));
		const n = scope === 'season' ? positiveInt(season) : null;
		if (scope === 'season' && !n) throw new Error(t('Stagione non valida.'));
		return transaction(['movies', 'viewings'], 'readwrite', async ({ movies, viewings }) => {
			if (!(await request(movies.get(movieId)))) throw new Error(t('Titolo sconosciuto.'));
			const votes = (await request(viewings.index('movieId').getAll(movieId)))
				.filter(viewing => viewing.scope === scope && (scope === 'series' || viewing.season === n))
				.sort((first, second) => String(second.date || '').localeCompare(String(first.date || '')) || String(second.updatedAt || '').localeCompare(String(first.updatedAt || '')));
			if (value === null) {
				for (const viewing of votes) await request(viewings.delete(viewing.id));
				return null;
			}
			const [latest, ...older] = votes;
			for (const viewing of older) await request(viewings.delete(viewing.id));
			const viewing = latest
				? normalizeViewing({ ...latest, rating: value }, latest)
				: normalizeViewing({ movieId, date: localToday(), scope, season: n, rating: value });
			await request(viewings.put(viewing));
			return viewing;
		});
	}

	// Nota generale sulla serie (HTML filtrato come le note del diario), nella scheda della serie. '' la toglie.
	async function setSeriesNote(movieId, html) {
		const notes = sanitizeNotes(String(html || ''));
		if (notes.text.length > 20000) throw new Error(t('La nota supera il limite di 20.000 caratteri.'));
		return transaction(['movies', 'series'], 'readwrite', async ({ movies, series }) => {
			if (!(await request(movies.get(movieId)))) throw new Error(t('Titolo sconosciuto.'));
			const stamp = new Date().toISOString();
			const record = { ...(await currentSeries(series, movieId) || { movieId, status: null, startedAt: null }), notes: notes.text.trim() ? notes.html : '', updatedAt: stamp };
			await request(series.put(record));
			return record;
		});
	}

	async function setSeriesStatus(movieId, status) {
		if (!(status in SERIES_STATUSES)) throw new Error(t('Stato della serie non valido.'));
		return transaction('series', 'readwrite', async ({ series }) => {
			const stamp = new Date().toISOString();
			const record = { ...(await currentSeries(series, movieId) || { movieId, startedAt: stamp }), status, updatedAt: stamp };
			await request(series.put(record));
			return record;
		});
	}

	// Serie più semplici (1.1): gli episodi non hanno più voto e note loro. Si fa all'avvio e dopo un ripristino, e
	// non perde niente:
	// - le note di episodi, stagioni e serie finiscono in fondo alla nota della serie, con l'episodio e la data;
	// - i voti degli episodi diventano il voto della loro stagione (la media), se la stagione non ne ha uno;
	// - i voti che gli episodi avevano preso dalla stagione si tolgono (restano sulla stagione).
	// Restituisce quante visioni ha cambiato (0 se non c'era niente da fare).
	async function simplifySeries() {
		return transaction(['movies', 'viewings', 'series'], 'readwrite', async ({ movies, viewings, series }) => {
			const byMovie = new Map();
			for (const viewing of await request(viewings.getAll())) {
				if (!viewing.scope) continue;
				if (!byMovie.has(viewing.movieId)) byMovie.set(viewing.movieId, []);
				byMovie.get(viewing.movieId).push(viewing);
			}
			let changed = 0;
			// Visioni "da film" di una serie (serate fino alla 1.1) in un giorno in cui ci sono anche i suoi episodi: sono
			// un doppione, e lasciano il posto agli episodi. Quelle da sole restano, e il diario chiede quali episodi erano.
			for (const viewing of await request(viewings.getAll())) {
				if (viewing.scope) continue;
				const movie = await request(movies.get(viewing.movieId));
				if (!isSeriesMovie(movie) || !(byMovie.get(viewing.movieId) || []).some(item => item.scope === 'episodes' && item.date === viewing.date)) continue;
				await absorbSeriesViewing({ viewings, series }, viewing, movie.seasons);
				changed += 1;
			}
			for (const [movieId, list] of byMovie) {
				const movie = await request(movies.get(movieId));
				const notes = [];
				const ratings = new Map();
				const lastDate = new Map();
				for (const viewing of list) {
					const isEpisode = viewing.scope === 'episodes';
					const note = sanitizeNotes(String(viewing.notes || ''));
					const hasNote = Boolean(note.text.trim());
					const hasRating = viewing.rating !== null && viewing.rating !== undefined;
					if (isEpisode) {
						const s = viewing.episodes?.[0]?.s;
						if (s && (viewing.episodes || []).every(episode => episode.s === s)) {
							if (hasRating && viewing.ratingFrom !== 'season') ratings.set(s, [...(ratings.get(s) || []), Number(viewing.rating)]);
							if (String(viewing.date) > String(lastDate.get(s) || '')) lastDate.set(s, viewing.date);
						}
					}
					if (hasNote) notes.push({ date: viewing.date, label: noteLabel(viewing, movie?.seasons), html: note.html });
					if (!hasNote && !(isEpisode && (hasRating || 'ratingFrom' in viewing))) continue;
					const next = { ...viewing, notes: '', updatedAt: nowIso() };
					if (isEpisode) next.rating = null;
					delete next.ratingFrom;
					await request(viewings.put(next));
					changed += 1;
				}
				for (const [s, values] of ratings) {
					const votes = list.filter(viewing => viewing.scope === 'season' && viewing.season === s);
					if (votes.some(viewing => viewing.rating !== null && viewing.rating !== undefined)) continue;
					const rating = Math.max(0.5, Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 2) / 2);
					const empty = votes[0] ? await request(viewings.get(votes[0].id)) : null;
					await request(viewings.put(empty
						? normalizeViewing({ ...empty, rating }, empty)
						: normalizeViewing({ movieId, date: lastDate.get(s) || localToday(), scope: 'season', season: s, rating })));
					changed += 1;
				}
				if (!notes.length) continue;
				const record = await currentSeries(series, movieId) || { movieId, status: null, startedAt: null, notes: '' };
				const current = String(record.notes || '');
				const added = notes
					.sort((first, second) => String(first.date).localeCompare(String(second.date)))
					.filter(note => !current.includes(note.html))
					.map(note => `<p><strong>${escapeText(note.label)}</strong> · ${escapeText(italianDate(note.date))}</p>${note.html}`)
					.join('');
				if (added) await request(series.put({ ...record, notes: sanitizeNotes(current + added).html, updatedAt: nowIso() }));
			}
			return changed;
		});
	}

	// Aggiunge titoli alla watchlist; quelli già presenti si saltano. Restituisce gli id aggiunti davvero.
	// Dall'importazione arrivano anche addedAt (la data originale) e source ('letterboxd' | 'imdb').
	async function addToWatchlist(movieList) {
		const items = movieList.map(movie => ({ ...normalizeMovie(movie), addedAt: movie.addedAt, source: movie.source }));
		return transaction(['movies', 'watchlist'], 'readwrite', async ({ movies, watchlist }) => {
			const added = [];
			for (const movie of items) {
				const known = await request(movies.get(movie.id));
				// I dettagli già scaricati restano: un nuovo risultato di ricerca non li cancella.
				const { addedAt, source, ...fields } = movie;
				await request(movies.put(withKnown(known, fields)));
				if (await request(watchlist.get(movie.id))) continue;
				const stamp = nowIso();
				await request(watchlist.put({ movieId: movie.id, addedAt: DATE.test(String(addedAt || '').slice(0, 10)) ? addedAt : stamp, hype: null, note: null, source: ['letterboxd', 'imdb'].includes(source) ? source : 'app', updatedAt: stamp }));
				added.push(movie.id);
			}
			return added;
		});
	}

	async function removeFromWatchlist(movieId) {
		await transaction(['watchlist', 'kv'], 'readwrite', async ({ watchlist, kv }) => {
			await request(watchlist.delete(movieId));
			// Un titolo tolto dalla watchlist esce anche dalla serata in programma.
			const planned = await getKv(kv, 'planned');
			if (planned?.movieIds?.includes(movieId)) await putKv(kv, 'planned', { ...planned, movieIds: planned.movieIds.filter(id => id !== movieId) });
		});
	}

	async function setHype(movieId, hype) {
		const value = validHype(hype);
		if (value === undefined) throw new Error(t('L’Hypometro va da 0 a 5.'));
		return transaction('watchlist', 'readwrite', async ({ watchlist }) => {
			const entry = await request(watchlist.get(movieId));
			if (!entry) throw new Error(t('Il titolo non è più nella watchlist.'));
			await request(watchlist.put({ ...entry, hype: value, updatedAt: nowIso() }));
			return value;
		});
	}

	// Serata in programma: data facoltativa, titoli in ordine presi dalla watchlist o tra le serie in corso.
	async function savePlanned({ date = null, movieIds = [] }) {
		if (date !== null && !DATE.test(String(date))) throw new Error(t('Data della serata non valida.'));
		const ids = [...new Set(movieIds)].filter(id => IMDB_ID.test(id));
		return transaction(['watchlist', 'series', 'kv'], 'readwrite', async ({ watchlist, series, kv }) => {
			for (const id of ids) {
				if (!(await request(watchlist.get(id))) && !isOngoing(await currentSeries(series, id))) throw new Error(t('Un titolo della serata non è più nella watchlist.'));
			}
			const planned = { date: date || null, movieIds: ids, updatedAt: nowIso() };
			await putKv(kv, 'planned', planned);
			return planned;
		});
	}

	async function clearPlanned() {
		await transaction('kv', 'readwrite', ({ kv }) => request(kv.delete('planned')));
	}

	// Data con cui una serata va nel diario: la sua, o oggi se è segnata come vista in anticipo (non si è visto niente
	// nel futuro) o non ne ha una.
	const plannedDate = (planned, fallbackDate) => (planned?.date && planned.date < fallbackDate ? planned.date : fallbackDate);

	// Fine della serata. Ogni film diventa una visione nel diario (senza voto, si aggiunge dopo) ed esce dalla
	// watchlist. Le serie no: `episodes` dice, per ognuna, quali episodi si sono visti (movieId → [{ s, e }]); quelli
	// entrano nel diario con la data della serata, e una serie senza episodi resta dov'era (watchlist o
	// "Stai guardando"). La serata si cancella. Tutto in una transazione: o va tutto, o niente.
	async function completePlanned(fallbackDate, { episodes = {} } = {}) {
		return transaction(['movies', 'watchlist', 'viewings', 'series', 'kv'], 'readwrite', async ({ movies, watchlist, viewings, series, kv }) => {
			const planned = await getKv(kv, 'planned');
			if (!planned) throw new Error(t('Non c’è una serata in programma.'));
			const date = plannedDate(planned, fallbackDate);
			const created = [];
			const seriesDone = [];
			for (const movieId of planned.movieIds) {
				const movie = await request(movies.get(movieId));
				if (isSeriesMovie(movie)) {
					const list = normalizeEpisodes(episodes[movieId]);
					if (!list.length) continue;
					created.push(...await addEpisodeViewings({ viewings }, movieId, list, { date }));
					await startWatching({ movies, series, watchlist }, movieId);
					seriesDone.push({ movieId, episodes: list });
					continue;
				}
				const viewing = normalizeViewing({ movieId, date });
				await request(viewings.put(viewing));
				await keepHype({ movies, watchlist }, movieId);
				await request(watchlist.delete(movieId));
				created.push(viewing);
			}
			await request(kv.delete('planned'));
			return { viewings: created, series: seriesDone, date };
		});
	}

	// Nuova visione. Con removeFromWatchlist il titolo esce dalla watchlist (e dalla serata) nella stessa transazione.
	// Per la visione di un episodio (scope 'episodes') la serie passa "in corso" ed esce da watchlist e serata, come
	// con markEpisodes.
	async function addViewing(input, { removeFromWatchlist: remove = false } = {}) {
		const viewing = normalizeViewing(input);
		await transaction(['movies', 'viewings', 'watchlist', 'kv', 'series'], 'readwrite', async ({ movies, viewings, watchlist, kv, series }) => {
			if (!(await request(movies.get(viewing.movieId)))) throw new Error(t('Titolo sconosciuto: aggiungilo prima dalla ricerca.'));
			await request(viewings.put(viewing));
			if (viewing.scope === 'episodes') return void await startWatching({ movies, series, watchlist }, viewing.movieId);
			await keepHype({ movies, watchlist }, viewing.movieId);
			if (!remove) return;
			await request(watchlist.delete(viewing.movieId));
			const planned = await getKv(kv, 'planned');
			if (planned?.movieIds?.includes(viewing.movieId)) await putKv(kv, 'planned', { ...planned, movieIds: planned.movieIds.filter(id => id !== viewing.movieId) });
		});
		return viewing;
	}

	async function updateViewing(id, input) {
		return transaction('viewings', 'readwrite', async ({ viewings }) => {
			const existing = await request(viewings.get(id));
			if (!existing) throw new Error(t('Questa visione non esiste più.'));
			const merged = { ...existing, ...input };
			delete merged.ratingFrom;
			const viewing = normalizeViewing(merged, existing);
			await request(viewings.put(viewing));
			return viewing;
		});
	}

	async function deleteViewing(id) {
		await transaction('viewings', 'readwrite', ({ viewings }) => request(viewings.delete(id)));
	}

	// Diario importato da Letterboxd o IMDb (history-import.js): [{ movie, viewings: [{ date, rating, notes, scope?, round? }] }].
	// I titoli entrano nel catalogo (non nella watchlist); una visione con lo stesso titolo, la stessa data e lo stesso
	// tipo di una già nel diario si salta, così importare due volte lo stesso file non crea doppioni. Una senza data si
	// salta se il titolo ha già una visione dello stesso tipo: dice solo che l'hai visto, e il diario lo sa già.
	async function importViewings(list) {
		const prepared = list.map(({ movie, viewings }) => ({ movie: normalizeMovie(movie), viewings: viewings.map(viewing => ({ ...viewing })) }));
		return transaction(['movies', 'viewings'], 'readwrite', async ({ movies, viewings: store }) => {
			let added = 0;
			let skipped = 0;
			// Un millisecondo dopo l'altro, nell'ordine del file: è l'ordine in cui il diario mostra i film senza data.
			const base = Date.now();
			for (const { movie, viewings } of prepared) {
				const known = await request(movies.get(movie.id));
				await request(movies.put(withKnown(known, movie)));
				const existing = await request(store.index('movieId').getAll(movie.id));
				for (const input of viewings) {
					const sameScope = viewing => (viewing.scope || null) === (input.scope || null);
					if (existing.some(viewing => sameScope(viewing) && (!input.date || viewing.date === input.date))) {
						skipped += 1;
						continue;
					}
					const viewing = normalizeViewing({ ...input, movieId: movie.id, createdAt: input.createdAt || new Date(base + added).toISOString() });
					await request(store.put(viewing));
					existing.push(viewing);
					added += 1;
				}
			}
			return { added, skipped };
		});
	}

	// Importazione della watchlist in corso (watchlist-import.js): si salva per poterla riprendere.
	async function getImportJob() {
		return transaction('kv', 'readonly', ({ kv }) => getKv(kv, 'import'));
	}
	async function saveImportJob(job) {
		await transaction('kv', 'readwrite', ({ kv }) => putKv(kv, 'import', job));
	}
	async function clearImportJob() {
		await transaction('kv', 'readwrite', ({ kv }) => request(kv.delete('import')));
	}

	// Tutto quello che va nel backup (backup.js), locandine e dati locali (meta, importazione) esclusi.
	async function exportData() {
		return transaction(['movies', 'watchlist', 'viewings', 'series', 'kv'], 'readonly', async ({ movies, watchlist, viewings, series, kv }) => {
			const [movieList, watchlistEntries, viewingList, seriesList, planned, profile, settings, onboarding] = await Promise.all([
				request(movies.getAll()), request(watchlist.getAll()), request(viewings.getAll()), request(series.getAll()),
				getKv(kv, 'planned'), getKv(kv, 'profile'), getKv(kv, 'settings'), getKv(kv, 'onboarding')
			]);
			return { movies: movieList, watchlist: watchlistEntries, viewings: viewingList, series: seriesList, planned, profile, settings, onboarding };
		});
	}

	// Ripristino di un backup già controllato da backup.js (parseBackup), tutto in una transazione.
	// - 'replace': i dati attuali si cancellano e restano quelli del backup (le locandine salvate restano).
	// - 'merge': per ogni voce vince quella modificata più di recente; le voci che ci sono da una parte sola restano.
	// Dopo il ripristino, un backup delle versioni fino alla 1.0 passa alle serie semplici (simplifySeries).
	async function restoreData(data, options) {
		const result = await restoreBackup(data, options);
		await simplifySeries();
		return result;
	}

	async function restoreBackup(data, { mode = 'merge' } = {}) {
		if (!['merge', 'replace'].includes(mode)) throw new Error(t('Modo di ripristino sconosciuto.'));
		const hasValidKey = settings => Boolean(settings?.omdbKey) && settings.omdbKeyStatus === 'valid';
		return transaction(['movies', 'watchlist', 'viewings', 'series', 'kv'], 'readwrite', async ({ movies, watchlist, viewings, series, kv }) => {
			const keyBefore = await getKv(kv, 'settings');
			const onboardingBefore = await getKv(kv, 'onboarding');
			// Profilo, serata e impostazioni del telefono prima del ripristino: con "Sostituisci tutto" restano quelli che il
			// backup non ha (un backup fatto senza profilo non cancella nome, compleanno e risposte del benvenuto).
			const phoneBefore = { planned: await getKv(kv, 'planned'), profile: await getKv(kv, 'profile') };
			// I titoli a cui rimandano (film del cuore, serata): se restano profilo o serata del telefono, restano anche loro.
			const phoneMovies = new Map();
			for (const id of [phoneBefore.profile?.favoriteMovieId, ...(phoneBefore.planned?.movieIds || [])].filter(Boolean)) {
				const movie = await request(movies.get(id));
				if (movie) phoneMovies.set(id, movie);
			}
			if (mode === 'replace') {
				for (const objectStore of [movies, watchlist, viewings, series]) await request(objectStore.clear());
				for (const key of ['planned', 'profile', 'settings', 'onboarding']) await request(kv.delete(key));
			}
			const putNewer = async (objectStore, key, record, stampOf) => {
				const local = mode === 'merge' ? await request(objectStore.get(key)) : null;
				if (!local || stampOf(record) > stampOf(local)) await request(objectStore.put(record));
			};
			for (const movie of data.movies) {
				const local = mode === 'merge' ? await request(movies.get(movie.id)) : null;
				await request(movies.put(local ? mergeMovie(local, movie) : movie));
			}
			for (const entry of data.watchlist) await putNewer(watchlist, entry.movieId, entry, item => String(item.updatedAt || item.addedAt || ''));
			for (const viewing of data.viewings) await putNewer(viewings, viewing.id, viewing, item => String(item.updatedAt || item.createdAt || ''));
			for (const record of data.series) await putNewer(series, record.movieId, record, item => String(item.updatedAt || ''));
			for (const key of ['planned', 'profile', 'settings', 'onboarding']) {
				// Senza impostazioni nel backup si passa da un record vuoto: serve a non perdere la chiave (sotto).
				const kept = mode === 'replace' && !data[key] ? phoneBefore[key] : null;
				const incoming = data[key] || kept || (key === 'settings' ? {} : null);
				if (!incoming) continue;
				const local = mode === 'merge' ? await getKv(kv, key) : null;
				let next = !local || String(incoming.updatedAt || '') > String(local.updatedAt || '') ? incoming : local;
				// Profilo: i dati che mancano nella versione scelta (per esempio il compleanno) vengono dall'altra.
				if (key === 'profile') {
					const other = mode === 'merge' ? (next === local ? incoming : local) : phoneBefore.profile;
					const filled = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== '' && value !== null && value !== undefined));
					if (other) next = { ...other, ...filled };
				}
				// L'onboarding fatto su uno dei due telefoni vale per entrambi.
				if (key === 'onboarding' && (local?.done || incoming.done)) next = { ...next, done: true };
				// Una chiave OMDb valida già su questo telefono non si perde per un backup che non ne ha una (per esempio
				// fatto con le schede light): resta, con le schede complete. Vale anche per "Sostituisci tutto".
				if (key === 'settings') {
					const phone = mode === 'replace' ? keyBefore : local;
					if (hasValidKey(phone) && !hasValidKey(next)) next = { ...next, detailMode: 'full', omdbKey: phone.omdbKey, omdbKeyStatus: 'valid', omdbPausedUntil: null };
				}
				await putKv(kv, key, next);
			}
			// Film del cuore e titoli della serata che il backup non ha nel catalogo: quelli del telefono.
			const finalProfile = await getKv(kv, 'profile');
			const finalPlanned = await getKv(kv, 'planned');
			for (const id of [finalProfile?.favoriteMovieId, ...(finalPlanned?.movieIds || [])].filter(Boolean)) {
				if (phoneMovies.has(id) && !(await request(movies.get(id)))) await request(movies.put(phoneMovies.get(id)));
			}
			// Un telefono che ha già fatto il benvenuto non lo rifà per un backup (anche con "Sostituisci tutto", o con un
			// backup senza lo stato del benvenuto): si resta dove si era, con profilo e impostazioni ripristinati.
			if (onboardingBefore?.done) {
				const current = await getKv(kv, 'onboarding');
				if (!current?.done) await putKv(kv, 'onboarding', { ...(current || {}), done: true, step: 'end', restore: null, finishedAt: onboardingBefore.finishedAt || current?.finishedAt || null });
			}
			return { mode };
		});
	}

	async function getPoster(movieId) {
		return transaction('posters', 'readonly', ({ posters }) => request(posters.get(movieId)).then(record => record?.blob || null));
	}

	async function savePoster(movieId, blob) {
		await transaction('posters', 'readwrite', ({ posters }) => request(posters.put({ movieId, blob, savedAt: nowIso() })));
	}

	async function posterIds() {
		return transaction('posters', 'readonly', ({ posters }) => request(posters.getAllKeys()));
	}

	// Chiede al sistema di non cancellare i dati per fare spazio (PIANO.md, §2). Non garantisce niente contro la
	// disinstallazione: per quella c'è il backup.
	async function requestPersistence() {
		try {
			return Boolean(await navigator.storage?.persist?.());
		} catch {
			return false;
		}
	}

	async function close() {
		if (!dbPromise) return;
		(await dbPromise).close();
		dbPromise = null;
	}

	return {
		open, close, loadAll, updateKv, saveMovie, saveLookup, setImportedTitles, saveDetails, saveSeasons, markEpisodes, resolveSeriesViewing, unmarkEpisodes, updateEpisodeDay, setSeriesVote, setSeriesNote, setSeriesStatus, simplifySeries, addToWatchlist, removeFromWatchlist, setHype, savePlanned, clearPlanned, completePlanned,
		addViewing, updateViewing, deleteViewing, getPoster, savePoster, posterIds, requestPersistence, importViewings, getImportJob, saveImportJob, clearImportJob, exportData, restoreData, STORES
	};
}

export const store = createStore();
