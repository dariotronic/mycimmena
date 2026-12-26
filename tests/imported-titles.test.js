// Titoli dai file di IMDb: entrano come nel file (titolo, genere, regista, durata, voto IMDb), locandina e attori arrivano
// in sottofondo (title-lookups.js), e nelle Impostazioni si possono uniformare al nome internazionale.
// Dati inventati: i file veri di chi usa l'app non entrano nel repository.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { createStore, withKnown } from '../www/assets/js/store.js';
import { createJob, entriesFromCsv, fileMovie, imdbFacts, moviesToImport } from '../www/assets/js/watchlist-import.js';
import { historyFromCsvs, viewingsToImport } from '../www/assets/js/history-import.js';
import { createTitleLookups, LOOKUP_REFRESH_EVERY, LOOKUP_RETRY_MS } from '../www/assets/js/title-lookups.js';
import { buildAppData, importedTitlesOf, viewMovie } from '../www/assets/js/app-data.js';
import { computeStats } from '../www/assets/js/stats.js';
import { contentType, escapeHtml, meetingMovies, movieName } from '../www/assets/js/domain.js';
import { createViews } from '../www/assets/js/views.js';

const LIST_HEAD = 'Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated';
const RATINGS_HEAD = 'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors';
const WATCHLIST = [LIST_HEAD,
	'1,tt0000101,2024-01-02,2024-01-02,,Il primo film,The First Film,u,Film,"7,6",132,2001,"Drammatico, Sentimentale",1000,2001-01-01,Regista Uno,,',
	'2,tt0000102,2024-01-03,2024-01-03,,Una serie,Una serie,u,Serie TV,8.1,45,2010,Giallo,1000,2010-01-01,,,'
].join('\n');
const RATINGS = [RATINGS_HEAD, 'tt0000103,9,2020-05-01,Il terzo,Der Dritte,u,Film,7.9,105,1999,"Fantascienza, Horror",1000,1999-01-01,"Regista Due, Regista Tre"'].join('\n');

const freshStore = () => createStore({ indexedDB: new IDBFactory(), name: `titles-${Math.random()}` });
const found = (id, title, extra = {}) => ({ id, title, year: '2001', type: 'movie', poster: `https://m.media-amazon.com/images/${id}.jpg`, stars: 'Attrice Uno, Attore Due', ...extra });

test('reads genre, director, runtime, IMDb rating and original title from the IMDb files', () => {
	const { entries } = entriesFromCsv(WATCHLIST);
	assert.deepEqual(entries[0].facts, { genre: 'Drammatico, Sentimentale', director: 'Regista Uno', runtime: '132 min', imdbRating: '7.6', originalTitle: 'The First Film' });
	assert.deepEqual(entries[1].facts, { genre: 'Giallo', director: '', runtime: '45 min', imdbRating: '8.1', originalTitle: '' }, 'l’originale uguale al titolo non serve');
	assert.deepEqual(imdbFacts({ 'Runtime (mins)': '', 'IMDb Rating': '' }), { genre: '', director: '', runtime: '', imdbRating: '', originalTitle: '' });
	assert.equal(imdbFacts({ Directors: 'Regista Uno,Regista Due' }).director, 'Regista Uno, Regista Due', 'IMDb a volte non mette lo spazio');
	const { entries: rated } = historyFromCsvs([{ text: RATINGS }]);
	assert.equal(rated[0].facts.director, 'Regista Due, Regista Tre');
	// Entrano già abbinati, con il titolo del file e "da cercare".
	const job = createJob(entriesFromCsv(WATCHLIST));
	assert.deepEqual(moviesToImport(job).map(movie => [movie.title, movie.fileTitle, movie.lookup, movie.poster]), [['Il primo film', 'Il primo film', true, ''], ['Una serie', 'Una serie', true, '']]);
	const diary = createJob(historyFromCsvs([{ text: RATINGS }]));
	assert.equal(viewingsToImport(diary)[0].movie.fileTitle, 'Il terzo');
	assert.deepEqual(fileMovie({ imdbId: 'tt1', title: 'X', year: '2000', type: 'movie' }).facts, null);
});

test('keeps the file title over a search, remembers the one it replaces, and never loses poster, cast or details', () => {
	const searched = { id: 'tt0000101', title: 'The First Film', year: '2001', type: 'movie', posterUrl: 'https://p/1.jpg', stars: 'A, B', details: { plot: 'Trama' }, detailsFetchedAt: '2026-01-01', seasons: null };
	const imported = { id: 'tt0000101', title: 'Il primo film', year: '2001', type: 'movie', posterUrl: '', stars: '', details: null, detailsFetchedAt: null, seasons: null, fileTitle: 'Il primo film', facts: { genre: 'Drammatico' }, lookup: true };
	// Già nel catalogo da una ricerca: il titolo del file entra, quello di prima diventa il nome internazionale, e non
	// c'è più niente da cercare.
	const merged = withKnown(searched, imported);
	assert.equal(merged.title, 'Il primo film');
	assert.equal(merged.imdbTitle, 'The First Film');
	assert.deepEqual([merged.posterUrl, merged.stars, merged.details.plot, merged.facts.genre], ['https://p/1.jpg', 'A, B', 'Trama', 'Drammatico']);
	assert.equal('lookup' in merged, false);
	// Poi lo si ritrova cercando (o lo si sceglie come film del cuore): resta il titolo del file.
	const again = withKnown(merged, { id: 'tt0000101', title: 'The First Film', year: '2001', type: 'movie', posterUrl: '', stars: '', details: null, detailsFetchedAt: null, seasons: null });
	assert.deepEqual([again.title, again.fileTitle, again.imdbTitle, again.posterUrl, again.details.plot], ['Il primo film', 'Il primo film', 'The First Film', 'https://p/1.jpg', 'Trama']);
	// Nuovo, dal file: da cercare.
	assert.equal(withKnown({ ...imported, lookup: undefined }, imported).lookup, true);
});

test('saves what the search brings, and switches the imported titles back and forth', async () => {
	const store = freshStore();
	await store.addToWatchlist(moviesToImport(createJob(entriesFromCsv(WATCHLIST))));
	let { movies } = await store.loadAll();
	assert.deepEqual([...movies.values()].map(movie => [movie.title, movie.fileTitle, movie.lookup, movie.facts?.runtime]), [['Il primo film', 'Il primo film', true, '132 min'], ['Una serie', 'Una serie', true, '45 min']]);
	const saved = await store.saveLookup('tt0000101', { posterUrl: 'https://p/1.jpg', stars: 'A, B', imdbTitle: 'The First Film', type: 'movie' });
	assert.deepEqual([saved.title, saved.imdbTitle, saved.posterUrl, saved.stars, 'lookup' in saved], ['Il primo film', 'The First Film', 'https://p/1.jpg', 'A, B', false]);
	assert.equal(await store.saveLookup('tt0000404', {}), null, 'un titolo che non c’è più');
	// Uniformati: il nome internazionale dove si conosce; anche per quelli che arrivano dopo (useImdbTitle).
	assert.equal(await store.setImportedTitles('imdb'), 1);
	assert.equal((await store.saveLookup('tt0000102', { imdbTitle: 'A Series', useImdbTitle: true })).title, 'A Series');
	({ movies } = await store.loadAll());
	assert.deepEqual([...movies.values()].map(movie => movie.title), ['The First Film', 'A Series']);
	// Spento: tornano come nel file. I titoli aggiunti cercando non si toccano.
	await store.saveMovie({ id: 'tt0000999', title: 'Searched', year: '2020', type: 'movie' });
	assert.equal(await store.setImportedTitles('file'), 2);
	({ movies } = await store.loadAll());
	assert.deepEqual([...movies.values()].map(movie => movie.title), ['Il primo film', 'Una serie', 'Searched']);
	// Nel backup c'è tutto.
	const exported = await store.exportData();
	const first = exported.movies.find(movie => movie.id === 'tt0000101');
	assert.deepEqual([first.fileTitle, first.imdbTitle, first.facts.genre], ['Il primo film', 'The First Film', 'Drammatico, Sentimentale']);
	const copy = freshStore();
	await copy.restoreData(exported, { mode: 'replace' });
	assert.equal((await copy.loadAll()).movies.get('tt0000102').facts.imdbRating, '8.1');
});

test('looks up posters and cast in the background, a few at a time, and stops without network or on errors', async () => {
	const store = freshStore();
	const ids = Array.from({ length: LOOKUP_REFRESH_EVERY + 3 }, (_, index) => `tt00002${String(index).padStart(2, '0')}`);
	await store.addToWatchlist(ids.map(id => fileMovie({ imdbId: id, title: `Titolo ${id}`, year: '2001', type: 'movie' })));
	let state = await store.loadAll();
	const searched = [];
	const saved = [];
	const progress = [];
	let batches = 0;
	const lookups = createTitleLookups({
		store,
		getState: () => state,
		search: async id => { searched.push(id); return [found('tt9999999', 'Un altro'), found(id, `Title ${id}`)]; },
		onSaved: movie => saved.push(movie.id),
		onBatch: async () => { batches += 1; state = await store.loadAll(); },
		onProgress: value => progress.push(value),
		wait: async () => {}
	});
	await lookups.start();
	assert.deepEqual(searched.sort(), [...ids].sort(), 'per id, ognuno una volta');
	assert.deepEqual(saved.sort(), [...ids].sort());
	assert.equal(batches, 2, 'ogni dieci, e alla fine');
	assert.deepEqual(progress.at(0), { done: 0, total: ids.length });
	assert.equal(progress.at(-1), null);
	state = await store.loadAll();
	const movie = state.movies.get(ids[0]);
	assert.deepEqual([movie.title, movie.imdbTitle, movie.posterUrl, movie.stars, movie.lookup], [`Titolo ${ids[0]}`, `Title ${ids[0]}`, `https://m.media-amazon.com/images/${ids[0]}.jpg`, 'Attrice Uno, Attore Due', undefined]);
	assert.equal(lookups.isRunning(), false);
	// Niente da cercare: non parte nemmeno.
	searched.length = 0;
	await lookups.start();
	assert.deepEqual(searched, []);

	// Con i titoli uniformati, il nome internazionale entra subito.
	const uniform = freshStore();
	await uniform.addToWatchlist([fileMovie({ imdbId: 'tt0000301', title: 'Il film', year: '2001', type: 'movie' })]);
	await uniform.updateKv('settings', { importedTitles: 'imdb' });
	let uniformState = await uniform.loadAll();
	await createTitleLookups({ store: uniform, getState: () => uniformState, search: async id => [found(id, 'The Film')], wait: async () => {} }).start();
	uniformState = await uniform.loadAll();
	assert.equal(uniformState.movies.get('tt0000301').title, 'The Film');

	// Senza rete, o se IMDb non risponde: ci si ferma e i titoli restano da cercare.
	const broken = freshStore();
	await broken.addToWatchlist(['tt0000401', 'tt0000402', 'tt0000403'].map(id => fileMovie({ imdbId: id, title: id, year: '2001', type: 'movie' })));
	let brokenState = await broken.loadAll();
	let calls = 0;
	const retries = [];
	const cancelled = [];
	const later = (fn, ms) => { const timer = Symbol('tentativo'); retries.push({ fn, ms, timer }); return timer; };
	const offline = createTitleLookups({ store: broken, getState: () => brokenState, search: async () => { calls += 1; throw new Error('Offline'); }, online: () => false, wait: async () => {}, later });
	await offline.start();
	assert.equal(calls, 0);
	assert.deepEqual(retries, [], 'senza rete non si programma niente: si riparte quando torna');
	const warn = console.warn;
	console.warn = () => {};
	try {
		let failing = true;
		const failingLookups = createTitleLookups({
			store: broken, getState: () => brokenState, wait: async () => {}, later, cancel: timer => cancelled.push(timer),
			search: async id => { calls += 1; if (failing) throw new Error('Rete assente'); return [found(id, `Title ${id}`)]; }
		});
		await failingLookups.start();
		assert.equal(calls, 2, 'una per ciascuno dei due che lavorano, poi stop');
		brokenState = await broken.loadAll();
		assert.ok([...brokenState.movies.values()].every(item => item.lookup), 'restano da cercare');
		// IMDb non risponde (o la rete è caduta a metà): si riprova da soli, aspettando sempre di più.
		assert.deepEqual(retries.map(item => item.ms), [LOOKUP_RETRY_MS[0]]);
		await retries.shift().fn();
		assert.deepEqual(retries.map(item => item.ms), [LOOKUP_RETRY_MS[1]], 'il secondo errore di fila aspetta di più');
		// Ripartendo prima (tornando all'app) il tentativo in programma si annulla.
		failing = false;
		await failingLookups.start();
		assert.deepEqual(cancelled, [retries[0].timer]);
		brokenState = await broken.loadAll();
		assert.ok([...brokenState.movies.values()].every(item => !item.lookup), 'poi arrivano');
		assert.equal(retries.length, 1, 'e non si riprova più');
	} finally {
		console.warn = warn;
	}
	for (const movie of brokenState.movies.values()) await broken.saveMovie({ ...movie, lookup: true, posterUrl: '', stars: '', imdbTitle: '' });
	brokenState = await broken.loadAll();
	// IMDb non conosce più l'id: non si cerca all'infinito.
	await createTitleLookups({ store: broken, getState: () => brokenState, search: async () => [], wait: async () => {} }).start();
	brokenState = await broken.loadAll();
	assert.ok([...brokenState.movies.values()].every(item => !item.lookup && item.title === item.fileTitle));
});

test('shows the file facts on the card, finds the titles by any name, and counts the genres', () => {
	const movie = { id: 'tt0000101', title: 'Il primo film', year: '2001', type: 'movie', posterUrl: '', stars: '', details: null, fileTitle: 'Il primo film', imdbTitle: 'The First Film', facts: { genre: 'Drammatico, Sentimentale', director: 'Regista Uno', runtime: '132 min', imdbRating: '7.6', originalTitle: 'Le Premier Film' } };
	const view = viewMovie(movie);
	assert.deepEqual([view.director, view.runtime, view.genre, view.imdb_rating, view.original_title, view.has_details], ['Regista Uno', '132 min', 'Drammatico, Sentimentale', '7.6', 'Le Premier Film', false]);
	assert.equal(view.other_titles, 'The First Film · Le Premier Film');
	// Anche quelli già salvati senza lo spazio dopo la virgola.
	assert.equal(viewMovie({ ...movie, facts: { director: 'Regista Uno,Regista Due' } }).director, 'Regista Uno, Regista Due');
	// OMDb, quando c'è, ha la precedenza.
	assert.equal(viewMovie({ ...movie, details: { director: 'Da OMDb' } }).director, 'Da OMDb');
	// Le statistiche contano i generi del file (nei nomi italiani di IMDb).
	const state = { movies: new Map([[movie.id, movie]]), watchlist: [], viewings: [{ id: 'v', movieId: movie.id, date: '2024-01-01', rating: 8, createdAt: '2024-01-01' }], series: new Map(), settings: {} };
	const stats = computeStats(buildAppData(state), { today: '2026-12-01' });
	assert.deepEqual(stats.genres.map(item => item.name).sort(), ['Drammatico', 'Sentimentale']);
	// Le liste cercano anche negli altri nomi.
	for (const path of ['../www/assets/js/diary-view.js', '../www/assets/js/views.js']) {
		assert.match(readFileSync(new URL(path, import.meta.url), 'utf8'), /other_titles/, path);
	}
});

test('offers "Uniforma i titoli" in Settings only with titles from the IMDb files', context => {
	// Come nell'APK, che ha anche le notifiche (senza Capacitor è la versione web).
	globalThis.Capacitor = { isNativePlatform: () => true };
	context.after(() => delete globalThis.Capacitor);
	const views = data => createViews({
		getData: () => data,
		getMovieSearchMode: () => 'watchlist', getMovieSort: () => 'title-asc', getOmdbQuery: () => '', getSelectedMovieId: () => null,
		getWatchlistQuery: () => '', getWatchlistType: () => '',
		contentType, escapeHtml, meetingMovies, movieName, poster: () => '',
		emptyState: message => message, formatDate: value => value, infoButton: () => '', movieDetails: () => '', selectableMovies: () => [],
		titleWithInfo: (_movie, title) => title, today: () => '2026-12-01'
	}).renderSettings();
	const base = { watchlist: [], viewings: [], series: new Map(), profile: {}, settings: {}, onboarding: { done: true } };
	const searched = { id: 'tt0000999', title: 'Searched', year: '2020', type: 'movie' };
	assert.doesNotMatch(views(buildAppData({ ...base, movies: new Map([[searched.id, searched]]) })), /data-settings-group="titles"/);
	const movies = new Map([
		['tt0000101', { id: 'tt0000101', title: 'Il primo film', fileTitle: 'Il primo film', imdbTitle: 'The First Film' }],
		['tt0000102', { id: 'tt0000102', title: 'Una serie', fileTitle: 'Una serie', lookup: true }],
		[searched.id, searched]
	]);
	assert.deepEqual(importedTitlesOf(movies), { count: 2, differ: 1, pending: 1, example: { file: 'Il primo film', imdb: 'The First Film' } });
	const html = views(buildAppData({ ...base, movies }));
	assert.match(html, /data-settings-group="titles">\s*<summary><span>Titoli importati<\/span><span class="filter-fold-value">Come nel file<\/span>/);
	assert.match(html, /I 2 titoli arrivati dai file di IMDb hanno il nome del file[\s\S]*«Il primo film» diventa «The First Film»[\s\S]*tutti e due i nomi/);
	assert.match(html, /aria-checked="false"[^>]*data-imported-titles/);
	assert.match(html, /Un titolo non ha ancora il nome internazionale: arriva con locandina e attori, in sottofondo\./);
	const uniform = views(buildAppData({ ...base, movies, settings: { importedTitles: 'imdb' } }));
	assert.match(uniform, /filter-fold-value">Internazionali<\/span>/);
	assert.match(uniform, /aria-checked="true"[^>]*data-imported-titles/);
	// Il gruppo sta dopo l'importazione; l'interruttore salva e riscrive i titoli.
	assert.match(html, /data-settings-group="import"[\s\S]*data-settings-group="titles"[\s\S]*data-settings-group="notifications"/);
	assert.match(readFileSync(new URL('../www/script.js', import.meta.url), 'utf8'), /store\.updateKv\('settings', \{ importedTitles: mode \}\);\s+const count = await store\.setImportedTitles\(mode\);/);
});
