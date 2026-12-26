// Importazione guidata da Letterboxd (letterboxd-import.js e i passi in import-ui.js), con uno zip inventato fatto come
// quello di "Export your data": le dimensioni dei file dopo i dati (data descriptor), le cartelle deleted/, orphaned/ e
// likes/, profilo e commenti che restano fuori.
import assert from 'node:assert/strict';
import { crc32, deflateRawSync } from 'node:zlib';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { createLetterboxdJob, diaryView, exportCounts, letterboxdPlan, letterboxdSteps, likedItems, nextStep, previousStep, readLetterboxdExport, searchCounts, wanted } from '../www/assets/js/letterboxd-import.js';
import { busyDays } from '../www/assets/js/history-import.js';
import { resolveDoubt, runMatching } from '../www/assets/js/watchlist-import.js';
import { renderImportBody } from '../www/assets/js/import-ui.js';
import { createStore } from '../www/assets/js/store.js';

const fileOf = (name, text) => {
	const bytes = new TextEncoder().encode(text);
	return { name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
};

// Uno zip come quello di Letterboxd: nell'intestazione di ogni file niente dimensioni (bit 3), che stanno dopo i dati e
// nell'indice centrale.
function letterboxdZip(name, files) {
	const parts = [];
	const centrals = [];
	let offset = 0;
	for (const [entry, content] of Object.entries(files)) {
		const nameBytes = Buffer.from(entry);
		const raw = Buffer.from(content);
		const data = deflateRawSync(raw);
		const crc = crc32(raw);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(0x0808, 6); local.writeUInt16LE(8, 8); local.writeUInt16LE(nameBytes.length, 26);
		const descriptor = Buffer.alloc(16);
		descriptor.writeUInt32LE(0x08074b50, 0); descriptor.writeUInt32LE(crc, 4); descriptor.writeUInt32LE(data.length, 8); descriptor.writeUInt32LE(raw.length, 12);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x0808, 8); central.writeUInt16LE(8, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
		parts.push(local, nameBytes, data, descriptor);
		centrals.push(central, nameBytes);
		offset += local.length + nameBytes.length + data.length + descriptor.length;
	}
	const size = centrals.reduce((sum, part) => sum + part.length, 0);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
	const bytes = new Uint8Array(Buffer.concat([...parts, ...centrals, end]));
	return { name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
}

const FILMS_HEAD = 'Date,Name,Year,Letterboxd URI';
// Un'esportazione inventata. Persona è sia nella watchlist sia tra i visti; il 5 gennaio 2026 cinque film segnati insieme
// (un giorno affollato); Alien ha una visione con voto, recensione e tag; due cuori senza visione (Cléo e Ugetsu), due
// su film visti o nella watchlist.
const EXPORT = {
	'profile.csv': 'Date Joined,Username,Given Name,Family Name,Email Address,Location,Website,Bio,Pronoun,Favorite Films\n2025-01-01,qualcuno,,,,,,,,\n',
	'watchlist.csv': [FILMS_HEAD, '2025-01-10,Stalker,1979,https://boxd.it/w1', '2025-01-11,Ran,1985,https://boxd.it/w2', '2025-02-01,Persona,1966,https://boxd.it/w3'].join('\n'),
	'watched.csv': [FILMS_HEAD, '2025-03-02,Alien,1979,https://boxd.it/f1', '2026-01-05,Solaris,1972,https://boxd.it/f2', '2026-01-05,"Paris, Texas",1984,https://boxd.it/f3', '2026-01-05,Persona,1966,https://boxd.it/w3', '2026-01-05,Playtime,1967,https://boxd.it/f5', '2026-01-05,Il sorpasso,1962,https://boxd.it/f6'].join('\n'),
	'ratings.csv': ['Date,Name,Year,Letterboxd URI,Rating', '2025-03-02,Alien,1979,https://boxd.it/f1,4.5', '2026-01-05,Solaris,1972,https://boxd.it/f2,3', '2026-01-05,"Paris, Texas",1984,https://boxd.it/f3,5'].join('\n'),
	'diary.csv': ['Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date', '2025-03-02,Alien,1979,https://boxd.it/d1,4.5,,"al cinema, con amici",2025-03-01'].join('\n'),
	'reviews.csv': ['Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date', '2025-03-02,Alien,1979,https://boxd.it/d1,4.5,,"Bellissimo.\n\nDa rivedere.","al cinema, con amici",2025-03-01'].join('\n'),
	'comments.csv': 'Date,Content,Comment on\n',
	'deleted/diary.csv': ['Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date', '2025-04-01,Cancellato,2001,https://boxd.it/x1,2,,,2025-04-01'].join('\n'),
	'deleted/reviews.csv': 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n',
	'orphaned/diary.csv': ['Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date', '2025-04-02,Orfano,2002,https://boxd.it/x2,3,,,2025-04-02'].join('\n'),
	'likes/films.csv': [FILMS_HEAD, '2026-02-01,Alien,1979,https://boxd.it/f1', '2026-02-02,Cléo de 5 à 7,1962,https://boxd.it/f7', '2026-02-03,Ran,1985,https://boxd.it/w2', '2026-02-04,Ugetsu,1953,https://boxd.it/f8'].join('\n'),
	'likes/reviews.csv': 'Date,Name,Year,Letterboxd URI\n',
	'likes/lists.csv': 'Date,Name,Letterboxd URI\n'
};

// La ricerca di IMDb, finta: Solaris ha due film con lo stesso nome e anno, poco distanti in popolarità (un dubbio);
// Playtime ha anche un video omonimo (si sceglie il film); Ugetsu non si trova.
const movie = (id, title, year, rank, kind = 'movie') => ({ id, title, year, type: 'movie', kind, rank, poster: '', stars: '' });
const RESULTS = {
	'Stalker 1979': [movie('tt9000001', 'Stalker', '1979', 900)],
	'Ran 1985': [movie('tt9000002', 'Ran', '1985', 800)],
	'Persona 1966': [movie('tt9000003', 'Persona', '1966', 700)],
	'Alien 1979': [movie('tt9000004', 'Alien', '1979', 100)],
	'Solaris 1972': [movie('tt9000005', 'Solaris', '1972', 3000), movie('tt9000015', 'Solaris', '1972', 5000)],
	'Paris, Texas 1984': [movie('tt9000006', 'Paris, Texas', '1984', 600)],
	'Playtime 1967': [movie('tt9000017', 'Playtime', '1967', 90000, 'video'), movie('tt9000007', 'Playtime', '1967', 4000)],
	'Il sorpasso 1962': [movie('tt9000008', 'Il sorpasso', '1962', 5000)],
	'Cléo de 5 à 7 1962': [movie('tt9000009', 'Cléo de 5 à 7', '1962', 6000)]
};
const search = async query => RESULTS[query] || [];

test('reads the whole Letterboxd zip, leaving out deleted and orphaned entries, profile, comments and lists', async () => {
	const parts = await readLetterboxdExport([letterboxdZip('letterboxd-qualcuno-2026-01-06.zip', EXPORT)]);
	assert.deepEqual(Object.keys(parts).sort(), ['diary', 'likes', 'ratings', 'reviews', 'watched', 'watchlist']);
	assert.deepEqual(parts.diary.map(row => row.Name), ['Alien'], 'deleted/ e orphaned/ restano fuori');
	assert.deepEqual(parts.likes.map(row => row.Name), ['Alien', 'Cléo de 5 à 7', 'Ran', 'Ugetsu']);
	assert.equal(parts.watched[2].Name, 'Paris, Texas');
	// Uno zip rifatto, con tutto dentro una cartella: si legge lo stesso (ma non le sottocartelle di prima).
	const nested = Object.fromEntries(Object.entries(EXPORT).map(([path, text]) => [`esportazione/${path}`, text]));
	const again = await readLetterboxdExport([letterboxdZip('rifatto.zip', nested)]);
	assert.deepEqual(again.diary.map(row => row.Name), ['Alien']);
	assert.equal(again.likes.length, 4);
	// I CSV presi uno per uno: la parte dalle colonne, o dal nome per quelli con le stesse colonne (films.csv = i cuori).
	const loose = await readLetterboxdExport([fileOf('films.csv', EXPORT['likes/films.csv']), fileOf('watched.csv', EXPORT['watched.csv']), fileOf('ratings.csv', EXPORT['ratings.csv'])]);
	assert.deepEqual(Object.keys(loose).sort(), ['likes', 'ratings', 'watched']);
	// Niente di Letterboxd: null (il file va all'importazione di IMDb).
	assert.equal(await readLetterboxdExport([fileOf('a1.csv', 'Const,Your Rating,Date Rated,Title\ntt0000001,8,2024-01-01,Primo\n')]), null);
	assert.equal(await readLetterboxdExport([letterboxdZip('altro.zip', { 'foto.txt': 'niente' })]), null);
});

test('one job for the whole export: every film once, with notes and hashtags, likes and the parts to bring', async () => {
	const job = createLetterboxdJob(await readLetterboxdExport([letterboxdZip('l.zip', EXPORT)]), { fileName: 'l.zip', now: new Date('2026-01-06T10:00:00Z') });
	assert.equal(job.kind, 'letterboxd');
	assert.equal(job.step, 'found');
	assert.deepEqual(job.parts, { watchlist: true, diary: true, likes: true });
	assert.deepEqual(job.items.map(item => item.title).sort(), ['Alien', 'Cléo de 5 à 7', 'Il sorpasso', 'Paris, Texas', 'Persona', 'Playtime', 'Ran', 'Solaris', 'Stalker', 'Ugetsu']);
	const alien = job.items.find(item => item.title === 'Alien');
	// Il link è quello del film (dai voti), non quello della visione nel diario; la recensione e i tag nella nota.
	assert.equal(alien.url, 'https://boxd.it/f1');
	assert.deepEqual(alien.viewings, [{ date: '2025-03-01', rating: 9, notes: '<p>Bellissimo.</p><p>Da rivedere.</p><p>#al-cinema #con-amici</p>' }]);
	assert.equal(alien.liked, true);
	const persona = job.items.find(item => item.title === 'Persona');
	assert.equal(persona.inWatchlist, true);
	assert.equal(persona.addedAt, '2025-02-01T12:00:00.000Z');
	assert.deepEqual(persona.viewings, [{ date: '2026-01-05', rating: null, notes: '', marked: true }]);
	assert.equal(job.items.find(item => item.title === 'Cléo de 5 à 7').likedAt, '2026-02-02T12:00:00.000Z');
	assert.deepEqual(exportCounts(job), { watchlist: 3, films: 6, viewings: 6, ratings: 3, notes: 1, likes: 2 });
	// Prima della ricerca: i dubbi non si sanno ancora.
	assert.deepEqual(letterboxdSteps(job), ['found', 'search', 'likes', 'dates', 'summary']);
	assert.deepEqual(searchCounts(job), { total: 10, pending: 10 });
	// Senza i cuori, Cléo e Ugetsu non si cercano; senza diario neanche i film visti (Persona sì: è nella watchlist).
	job.parts = { watchlist: true, diary: false, likes: false };
	assert.deepEqual(job.items.filter(item => wanted(job, item)).map(item => item.title), ['Persona', 'Stalker', 'Ran']);
	assert.deepEqual(letterboxdSteps(job), ['found', 'search', 'summary']);
	assert.throws(() => createLetterboxdJob({ watchlist: [], diary: [] }), /non ci sono film da importare/);
});

test('the guided path: one search for everything, the doubts, the likes, the dates and the summary', async () => {
	const job = createLetterboxdJob(await readLetterboxdExport([letterboxdZip('l.zip', EXPORT)]));
	const searched = [];
	let peak = 0;
	let running = 0;
	await runMatching(job, {
		search: async query => {
			searched.push(query);
			running += 1;
			peak = Math.max(peak, running);
			await new Promise(resolve => setTimeout(resolve, 1));
			running -= 1;
			return search(query);
		},
		wait: async () => {},
		only: item => wanted(job, item),
		parallel: 2
	});
	assert.equal(peak, 2, 'due ricerche alla volta');
	assert.equal(searched.filter(query => query.startsWith('Alien')).length, 1, 'un film in più file si cerca una volta');
	assert.equal(searchCounts(job).pending, 0);
	const byTitle = title => job.items.find(item => item.title === title);
	assert.equal(byTitle('Playtime').movie.id, 'tt9000007', 'il film, non il video omonimo');
	assert.equal(byTitle('Solaris').status, 'doubt');
	assert.deepEqual(byTitle('Solaris').candidates.map(candidate => candidate.id), ['tt9000005', 'tt9000015'], 'dal più popolare');
	assert.equal(byTitle('Ugetsu').status, 'doubt');
	assert.deepEqual(letterboxdSteps(job), ['found', 'search', 'doubts', 'likes', 'dates', 'summary']);
	assert.equal(nextStep(job, 'search'), 'doubts');
	assert.equal(previousStep(job, 'doubts'), 'found', 'tornando indietro la ricerca si salta');

	// I dubbi: Solaris scelto, Ugetsu saltato. Il passo resta, per tornarci.
	resolveDoubt(job, byTitle('Solaris').key, 'tt9000005');
	resolveDoubt(job, byTitle('Ugetsu').key, null);
	assert.ok(letterboxdSteps(job).includes('doubts'));
	let html = renderImportBody({ job: { ...job, step: 'doubts' }, phase: 'idle' });
	assert.match(html, /Passo 3 di 6[\s\S]*Da controllare/, 'senza Ugetsu resta un cuore da sistemare: il passo c’è ancora');
	assert.match(html, /<strong>Solaris<\/strong> \(1972\)<\/p><button class="import-link" type="button" data-lb-open="https:\/\/boxd\.it\/f2">Vedi su Letterboxd/);
	assert.match(html, /import-candidate is-chosen[\s\S]*Solaris \(1972\)[\s\S]*data-lb-change/);
	assert.match(html, /Saltato: resta fuori/);

	// I cuori: solo quelli trovati e senza visione (Cléo); Alien è tra i visti, Ran nella watchlist.
	assert.deepEqual(likedItems(job).map(item => item.title), ['Cléo de 5 à 7']);
	html = renderImportBody({ job: { ...job, step: 'likes' }, phase: 'idle' });
	assert.match(html, /Questo film ha il cuore su Letterboxd[\s\S]*Cléo de 5 à 7 \(1962\)[\s\S]*Resta fuori[\s\S]*data-lb-like="\d+" data-choice="watchlist"[\s\S]*data-choice="diary"/);
	byTitle('Cléo de 5 à 7').choice = 'diary';

	// Le date: cinque film segnati il 5 gennaio sono un giorno affollato, di partenza senza data.
	assert.deepEqual(busyDays(diaryView(job)).map(day => [day.date, day.count]), [['2026-01-05', 5]]);
	html = renderImportBody({ job: { ...job, step: 'dates' }, phase: 'idle' });
	assert.match(html, /Passo 5 di 6[\s\S]*class="import-dates"[\s\S]*data-import-keep-day="2026-01-05"/);

	// Il riepilogo: Ran è già nella tua watchlist, Persona è tra i visti (con il diario non va in watchlist).
	const plan = letterboxdPlan(job, { watchlistIds: new Set(['tt9000002']) });
	assert.deepEqual(plan.watchlist.map(item => [item.id, item.addedAt, item.source]), [['tt9000001', '2025-01-10T12:00:00.000Z', 'letterboxd']]);
	assert.equal(plan.already, 1);
	assert.equal(plan.viewingCount, 7, 'sei film visti e il cuore messo nel diario');
	assert.equal(plan.undated, 6, 'i cinque del giorno affollato e il cuore');
	assert.equal(plan.likedSeen, 1);
	assert.equal(plan.left, 1, 'Ugetsu');
	assert.deepEqual(plan.viewings.find(item => item.movie.id === 'tt9000009').viewings, [{ date: null, rating: null, notes: '' }]);
	// Un film già nel tuo diario (da un'altra importazione) nella watchlist non entra.
	const seenPlan = letterboxdPlan(job, { watchlistIds: new Set(['tt9000002']), seenIds: new Set(['tt9000001']) });
	assert.deepEqual(seenPlan.watchlist, []);
	assert.equal(seenPlan.seen, 1);
	assert.match(renderImportBody({ job: { ...job, step: 'summary' }, phase: 'idle', watchlistIds: new Set(['tt9000002']), seenIds: new Set(['tt9000001']) }), /0 titoli nella watchlist[\s\S]*1 c’era già · 1 già visto, lasciato fuori/);
	html = renderImportBody({ job: { ...job, step: 'summary' }, phase: 'idle', watchlistIds: new Set(['tt9000002']) });
	assert.match(html, /1 titolo nella watchlist[\s\S]*1 c’era già[\s\S]*7 visioni nel diario[\s\S]*6 senza data · 1 dai cuori[\s\S]*1 film resta fuori[\s\S]*data-import-commit/);
	assert.match(html, /Titoli trovati \(9\)[\s\S]*Cléo de 5 à 7/);
	// Un cuore senza scelta resta fuori, anche dall'elenco dei titoli.
	byTitle('Cléo de 5 à 7').choice = null;
	html = renderImportBody({ job: { ...job, step: 'summary' }, phase: 'idle' });
	assert.match(html, /2 film restano fuori/);
	assert.match(html, /Titoli trovati \(8\)/);
	assert.doesNotMatch(html, /<li>Cléo/);
	byTitle('Cléo de 5 à 7').choice = 'diary';
	// Tenendo la data del giorno affollato e mettendo il cuore nella watchlist.
	job.keepDays = { '2026-01-05': true };
	byTitle('Cléo de 5 à 7').choice = 'watchlist';
	const other = letterboxdPlan(job);
	assert.equal(other.undated, 0);
	assert.deepEqual(other.watchlist.map(item => [item.id, item.addedAt]), [['tt9000001', '2025-01-10T12:00:00.000Z'], ['tt9000002', '2025-01-11T12:00:00.000Z'], ['tt9000009', '2026-02-02T12:00:00.000Z']]);
	assert.equal(other.fromLikes, 1);
	assert.ok(letterboxdPlan(job, { seenIds: new Set(['tt9000009']) }).watchlist.some(item => item.id === 'tt9000009'), 'un cuore messo nella watchlist a mano ci va comunque');
	// Senza il diario Persona va nella watchlist, come su Letterboxd.
	job.parts = { ...job.parts, diary: false };
	assert.ok(letterboxdPlan(job).watchlist.some(item => item.id === 'tt9000003'));
});

test('the import window walks the steps and saves everything at the end', async () => {
	// Una pagina finta: i tocchi arrivano con i dati del pulsante (dataset) come nella pagina vera.
	const listeners = {};
	const element = () => ({ innerHTML: '', textContent: '', querySelector: () => null, querySelectorAll: () => [], closest: () => null, addEventListener(type, listener) { listeners[type] = listener; } });
	const body = element();
	const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
	const title = element();
	const elements = { 'import-dialog': dialog, 'import-body': body, 'import-title': title, 'import-close': { addEventListener() {} } };
	const tap = (selector, dataset = {}) => listeners.click({ target: { closest: wanted => (wanted.split(',').map(part => part.trim()).includes(selector) ? { dataset, matches: other => other === selector } : null) } });
	const change = (selector, values) => listeners.change({ target: { closest: wanted => (wanted === selector ? values : null) } });
	const saved = { document: globalThis.document, Element: globalThis.Element };
	globalThis.Element = class {};
	const { createImportUi } = await import('../www/assets/js/import-ui.js');
	const store = createStore({ indexedDB: new IDBFactory(), name: 'letterboxd-guided' });
	let state = await store.loadAll();
	const done = [];
	try {
		globalThis.document = { getElementById: id => elements[id], visibilityState: 'visible' };
		const ui = createImportUi({
			store, search, wait: async () => {}, askConfirmation: async () => true,
			getData: () => ({ movies: state.watchlist.map(entry => state.movies.get(entry.movieId)), settings: {} }),
			refresh: async () => { state = await store.loadAll(); }
		});
		globalThis.document = undefined;
		const job = async () => store.getImportJob();

		// Lo zip scelto: il primo passo, senza cercare niente.
		await ui.open({ files: [letterboxdZip('l.zip', EXPORT)], offerRest: false, afterImport: result => done.push(result) });
		assert.equal(title.textContent, 'Importa da Letterboxd');
		assert.match(body.innerHTML, /Passo 1 di 5[\s\S]*Ecco cosa c’è nel file[\s\S]*data-lb-part="watchlist" checked[\s\S]*data-lb-part="diary" checked[\s\S]*data-lb-part="likes" checked[\s\S]*Cerca 10 film su IMDb/);
		// Senza i cuori i film da cercare sono otto; con tutto spento non si può andare avanti.
		await change('[data-lb-part]', { dataset: { lbPart: 'likes' }, checked: false });
		assert.match(body.innerHTML, /Cerca 8 film su IMDb/);
		assert.equal((await job()).parts.likes, false);
		await change('[data-lb-part]', { dataset: { lbPart: 'likes' }, checked: true });

		// La ricerca, poi da sola al passo dei dubbi.
		await tap('[data-lb-start]');
		assert.equal((await job()).step, 'doubts');
		assert.match(body.innerHTML, /Passo 3 di 6[\s\S]*Da controllare/);
		const items = (await job()).items;
		const key = title => items.find(item => item.title === title).key;
		await tap('[data-import-pick]', { importPick: key('Solaris'), movieId: 'tt9000005' });
		await tap('[data-import-pick]', { importPick: key('Ugetsu'), movieId: '' });
		// "Cambia" riapre la scelta.
		await tap('[data-lb-change]', { lbChange: key('Solaris') });
		assert.equal((await job()).items.find(item => item.title === 'Solaris').status, 'doubt');
		await tap('[data-import-pick]', { importPick: key('Solaris'), movieId: 'tt9000005' });

		// I cuori: Cléo nel diario; toccando di nuovo la scelta si toglie, poi "Tutti nel diario".
		await tap('[data-lb-next]');
		assert.match(body.innerHTML, /I cuori/);
		await tap('[data-lb-like]', { lbLike: key('Cléo de 5 à 7'), choice: 'diary' });
		assert.match(body.innerHTML, /Va nel diario, visto senza data/);
		await tap('[data-lb-like]', { lbLike: key('Cléo de 5 à 7'), choice: 'diary' });
		assert.match(body.innerHTML, /Resta fuori/);
		await tap('[data-lb-likes-all]', { lbLikesAll: 'diary' });
		assert.equal((await job()).items.find(item => item.title === 'Cléo de 5 à 7').choice, 'diary');

		// Le date: il giorno affollato tiene la data.
		await tap('[data-lb-next]');
		assert.match(body.innerHTML, /class="import-dates"/);
		await change('[data-import-keep-day]', { dataset: { importKeepDay: '2026-01-05' }, checked: true });
		assert.deepEqual((await job()).keepDays, { '2026-01-05': true });
		// Indietro e di nuovo avanti: le scelte restano.
		await tap('[data-lb-back]');
		assert.equal((await job()).step, 'likes');
		await tap('[data-lb-next]');
		await tap('[data-lb-next]');
		assert.match(body.innerHTML, /Riepilogo[\s\S]*2 titoli nella watchlist[\s\S]*7 visioni nel diario[\s\S]*1 senza data · 1 dai cuori/);

		// Il salvataggio: watchlist e diario insieme, il lavoro tolto, la finestra chiusa.
		await tap('[data-import-commit]');
		assert.equal(dialog.open, false);
		assert.equal(await job(), null);
		// Stalker e Ran; Persona no, è tra i visti.
		assert.deepEqual(state.watchlist.map(entry => entry.movieId).sort(), ['tt9000001', 'tt9000002']);
		assert.equal(state.watchlist.every(entry => entry.source === 'letterboxd'), true);
		assert.equal(state.viewings.length, 7);
		const alien = state.viewings.find(viewing => viewing.movieId === 'tt9000004');
		assert.equal(alien.date, '2025-03-01');
		assert.equal(alien.rating, 9);
		assert.match(alien.notes, /#al-cinema #con-amici/);
		assert.equal(state.viewings.find(viewing => viewing.movieId === 'tt9000009').date, null);
		assert.deepEqual(done, [{ kind: 'letterboxd', watchlist: 2, diary: 7 }]);
	} finally {
		globalThis.document = saved.document;
		globalThis.Element = saved.Element;
	}
});
