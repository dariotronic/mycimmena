// Importazione da IMDb (voti, liste di film visti, watchlist scelti insieme) e film visti senza data.
// Dati inventati: i file veri di chi usa l'app non entrano nel repository.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { BUSY_DAY, busyDays, historyFromCsvs, markedCount, readHistoryFiles, undatedCount, viewingCount, viewingsToImport } from '../www/assets/js/history-import.js';
import { createJob, entriesFromCsv, imdbFacts, imdbFileKind, imdbTitleType, jobSummary, csvRecords, moviesToImport, readWatchlistFiles, runMatching, sortImportFiles } from '../www/assets/js/watchlist-import.js';
import { datesStatus, renderDateChoices, renderImportBody } from '../www/assets/js/import-ui.js';
import { createStore } from '../www/assets/js/store.js';
import { computeStats, statsYears } from '../www/assets/js/stats.js';
import { renderStats } from '../www/assets/js/stats-ui.js';
import { contentType, escapeHtml, meetingMovies, movieName } from '../www/assets/js/domain.js';
import { createViews } from '../www/assets/js/views.js';

const RATINGS_HEAD = 'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors';
const LIST_HEAD = 'Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated';
const rated = (id, rating, date, title, type = 'Film', year = '1990') => `${id},${rating},${date},${title},,u,${type},7,100,${year},Drama,1,${year}-01-01,`;
const listed = (position, id, created, title, { type = 'Film', rating = '', date = '' } = {}) => `${position},${id},${created},${created},,${title},,u,${type},7,100,1990,Drama,1,1990-01-01,,${rating},${date}`;

// Cinque titoli votati lo stesso giorno (un recupero), uno in un giorno qualunque, un episodio che resta fuori.
const RATINGS = [RATINGS_HEAD,
	rated('tt0000001', 8, '2017-06-11', 'Primo'),
	rated('tt0000012', 5, '2017-06-11', 'Dodicesimo'),
	rated('tt0000002', 7, '2017-06-11', 'Una serie', 'Serie TV'),
	rated('tt0000004', 9, '2017-06-11', 'Quarto'),
	rated('tt0000005', 6, '2017-06-11', 'Quinto', 'Film per la TV'),
	rated('tt0000006', 10, '2021-03-05', 'Sesto', 'Mini serie TV'),
	rated('tt0000003', 7, '2017-06-11', 'Un episodio', 'Episodio TV')
].join('\n');
// La lista "watched": quasi tutti votati; uno senza voto, messo nella lista il 12.
const SEEN_LIST = [LIST_HEAD,
	listed(1, 'tt0000001', '2017-06-11', 'Primo', { rating: '8', date: '2017-06-11' }),
	listed(2, 'tt0000004', '2017-06-11', 'Quarto', { rating: '9', date: '2017-06-11' }),
	listed(3, 'tt0000007', '2017-06-12', 'Settimo')
].join('\n');
// La Watchlist: uno già votato (visto), un gioco che non è un titolo da guardare.
const WATCHLIST = [LIST_HEAD,
	listed(1, 'tt0000008', '2023-02-01', 'Ottavo'),
	listed(2, 'tt0000009', '2023-02-02', 'Nono', { type: 'Serie TV' }),
	listed(3, 'tt0000004', '2023-02-03', 'Quarto', { rating: '9', date: '2017-06-11' }),
	listed(4, 'tt0000010', '2023-02-04', 'Un gioco', { type: 'Videogioco' })
].join('\n');
const fileOf = (name, text) => {
	const bytes = new TextEncoder().encode(text);
	return { name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
};

// Uno zip minimo come quello di Letterboxd.
function zipOf(name, files) {
	const parts = [];
	const centrals = [];
	let offset = 0;
	for (const [entry, content] of Object.entries(files)) {
		const nameBytes = Buffer.from(entry);
		const raw = Buffer.from(content);
		const data = deflateRawSync(raw);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBytes.length, 26);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
		parts.push(local, nameBytes, data);
		centrals.push(central, nameBytes);
		offset += local.length + nameBytes.length + data.length;
	}
	const size = centrals.reduce((sum, part) => sum + part.length, 0);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
	const bytes = new Uint8Array(Buffer.concat([...parts, ...centrals, end]));
	return { name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
}

const TITLES = { tt0000001: 'Primo', tt0000012: 'Dodicesimo', tt0000002: 'Una serie', tt0000004: 'Quarto', tt0000005: 'Quinto', tt0000006: 'Sesto', tt0000007: 'Settimo' };
const SERIES = new Set(['tt0000002', 'tt0000006']);
async function matchedJob(parsed) {
	const job = { ...createJob(parsed), kind: 'diary' };
	await runMatching(job, { search: async id => [{ id, title: TITLES[id], year: '1990', type: SERIES.has(id) ? 'series' : 'movie', poster: '', stars: '' }], wait: async () => {} });
	return job;
}

test('reads the IMDb title types in Italian too', () => {
	const types = ['Film', 'Movie', 'Corto', 'Film per la TV', 'Speciale TV', 'Video', 'Serie TV', 'Mini serie TV', 'TV Mini Series', 'TV Series', 'Episodio TV', 'TV Episode', 'Videogioco', 'Video Game', 'Podcast Series'];
	assert.deepEqual(types.map(imdbTitleType), ['movie', 'movie', 'movie', 'movie', 'movie', 'movie', 'series', 'series', 'series', 'series', 'episode', 'episode', 'other', 'other', 'other']);
	assert.equal(contentType({ qid: 'tvSpecial' }), 'movie', 'gli speciali TV, nelle ricerche su IMDb');
});

test('tells the IMDb files apart by their content: ratings, a list of seen films, a watchlist', () => {
	const kind = text => {
		const { columns, rows } = csvRecords(text);
		return imdbFileKind(columns, rows);
	};
	assert.equal(kind(RATINGS), 'ratings');
	assert.equal(kind(SEEN_LIST), 'seen', 'due titoli su tre con il voto');
	assert.equal(kind(WATCHLIST), 'watchlist', 'uno su quattro con il voto');
	assert.equal(kind('Date,Name,Year,Letterboxd URI\n2024-01-01,X,2000,u'), null);
	// Nella watchlist i voti e le liste di film visti non entrano, e lo si dice.
	assert.throws(() => entriesFromCsv(RATINGS), /file dei voti di IMDb: va nel diario/);
	assert.throws(() => entriesFromCsv(SEEN_LIST), /quasi tutti i titoli hanno il tuo voto/);
	const { source, entries } = entriesFromCsv(WATCHLIST);
	assert.equal(source, 'imdb');
	assert.deepEqual(entries.map(entry => [entry.imdbId, entry.type, Boolean(entry.seen)]), [['tt0000008', 'movie', false], ['tt0000009', 'series', false], ['tt0000004', 'movie', true]], 'il gioco resta fuori');
	// Gli altri hanno già l'id: entrano come nel file, senza cercarli. Un titolo con il tuo voto l'hai già visto: non
	// va nella watchlist.
	const job = createJob({ source, entries });
	assert.deepEqual(job.items.map(item => item.status), ['matched', 'matched', 'seen']);
	assert.equal(jobSummary(job).seen, 1);
	assert.equal(jobSummary(job).pending, 0);
	const html = renderImportBody({ job, phase: 'idle' });
	assert.match(html, /2 titoli, 1 già visto, lasciato fuori/);
	assert.match(html, /Entrano subito, con i titoli del file\. Locandine e attori arrivano dopo/);
	assert.match(html, /<summary><span>I titoli \(2\)<\/span>/);
	assert.deepEqual(moviesToImport(job).map(movie => [movie.id, movie.title, movie.fileTitle, movie.lookup, movie.facts.genre, movie.facts.runtime]), [['tt0000008', 'Ottavo', 'Ottavo', true, 'Drama', '100 min'], ['tt0000009', 'Nono', 'Nono', true, 'Drama', '100 min']]);
});

test('merges the IMDb ratings and the lists of seen films into one viewing per title, with the dates marked', () => {
	const watchlistToo = { text: WATCHLIST, name: '0b9c-uuid.csv' };
	const { source, entries } = historyFromCsvs([{ text: RATINGS, name: 'a1f2.csv' }, { text: SEEN_LIST, name: 'c3d4.csv' }, watchlistToo]);
	assert.equal(source, 'imdb');
	assert.deepEqual(entries.map(entry => [entry.imdbId, entry.type]), [['tt0000001', 'movie'], ['tt0000012', 'movie'], ['tt0000002', 'series'], ['tt0000004', 'movie'], ['tt0000005', 'movie'], ['tt0000006', 'series'], ['tt0000007', 'movie']], 'niente episodi, niente doppioni, la watchlist scelta insieme si lascia stare');
	assert.deepEqual(entries[0].viewings, [{ date: '2017-06-11', rating: 8, notes: '', marked: true }]);
	assert.deepEqual(entries.at(-1).viewings, [{ date: '2017-06-12', rating: null, notes: '', marked: true }], 'dalla lista, senza voto: la data in cui ci è entrato');
	// Da sola, una watchlist nel diario non va.
	assert.throws(() => historyFromCsvs([watchlistToo]), /watchlist di IMDb/);
});

test('finds the catch-up days and lets the user keep the dates day by day', async () => {
	const job = await matchedJob(historyFromCsvs([{ text: RATINGS }, { text: SEEN_LIST }]));
	assert.equal(viewingCount(job), 7);
	assert.equal(markedCount(job), 7);
	assert.equal(BUSY_DAY, 5);
	assert.deepEqual(busyDays(job), [{ date: '2017-06-11', count: 5, titles: ['Primo', 'Dodicesimo', 'Una serie', 'Quarto', 'Quinto'] }], 'cinque o più titoli lo stesso giorno');
	const dates = () => viewingsToImport(job).map(item => [item.movie.id, item.viewings[0].date]);
	// Di partenza: senza data i titoli del giorno affollato, con la data gli altri.
	assert.deepEqual(dates(), [['tt0000001', null], ['tt0000012', null], ['tt0000002', null], ['tt0000004', null], ['tt0000005', null], ['tt0000006', '2021-03-05'], ['tt0000007', '2017-06-12']]);
	assert.equal(undatedCount(job), 5);
	const [first, , series] = viewingsToImport(job);
	assert.deepEqual(first.viewings, [{ date: null, rating: 8, notes: '' }], 'il segno "marked" non si salva');
	assert.deepEqual(series.viewings, [{ date: null, rating: 7, notes: '', scope: 'series', round: 1 }]);
	const html = renderDateChoices(job);
	// In evidenza cosa fare, sotto il perché.
	assert.match(html, /class="import-callout"[\s\S]*<strong>Accendi solo i giorni in cui li hai visti davvero<\/strong>: gli altri titoli restano senza data\.[\s\S]*IMDb dà il giorno del voto, non quello della visione\. In 1 giorno hai votato 5 o più titoli insieme: li avrai recuperati\./);
	// Ogni giorno affollato: il foglietto del calendario, quanti titoli, l'interruttore (spento) e i primi titoli.
	assert.match(html, /<h3>Il giorno affollato<\/h3>/);
	assert.match(html, /<b>11<\/b><small>giu<\/small><small>2017<\/small>[\s\S]*<strong>5 titoli<\/strong>[\s\S]*<input class="import-switch" type="checkbox" role="switch" aria-label="11 giugno 2017, 5 titoli: li ho visti quel giorno" data-import-keep-day="2017-06-11">/);
	assert.match(html, /<span class="import-day-preview">Primo, Dodicesimo, Una serie e altri 2<\/span>[\s\S]*<p>Primo, Dodicesimo, Una serie, Quarto, Quinto<\/p>/);
	assert.match(html, /<strong>Gli altri giorni<\/strong><small>2 titoli, al massimo 4 per giorno[^<]*<\/small>[\s\S]*data-import-keep-other checked>/);
	assert.doesNotMatch(html, /data-import-days/, 'con un giorno solo niente "Tutti con la data"');
	// Sotto, la barra: quante visioni tengono la data.
	assert.match(html, /data-import-dates-bar style="width: 28\.6%"[\s\S]*data-import-dated>2<\/b> con la data[\s\S]*data-import-undated>5<\/b> senza/);
	assert.match(html, /data-import-dates-status>Così 2 visioni hanno la data e 5 restano senza/);
	// Quel giorno li ho visti davvero: tengono la data.
	job.keepDays = { '2017-06-11': true };
	assert.ok(dates().every(([, date]) => date));
	assert.equal(datesStatus(job), 'Così tutte le visioni hanno la loro data.');
	assert.match(renderDateChoices(job), /data-import-keep-day="2017-06-11" checked/);
	// Tolte anche le altre: tutti visti senza data.
	job.keepDays = {};
	job.keepOtherDays = false;
	assert.ok(dates().every(([, date]) => date === null));
	assert.equal(undatedCount(job), 7);
	assert.equal(datesStatus(job), 'Così tutte le visioni restano senza data: stanno in fondo al diario e contano solo nelle statistiche di sempre.');
	assert.match(renderImportBody({ job, phase: 'idle' }), /class="import-dates"[\s\S]*Importa 7 visioni/);
	// Senza giorni affollati: una spunta sola, già messa.
	const calm = await matchedJob(historyFromCsvs([{ text: [RATINGS_HEAD, rated('tt0000001', 8, '2017-06-11', 'Primo'), rated('tt0000006', 10, '2021-03-05', 'Sesto')].join('\n') }]));
	assert.deepEqual(busyDays(calm), []);
	assert.match(renderDateChoices(calm), /<strong>Tieni le date<\/strong><small>2 titoli: spegni se non sono i giorni in cui li hai visti<\/small>[\s\S]*data-import-keep-other checked>/);
	assert.doesNotMatch(renderDateChoices(calm), /giorn[oi] affollat/);
	assert.ok(viewingsToImport(calm).every(item => item.viewings[0].date));
	// Più giorni affollati: "Tutti con la data" e "Tutti senza".
	const many = [RATINGS_HEAD, ...Array.from({ length: 10 }, (_, index) => rated(`tt00001${String(index).padStart(2, '0')}`, 7, index < 5 ? '2018-01-01' : '2018-02-02', `T${index}`))].join('\n');
	const crowded = await matchedJob(historyFromCsvs([{ text: many }]));
	assert.match(renderDateChoices(crowded), /<h3>2 giorni affollati<\/h3>[\s\S]*data-import-days="all">Tutti con la data[\s\S]*data-import-days="none">Tutti senza/);
	assert.doesNotMatch(renderDateChoices(crowded), /data-import-keep-other/, 'non ci sono altri giorni');
	// Un diario vero (Letterboxd, con le date di visione) non chiede niente.
	const diary = await matchedJob({ source: 'letterboxd', entries: [{ imdbId: 'tt0000001', title: 'Primo', year: '1990', type: 'movie', viewings: [{ date: '2024-01-01', rating: 8, notes: '' }] }] });
	assert.equal(renderDateChoices(diary), '');
});

test('sorts the files chosen together: watchlist, diary, both in the Letterboxd zip', async () => {
	const ratings = fileOf('a1f2.csv', RATINGS);
	const seen = fileOf('c3d4.csv', SEEN_LIST);
	const watchlist = fileOf('0b9c.csv', WATCHLIST);
	const other = fileOf('spesa.csv', 'pane,latte\n1,2');
	const zip = zipOf('letterboxd.zip', { 'watchlist.csv': 'Date,Name,Year,Letterboxd URI\n2023-01-01,Stalker,1979,u\n', 'diary.csv': 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-11-01,Alien,1979,u,4,,,2024-10-31\n' });
	const watchedCsv = fileOf('watched.csv', 'Date,Name,Year,Letterboxd URI\n2023-01-01,Persona,1966,u\n');
	const sorted = await sortImportFiles([ratings, seen, watchlist, other, zip, watchedCsv]);
	assert.deepEqual(sorted.watchlist.map(file => file.name), ['0b9c.csv', 'letterboxd.zip']);
	assert.deepEqual(sorted.diary.map(file => file.name), ['a1f2.csv', 'c3d4.csv', 'letterboxd.zip', 'watched.csv']);
	assert.deepEqual(sorted.unknown.map(file => file.name), ['spesa.csv']);
	// Più watchlist insieme: i titoli ripetuti da un file all'altro si saltano.
	const again = fileOf('lista.csv', [LIST_HEAD, listed(1, 'tt0000008', '2023-03-01', 'Ottavo'), listed(2, 'tt0000011', '2023-03-02', 'Undicesimo')].join('\n'));
	const job = createJob(await readWatchlistFiles([watchlist, again]));
	assert.deepEqual(job.items.map(item => [item.imdbId, item.status]), [['tt0000008', 'matched'], ['tt0000009', 'matched'], ['tt0000004', 'seen'], ['tt0000008', 'skipped'], ['tt0000011', 'matched']]);
	// Scelta con i voti, la watchlist lascia fuori anche i titoli visti che non hanno un voto nella watchlist.
	const seenIds = new Set((await readHistoryFiles([ratings, seen])).entries.map(entry => entry.imdbId));
	const withSeen = createJob(await readWatchlistFiles([fileOf('wl.csv', [LIST_HEAD, listed(1, 'tt0000007', '2023-02-01', 'Settimo'), listed(2, 'tt0000008', '2023-02-01', 'Ottavo')].join('\n'))]), { seenIds });
	assert.deepEqual(withSeen.items.map(item => item.status), ['seen', 'matched']);
	const history = await readHistoryFiles([ratings, watchlist]);
	assert.equal(history.entries.length, 6, 'la watchlist scelta con i voti non diventa diario');
	// Watchlist e voti scelti insieme: due passi nella stessa finestra, ognuno con il suo titolo. Il primo dice che i
	// voti vengono dopo, dagli stessi file; nel secondo quanto è entrato con il primo sta in cima, in un riquadro a
	// parte, lontano dal riepilogo dei voti. Non si chiede più "li porto nel diario?".
	const first = renderImportBody({ job: { ...withSeen, kind: 'watchlist' }, chain: { step: 1 } });
	assert.match(first, /<li class="active"><\/li><li><\/li>[\s\S]*Passo 1 di 2<\/p>[\s\S]*Poi diario e voti, dagli stessi file: non serve sceglierli di nuovo\.[\s\S]*<h3 class="import-step-title">Watchlist<\/h3>\s*<p class="import-summary">[\s\S]*data-import-commit/);
	assert.doesNotMatch(first, /import-chain-done/);
	const second = renderImportBody({ job: { ...createJob(await readHistoryFiles([ratings])), kind: 'diary' }, kind: 'diary', chain: { step: 2, done: 'Watchlist importata: 2 titoli.' } });
	assert.match(second, /^\s*<p class="import-chain-done">[\s\S]*Watchlist importata: 2 titoli\.<\/span><\/p>\s*<div class="import-steps">\s*<ol class="import-steps-bar" aria-hidden="true"><li class="done"><\/li><li class="active"><\/li>[\s\S]*Passo 2 di 2<\/p>\s*<\/div>\s*<h3 class="import-step-title">Diario e voti<\/h3>\s*<p class="import-summary">[\s\S]*class="import-dates"[\s\S]*data-import-commit/);
	assert.doesNotMatch(second, /data-import-rest|li porto nel diario/);
	assert.doesNotMatch(renderImportBody({ job: { ...withSeen, kind: 'watchlist' } }), /Passo \d di/, 'con i soli file della watchlist niente passi');
});

test('saves films seen without a date once, and keeps them out of the year counts', async () => {
	const store = createStore({ indexedDB: new IDBFactory(), name: 'undated' });
	const alien = { id: 'tt0078748', title: 'Alien', year: '1979', type: 'movie', has_details: true, runtime: '117 min', genre: 'Horror', director: 'Ridley Scott' };
	const thing = { id: 'tt0084787', title: 'The Thing', year: '1982', type: 'movie', has_details: true, runtime: '109 min', genre: 'Horror', director: 'John Carpenter' };
	const undated = [{ movie: alien, viewings: [{ date: null, rating: 8, notes: '' }] }];
	assert.deepEqual(await store.importViewings(undated), { added: 1, skipped: 0 });
	assert.deepEqual(await store.importViewings(undated), { added: 0, skipped: 1 }, 'due volte senza data: una sola');
	assert.deepEqual(await store.importViewings([{ movie: thing, viewings: [{ date: '2026-03-01', rating: 9, notes: '' }] }]), { added: 1, skipped: 0 });
	assert.deepEqual(await store.importViewings([{ movie: thing, viewings: [{ date: null, rating: 9, notes: '' }] }]), { added: 0, skipped: 1 }, 'già nel diario con la sua data');
	const state = await store.loadAll();
	assert.equal(state.viewings.find(viewing => viewing.movieId === alien.id).date, null);
	// Le visioni di un'importazione entrano una dopo l'altra, nell'ordine del file.
	const many = ['tt0000021', 'tt0000022', 'tt0000023'].map(id => ({ movie: { id, title: id, type: 'movie' }, viewings: [{ date: null, rating: null, notes: '' }] }));
	await store.importViewings(many);
	const order = (await store.loadAll()).viewings.filter(viewing => viewing.movieId.startsWith('tt000002')).sort((first, second) => first.createdAt.localeCompare(second.createdAt)).map(viewing => viewing.movieId);
	assert.deepEqual(order, ['tt0000021', 'tt0000022', 'tt0000023']);

	const viewings = [
		{ movieId: thing.id, movie: thing, date: '2026-03-01', rating: 9 },
		{ movieId: alien.id, movie: alien, date: null, rating: 8 }
	];
	const all = computeStats({ viewings, movies: [] }, { today: '2026-12-25' });
	assert.equal(all.watches, 2, 'di sempre: anche i visti senza data');
	assert.equal(all.rated, 2);
	assert.deepEqual(all.perYear.map(item => [item.key, item.count]), [['2026', 1]]);
	assert.equal(all.perMonth.reduce((sum, item) => sum + item.count, 0), 1);
	const year = computeStats({ viewings, movies: [] }, { year: '2026', today: '2026-12-25' });
	assert.equal(year.watches, 1, 'in un anno: solo quelli con la data');
	assert.deepEqual(statsYears(viewings), ['2026']);
});

test('lists the films seen without a date at the bottom of the diary, and lets the form drop the date', () => {
	const alien = { id: 'tt1', title: 'Alien', year: '1979' };
	const thing = { id: 'tt2', title: 'The Thing', year: '1982' };
	const data = { movies: [], viewings: [
		{ id: 'a', movieId: 'tt2', date: '2026-11-20', movie: thing, notes: '', rating: 9 },
		{ id: 'z', movieId: 'tt3', date: null, movie: { id: 'tt3', title: 'Zodiac', year: '2007' }, notes: '', rating: 7, createdAt: '2026-12-25T10:00:00.001Z' },
		{ id: 'b', movieId: 'tt1', date: null, movie: alien, notes: '', rating: 8, createdAt: '2026-12-25T10:00:00.002Z' }
	] };
	const views = createViews({
		getData: () => data,
		getMovieSearchMode: () => 'watchlist', getMovieSort: () => 'title-asc', getOmdbQuery: () => '', getSelectedMovieId: () => null,
		getWatchlistQuery: () => '', getWatchlistType: () => '',
		contentType, escapeHtml, meetingMovies, movieName,
		emptyState: message => `<div class="empty-state">${message}</div>`,
		formatDate: value => `il ${value}`, infoButton: movie => `<button class="movie-info-trigger" data-movie-id="${movie.id}"></button>`,
		movieDetails: () => '', poster: () => '<img>', selectableMovies: () => data.movies, titleWithInfo: (_movie, title) => title,
		today: () => '2026-11-22'
	});
	const html = views.renderDiaryRows();
	assert.match(html, /data-archive-entry="2026-11-20-1"[\s\S]*class="archive-entry archive-undated" data-archive-entry="senza-data-2"[\s\S]*<h2 class="archive-date">Senza data<\/h2>[\s\S]*data-viewing-id="z"[\s\S]*data-viewing-id="b"/, 'nell\'ordine in cui sono entrati');
	assert.doesNotMatch(html, /il null|undefined/);
	const form = views.renderViewingForm({ movie: alien, viewing: data.viewings[2] });
	assert.match(form, /data-clearable="true"[^>]*data-placeholder="Senza data: non ricordo quando"[\s\S]*name="date" value=""/);
	assert.match(views.renderViewingSummary(data.viewings[2]), /Senza data/);
});

test('counts and lists the series that have only a vote, as the IMDb ratings bring them', () => {
	const show = { id: 'tt9', title: 'Una serie', year: '2010', type: 'series' };
	const other = { id: 'tt8', title: 'Altra serie', year: '2012', type: 'series' };
	const film = { id: 'tt7', title: 'Un film', year: '2001', type: 'movie' };
	const viewings = [
		{ id: 's', movieId: 'tt9', movie: show, date: null, scope: 'series', round: 1, rating: 9, notes: '', label: 'Voto alla serie', createdAt: '2026-12-25T10:00:00.001Z' },
		{ id: 'e', movieId: 'tt8', movie: other, date: '2026-11-10', scope: 'episodes', episodes: [{ s: 1, e: 1 }], rating: null, notes: '' },
		{ id: 'v', movieId: 'tt8', movie: other, date: '2026-11-12', scope: 'series', round: 1, rating: 7, notes: '', label: 'Voto alla serie' },
		{ id: 'f', movieId: 'tt7', movie: film, date: '2026-11-20', rating: 8, notes: '' }
	];
	// Statistiche: la serie votata conta tra le serie, anche senza episodi, e il riquadro degli episodi lo dice.
	const series = computeStats({ viewings, movies: [] }, { today: '2026-12-25', kind: 'series' });
	assert.deepEqual([series.series, series.episodes, series.votedOnly], [2, 1, 1]);
	assert.match(renderStats({ viewings, movies: [] }, { today: '2026-12-25', kind: 'series' }), /<span class="stat-value">2<\/span><span class="stat-label">serie diverse<\/span>/);
	assert.match(renderStats({ viewings, movies: [] }, { today: '2026-12-25', kind: 'series' }), /1 serie solo votata, senza episodi/);
	assert.equal(computeStats({ viewings, movies: [] }, { today: '2026-12-25' }).series, 0, 'tra i film le serie non contano');
	const onlyVotes = viewings.filter(viewing => viewing.id === 's');
	assert.doesNotMatch(renderStats({ viewings: onlyVotes, movies: [] }, { today: '2026-12-25', kind: 'series' }), /stats-months|stats-years/, 'niente colonne tutte vuote');
	assert.match(renderStats({ viewings, movies: [] }, { today: '2026-12-25', kind: 'series' }), /stats-months/);
	// Diario per giorno: c'è il voto della serie che ha solo quello (e la ricerca la trova); quello della serie con gli
	// episodi resta nella scheda.
	let query = '';
	const views = createViews({
		getData: () => ({ movies: [], viewings }),
		getDiaryQuery: () => query,
		getMovieSearchMode: () => 'watchlist', getMovieSort: () => 'title-asc', getOmdbQuery: () => '', getSelectedMovieId: () => null,
		getWatchlistQuery: () => '', getWatchlistType: () => '',
		contentType, escapeHtml, meetingMovies, movieName,
		emptyState: message => `<div class="empty-state">${message}</div>`,
		formatDate: value => `il ${value}`, infoButton: movie => `<button class="movie-info-trigger" data-movie-id="${movie.id}"></button>`,
		movieDetails: () => '', poster: () => '<img>', selectableMovies: () => [], titleWithInfo: (_movie, title) => title,
		today: () => '2026-11-22'
	});
	const html = views.renderDiaryRows();
	assert.match(html, /<h2 class="archive-date">Senza data<\/h2>[\s\S]*data-viewing-id="s"/);
	assert.doesNotMatch(html, /data-viewing-id="v"/);
	query = 'una serie';
	assert.match(views.renderDiaryRows(), /data-viewing-id="s"/);
});

test('opens the import window on the matching when the files are already chosen (on the summary for IMDb), and moves on before closing it', async () => {
	// Una pagina finta, quanto basta alla finestra: si segna cosa mostra la prima volta che compare.
	const shown = [];
	const element = () => ({ innerHTML: '', textContent: '', querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });
	const body = element();
	const dialog = { open: false, showModal() { this.open = true; shown.push(body.innerHTML); }, close() { this.open = false; shown.push('chiusa'); } };
	const elements = { 'import-dialog': dialog, 'import-body': body, 'import-title': element(), 'import-close': element() };
	const saved = { document: globalThis.document, Element: globalThis.Element };
	globalThis.document = { getElementById: id => elements[id], visibilityState: 'visible' };
	globalThis.Element = class {};
	try {
		let jobSaved = null;
		const store = {
			getImportJob: async () => jobSaved,
			saveImportJob: async value => { jobSaved = value; },
			clearImportJob: async () => { jobSaved = null; },
			importViewings: async list => ({ added: list.length, skipped: 0 })
		};
		const { createImportUi } = await import('../www/assets/js/import-ui.js');
		const searched = [];
		const ui = createImportUi({
			store, getData: () => ({ movies: [] }), refresh: async () => {}, askConfirmation: async () => true,
			search: async query => { searched.push(query); return [{ id: 'tt0078748', title: 'Alien', year: '1979', type: 'movie', poster: '', stars: '' }]; }, wait: async () => {}
		});
		// Da IMDb c'è già tutto: subito il riepilogo, senza cercare niente.
		await ui.open({ files: [fileOf('a1f2.csv', RATINGS)], kind: 'diary', offerRest: false });
		assert.match(shown[0], /data-import-commit/, 'si apre sul riepilogo');
		assert.doesNotMatch(shown[0], /class="import-progress"|Scegli i file|<h2>Letterboxd<\/h2>/, 'senza abbinamento e senza la scelta del file');
		assert.deepEqual(searched, []);
		// Il riepilogo dice che delle serie arriva solo il voto.
		assert.match(shown[0], /class="import-callout"[\s\S]*<strong>Di 2 serie entra solo il voto<\/strong>: IMDb non dice quali episodi hai visto/);
		// Da Letterboxd si parte dal primo passo del percorso (letterboxd-import.test.js): cosa c'è nel file, senza
		// cercare ancora niente.
		dialog.close();
		shown.length = 0;
		await ui.open({ files: [fileOf('diary.csv', 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-11-01,Alien,1979,u,4,,,2024-10-31\n')], kind: 'diary', offerRest: false });
		assert.match(shown[0], /Passo 1 di \d[\s\S]*Ecco cosa c’è nel file[\s\S]*data-lb-start/, 'si apre sul primo passo');
		assert.doesNotMatch(shown[0], /Scegli i file|<h2>Letterboxd<\/h2>|class="import-progress"/, 'senza la scelta del file e senza abbinamento');
		assert.deepEqual(searched, []);
		// A importazione salvata, prima il passaggio dopo (sotto la finestra ancora aperta), poi la finestra si chiude.
		const source = readFileSync(new URL('../www/assets/js/import-ui.js', import.meta.url), 'utf8');
		assert.match(source, /await Promise\.resolve\(onDone\(\{ kind: 'diary', \.\.\.result \}\)\)\.catch\(showErrorToast\);\s+await finish\(/);
		assert.match(source, /await Promise\.resolve\(onDone\(\{ kind: 'watchlist', count: added\.length \}\)\)\.catch\(showErrorToast\);\s+await finish\(/);
	} finally {
		globalThis.document = saved.document;
		globalThis.Element = saved.Element;
	}
});

test('imports from Settings like the welcome: the chosen service, then the watchlist, then the IMDb ratings chosen with it or how to get them', async () => {
	// La finestra senza file: i passaggi solo per il servizio scelto, e il pulsante dei file giusti. Da IMDb, prima di
	// scegliere: tutti i file insieme.
	const imdb = renderImportBody({ job: null, source: 'imdb' });
	assert.match(imdb, /<h2>Come scaricare il file<\/h2>[\s\S]*Your exports[\s\S]*class="import-callout"[\s\S]*<strong>Scegli tutti i file insieme<\/strong>: la watchlist, i voti e le liste\.[\s\S]*Scegli tutti i file \.csv/);
	assert.doesNotMatch(renderImportBody({ job: null, source: 'letterboxd' }), /Scegli tutti i file insieme/, 'da Letterboxd il file è uno');
	assert.doesNotMatch(imdb, /Letterboxd<\/h2>/);
	assert.match(renderImportBody({ job: null, source: 'letterboxd' }), /Export your data[\s\S]*Scegli il file \.zip/);
	// Nelle Impostazioni si sceglie da dove, come nel benvenuto.
	const settingsView = readFileSync(new URL('../www/assets/js/settings-view.js', import.meta.url), 'utf8');
	assert.match(settingsView, /data-open-import-source="letterboxd">\$\{t\('Da Letterboxd'\)\}[\s\S]*data-open-import-source="imdb">\$\{t\('Da IMDb'\)\}/);

	// Una pagina finta che registra i tocchi e i file scelti, quanto basta alla finestra.
	const listeners = {};
	const element = () => ({ innerHTML: '', textContent: '', querySelector: () => null, querySelectorAll: () => [], addEventListener(type, listener) { listeners[type] = listener; } });
	const body = element();
	const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
	const title = element();
	const elements = { 'import-dialog': dialog, 'import-body': body, 'import-title': title, 'import-close': { addEventListener() {} } };
	const tap = selector => listeners.click({ target: { closest: wanted => (wanted === selector ? {} : null) } });
	const pick = files => listeners.change({ target: { closest: wanted => (wanted === '[data-import-file]' ? { files } : null) } });
	const until = async check => { for (let index = 0; index < 50 && !check(); index += 1) await new Promise(resolve => setTimeout(resolve, 5)); assert.ok(check()); };
	const saved = { document: globalThis.document, Element: globalThis.Element };
	globalThis.Element = class {};
	const { createImportUi } = await import('../www/assets/js/import-ui.js');
	let state = null;
	// La finestra prende i suoi elementi quando nasce; dopo, senza pagina, i toast non si mostrano (toasts.js). Come
	// nell'app, `movies` sono i titoli della watchlist e `viewings` le visioni del diario.
	const makeUi = store => {
		globalThis.document = { getElementById: id => elements[id], visibilityState: 'visible' };
		const ui = createImportUi({ store, getData: () => ({ movies: state.watchlist.map(entry => state.movies.get(entry.movieId)), viewings: state.viewings, settings: {} }), refresh: async () => { state = await store.loadAll(); }, askConfirmation: async () => true });
		globalThis.document = undefined;
		return ui;
	};
	try {
		const store = createStore({ indexedDB: new IDBFactory(), name: 'settings-import' });
		state = await store.loadAll();
		const ui = makeUi(store);
		await ui.open({ source: 'imdb' });
		assert.equal(title.textContent, 'Importa da IMDb');
		assert.match(body.innerHTML, /Scegli tutti i file \.csv/);
		// La sola watchlist: riepilogo, salvataggio, e poi come scaricare i voti (come nel benvenuto).
		pick([fileOf('a1.csv', WATCHLIST)]);
		await until(() => /data-import-commit/.test(body.innerHTML));
		assert.equal(title.textContent, 'Importa watchlist');
		assert.doesNotMatch(body.innerHTML, /data-import-skip/, 'senza i voti non c’è niente a cui saltare');
		await tap('[data-import-commit]');
		assert.ok(dialog.open, 'resta aperta');
		assert.match(body.innerHTML, /<strong>Watchlist importata: 2 titoli\.<\/strong>[\s\S]*<h2>Come scaricare i voti<\/h2>[\s\S]*Scegli i file dei voti \.csv[\s\S]*data-import-close>No, grazie/);
		// I voti scelti da lì vanno nel diario, con la scelta delle date.
		pick([fileOf('b2.csv', RATINGS)]);
		await until(() => /class="import-dates"/.test(body.innerHTML));
		assert.equal(title.textContent, 'Importa diario e voti');
		await tap('[data-import-commit]');
		assert.equal(dialog.open, false, 'finito il diario si chiude');
		assert.equal(state.viewings.length > 0, true);

		// Watchlist e voti scelti insieme: passo 1 la watchlist, passo 2 i voti, nella stessa finestra, senza chiedere.
		const both = createStore({ indexedDB: new IDBFactory(), name: 'settings-import-both' });
		state = await both.loadAll();
		const together = makeUi(both);
		await together.open({ source: 'imdb' });
		pick([fileOf('a1.csv', WATCHLIST), fileOf('b2.csv', RATINGS)]);
		await until(() => /data-import-commit/.test(body.innerHTML));
		assert.equal(title.textContent, 'Importa da IMDb');
		assert.match(body.innerHTML, /Passo 1 di 2[\s\S]*Poi diario e voti, dagli stessi file[\s\S]*>Watchlist<\/h3>/);
		await tap('[data-import-commit]');
		await until(() => /class="import-dates"/.test(body.innerHTML));
		assert.ok(dialog.open, 'resta aperta, sui voti');
		assert.equal(title.textContent, 'Importa da IMDb');
		assert.match(body.innerHTML, /class="import-chain-done">[\s\S]*Watchlist importata: \d+ titol[\s\S]*Passo 2 di 2[\s\S]*>Diario e voti<\/h3>/);
		assert.doesNotMatch(body.innerHTML, /data-import-rest|Scegli i file dei voti|li porto nel diario/);
		await tap('[data-import-commit]');
		assert.equal(dialog.open, false, 'finiti i voti si chiude');
		assert.ok(state.watchlist.length > 0 && state.viewings.length > 0, 'entrati tutti e due');

		// Un titolo già nel diario (da un'importazione di prima, per esempio da Letterboxd) nella watchlist non entra,
		// come quelli votati negli stessi file.
		const seenBefore = createStore({ indexedDB: new IDBFactory(), name: 'settings-import-seen' });
		await seenBefore.importViewings([{ movie: { id: 'tt0000008', title: 'Ottavo', year: '1990', type: 'movie' }, viewings: [{ date: null, rating: 9, notes: '' }] }]);
		state = await seenBefore.loadAll();
		const afterDiary = makeUi(seenBefore);
		await afterDiary.open({ source: 'imdb' });
		pick([fileOf('a1.csv', WATCHLIST)]);
		await until(() => /data-import-commit/.test(body.innerHTML));
		assert.match(body.innerHTML, /<strong>1 titolo, 2 già visti, lasciati fuori\.<\/strong>/);
		await tap('[data-import-commit]');
		assert.deepEqual(state.watchlist.map(entry => entry.movieId), ['tt0000009']);

		// Watchlist e voti scelti insieme: dal riepilogo della watchlist si può saltare dritti ai voti.
		const other = createStore({ indexedDB: new IDBFactory(), name: 'settings-import-skip' });
		state = await other.loadAll();
		const skipping = makeUi(other);
		await skipping.open({ source: 'imdb' });
		pick([fileOf('a1.csv', WATCHLIST), fileOf('b2.csv', RATINGS)]);
		await until(() => /data-import-skip/.test(body.innerHTML));
		await tap('[data-import-skip]');
		await until(() => /class="import-dates"/.test(body.innerHTML));
		assert.equal(state.watchlist.length, 0, 'la watchlist non è entrata');
		assert.equal(await other.getImportJob().then(job => job.kind), 'diary');
	} finally {
		globalThis.document = saved.document;
		globalThis.Element = saved.Element;
	}
});
