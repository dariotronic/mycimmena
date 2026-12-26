// Fase 1: modello dati delle viste, ricerca IMDb, diario, modulo della visione e "I miei voti".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildAppData, viewingsOf, viewMovie } from '../www/assets/js/app-data.js';
import { imdbSearchUrl, parseImdbResults, searchImdb } from '../www/assets/js/imdb.js';
import { contentType, escapeHtml, meetingMovies, movieName } from '../www/assets/js/domain.js';
import { createViews } from '../www/assets/js/views.js';

const catalog = new Map([
	['tt1', { id: 'tt1', title: 'Alien', year: '1979', type: 'movie', posterUrl: 'https://m.media-amazon.com/images/M/a._V1_.jpg', stars: 'Sigourney Weaver', details: null }],
	['tt2', { id: 'tt2', title: 'The Thing', year: '1982', type: 'movie', posterUrl: '', stars: '', details: { director: 'John Carpenter', plot: 'Antartide.' } }],
	['tt3', { id: 'tt3', title: 'Dune', year: '2021', type: 'movie', posterUrl: '', stars: '', details: null }]
]);
const state = {
	movies: catalog,
	watchlist: [
		{ movieId: 'tt1', addedAt: '2026-11-01T10:00:00Z', hype: 4, note: null },
		{ movieId: 'tt3', addedAt: '2026-11-02T10:00:00Z', hype: null, note: null }
	],
	viewings: [
		{ id: 'a', movieId: 'tt2', date: '2026-10-01', rating: 8, place: 'Cinema', withWhom: null, notes: '', createdAt: '2026-10-01T22:00:00Z' },
		{ id: 'b', movieId: 'tt2', date: '2026-11-20', rating: 9.5, place: null, withWhom: 'Anna', notes: '<p>Ancora meglio,</p><p>stessa sala</p>', createdAt: '2026-11-20T22:00:00Z' },
		{ id: 'c', movieId: 'tt2', date: '2026-11-21', rating: null, place: null, withWhom: null, notes: '', createdAt: '2026-11-21T22:00:00Z' },
		{ id: 'x', movieId: 'tt999', date: '2026-11-21', rating: 5, notes: '', createdAt: '2026-11-21T22:00:00Z' }
	],
	planned: { date: '2026-12-05', movieIds: ['tt3'] }
};

test('builds the view data from the store: watchlist with personal hype, planned evening and sorted diary', () => {
	const data = buildAppData(state, { posterUrlFor: id => (id === 'tt1' ? 'blob:locandina' : '') });
	assert.deepEqual(data.movies.map(movie => [movie.id, movie.hype, movie.votes.total, movie.votes.count]), [['tt1', 4, 4, 1], ['tt3', null, 0, 0]]);
	assert.equal(data.movies[0].poster_local, 'blob:locandina');
	assert.equal(data.movies[0].poster, catalog.get('tt1').posterUrl);
	assert.equal(data.movies[0].added_at, '2026-11-01T10:00:00Z');
	assert.deepEqual(data.upcoming, { date: '2026-12-05', movies: [data.movies[1]] });
	// Dalla più recente; una visione di un titolo sparito dal catalogo non si mostra.
	assert.deepEqual(data.viewings.map(viewing => viewing.id), ['c', 'b', 'a']);
	assert.equal(data.viewings[0].movie.director, 'John Carpenter');
	const empty = buildAppData(null);
	assert.deepEqual([empty.movies, empty.upcoming, empty.viewings, empty.watching, empty.mode, empty.favorite], [[], null, [], [], 'light', null]);
	assert.equal(viewMovie(catalog.get('tt1')).stars, 'Sigourney Weaver');
});

test('averages only rated viewings of a title', () => {
	const data = buildAppData(state);
	const { list, average, ratedCount } = viewingsOf(data, 'tt2');
	assert.equal(list.length, 3);
	assert.equal(ratedCount, 2);
	assert.equal(average, 8.75);
	assert.deepEqual(viewingsOf(data, 'tt1'), { list: [], average: null, ratedCount: 0 });
});

test('searches IMDb suggestions and keeps only titles', async () => {
	assert.equal(imdbSearchUrl('  Alien  Romulus '), 'https://v2.sg.media-imdb.com/suggestion/a/alien%20romulus.json');
	assert.equal(imdbSearchUrl('È stata la mano di Dio'), 'https://v2.sg.media-imdb.com/suggestion/x/%C3%A8%20stata%20la%20mano%20di%20dio.json');
	const payload = { d: [
		{ id: 'tt0078748', l: 'Alien', y: 1979, qid: 'movie', rank: 512, s: 'Sigourney Weaver, Tom Skerritt', i: { imageUrl: 'https://m.media-amazon.com/images/M/x._V1_.jpg' } },
		{ id: 'tt13623632', l: 'Alien: Earth', y: 2025, qid: 'tvSeries', s: 'Sydney Chandler' },
		{ id: 'in0000265', l: 'Alien', s: 'Franchise' },
		{ id: 'nm0000244', l: 'Sigourney Weaver' },
		{ id: 'tt1', l: 'Insicuro', i: { imageUrl: 'http://esempio.it/a.jpg' } }
	] };
	assert.deepEqual(parseImdbResults(payload), [
		{ id: 'tt0078748', title: 'Alien', year: '1979', type: 'movie', poster: 'https://m.media-amazon.com/images/M/x._V1_.jpg', stars: 'Sigourney Weaver, Tom Skerritt', kind: 'movie', rank: 512 },
		{ id: 'tt13623632', title: 'Alien: Earth', year: '2025', type: 'series', poster: '', stars: 'Sydney Chandler', kind: 'tvSeries', rank: null },
		{ id: 'tt1', title: 'Insicuro', year: '', type: '', poster: '', stars: '', kind: '', rank: null }
	]);
	const calls = [];
	const ok = await searchImdb('alien', { fetchImpl: async url => { calls.push(url); return { ok: true, json: async () => payload }; } });
	assert.equal(ok.length, 3);
	assert.deepEqual(calls, ['https://v2.sg.media-imdb.com/suggestion/a/alien.json']);
	assert.deepEqual(await searchImdb('   '), []);
	await assert.rejects(searchImdb('alien', { fetchImpl: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
	await assert.rejects(searchImdb('alien', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), /IMDb non risponde/);
	await assert.rejects(searchImdb('alien', { fetchImpl: async () => ({ ok: true, json: async () => { throw new SyntaxError('x'); } }) }), /formato inatteso/);
});

function makeViews(data) {
	return createViews({
		getData: () => data,
		getMovieSearchMode: () => 'watchlist', getMovieSort: () => 'title-asc', getOmdbQuery: () => '', getSelectedMovieId: () => null,
		getWatchlistQuery: () => '', getWatchlistType: () => '',
		contentType, escapeHtml, meetingMovies, movieName,
		emptyState: (message, linkText = '') => `<div class="empty-state">${message}${linkText}</div>`,
		formatDate: value => `il ${value}`, infoButton: movie => `<button class="movie-info-trigger" data-movie-id="${movie.id}"></button>`,
		movieDetails: () => '', poster: () => '<img>', selectableMovies: () => data.movies, titleWithInfo: (_movie, title) => title,
		today: () => '2026-11-22'
	});
}

test('lists the diary by day, newest first, with ratings, notes and a title search', () => {
	const data = buildAppData(state);
	const html = makeViews(data).renderDiary();
	assert.match(html, /<h1>Diario<\/h1>/);
	const days = [...html.matchAll(/<time datetime="([^"]+)">/g)].map(match => match[1]);
	assert.deepEqual(days, ['2026-11-21', '2026-11-20', '2026-10-01']);
	assert.match(html, /9 spipe e ½ su 10/);
	assert.match(html, /Senza voto/);
	// Dove e con chi non si mostrano più, nemmeno quelli salvati dalle versioni prima.
	assert.doesNotMatch(html, /Anna|Cinema/);
	assert.match(html, /<p class="diary-notes viewing-read" data-viewing-id="b">Ancora meglio, ?stessa sala<\/p>/, 'nel diario solo una riga di testo della nota, con tutte le lettere');
	// Il tocco sul voto o sulla nota apre la lettura; l'icona porta alla modifica (o al voto, se manca).
	assert.match(html, /class="icon-button small review-toggle viewing-edit" data-viewing-id="b"[^>]*title="Modifica"><span class="material-icons-outlined" data-icon="edit"/);
	assert.match(html, /class="icon-button small review-toggle viewing-edit" data-viewing-id="c"[^>]*title="Vota"><span class="material-icons-outlined" data-icon="add_comment"/);
	assert.match(html, /<article class="archive-film-row diary-row" data-movie-row="tt2">/, 'il tocco sulla riga apre la scheda');
	const empty = makeViews(buildAppData({ ...state, viewings: [] })).renderDiary();
	assert.match(empty, /Il diario è vuoto/);
});

test('shows "I miei voti" on the movie card with every viewing and the average', () => {
	const data = buildAppData(state);
	const views = makeViews(data);
	const thing = data.viewings[0].movie;
	const html = views.renderMyViewings(thing);
	assert.match(html, /I miei voti/);
	assert.match(html, /Media 9 spipe su 10 · 3 visioni/);
	// Tutta la riga apre la lettura della visione; accanto la matita.
	assert.deepEqual([...html.matchAll(/class="my-viewing viewing-read" type="button" data-viewing-id="([^"]+)"/g)].map(match => match[1]), ['c', 'b', 'a']);
	assert.deepEqual([...html.matchAll(/viewing-edit" data-viewing-id="([^"]+)"/g)].map(match => match[1]), ['c', 'b', 'a']);
	// La riga si stringe accanto alla matita: rigida, spingeva la matita fuori e la scheda scorreva di lato.
	const css = readFileSync(new URL('../www/style.css', import.meta.url), 'utf8');
	assert.match(css, /\.my-viewing-item \.my-viewing \{ flex: 1; min-width: 0; \}/);
	assert.doesNotMatch(css, /\.my-viewing-item \.viewing-read \{ flex: none; \}/);
	// "Segna come visto" sta sotto l'Hypometro (movie-info.js), non qui: senza visioni la sezione è vuota.
	assert.doesNotMatch(html, /mark-seen/);
	assert.equal(views.renderMyViewings(data.movies[0]), '');
	assert.equal(views.renderMyViewings({ id: 'tt777', title: 'Altro' }), '');
});

test('renders the viewing form with optional rating, notes and the watchlist switch', () => {
	const data = buildAppData(state);
	const views = makeViews(data);
	const fresh = views.renderViewingForm({ movie: data.movies[0], inWatchlist: true });
	assert.match(fresh, /data-review-form="tt1" data-viewing-form data-draft-key="new:tt1" novalidate/);
	// Il calendario dell'app: da oggi all'indietro; con "Nessuna data" il film è visto senza data.
	assert.match(fresh, /data-date-picker data-min="" data-max="2026-11-22" data-clearable="true" data-today="2026-11-22" data-placeholder="Senza data: non ricordo quando"/);
	assert.match(fresh, /type="hidden" name="date" value="2026-11-22"/);
	assert.match(fresh, /<span class="date-picker-value">Domenica 22 novembre 2026<\/span>/);
	assert.match(fresh, /<input type="hidden" name="rating" value="">/);
	assert.match(fresh, /class="text-button viewing-clear-rating" type="button" hidden/);
	assert.match(fresh, /name="removeFromWatchlist" type="checkbox" role="switch" checked/);
	assert.doesNotMatch(fresh, /viewing-delete/);
	const viewing = data.viewings.find(item => item.id === 'b');
	const edit = views.renderViewingForm({ movie: viewing.movie, viewing });
	assert.match(edit, /data-viewing-id="b"/);
	assert.match(edit, /type="hidden" name="date" value="2026-11-20"/);
	assert.match(edit, /data-draft-key="b"/);
	assert.match(edit, /<input type="hidden" name="rating" value="9.5">/);
	// Dove e con chi non si chiedono più: solo data, voto e note.
	assert.doesNotMatch(`${fresh}${edit}`, /name="place"|name="withWhom"|Anna/);
	// "Elimina" è separato da Salva e Annulla e dice che toglie tutta la visione, non solo la nota.
	assert.match(edit, /<\/div>\s*<div class="viewing-delete-zone">\s*<button class="text-button viewing-delete" type="button" data-confirm="Eliminare dal diario la visione del [^"]+, con voto e note\?">/);
	assert.match(edit, /Elimina questa visione dal diario<\/span>/);
	assert.match(edit, /Per cancellare solo la nota, svuotala e salva\./);
	assert.doesNotMatch(edit, /removeFromWatchlist/);
});

test('asks how a past evening went and summarizes the home page otherwise', () => {
	const past = buildAppData({ ...state, planned: { date: '2026-11-01', place: null, movieIds: ['tt1', 'tt3'] } });
	const html = makeViews(past).renderHome();
	assert.match(html, /Com’è andata\?/);
	assert.match(html, /<ul class="past-meeting-titles"><li>Alien \(1979\)<\/li><li>Dune \(2021\)<\/li><\/ul>/);
	assert.match(html, /i 2 titoli vanno nel diario, dove puoi dare i voti/);
	assert.match(html, /id="complete-meeting"/);
	assert.match(html, /id="clear-meeting"/);
	const free = makeViews(buildAppData({ ...state, planned: null })).renderHome();
	assert.match(free, /<h2 id="home-title" class="display-title">Nessuna serata in programma<\/h2>/);
	assert.match(free, /data-edit-meeting>[\s\S]*?<span>Nuova serata<\/span>[\s\S]*?href="#prossimi"/);
	// I più attesi: solo i titoli con un voto nell'Hypometro.
	const awaited = free.slice(free.indexOf('>I più attesi<'), free.indexOf('>Visti di recente<'));
	assert.match(awaited, /Alien \(1979\)/);
	assert.doesNotMatch(awaited, /Dune/);
	assert.match(free, /Visti di recente[\s\S]*The Thing \(1982\)/);
});

test('keeps one ⋮ menu on every watchlist row: card, seen, evening and removal', () => {
	const html = makeViews(buildAppData(state)).renderMovieRows();
	assert.deepEqual([...html.matchAll(/data-movie-menu="([^"]+)"( data-scheduled)?/g)].map(match => [match[1], Boolean(match[2])]), [['tt1', false], ['tt3', true]]);
	assert.doesNotMatch(html, /mark-seen/);
	const watchlist = readFileSync(new URL('../www/assets/js/watchlist.js', import.meta.url), 'utf8');
	for (const label of ['Apri la scheda', 'Segna come visto', 'Metti in programma', 'Rimuovi dalla watchlist']) assert.ok(watchlist.includes(label), label);
	const info = readFileSync(new URL('../www/assets/js/movie-info.js', import.meta.url), 'utf8');
	assert.match(info, /Segna come visto di nuovo/);
	assert.match(info, /Aggiungi alla prossima serata/);
});

test('wires the diary, search, posters and evening to the local store', () => {
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	const script = read('../www/script.js');
	assert.match(script, /state = await store\.loadAll\(\);/);
	assert.match(script, /const added = await store\.addToWatchlist\(movies\);/);
	assert.match(script, /await store\.removeFromWatchlist\(movieId\);/);
	assert.match(script, /store\.requestPersistence\(\);/);
	assert.match(read('../www/assets/js/search.js'), /await searchImdb\(query\)/);
	const meeting = read('../www/assets/js/meeting.js');
	for (const call of ['store.savePlanned(', 'store.completePlanned(today(), { episodes })', 'store.clearPlanned()']) assert.ok(meeting.includes(call), call);
	const diary = read('../www/assets/js/diary.js');
	for (const call of ['store.updateViewing(', 'store.addViewing(input, { removeFromWatchlist })', 'store.deleteViewing(']) assert.ok(diary.includes(call), call);
	const index = read('../www/index.html');
	assert.match(index, /<dialog id="viewing-dialog"/);
	assert.match(index, /<section id="movie-info-viewings"/);
	assert.doesNotMatch(index, /reviews-dialog-body|id="reviews-dialog"/);
});

test('shows the episodes of a series seen on the same day in one diary row, edited together', () => {
	const dark = { id: 'tt5753856', title: 'Dark', year: '2017', type: 'series', seasons: { list: [{ n: 1, episodes: 10, titles: ['Segreti', 'Bugie', 'Passato e presente'] }] } };
	const film = { id: 'tt1', title: 'Alien', year: '1979' };
	const episode = (id, date, list, extra = {}) => ({ id, movieId: dark.id, date, scope: 'episodes', episodes: list, round: 1, movie: dark, notes: '', rating: null, ...extra });
	const data = {
		movies: [],
		viewings: [
			// Il 23: E3, E1–E2 insieme come nelle versioni fino alla 0.5, un film e un voto alla stagione (che nel diario non c'è).
			episode('e3', '2026-11-23', [{ s: 1, e: 3 }], { place: 'Divano' }),
			{ id: 'f', movieId: film.id, date: '2026-11-23', movie: film, notes: '', rating: null },
			episode('old', '2026-11-23', [{ s: 1, e: 1 }, { s: 1, e: 2 }], { place: 'Divano' }),
			{ id: 'v', movieId: dark.id, date: '2026-11-23', scope: 'season', season: 1, episodes: [], movie: dark, notes: '', rating: 8 },
			// Il 22: un episodio solo, anche lui in una riga del giorno.
			episode('e4', '2026-11-22', [{ s: 1, e: 4 }])
		]
	};
	const views = makeViews(data);
	const html = views.renderDiaryRows();
	const days = [...html.matchAll(/class="icon-button small[^"]*diary-day-edit" data-movie-id="tt5753856" data-date="([^"]+)"/g)].map(match => match[1]);
	assert.deepEqual(days, ['2026-11-23', '2026-11-22']);
	assert.match(html, /Dark \(2017\)<\/h3>\s*<p class="diary-episodes-label" title="S1·E1–E3">S1 · E1–E3<\/p>\s*<p class="diary-meta">3 episodi<\/p>/);
	assert.match(html, /<p class="diary-episodes-label" title="S1·E4">S1 · E4<\/p>\s*<p class="diary-meta">1 episodio<\/p>/);
	assert.doesNotMatch(html, /data-viewing-id="v"|data-viewing-id="e3"/, 'niente voti alle stagioni e niente card per episodio');
	assert.match(html, /viewing-edit" data-viewing-id="f"/, 'il film resta una card normale');
	// Il giorno: gli episodi, poi la data per tutti; niente dove e con chi, niente voto né note.
	const form = views.renderEpisodeDayForm({ movie: dark, date: '2026-11-23', viewings: data.viewings.filter(viewing => viewing.scope === 'episodes' && viewing.date === '2026-11-23') });
	assert.deepEqual([...form.matchAll(/<li>([^<]+)<\/li>/g)].map(match => match[1]), ['S1·E1 «Segreti»', 'S1·E2 «Bugie»', 'S1·E3 «Passato e presente»']);
	assert.match(form, /data-episode-day-form data-draft-key="day:tt5753856:2026-11-23" data-movie-id="tt5753856" data-date="2026-11-23"/);
	assert.doesNotMatch(form, /name="rating"|data-review-editor|name="place"|name="withWhom"/);
	assert.match(form, /Togli dal diario questi 3 episodi/);
	const summary = views.renderViewingSummary({ ...data.viewings[1], label: '', place: 'Cinema', notes: '<p>Che finale</p>' });
	assert.match(summary, /<p class="viewing-summary-date">il 2026-11-23<\/p>/);
});

test('shows no place or company in the diary, even for old viewings that have them', () => {
	const movie = { id: 'tt1', title: 'Alien', year: '1979' };
	const data = { movies: [], viewings: [
		{ id: 'a', movieId: 'tt1', date: '2026-11-23', place: 'Casa', withWhom: 'da solo', movie, notes: '', rating: null },
		{ id: 'b', movieId: 'tt1', date: '2026-11-22', place: null, withWhom: 'Anna', movie, notes: '', rating: null }
	] };
	const html = makeViews(data).renderDiaryRows();
	assert.doesNotMatch(html, /diary-meta|Casa|Anna/);
	// Il modulo della visione: Annulla a sinistra, Salva (con l'icona e il nome) a destra.
	const form = makeViews(data).renderViewingForm({ movie, viewing: data.viewings[0] });
	assert.match(form, /<button class="button secondary viewing-cancel" type="button">Annulla<\/button>\s*<button class="button" type="submit">[\s\S]*?<span>Salva<\/span><\/button>/);
});

test('closes the watchlist row menu on an outside tap without opening what is below, but lets another ⋮ switch menu', () => {
	const source = readFileSync(new URL('../www/assets/js/watchlist.js', import.meta.url), 'utf8');
	// In cattura, prima dei listener della pagina: il tocco si ferma lì. I tre puntini invece passano.
	assert.match(source, /if \(!rowMenu \|\| rowMenu\.contains\(event\.target\) \|\| event\.target\.closest\?\.\('\.movie-row-menu'\)\) return;\s+event\.preventDefault\(\);\s+event\.stopPropagation\(\);\s+closeRowMenu\(\);\s+\}, true\);/);
});
