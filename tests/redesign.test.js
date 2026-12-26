// Allineamento al sito (2.0): calendario, fogli dal basso, bozze, Hypometro conservato, "Hype e realtà", scelte della Home,
// font. Quasi tutte le verifiche vengono dai test del sito.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { buildAppData } from '../www/assets/js/app-data.js';
import { contentType, escapeHtml, meetingMovies, movieName } from '../www/assets/js/domain.js';
import { clearDraft, DRAFTS_KEY, flushDrafts, getDraft, hasDraft, inheritForm, queueDraft, rememberForm } from '../www/assets/js/review-drafts.js';
import { computeStats } from '../www/assets/js/stats.js';
import { renderStats } from '../www/assets/js/stats-ui.js';
import { createStore } from '../www/assets/js/store.js';
import { createViews } from '../www/assets/js/views.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const freshStore = () => createStore({ indexedDB: new IDBFactory(), name: 'test' });

function makeViews(overrides = {}) {
	return createViews({
		getData: () => ({ upcoming: null, movies: [], viewings: [] }), getMovieSearchMode: () => 'watchlist', getMovieSort: () => 'title-asc',
		getOmdbQuery: () => '', getSelectedMovieId: () => null, getWatchlistQuery: () => '', getWatchlistType: () => '',
		contentType, escapeHtml, meetingMovies, movieName,
		emptyState: message => `<div>${message}</div>`, formatDate: value => value || '', infoButton: () => '', movieDetails: () => '',
		poster: () => '<img>', selectableMovies: () => [], titleWithInfo: (_movie, title) => title, today: () => '2026-10-23',
		...overrides
	});
}

test('the date calendar: weeks from Monday in Italian, days outside the limits switched off, keyboard moves', async () => {
	const picker = await import('../www/assets/js/date-picker.js');
	// Dicembre 2026 comincia di martedì: una casella vuota, poi 31 giorni in 5 settimane.
	const weeks = picker.monthWeeks(2026, 11);
	assert.equal(weeks.length, 5);
	assert.deepEqual(weeks[0], [null, 1, 2, 3, 4, 5, 6]);
	assert.deepEqual(weeks[4], [28, 29, 30, 31, null, null, null]);
	assert.equal(picker.longDate('2026-12-25'), 'Venerdì 25 dicembre 2026');
	assert.equal(picker.monthTitle(2026, 11), 'Dicembre 2026');
	assert.equal(picker.parseIsoDate('2026-02-30'), null);
	// Una visione: da oggi all'indietro, senza "Nessuna data".
	const seen = picker.calendarMarkup({ year: 2026, month: 11, selected: '2026-12-20', max: '2026-12-23', today: '2026-12-23', focus: '2026-12-20', clearable: false });
	assert.match(seen, /data-calendar-step="1"[^>]*disabled>/);
	assert.match(seen, /data-date="2026-12-24"[^>]*disabled>24<\/button>/);
	assert.match(seen, /class="date-calendar-day selected" type="button" data-date="2026-12-20" tabindex="0" aria-pressed="true"/);
	assert.match(seen, /class="date-calendar-day today" type="button" data-date="2026-12-23"[^>]*aria-label="Mercoledì 23 dicembre 2026, oggi"/);
	assert.equal((seen.match(/tabindex="0"/g) || []).length, 1);
	assert.doesNotMatch(seen, /data-calendar-clear/);
	// Tastiera: giorni, settimane e mesi, mai oltre il limite.
	assert.equal(picker.keyTarget('ArrowRight', '2026-12-31'), '2027-01-01');
	assert.equal(picker.keyTarget('PageDown', '2027-01-31'), '2027-02-28');
	assert.equal(picker.keyTarget('ArrowDown', '2026-12-20', '', '2026-12-23'), '2026-12-23');
	assert.equal(picker.keyTarget('Enter', '2026-12-25'), null);
	// Un valore che non è una data resta fuori dal modulo.
	const field = picker.datePickerField({ id: 'x', name: 'date', value: 'domani"><b>', today: '2026-12-23' });
	assert.match(field, /<input id="x" type="hidden" name="date" value="">/);
	assert.doesNotMatch(field, /<b>/);
});

test('sheets close with a light drag and leave at the speed of the finger', async () => {
	const sheet = await import('../www/assets/js/sheet-gestures.js');
	const moves = [{ y: 100, time: 0 }, { y: 110, time: 16 }, { y: 130, time: 33 }, { y: 150, time: 50 }];
	assert.equal(sheet.releaseVelocity(moves, 58), 1);
	assert.equal(sheet.releaseVelocity(moves, 131), 0, 'un dito fermo prima di staccarsi non spinge');
	const height = 776;
	assert.equal(sheet.shouldDismiss({ offset: 120, velocity: 0, height }), true);
	assert.equal(sheet.shouldDismiss({ offset: 60, velocity: 0, height }), false);
	assert.equal(sheet.shouldDismiss({ offset: 30, velocity: 0.4, height }), true);
	assert.equal(sheet.shouldDismiss({ offset: 200, velocity: -0.6, height }), false, 'il dito che risale lo tiene aperto');
	assert.deepEqual(sheet.dismissMotion({ offset: 100, height: 700, velocity: 3 }), { duration: 200, easing: 'cubic-bezier(0.333, 0.333, 0.667, 0.667)' });
	assert.match(read('../www/script.js'), /enableModals\(\);[\s\S]*enableSheetGestures\(\);/);
	assert.match(read('../www/style.css'), /@property --sheet-drag \{ syntax: '<number>'; inherits: false; initial-value: 0; \}/);
	// Una finestra tolta dalla pagina mentre è aperta non deve bloccare Indietro né lo scorrimento.
	assert.match(read('../www/assets/js/modals.js'), /dialog\.open && dialog\.isConnected/);
});

test('keeps unsaved viewings and notes until they are saved, deleted or discarded', () => {
	const storage = new Map();
	const previous = { localStorage: globalThis.localStorage, FormData: globalThis.FormData };
	globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) };
	globalThis.FormData = class { constructor(form) { this.form = form; } entries() { return Object.entries(this.form.values); } };
	const form = (key, values, content = '') => ({ dataset: { draftKey: key }, values, editor: { innerHTML: content }, querySelector() { return this.editor; } });
	try {
		const fresh = form('new:tt1', { rating: '', place: 'Divano', removeFromWatchlist: 'on' });
		rememberForm(fresh);
		queueDraft(fresh);
		flushDrafts();
		assert.equal(hasDraft('new:tt1'), false, 'un modulo non toccato non lascia bozze');
		fresh.values = { rating: '7.5', place: 'Cinema', removeFromWatchlist: 'on' };
		fresh.editor.innerHTML = '<p>Bella</p>';
		queueDraft(fresh);
		flushDrafts();
		assert.deepEqual(getDraft('new:tt1'), { fields: { rating: '7.5', place: 'Cinema' }, content: '<p>Bella</p>' });
		// Riaperto con la bozza e riportato com'era: la bozza sparisce.
		const again = form('new:tt1', { rating: '', place: 'Divano' });
		inheritForm(again, fresh);
		queueDraft(again);
		flushDrafts();
		assert.equal(hasDraft('new:tt1'), false);
		// Salvata o scartata mentre un salvataggio era in attesa.
		queueDraft(fresh);
		clearDraft('new:tt1');
		flushDrafts();
		assert.equal(storage.has(DRAFTS_KEY), false);
		storage.set(DRAFTS_KEY, '{rotto');
		assert.equal(hasDraft('new:tt1'), false);
	} finally {
		Object.assign(globalThis, previous);
	}
	// Nel diario la matita di una visione con una bozza ha il puntino.
	const movie = { id: 'tt1', title: 'Alien' };
	const rows = draft => makeViews({ getData: () => ({ upcoming: null, movies: [], viewings: [{ id: 'v1', movieId: 'tt1', date: '2026-10-20', rating: 7, movie }] }), hasViewingDraft: () => draft }).renderDiaryRows();
	assert.match(rows(true), /viewing-edit has-review-draft"/);
	assert.doesNotMatch(rows(false), /has-review-draft/);
});

test('remembers the Hypometro of a title once it is seen, and compares it with the rating', async () => {
	const store = freshStore();
	const film = (id, title) => ({ id, title, year: '2000', type: 'movie' });
	await store.addToWatchlist([film('tt1', 'Alfa'), film('tt2', 'Beta'), film('tt3', 'Gamma')]);
	await store.setHype('tt1', 5);
	await store.setHype('tt2', 0);
	await store.addViewing({ movieId: 'tt1', date: '2026-11-01', rating: 4, notes: '' }, { removeFromWatchlist: true });
	await store.addViewing({ movieId: 'tt2', date: '2026-11-02', rating: 9, notes: '' }, { removeFromWatchlist: true });
	await store.addViewing({ movieId: 'tt3', date: '2026-11-03', rating: 7, notes: '' }, { removeFromWatchlist: true });
	const data = buildAppData(await store.loadAll());
	assert.deepEqual(data.viewings.map(viewing => [viewing.movie.title, viewing.movie.seen_hype]).sort(), [['Alfa', 5], ['Beta', 0], ['Gamma', null]]);
	const stats = computeStats(data, { today: '2026-11-23' });
	assert.equal(stats.hype.length, 2, 'chi non aveva un voto nell’Hypometro resta fuori');
	assert.deepEqual([stats.surprise.movie.title, stats.letdown.movie.title], ['Beta', 'Alfa']);
	// Il backup e il suo ripristino lo portano con sé.
	const copy = freshStore();
	await copy.restoreData(await store.exportData(), { mode: 'merge' });
	assert.equal((await copy.loadAll()).movies.get('tt1').seenHype, 5);
	await copy.restoreData(await store.exportData(), { mode: 'merge' });
	assert.equal((await copy.loadAll()).movies.get('tt1').seenHype, 5, 'anche unendo due volte');
});

test('marks a future evening as seen with the date of today', async () => {
	const store = freshStore();
	await store.addToWatchlist([{ id: 'tt1', title: 'Alfa', year: '2000', type: 'movie' }]);
	await store.savePlanned({ date: '2026-12-30', movieIds: ['tt1'] });
	await store.completePlanned('2026-12-23');
	const state = await store.loadAll();
	assert.deepEqual(state.viewings.map(viewing => [viewing.movieId, viewing.date]), [['tt1', '2026-12-23']]);
	assert.deepEqual([state.planned, state.watchlist.length], [null, 0]);
});

test('home picks three random films to vote and keeps them until you come back', () => {
	const viewing = (id, title, date, rating = null) => ({ id: `v-${id}-${date}`, movieId: id, date, rating, movie: { id, title, year: 2000 } });
	const viewings = [viewing('tt5', 'Eraserhead', '2026-06-01'), viewing('tt4', 'Dune', '2026-06-01'), viewing('tt3', 'Cube', '2026-06-01'), viewing('tt2', 'Brazil', '2026-05-01'), viewing('tt1', 'Alien', '2026-05-01', 8), viewing('tt6', 'Fargo', '2026-04-01')];
	const data = { upcoming: null, movies: [], viewings };
	let next = 0.99;
	const views = makeViews({ getData: () => data, random: () => next });
	const section = title => { const html = views.renderHome(); const start = html.indexOf(`>${title}<`); return start < 0 ? [] : [...html.slice(start, html.indexOf('</section>', start)).matchAll(/home-mini-title">([^<(]+) \(2000\)/g)].map(match => match[1]); };
	const first = section('Da votare');
	assert.equal(first.length, 3);
	assert.ok(!first.includes('Alien'), 'solo i film senza voto');
	next = 0;
	assert.deepEqual(section('Da votare'), first, 'agli altri render la scelta resta la stessa');
	// Un titolo già in "Da votare" non si ripete in "Visti di recente".
	assert.ok(section('Visti di recente').every(title => !first.includes(title)));
	views.resetHomePicks();
	assert.notDeepEqual(section('Da votare'), first);
	assert.match(read('../www/script.js'), /addEventListener\('hashchange'[\s\S]*?resetHomePicks\(\)/);
});

test('home shows random titles to watch each visit, or the most awaited when the Hypometro has votes', () => {
	const movie = (index, votes = 0) => ({ id: `tt${index}`, title: `Titolo ${index}`, year: 2000, added_at: `2026-01-${String(index).padStart(2, '0')}`, votes: votes ? { total: votes, count: 1 } : { total: 0, count: 0 }, hype: votes || null });
	const data = { upcoming: null, movies: Array.from({ length: 12 }, (_, index) => movie(index + 1)), viewings: [] };
	// Numeri a caso ma ripetibili.
	let seed = 7;
	const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
	const views = makeViews({ getData: () => data, random });
	const carousel = () => {
		const html = views.renderHome();
		const start = html.indexOf('home-section-carousel');
		return { title: (html.slice(start).match(/home-section-title">([^<]+)</) || [])[1], titles: [...html.slice(start, html.indexOf('</section>', start)).matchAll(/home-poster-card-title">Titolo (\d+)/g)].map(match => Number(match[1])) };
	};
	const first = carousel();
	assert.equal(first.title, 'Da vedere');
	assert.equal(first.titles.length, 8);
	assert.notDeepEqual(first.titles, [12, 11, 10, 9, 8, 7, 6, 5], 'non gli ultimi aggiunti: a caso');
	assert.equal(new Set(first.titles).size, 8, 'senza doppioni');
	assert.deepEqual(carousel().titles, first.titles, 'agli altri render la scelta resta la stessa');
	// Un titolo che esce dalla watchlist lascia il posto a un altro; gli altri restano dove sono.
	data.movies = data.movies.filter(item => item.id !== `tt${first.titles[0]}`);
	const after = carousel().titles;
	assert.deepEqual(after.slice(0, 7), first.titles.slice(1));
	assert.equal(after.length, 8);
	// Tornando sulla Home, un'altra scelta.
	views.resetHomePicks();
	assert.notDeepEqual(carousel().titles, after);
	// Con i voti nell'Hypometro: i più attesi, dal voto più alto.
	data.movies = [...data.movies, movie(20, 3), movie(21, 5)];
	assert.deepEqual(carousel(), { title: 'I più attesi', titles: [21, 20] });
});

test('the zoom of the scatter charts stays inside the data and keeps the focus point still', async () => {
	const { chartScale, HYPE_FULL_VIEW, HYPE_MAX_ZOOM, hypeGridHtml, hypeShifts, panView, viewZoom, zoomView } = await import('../www/assets/js/hype-zoom.js');
	const close = (actual, expected) => Object.keys(expected).forEach(key => assert.ok(Math.abs(actual[key] - expected[key]) < 1e-9, `${key}: ${actual[key]} ≠ ${expected[key]}`));
	close(zoomView(HYPE_FULL_VIEW, 2), { x0: 1.25, x1: 3.75, y0: 2.5, y1: 7.5 });
	assert.equal(viewZoom(zoomView(HYPE_FULL_VIEW, 100)), HYPE_MAX_ZOOM);
	close(zoomView(HYPE_FULL_VIEW, 2, 0, 0), { x0: 0, x1: 2.5, y0: 0, y1: 5 });
	close(panView(zoomView(HYPE_FULL_VIEW, 2), 5, -5), { x0: 0, x1: 2.5, y0: 0, y1: 5 });
	assert.deepEqual(hypeShifts([{ x: 3, y: 7 }, { x: 3.1, y: 7.5 }, { x: 1, y: 2 }]), [-0.5, 0.5, 0], 'due film vicini si allargano');
	const imdb = chartScale('imdb', 6, 8);
	assert.deepEqual(imdb.columns(imdb.full).map(column => column.label), ['6', '6,5', '7', '7,5', '8']);
	assert.match(hypeGridHtml(imdb.full, imdb), /come IMDb/);
});

test('statistics compare my ratings with IMDb once there are enough titles, and escape names', () => {
	const viewings = Array.from({ length: 6 }, (_, index) => ({ id: `v${index}`, movieId: `tt${index}`, date: `2026-10-0${index + 1}`, rating: index + 4, movie: { id: `tt${index}`, title: `<b>Film ${index}`, year: '2000', type: 'movie', has_details: true, imdb_rating: '7.0', genre: 'Horror', director: 'A <i>' } }));
	const stats = computeStats({ viewings, movies: [] }, { today: '2026-11-23' });
	assert.equal(stats.imdb.length, 6);
	assert.deepEqual([stats.imdbLoved.movie.title, stats.imdbPanned.movie.title], ['<b>Film 5', '<b>Film 0']);
	const html = renderStats({ viewings, movies: [] }, { today: '2026-11-23' });
	assert.match(html, /Io e IMDb/);
	assert.match(html, /I più amati/);
	assert.doesNotMatch(html, /<b>Film|A <i>/);
	const styles = read('../www/style.css');
	for (const name of new Set([...html.matchAll(/class="(scatter-[a-z-]+)/g)].map(match => match[1]))) assert.ok(styles.includes(`.${name}`), `Regola mancante: .${name}`);
});

test('splits each font so that every letter comes from one file, and preloads only the everyday ones', () => {
	const faces = [...read('../www/style.css').matchAll(/@font-face \{ font-family: '([^']+)'; src: url\('([^']+)'\)[^}]*font-style: (\w+);[^}]*unicode-range: ([^;]+);/g)];
	assert.equal(faces.length, 9);
	const letters = new Map();
	for (const [, family, file, style, ranges] of faces) {
		assert.ok(existsSync(new URL(`../www/${file}`, import.meta.url)), `Font mancante: ${file}`);
		for (const range of ranges.split(', ')) {
			const [from, to = from] = range.slice(2).split('-').map(code => parseInt(code, 16));
			for (let code = from; code <= to; code += 1) {
				const key = `${family} ${style} ${code}`;
				assert.ok(!letters.has(key), `${file} e ${letters.get(key)} hanno tutti e due U+${code.toString(16)}`);
				letters.set(key, file);
			}
		}
	}
	const preloads = [...read('../www/index.html').matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map(match => match[1]);
	assert.deepEqual(preloads, ['assets/fonts/inter/inter-base.woff2', 'assets/fonts/bricolage/bricolage-700-base.woff2']);
	assert.doesNotMatch(read('../www/style.css') + read('../www/assets/js/share.js'), /Spectral|Montserrat/);
});

test('skips off-screen rows and keeps their heights when a list is redrawn', async () => {
	const { redrawKeepingHeights } = await import('../www/assets/js/kept-heights.js');
	const styles = read('../www/style.css');
	assert.match(styles, /\.movie-list\[data-view="list"\] > \.movie-row \{ content-visibility: auto;/);
	assert.match(styles, /\.archive-entry\[data-archive-entry\] \{ content-visibility: auto;/);
	const row = (movieId, height) => ({ dataset: { movieId }, style: {}, getBoundingClientRect: () => ({ height }) });
	const previous = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
	let list = [row('tt1', 111), row('tt2', 131.5)];
	globalThis.document = { querySelectorAll: () => list };
	globalThis.getComputedStyle = () => ({ paddingTop: '10px', paddingBottom: '10px', borderTopWidth: '1px', borderBottomWidth: '0px' });
	try {
		redrawKeepingHeights(() => { list = [row('tt2', 111), row('tt3', 111)]; });
	} finally {
		for (const [name, value] of Object.entries(previous)) {
			if (value === undefined) delete globalThis[name];
			else globalThis[name] = value;
		}
	}
	assert.deepEqual(list.map(item => item.style.containIntrinsicBlockSize), ['auto 110.5px', undefined]);
});

test('uses only defined design tokens and never makes the page wider than the screen with hidden fields', () => {
	const styles = read('../www/style.css');
	const defined = new Set([...styles.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(match => match[1]));
	// Le variabili impostate dagli script o nel markup (style="--…").
	const sources = [read('../www/script.js'), ...['views', 'diary-view', 'stats-ui', 'hype-zoom', 'sheet-gestures', 'cats', 'dialogs', 'watchlist', 'randomizer', 'series-ui', 'movie-info', 'modals', 'lightbox-zoom', 'components'].map(name => read(`../www/assets/js/${name}.js`))].join('\n');
	const missing = [...new Set([...styles.matchAll(/var\((--[a-z0-9-]+)\)/g)].map(match => match[1]))].filter(name => !defined.has(name) && !sources.includes(name));
	assert.deepEqual(missing, []);
	assert.match(styles, /\.custom-select-native \{[^}]*width: 1px !important;/);
});

test('keeps every page heading below the Android status bar, with buttons or under the key notice too', () => {
	const styles = read('../www/style.css');
	// Le intestazioni con pulsanti hanno una regola più specifica: il margine va dato anche a loro.
	assert.match(styles, /\.page-heading, \.page-heading\.with-actions \{ position: sticky;[^}]*padding-top: calc\(8px \+ env\(safe-area-inset-top\)\);/);
	assert.match(styles, /\.mode-banner:not\(\[hidden\]\) \+ #app \.page-heading \{ margin-top: calc\(-1 \* env\(safe-area-inset-top\)\); \}/);
});

test('hides the bottom bar only while the phone keyboard is open', async () => {
	const { keyboardOpen } = await import('../www/assets/js/keyboard.js');
	assert.equal(keyboardOpen({ full: 781, height: 496, writing: true }), true);
	assert.equal(keyboardOpen({ full: 781, height: 781, writing: true }), false, 'tastiera chiusa con Indietro, campo ancora attivo');
	assert.equal(keyboardOpen({ full: 781, height: 496, writing: false }), false);
	assert.equal(keyboardOpen({ full: 781, height: 725, writing: true }), false, 'la barra dell’indirizzo di un browser non è una tastiera');
	const styles = read('../www/style.css');
	assert.match(styles, /\.keyboard-open \.touch-nav \{ display: none; \}/);
	assert.match(styles, /\.poster-lightbox-close, \.poster-lightbox-download \{ position: fixed; top: calc\(max\(20px, env\(safe-area-inset-top\)/);
});

test('makes image files without canvas.toBlob, which stalls in a just opened WebView', async () => {
	const { canvasBlob } = await import('../www/assets/js/canvas-blob.js');
	const blob = canvasBlob({ toDataURL: (type, quality) => `data:${type};base64,${btoa(`img${quality}`)}` }, 'image/jpeg', 0.85);
	assert.equal(blob.type, 'image/jpeg');
	assert.equal(await blob.text(), 'img0.85');
	assert.equal(canvasBlob({ toDataURL: () => 'data:,' }), null, 'canvas vuoto');
	for (const file of ['share', 'feedback']) assert.doesNotMatch(read(`../www/assets/js/${file}.js`), /\.toBlob\(/);
});

test('"Stai guardando" follows the watchlist search', () => {
	const watching = ['Severance', 'Dark'].map((title, index) => ({ movie: { id: `tt${index}`, title, type: 'series' }, next: { s: 1, e: 1 }, remaining: 3, status: 'watching', seasons: { list: [{ n: 1, episodes: 3, titles: ['', '', ''], source: 'omdb' }] } }));
	const html = query => makeViews({ getData: () => ({ upcoming: null, movies: [], viewings: [], watching }), getWatchlistQuery: () => query }).renderWatchingMatches();
	assert.match(html(''), /Severance[\s\S]*Dark/);
	assert.match(html('sever'), /Severance/);
	assert.doesNotMatch(html('sever'), /Dark/);
	assert.equal(html('solaris'), '');
});

test('counts the hours of a series in episodes, not in diary sessions', () => {
	const series = (id, runtime) => ({ id, title: id, type: 'series', runtime });
	const viewing = (movie, episodes) => ({ movieId: movie.id, movie, scope: 'episodes', date: '2026-12-01', episodes: Array.from({ length: episodes }, (_, index) => ({ s: 1, e: index + 1 })) });
	const stats = computeStats({ viewings: [viewing(series('a', '50 min'), 4), viewing(series('b', null), 3)], movies: [] }, { today: '2026-12-23', kind: 'series' });
	assert.deepEqual([stats.timedUnits, stats.units, stats.episodes], [4, 7, 7]);
});
