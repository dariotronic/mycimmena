// OMDb (omdb.js) e servizio dei dettagli (details.js) con un fetch finto: nessuna richiesta vera.
import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { createStore } from '../www/assets/js/store.js';
import { fetchOmdbDetails, fetchOmdbSeason, looksLikeOmdbKey, normalizeOmdbDetails, OmdbError, verifyOmdbKey } from '../www/assets/js/omdb.js';
import { COMPLETION_MAX_PER_SESSION, createDetails, detailModeOf, OMDB_DAILY_LIMIT, OMDB_RESERVE } from '../www/assets/js/details.js';
import { completedBy, customStructure, fillOmdbSeasons, seasonsToRefresh, structureFromOmdb } from '../www/assets/js/series.js';

const ALIEN = { Response: 'True', Title: 'Alien', Year: '1979', Runtime: '117 min', Genre: 'Horror, Sci-Fi', Director: 'Ridley Scott', Writer: 'Dan O\'Bannon', Actors: 'Sigourney Weaver, Tom Skerritt', Plot: 'Nello spazio.', Awards: 'Won 1 Oscar', imdbRating: '8.5', BoxOffice: 'N/A', Type: 'movie' };
const SERIES = { Response: 'True', Title: 'Severance', Type: 'series', totalSeasons: '2', Director: 'N/A' };
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

// fetch finto: risponde in base ai parametri; `calls` registra gli URL chiesti.
function fakeOmdb(handler) {
	const calls = [];
	const fetchImpl = async url => {
		const params = new URL(url).searchParams;
		calls.push(Object.fromEntries(params));
		return handler(params);
	};
	return { fetchImpl, calls };
}

test('recognizes a copied OMDb key', () => {
	assert.equal(looksLikeOmdbKey(' a1b2c3d4 '), true);
	assert.equal(looksLikeOmdbKey('a1b2c3d'), false);
	assert.equal(looksLikeOmdbKey('ciao mondo'), false);
});

test('normalizes OMDb details, dropping N/A', () => {
	const details = normalizeOmdbDetails(ALIEN);
	assert.equal(details.director, 'Ridley Scott');
	assert.equal(details.boxOffice, null);
	assert.equal(details.imdbRating, '8.5');
	assert.equal(details.type, 'movie');
	assert.equal(normalizeOmdbDetails(SERIES).totalSeasons, 2);
	assert.equal(normalizeOmdbDetails(SERIES).director, null);
});

test('classifies OMDb errors: invalid key, daily limit, network, not found', async () => {
	const fail = (body, status) => ({ fetchImpl: async () => json(body, status) });
	await assert.rejects(verifyOmdbKey('a1b2c3d4', fail({ Response: 'False', Error: 'Invalid API key!' }, 401)), error => error instanceof OmdbError && error.kind === 'invalid' && /link nella mail/.test(error.message));
	await assert.rejects(verifyOmdbKey('a1b2c3d4', fail({ Response: 'False', Error: 'Request limit reached!' }, 401)), { kind: 'limit' });
	await assert.rejects(fetchOmdbDetails('tt1', { key: 'k', ...fail({ Response: 'False', Error: 'Incorrect IMDb ID.' }, 200) }), { kind: 'not-found' });
	await assert.rejects(verifyOmdbKey('a1b2c3d4', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), { kind: 'network' });
	await assert.rejects(verifyOmdbKey('', {}), { kind: 'invalid' });
	const { fetchImpl, calls } = fakeOmdb(() => json(ALIEN));
	assert.equal(await verifyOmdbKey(' a1b2c3d4 ', { fetchImpl }), true);
	assert.deepEqual(calls, [{ i: 'tt0078748', apikey: 'a1b2c3d4' }]);
});

test('reads the episode titles of a season, filling gaps', async () => {
	const { fetchImpl, calls } = fakeOmdb(() => json({ Response: 'True', totalSeasons: '2', Episodes: [{ Title: 'Pilota', Episode: '1' }, { Title: 'Tre', Episode: '3' }] }));
	assert.deepEqual(await fetchOmdbSeason('tt1', 1, { key: 'k', fetchImpl }), { titles: ['Pilota', '', 'Tre'], announced: false, totalSeasons: 2 });
	assert.equal(calls[0].Season, '1');
});

test('picks light, full or waiting from the settings', () => {
	assert.equal(detailModeOf(null), 'light');
	assert.equal(detailModeOf({ detailMode: 'light', omdbKey: 'k', omdbKeyStatus: 'valid' }), 'light');
	assert.equal(detailModeOf({ detailMode: 'full', omdbKey: 'k', omdbKeyStatus: 'valid' }), 'full');
	assert.equal(detailModeOf({ detailMode: 'full', omdbKeyStatus: 'missing' }), 'waiting');
	assert.equal(detailModeOf({ detailMode: 'full', omdbKey: 'k', omdbKeyStatus: 'invalid' }), 'waiting');
});

async function setup(handler, settings = { detailMode: 'full', omdbKey: 'a1b2c3d4', omdbKeyStatus: 'valid' }) {
	const store = createStore({ indexedDB: new IDBFactory(), name: 'omdb' });
	await store.updateKv('settings', settings);
	let state = await store.loadAll();
	const { fetchImpl, calls } = fakeOmdb(handler);
	const notices = [];
	const progress = [];
	const details = createDetails({
		store, fetchImpl, getState: () => state,
		onChange: async () => { state = await store.loadAll(); },
		onProgress: value => progress.push(value),
		notify: message => notices.push(message),
		wait: async () => {}
	});
	return { store, details, calls, notices, progress, reload: async () => { state = await store.loadAll(); return state; }, get state() { return state; } };
}

test('fetches details once when a card opens, only in full mode', async () => {
	const ctx = await setup(params => json(params.get('i') === 'tt0078748' ? ALIEN : SERIES));
	await ctx.store.addToWatchlist([{ id: 'tt0078748', title: 'Alien' }]);
	await ctx.reload();
	const [first, second] = await Promise.all([ctx.details.ensure('tt0078748'), ctx.details.ensure('tt0078748')]);
	assert.deepEqual([first, second], [true, true]);
	assert.equal(ctx.calls.length, 1, 'due aperture insieme fanno una richiesta sola');
	assert.equal(ctx.state.movies.get('tt0078748').details.director, 'Ridley Scott');
	assert.equal(await ctx.details.ensure('tt0078748'), false, 'i dettagli già salvati non si richiedono');
	const light = await setup(() => json(ALIEN), { detailMode: 'light' });
	await light.store.addToWatchlist([{ id: 'tt0078748', title: 'Alien' }]);
	await light.reload();
	assert.equal(await light.details.ensure('tt0078748'), false);
	assert.equal(light.calls.length, 0);
});

test('goes back to waiting when the key is refused and pauses until tomorrow at the daily limit', async () => {
	const refused = await setup(() => json({ Response: 'False', Error: 'Invalid API key!' }, 401));
	await refused.store.addToWatchlist([{ id: 'tt0078748', title: 'Alien' }]);
	await refused.reload();
	await refused.details.ensure('tt0078748');
	assert.equal(refused.state.settings.omdbKeyStatus, 'invalid');
	assert.equal(refused.details.mode(), 'waiting');
	assert.equal(refused.notices.length, 1);
	const limited = await setup(() => json({ Response: 'False', Error: 'Request limit reached!' }, 401));
	await limited.store.addToWatchlist([{ id: 'tt0078748', title: 'Alien' }, { id: 'tt1', title: 'Altro' }]);
	await limited.reload();
	await limited.details.ensure('tt0078748');
	assert.ok(limited.state.settings.omdbPausedUntil > new Date().toISOString());
	assert.equal(await limited.details.ensure('tt1'), false, 'in pausa non si chiede altro');
	assert.equal(limited.calls.length, 1);
});

test('completes saved titles in the background with a progress indicator', async () => {
	const ctx = await setup(params => (params.get('i') === 'tt3' ? json({ Response: 'False', Error: 'Incorrect IMDb ID.' }) : json(ALIEN)));
	await ctx.store.addToWatchlist([{ id: 'tt1', title: 'Uno' }, { id: 'tt2', title: 'Due' }, { id: 'tt3', title: 'Tre' }]);
	await ctx.reload();
	ctx.details.complete();
	while (ctx.details.isRunning()) await new Promise(resolve => setTimeout(resolve, 5));
	assert.deepEqual(ctx.progress.filter(Boolean).at(-1), { done: 2, total: 3 });
	assert.equal(ctx.progress.at(-1), null);
	assert.equal(ctx.state.movies.get('tt2').details.director, 'Ridley Scott');
	assert.deepEqual(ctx.state.movies.get('tt3').details, { notFound: true });
	assert.equal(COMPLETION_MAX_PER_SESSION, 100);
});

test('counts the OMDb requests of the day and leaves the last 200 to the cards opened by hand', async () => {
	assert.deepEqual([OMDB_DAILY_LIMIT, OMDB_RESERVE], [1000, 200]);
	const now = new Date();
	const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
	const ctx = await setup(() => json(ALIEN));
	await ctx.store.addToWatchlist([{ id: 'tt1', title: 'Uno' }, { id: 'tt2', title: 'Due' }, { id: 'tt3', title: 'Tre' }]);
	await ctx.store.updateKv('meta', { omdbUsage: { day, count: 798 } });
	await ctx.reload();
	ctx.details.complete();
	while (ctx.details.isRunning()) await new Promise(resolve => setTimeout(resolve, 5));
	assert.equal(ctx.calls.length, 2, 'in sottofondo si arriva a 800 e ci si ferma');
	assert.equal((await ctx.reload()).meta.omdbUsage.count, 800, 'il conto resta salvato');
	assert.equal(await ctx.details.ensure('tt3'), true, 'una scheda aperta a mano usa la riserva');
	assert.equal(ctx.details.usedToday(), 801);
	// Il giorno dopo si riparte da zero.
	const yesterday = await setup(() => json(ALIEN));
	await yesterday.store.addToWatchlist([{ id: 'tt1', title: 'Uno' }]);
	await yesterday.store.updateKv('meta', { omdbUsage: { day: '2000-01-01', count: 999 } });
	await yesterday.reload();
	yesterday.details.complete();
	while (yesterday.details.isRunning()) await new Promise(resolve => setTimeout(resolve, 5));
	assert.equal(yesterday.calls.length, 1);
	assert.equal(yesterday.details.usedToday(), 1);
});

test('builds the season structure from OMDb and downloads seasons when needed', async () => {
	const ctx = await setup(params => {
		if (params.get('Season')) return json({ Response: 'True', totalSeasons: '2', Episodes: [{ Title: `S${params.get('Season')}E1`, Episode: '1' }, { Title: 'E2', Episode: '2' }] });
		return json(SERIES);
	});
	await ctx.store.addToWatchlist([{ id: 'tt11280740', title: 'Severance', type: 'series' }]);
	await ctx.reload();
	assert.equal(await ctx.details.ensureSeasons('tt11280740', [1]), true);
	let seasons = ctx.state.movies.get('tt11280740').seasons;
	assert.deepEqual(seasons.list.map(season => [season.n, season.episodes]), [[1, 2], [2, 0]]);
	await ctx.details.ensureSeasons('tt11280740', [2]);
	seasons = ctx.state.movies.get('tt11280740').seasons;
	assert.deepEqual(seasons.list.map(season => [season.n, season.episodes, season.titles[0]]), [[1, 2, 'S1E1'], [2, 2, 'S2E1']]);
	const requests = ctx.calls.length;
	assert.equal(await ctx.details.ensureSeasons('tt11280740', [1, 2]), false);
	assert.equal(ctx.calls.length, requests, 'niente richieste per stagioni già scaricate');
});

test('a series is not complete while OMDb seasons are still unknown, and all of them are downloaded', async () => {
	const three = { ...SERIES, totalSeasons: '3' };
	let offline = false;
	const ctx = await setup(params => {
		if (offline) throw new TypeError('Failed to fetch');
		if (params.get('Season') === '3') return json({ Response: 'False', Error: 'Series or season not found!' });
		if (params.get('Season')) return json({ Response: 'True', totalSeasons: '3', Episodes: [{ Title: 'Uno', Episode: '1' }, { Title: 'Due', Episode: '2' }] });
		return json(three);
	});
	const id = 'tt11280740';
	await ctx.store.addToWatchlist([{ id, title: 'Severance', type: 'series' }]);
	await ctx.reload();
	await ctx.details.ensureSeasons(id, [1]);
	const seasons = () => ctx.state.movies.get(id).seasons;
	const first = [{ s: 1, e: 1 }, { s: 1, e: 2 }];
	assert.deepEqual(completedBy(seasons(), new Set(), first), { seasons: [1], series: false }, 'la stagione è finita, la serie no');
	// Com'era nella 1.1: segnata "Completata" con le altre stagioni mai scaricate. Quando arrivano torna in corso.
	await ctx.store.markEpisodes(id, first, { date: '2026-12-20' });
	await ctx.store.setSeriesStatus(id, 'finished');
	await ctx.reload();
	offline = true;
	assert.equal(await ctx.details.ensureSeasons(id, 'all'), false);
	assert.equal(ctx.state.series.get(id).status, 'finished', 'senza rete non cambia niente');
	offline = false;
	const before = ctx.calls.length;
	await Promise.all([ctx.details.ensureSeasons(id, 'all'), ctx.details.ensureSeasons(id, 'all')]);
	assert.equal(ctx.calls.length - before, 2, 'due richieste insieme non scaricano due volte le stesse stagioni');
	assert.deepEqual(seasons().list.map(season => [season.n, season.episodes, Boolean(season.titles)]), [[1, 2, true], [2, 2, true], [3, 0, true]]);
	assert.equal(ctx.state.series.get(id).status, 'watching');
	// La terza è annunciata ma vuota: finiti gli episodi che ci sono, la serie è completa.
	assert.equal(completedBy(seasons(), new Set(['1-1', '1-2']), [{ s: 2, e: 1 }, { s: 2, e: 2 }]).series, true);
});

test('seasons downloaded in the background never overwrite a structure edited by hand meanwhile', () => {
	const omdb = structureFromOmdb(3, { 1: ['A'] });
	const edited = customStructure(omdb, [1, 8]);
	assert.deepEqual(fillOmdbSeasons(edited, { 2: ['X', 'Y'], 3: ['Z'] }).list.map(season => [season.n, season.episodes, season.source]), [[1, 1, 'omdb'], [2, 8, 'custom']]);
	assert.deepEqual(fillOmdbSeasons(omdb, { 2: ['X', 'Y'] }).list.map(season => season.episodes), [1, 2, 0]);
});

test('ignores the placeholder episodes IMDb keeps at the end of a season, and rechecks the last season every week', async () => {
	const id = 'tt11280740';
	const episode = (n, title, released = '2022-02-18', rating = '8.0') => ({ Title: title, Episode: String(n), Released: released, imdbRating: rating });
	const ghost = (s, e) => episode(e, `Episode #${s}.${e}`, 'N/A', 'N/A');
	let seasonsOnline = { 1: [episode(1, 'Uno'), episode(2, 'Due'), ghost(1, 3)], 2: [ghost(2, 1)] };
	let offline = false;
	const ctx = await setup(params => {
		const season = params.get('Season');
		if (season && offline) throw new TypeError('Failed to fetch');
		return season ? json({ Response: 'True', Episodes: seasonsOnline[season] }) : json({ ...SERIES, totalSeasons: '2' });
	});
	await ctx.store.addToWatchlist([{ id, title: 'Severance', type: 'series' }]);
	await ctx.reload();
	await ctx.details.ensureSeasons(id, 'all');
	const counts = () => ctx.state.movies.get(id).seasons.list.map(season => season.episodes);
	assert.deepEqual(counts(), [2, 0], 'la stagione di soli segnaposto è annunciata, non da vedere');
	await ctx.store.markEpisodes(id, [{ s: 1, e: 1 }, { s: 1, e: 2 }], { date: '2026-12-20' });
	await ctx.store.setSeriesStatus(id, 'finished');
	const old = '2026-01-01T00:00:00.000Z';
	const age = async () => {
		await ctx.reload();
		await ctx.store.saveSeasons(id, { ...ctx.state.movies.get(id).seasons, checkedAt: old });
		await ctx.reload();
	};
	await age();
	offline = true;
	await ctx.details.ensureSeasons(id, [1]);
	assert.equal(ctx.state.movies.get(id).seasons.checkedAt, old, 'ricontrollo interrotto: si riprova alla prossima apertura');
	assert.deepEqual(counts(), [2, 0]);
	// Esce la seconda stagione: la serie, completata, torna in corso.
	offline = false;
	seasonsOnline = { ...seasonsOnline, 2: [episode(1, 'Tre')] };
	await ctx.details.ensureSeasons(id, [1]);
	await ctx.details.ensureSeasons(id, 'all');
	assert.deepEqual(counts(), [2, 1]);
	assert.equal(ctx.state.series.get(id).status, 'watching');
	// Un episodio nuovo nell'ultima stagione, che era già scaricata.
	seasonsOnline = { ...seasonsOnline, 2: [episode(1, 'Tre'), episode(2, 'Quattro', '2027-01-08', 'N/A')] };
	await age();
	await ctx.details.ensureSeasons(id, [1]);
	assert.deepEqual(counts(), [2, 2]);
});

test('keeps numbered episodes of little known series and never drops watched ones on a recheck', async () => {
	const raw = { Response: 'True', Episodes: [1, 2].map(n => ({ Title: `Episode #1.${n}`, Episode: String(n), Released: 'N/A', imdbRating: 'N/A' })) };
	assert.deepEqual(await fetchOmdbSeason('tt1', 1, { key: 'x', fetchImpl: async () => json(raw) }), { titles: ['Episode #1.1', 'Episode #1.2'], announced: true, totalSeasons: null });
	const saved = structureFromOmdb(2, { 1: ['A', 'Episode #1.2'], 2: ['B'] });
	assert.deepEqual(seasonsToRefresh(saved), [1, 2], 'quella col segnaposto salvato e l’ultima');
	const count = watched => fillOmdbSeasons(saved, { 1: ['A'] }, { refresh: [1, 2], watched: new Set(watched) }).list[0].episodes;
	assert.equal(count(['1-1']), 1);
	assert.equal(count(['1-1', '1-2']), 2);
	// Struttura salvata prima della 2.0, con una stagione solo annunciata contata come vera.
	const older = structureFromOmdb(3, { 1: ['A'], 2: ['B'], 3: ['Episode #3.1'] });
	assert.deepEqual(seasonsToRefresh(older), [2, 3]);
	const refill = (fetched, watched = []) => fillOmdbSeasons(older, fetched, { refresh: [2, 3], watched: new Set(watched) }).list.map(season => season.episodes);
	assert.deepEqual(refill({ 2: ['B', 'C'], 3: [] }), [1, 2, 0]);
	assert.deepEqual(refill({ 2: [], 3: [] }, ['3-1']), [1, 1, 1], 'episodi veri o già visti non spariscono');
});

test('uses a new key only after OMDb accepts it, then completes saved titles', async () => {
	const ctx = await setup(() => json(ALIEN), { detailMode: 'full', omdbKeyStatus: 'missing' });
	await ctx.store.addToWatchlist([{ id: 'tt1', title: 'Uno' }]);
	await ctx.reload();
	assert.equal(ctx.details.mode(), 'waiting');
	await ctx.details.useKey(' a1b2c3d4 ');
	assert.equal(ctx.state.settings.omdbKey, 'a1b2c3d4');
	assert.equal(ctx.details.mode(), 'full');
	// Il completamento parte in sottofondo: si aspetta che arrivino i dettagli (non solo che non sia "in corso",
	// che subito dopo useKey può essere ancora falso perché non è partito), al massimo 2 secondi.
	for (let i = 0; i < 400 && (ctx.details.isRunning() || !ctx.state.movies.get('tt1').details); i++) await new Promise(resolve => setTimeout(resolve, 5));
	assert.equal(ctx.state.movies.get('tt1').details.director, 'Ridley Scott');
	const bad = await setup(() => json({ Response: 'False', Error: 'Invalid API key!' }, 401), { detailMode: 'full', omdbKeyStatus: 'missing' });
	await assert.rejects(bad.details.useKey('ffffffff'), { kind: 'invalid' });
	assert.equal(bad.state.settings.omdbKey, undefined);
});
