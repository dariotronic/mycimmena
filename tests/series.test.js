// Serie TV: logica pura (series.js), migrazione dello schema e operazioni sugli episodi in store.js.
import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { createStore } from '../www/assets/js/store.js';
import { seriesProgress } from '../www/assets/js/app-data.js';
import {
	allEpisodes, completedBy, customStructure, episodeDays, episodesSummary, episodesUpTo, formatEpisodes, lostEpisodes, missingOmdbSeasons, nextEpisode,
	nextEpisodes, normalizeEpisodes, progress, seasonProgress, structureFromOmdb, watchedEpisodes, withOmdbSeason
} from '../www/assets/js/series.js';

const NOW = '2026-11-22T10:00:00.000Z';
const twoSeasons = customStructure(null, [3, 2], NOW);

test('formats single episodes, runs and gaps', () => {
	assert.equal(formatEpisodes([{ s: 2, e: 4 }]), 'S2·E4');
	assert.equal(formatEpisodes([{ s: 2, e: 6 }, { s: 2, e: 4 }, { s: 2, e: 5 }]), 'S2·E4–E6');
	assert.equal(formatEpisodes([{ s: 1, e: 1 }, { s: 1, e: 3 }]), 'S1·E1, S1·E3');
	// Con la struttura, l'ultimo episodio di una stagione e il primo della successiva sono consecutivi.
	assert.equal(formatEpisodes([{ s: 1, e: 3 }, { s: 2, e: 1 }], twoSeasons), 'S1·E3–S2·E1');
	assert.equal(formatEpisodes([]), '');
	assert.deepEqual(normalizeEpisodes([{ s: 1, e: 2 }, { s: '1', e: '2' }, { s: 0, e: 1 }, { s: 1.5, e: 1 }, null]), [{ s: 1, e: 2 }]);
});

test('finds the next episode, progress and completed seasons', () => {
	const watched = new Set(['1-1', '1-2']);
	assert.deepEqual(nextEpisode(twoSeasons, watched), { s: 1, e: 3 });
	assert.deepEqual(progress(twoSeasons, watched), { seen: 2, total: 5, remaining: 3 });
	assert.deepEqual(seasonProgress(twoSeasons, watched, 1), { seen: 2, total: 3 });
	assert.deepEqual(episodesUpTo(twoSeasons, watched, { s: 2, e: 1 }), [{ s: 1, e: 3 }, { s: 2, e: 1 }]);
	assert.deepEqual(completedBy(twoSeasons, watched, [{ s: 1, e: 3 }]), { seasons: [1], series: false });
	const almost = new Set(['1-1', '1-2', '1-3', '2-1']);
	assert.deepEqual(completedBy(twoSeasons, almost, [{ s: 2, e: 2 }]), { seasons: [2], series: true });
	assert.equal(nextEpisode(twoSeasons, new Set(allEpisodes(twoSeasons).map(({ s, e }) => `${s}-${e}`))), null);
});

test('lists the next unwatched episodes in order, across seasons', () => {
	const watched = new Set(['1-1', '1-3']);
	assert.deepEqual(nextEpisodes(twoSeasons, watched, 3), [{ s: 1, e: 2 }, { s: 2, e: 1 }, { s: 2, e: 2 }]);
	assert.deepEqual(nextEpisodes(twoSeasons, watched, 9).length, 3);
	assert.deepEqual(nextEpisodes(twoSeasons, watched, 0), []);
});

test('counts an episode as watched if any viewing has it, also from the old rounds', () => {
	const viewings = [
		{ movieId: 'tt1', scope: 'episodes', round: 1, episodes: [{ s: 1, e: 1 }, { s: 1, e: 2 }] },
		{ movieId: 'tt1', scope: 'episodes', episodes: [{ s: 1, e: 3 }] },
		{ movieId: 'tt1', scope: 'episodes', round: 2, episodes: [{ s: 1, e: 1 }] },
		{ movieId: 'tt1', scope: 'season', season: 2, episodes: [] },
		{ movieId: 'tt2', scope: 'episodes', episodes: [{ s: 1, e: 4 }] }
	];
	assert.deepEqual([...watchedEpisodes(viewings, 'tt1')].sort(), ['1-1', '1-2', '1-3']);
});

test('groups the episodes of a series by day and labels them shortly', () => {
	const days = episodeDays([
		{ scope: 'episodes', date: '2026-11-20', episodes: [{ s: 1, e: 2 }] },
		{ scope: 'episodes', date: '2026-11-22', episodes: [{ s: 2, e: 1 }] },
		{ scope: 'episodes', date: '2026-11-20', episodes: [{ s: 1, e: 1 }] },
		{ scope: 'season', date: '2026-11-23', season: 1, episodes: [] }
	]);
	assert.deepEqual(days.map(day => [day.date, day.episodes.length, day.viewings.length]), [['2026-11-22', 1, 1], ['2026-11-20', 2, 2]]);
	assert.equal(episodesSummary(days[1].episodes), 'S1 · E1–E2');
	assert.equal(episodesSummary([{ s: 1, e: 1 }, { s: 1, e: 3 }, { s: 1, e: 4 }, { s: 2, e: 1 }]), 'Stagione 1 · 3 episodi, S2 · E1');
});

test('builds the structure from OMDb lazily and lets the user fix it by hand', () => {
	// OMDb conosce una sola stagione: la serie in realtà ne ha tre da 10 episodi.
	let seasons = structureFromOmdb('1', { 1: ['Pilot', 'Due', 'Tre'] }, NOW);
	assert.deepEqual(seasons.list, [{ n: 1, episodes: 3, titles: ['Pilot', 'Due', 'Tre'], source: 'omdb' }]);
	seasons = customStructure(seasons, [3, 10, 10], NOW);
	assert.equal(seasons.source, 'mixed');
	assert.equal(seasons.list[0].titles[0], 'Pilot');
	assert.deepEqual(seasons.list.slice(1).map(season => [season.n, season.episodes, season.source]), [[2, 10, 'custom'], [3, 10, 'custom']]);
	// Una stagione di OMDb cambiata a mano perde i titoli e diventa "inserita da te".
	assert.equal(customStructure(seasons, [5, 10, 10], NOW).list[0].source, 'custom');
	assert.equal(customStructure(null, [4], NOW).source, 'custom');
	// Le stagioni non ancora scaricate si chiedono quando servono; quelle scritte a mano non si sovrascrivono.
	const lazy = structureFromOmdb(3, { 1: ['A'] }, NOW);
	assert.deepEqual(missingOmdbSeasons(lazy), [2, 3]);
	const filled = withOmdbSeason(lazy, 2, ['B', 'C'], NOW);
	assert.deepEqual(missingOmdbSeasons(filled), [3]);
	assert.equal(withOmdbSeason(seasons, 2, ['x'], NOW), seasons);
	// Accorciare la struttura avvisa degli episodi visti che sparirebbero.
	assert.deepEqual(lostEpisodes(new Set(['1-1', '2-9', '3-1']), customStructure(null, [3, 5], NOW)), [{ s: 2, e: 9 }, { s: 3, e: 1 }]);
});

const freshStore = () => createStore({ indexedDB: new IDBFactory(), name: 'serie' });
const severance = { id: 'tt11280740', title: 'Severance', year: '2022', type: 'series' };

test('upgrades a version 1 database to version 2 keeping its data', async () => {
	const factory = new IDBFactory();
	await new Promise((resolve, reject) => {
		const req = factory.open('vecchio', 1);
		req.onupgradeneeded = () => {
			const db = req.result;
			db.createObjectStore('movies', { keyPath: 'id' }).put({ id: 'tt1', title: 'Alien' });
			db.createObjectStore('watchlist', { keyPath: 'movieId' }).put({ movieId: 'tt1', addedAt: NOW, hype: 3 });
			const viewings = db.createObjectStore('viewings', { keyPath: 'id' });
			viewings.createIndex('movieId', 'movieId');
			viewings.createIndex('date', 'date');
			db.createObjectStore('posters', { keyPath: 'movieId' });
			db.createObjectStore('kv', { keyPath: 'key' });
		};
		req.onsuccess = () => { req.result.close(); resolve(); };
		req.onerror = () => reject(req.error);
	});
	const store = createStore({ indexedDB: factory, name: 'vecchio' });
	const state = await store.loadAll();
	assert.equal(state.movies.get('tt1').title, 'Alien');
	assert.equal(state.watchlist[0].hype, 3);
	assert.equal(state.series.size, 0);
});

test('marks every episode as its own viewing, moves the series to "watching" and out of the watchlist (not out of the evening)', async () => {
	const store = freshStore();
	await store.addToWatchlist([severance]);
	await store.savePlanned({ movieIds: [severance.id] });
	const first = await store.markEpisodes(severance.id, [{ s: 1, e: 1 }], { date: '2026-11-20' });
	await store.markEpisodes(severance.id, [{ s: 1, e: 2 }, { s: 1, e: 3 }, { s: 1, e: 1 }], { date: '2026-11-20' });
	await store.markEpisodes(severance.id, [{ s: 1, e: 4 }], { date: '2026-11-21' });
	let state = await store.loadAll();
	assert.equal(first.series.status, 'watching');
	assert.equal(first.viewings.length, 1);
	assert.deepEqual(state.watchlist, []);
	// Una serie in corso può stare in una serata: si dirà a fine serata quali episodi si sono visti.
	assert.deepEqual(state.planned.movieIds, [severance.id]);
	// Una visione (una card nel diario) per episodio, anche nello stesso giorno; l'1, già segnato, non si ripete.
	assert.equal(state.viewings.length, 4);
	assert.ok(state.viewings.every(viewing => viewing.episodes.length === 1 && viewing.scope === 'episodes'));
	assert.deepEqual(state.viewings.filter(viewing => viewing.date === '2026-11-20').map(viewing => viewing.episodes[0].e).sort(), [1, 2, 3]);
	// Togliere il segno toglie le loro visioni.
	await store.unmarkEpisodes(severance.id, [{ s: 1, e: 4 }, { s: 1, e: 2 }]);
	state = await store.loadAll();
	assert.deepEqual(state.viewings.map(viewing => viewing.episodes[0].e).sort(), [1, 3]);
	await assert.rejects(store.markEpisodes(severance.id, [], { date: '2026-11-20' }), /Nessun episodio/);
});

test('changes the date of a day of episodes, and only that day', async () => {
	const store = freshStore();
	await store.addToWatchlist([severance]);
	await store.markEpisodes(severance.id, [{ s: 1, e: 1 }, { s: 1, e: 2 }], { date: '2026-11-20' });
	await store.markEpisodes(severance.id, [{ s: 1, e: 3 }], { date: '2026-11-21' });
	assert.equal(await store.updateEpisodeDay(severance.id, '2026-11-20', { date: '2026-11-19' }), 2);
	const state = await store.loadAll();
	const of = e => state.viewings.find(viewing => viewing.episodes[0].e === e);
	assert.deepEqual([1, 2].map(e => of(e).date), ['2026-11-19', '2026-11-19']);
	assert.equal(of(3).date, '2026-11-21', 'gli altri giorni non cambiano');
	assert.ok(state.viewings.every(viewing => !('place' in viewing) && !('withWhom' in viewing)), 'niente dove e con chi');
	await assert.rejects(store.updateEpisodeDay(severance.id, '2026-11-21', { date: '' }), /data/);
});

test('keeps one vote per season and one for the series, without writing it on the episodes', async () => {
	const store = freshStore();
	await store.addToWatchlist([severance]);
	await store.markEpisodes(severance.id, [{ s: 1, e: 1 }], { date: '2026-11-20' });
	const first = await store.setSeriesVote(severance.id, { scope: 'season', season: 1, rating: 9 });
	const again = await store.setSeriesVote(severance.id, { scope: 'season', season: 1, rating: 7.5 });
	assert.equal(again.id, first.id, 'lo stesso voto, cambiato');
	await store.setSeriesVote(severance.id, { scope: 'series', rating: 8.5 });
	let state = await store.loadAll();
	assert.deepEqual(state.viewings.filter(viewing => viewing.scope === 'season').map(viewing => [viewing.season, viewing.rating]), [[1, 7.5]]);
	assert.equal(state.viewings.find(viewing => viewing.scope === 'episodes').rating, null, 'gli episodi restano senza voto');
	const info = seriesProgress(state, severance.id);
	assert.deepEqual([info.seasonVotes.get(1), info.seriesVote], [7.5, 8.5]);
	await store.setSeriesVote(severance.id, { scope: 'season', season: 1, rating: null });
	state = await store.loadAll();
	assert.equal(state.viewings.some(viewing => viewing.scope === 'season'), false);
	await assert.rejects(store.setSeriesVote(severance.id, { scope: 'season', rating: 8 }), /Stagione/);
	await assert.rejects(store.setSeriesVote(severance.id, { scope: 'series', rating: 11 }), /voto/);
	assert.equal((await store.setSeriesStatus(severance.id, 'finished')).status, 'finished');
	await assert.rejects(store.setSeriesStatus(severance.id, 'boh'), /non valido/);
	// Togliere un episodio: la serie non è più completata.
	await store.unmarkEpisodes(severance.id, [{ s: 1, e: 1 }]);
	assert.equal((await store.loadAll()).series.get(severance.id).status, 'watching');
	// I film non hanno i campi delle serie.
	await store.addToWatchlist([{ id: 'tt0078748', title: 'Alien' }]);
	const film = await store.addViewing({ movieId: 'tt0078748', date: '2026-11-22' });
	assert.equal('scope' in film, false);
});

test('saves profile, settings, onboarding, OMDb details and the season structure', async () => {
	const store = freshStore();
	await store.updateKv('profile', { name: 'Dario' });
	await store.updateKv('profile', { birthday: '1990-05-04' });
	await store.updateKv('settings', { detailMode: 'full', omdbKeyStatus: 'missing' });
	await store.updateKv('onboarding', { step: 'cards' });
	await assert.rejects(store.updateKv('altro', {}), /sconosciuta/);
	await store.saveMovie({ id: 'tt0078748', title: 'Alien' });
	await store.saveDetails('tt0078748', { director: 'Ridley Scott', type: 'movie' });
	await store.addToWatchlist([severance]);
	await store.saveSeasons(severance.id, customStructure(null, [9], NOW));
	const state = await store.loadAll();
	const { updatedAt, ...profile } = state.profile;
	assert.deepEqual(profile, { name: 'Dario', birthday: '1990-05-04' });
	assert.match(updatedAt, /^\d{4}-/, 'serve all’unione dei backup');
	assert.equal(state.settings.detailMode, 'full');
	assert.equal(state.onboarding.step, 'cards');
	assert.equal(state.movies.get('tt0078748').details.director, 'Ridley Scott');
	assert.equal(state.watchlist.length, 1, 'il film del cuore non entra nella watchlist');
	assert.equal(state.movies.get(severance.id).seasons.list[0].episodes, 9);
	assert.equal(await store.saveDetails('tt999', {}), null);
});

test('keeps the OMDb seasons not yet downloaded when a season is added by hand', () => {
	// OMDb dice 3 stagioni; scaricata solo la prima (2 episodi). Si aggiunge la quarta, uscita da poco.
	const omdb = withOmdbSeason(structureFromOmdb(3, {}, NOW), 1, ['Uno', 'Due'], NOW);
	const edited = customStructure(omdb, [2, 0, 0, 8], NOW);
	assert.deepEqual(edited.list.map(season => [season.n, season.episodes, season.source]), [[1, 2, 'omdb'], [2, 0, 'omdb'], [3, 0, 'omdb'], [4, 8, 'custom']]);
	assert.deepEqual(missingOmdbSeasons(edited), [2, 3], 'le stagioni 2 e 3 si scaricano ancora da OMDb');
	assert.equal(edited.source, 'mixed');
});

test('moves votes and notes of the episodes to the season and the series note (1.0 → 1.1)', async () => {
	const store = freshStore();
	await store.addToWatchlist([severance]);
	const add = input => store.addViewing({ movieId: severance.id, scope: 'episodes', round: 1, ...input });
	// Giro 1: due episodi della stagione 1 votati (8 e 7), uno con una nota; la stagione 2 ha già il suo voto.
	await add({ date: '2026-11-20', episodes: [{ s: 1, e: 1 }], rating: 8, notes: '<p>Che inizio</p>' });
	await add({ date: '2026-11-21', episodes: [{ s: 1, e: 2 }], rating: 7 });
	await add({ date: '2026-11-22', episodes: [{ s: 2, e: 1 }], rating: 10 });
	await store.addViewing({ movieId: severance.id, date: '2026-11-22', scope: 'season', season: 2, rating: 6, notes: '<p>Lenta</p>' });
	// Giro 2: rivisto l'episodio 1.
	await add({ date: '2026-11-25', episodes: [{ s: 1, e: 1 }], round: 2 });
	assert.ok(await store.simplifySeries() > 0);
	const state = await store.loadAll();
	const episodes = state.viewings.filter(viewing => viewing.scope === 'episodes');
	assert.ok(episodes.every(viewing => viewing.rating === null && viewing.notes === ''), 'gli episodi restano senza voto e note');
	const info = seriesProgress(state, severance.id);
	assert.equal(info.seasonVotes.get(1), 7.5, 'la media degli episodi diventa il voto alla stagione');
	assert.equal(info.seasonVotes.get(2), 6, 'la stagione che aveva un voto lo tiene');
	assert.equal(info.seen, 3, 'contano gli episodi di tutti i giri');
	const note = state.series.get(severance.id).notes;
	// (Senza DOM, nei test, il filtro delle note tiene solo il testo.)
	assert.match(note, /S1·E1 · 20 novembre 2026 Che inizio/);
	assert.match(note, /Stagione 2 · 22 novembre 2026 Lenta/);
	// Una seconda volta non c'è più niente da fare, e la nota non si ripete.
	assert.equal(await store.simplifySeries(), 0);
	assert.equal((await store.loadAll()).series.get(severance.id).notes, note);
});

test('keeps a general note on the series, also before starting it', async () => {
	const store = freshStore();
	await store.addToWatchlist([severance]);
	await store.setSeriesNote(severance.id, '<p onclick="x()">Da vedere con calma</p><script>alert(1)</script>');
	const record = (await store.loadAll()).series.get(severance.id);
	assert.match(record.notes, /^<p>Da vedere con calma/, 'filtrata come le note del diario');
	assert.doesNotMatch(record.notes, /<script|onclick/);
	assert.equal(record.status, null, 'una nota non fa iniziare la serie');
	await store.setSeriesStatus(severance.id, 'finished');
	assert.match((await store.loadAll()).series.get(severance.id).notes, /Da vedere con calma/);
	await store.setSeriesNote(severance.id, '<p> </p>');
	assert.equal((await store.loadAll()).series.get(severance.id).notes, '');
});

test('ends an evening with a series: only the chosen episodes go in the diary, with the evening date', async () => {
	const store = freshStore();
	const film = { id: 'tt0078748', title: 'Alien', year: '1979', type: 'movie' };
	const other = { id: 'tt0903747', title: 'Breaking Bad', year: '2008', type: 'series' };
	await store.addToWatchlist([severance, film, other]);
	await store.saveSeasons(severance.id, customStructure(null, [9], NOW));
	await store.savePlanned({ date: '2026-12-20', movieIds: [severance.id, film.id, other.id] });
	const result = await store.completePlanned('2026-12-24', { episodes: { [severance.id]: [{ s: 1, e: 1 }, { s: 1, e: 2 }] } });
	assert.equal(result.date, '2026-12-20');
	assert.deepEqual(result.series, [{ movieId: severance.id, episodes: [{ s: 1, e: 1 }, { s: 1, e: 2 }] }]);
	const state = await store.loadAll();
	assert.equal(state.planned, null);
	// Il film nel diario come sempre; la serie con i suoi due episodi, nessuna visione "da film".
	assert.deepEqual(state.viewings.filter(viewing => !viewing.scope).map(viewing => viewing.movieId), [film.id]);
	const episodes = state.viewings.filter(viewing => viewing.scope === 'episodes');
	assert.deepEqual(episodes.map(viewing => [viewing.date, viewing.episodes[0].e]).sort(), [['2026-12-20', 1], ['2026-12-20', 2]]);
	assert.equal(state.series.get(severance.id).status, 'watching');
	// La serie senza episodi non è stata guardata: resta in watchlist, senza niente nel diario.
	assert.deepEqual(state.watchlist.map(entry => entry.movieId), [other.id]);
	assert.ok(!state.viewings.some(viewing => viewing.movieId === other.id));
});

test('puts a series in progress in an evening, outside the watchlist', async () => {
	const store = freshStore();
	await store.addToWatchlist([severance]);
	await store.markEpisodes(severance.id, [{ s: 1, e: 1 }], { date: '2026-12-01' });
	assert.deepEqual((await store.loadAll()).watchlist, []);
	await store.savePlanned({ movieIds: [severance.id] });
	assert.deepEqual((await store.loadAll()).planned.movieIds, [severance.id]);
	// Abbandonata no: non è più una serie da guardare.
	await store.setSeriesStatus(severance.id, 'dropped');
	await assert.rejects(store.savePlanned({ movieIds: [severance.id] }), /non è più nella watchlist/);
});

test('replaces an old film-like viewing of a series with episodes, keeping its vote and note', async () => {
	const store = freshStore();
	await store.addToWatchlist([severance]);
	await store.saveSeasons(severance.id, customStructure(null, [9], NOW));
	// Come le serate fino alla 1.1: una visione senza episodi.
	const generic = await store.addViewing({ movieId: severance.id, date: '2026-12-20', rating: 8, notes: 'Inquietante' }, { removeFromWatchlist: true });
	await store.resolveSeriesViewing(generic.id, [{ s: 1, e: 1 }, { s: 1, e: 2 }]);
	const state = await store.loadAll();
	assert.ok(!state.viewings.some(viewing => viewing.id === generic.id));
	assert.deepEqual(state.viewings.filter(viewing => viewing.scope === 'episodes').map(viewing => viewing.date), ['2026-12-20', '2026-12-20']);
	assert.equal(state.viewings.find(viewing => viewing.scope === 'series').rating, 8);
	assert.match(state.series.get(severance.id).notes, /Inquietante/);
	assert.equal(state.series.get(severance.id).status, 'watching');
});

test('folds an old film-like viewing of a series into the episodes of the same day at start-up', async () => {
	const store = freshStore();
	await store.addToWatchlist([severance]);
	await store.saveSeasons(severance.id, customStructure(null, [9], NOW));
	const generic = await store.addViewing({ movieId: severance.id, date: '2026-12-20' }, { removeFromWatchlist: true });
	const alone = await store.addViewing({ movieId: severance.id, date: '2026-12-10' });
	await store.markEpisodes(severance.id, [{ s: 1, e: 1 }], { date: '2026-12-20' });
	assert.ok(await store.simplifySeries() > 0);
	const ids = (await store.loadAll()).viewings.map(viewing => viewing.id);
	assert.ok(!ids.includes(generic.id));
	// Quella di un giorno senza episodi resta: il diario chiede quali erano.
	assert.ok(ids.includes(alone.id));
	assert.equal(await store.simplifySeries(), 0);
});

test('the episode picker starts from the next unwatched episode and proposes none when that day already has some', async () => {
	const { pickState, pickSummary } = await import('../www/assets/js/episode-picker.js');
	const info = { seasons: twoSeasons, watched: new Set(['1-1']), days: [{ date: '2026-12-20', episodes: [{ s: 1, e: 1 }] }] };
	const fresh = pickState(info, { date: '2026-12-21' });
	assert.equal(fresh.count, 1);
	assert.equal(pickSummary(fresh), 'S1·E2');
	assert.equal(pickSummary({ ...fresh, count: 3 }), 'S1·E2–S2·E1');
	assert.equal(pickSummary({ ...fresh, count: 0 }), 'Nessuno: resta nella watchlist.');
	assert.equal(pickSummary({ ...fresh, count: 0, ongoing: true }), 'Nessuno: resta in «Stai guardando».');
	const sameDay = pickState(info, { date: '2026-12-20' });
	assert.equal(sameDay.count, 0);
	assert.deepEqual(sameDay.already, [{ s: 1, e: 1 }]);
	assert.match(pickSummary(pickState({ seasons: null, watched: new Set() })), /Non conosco ancora le stagioni/);
	assert.equal(pickSummary(pickState({ seasons: null, watched: new Set() }, { loading: true })), 'Carico gli episodi…');
});

test('marks a film-like viewing of a series as needing its episodes, out of "to rate"', async () => {
	const { buildAppData } = await import('../www/assets/js/app-data.js');
	const { unratedViewings } = await import('../www/assets/js/diary-view.js');
	const data = buildAppData({
		movies: new Map([[severance.id, { ...severance }], ['tt1', { id: 'tt1', title: 'Alien', type: 'movie' }]]),
		watchlist: [],
		viewings: [{ id: 'v1', movieId: severance.id, date: '2026-12-20' }, { id: 'v2', movieId: 'tt1', date: '2026-12-20' }],
		series: new Map()
	});
	const generic = data.viewings.find(viewing => viewing.id === 'v1');
	assert.equal(generic.needsEpisodes, true);
	assert.equal(generic.label, 'Episodi da indicare');
	assert.deepEqual(unratedViewings(data.viewings).map(viewing => viewing.id), ['v2']);
});

test('a backup keeps a series in progress in the planned evening', async () => {
	const { parseBackup } = await import('../www/assets/js/backup.js');
	const file = { app: 'myCimmena', kind: 'backup', format: 1, data: {
		movies: [{ ...severance }, { id: 'tt0903747', title: 'Breaking Bad', type: 'series' }],
		watchlist: [], viewings: [],
		series: [{ movieId: severance.id, status: 'watching' }, { movieId: 'tt0903747', status: 'dropped' }],
		planned: { date: null, movieIds: [severance.id, 'tt0903747'] }
	} };
	assert.deepEqual(parseBackup(JSON.stringify(file)).data.planned.movieIds, [severance.id]);
});

test('opens one season at a time in the series sheet', async () => {
	const { readFileSync } = await import('node:fs');
	const source = readFileSync(new URL('../www/assets/js/series-ui.js', import.meta.url), 'utf8');
	// Aprendo una stagione si chiudono le altre, e resta aperta solo lei anche dopo un ridisegno.
	assert.match(source, /open\.clear\(\);\s+open\.add\(Number\(season\.dataset\.season\)\);\s+season\.parentElement\?\.querySelectorAll\('details\[data-season\]\[open\]'\)\.forEach\(other => \{ if \(other !== season\) other\.open = false; \}\);/);
});
