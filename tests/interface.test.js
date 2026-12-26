// Fase 2: profilo, sezione Episodi, "Stai guardando", Impostazioni, modulo dei voti di stagione e serie.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildAppData } from '../www/assets/js/app-data.js';
import { contentType, escapeHtml, meetingMovies, movieName } from '../www/assets/js/domain.js';
import { birthdayFromParts, birthdayMonthDay, isBirthday, profileValues } from '../www/assets/js/profile.js';
import { renderSeriesSection, renderWatchingRow } from '../www/assets/js/series-ui.js';
import { customStructure } from '../www/assets/js/series.js';
import { STEPS } from '../www/assets/js/onboarding.js';
import { imdbRatingsHowTo, importHowTo } from '../www/assets/js/import-ui.js';
import { createViews } from '../www/assets/js/views.js';
import { APP_VERSION } from '../www/assets/js/app-info.js';

const NOW = '2026-11-22T10:00:00.000Z';
const seasons = customStructure(null, [3, 2], NOW);
seasons.list[0] = { ...seasons.list[0], titles: ['Pilota', 'Due', 'Tre'], source: 'omdb' };
const state = {
	movies: new Map([
		['tt11280740', { id: 'tt11280740', title: 'Severance', year: '2022', type: 'series', posterUrl: '', stars: '', details: null, seasons }],
		['tt0084787', { id: 'tt0084787', title: 'The Thing', year: '1982', type: 'movie', posterUrl: '', stars: '', details: null }]
	]),
	watchlist: [],
	viewings: [
		{ id: 's1', movieId: 'tt11280740', date: '2026-11-20', scope: 'episodes', episodes: [{ s: 1, e: 1 }, { s: 1, e: 2 }], round: 1, rating: 7, createdAt: NOW },
		{ id: 's2', movieId: 'tt11280740', date: '2026-11-21', scope: 'season', season: 1, round: 1, rating: 9, createdAt: NOW },
		{ id: 's3', movieId: 'tt11280740', date: '2026-11-21', scope: 'series', round: 1, rating: 8.5, createdAt: NOW }
	],
	series: new Map([['tt11280740', { movieId: 'tt11280740', status: 'watching', round: 1, updatedAt: NOW }]]),
	planned: null,
	profile: { name: 'Dario', birthday: '1990-11-22', favoriteMovieId: 'tt0084787', place: 'divano', company: 'coppia', popcorn: 'salati', language: 'originale', spectator: 'commento' },
	settings: { detailMode: 'full', omdbKeyStatus: 'missing' },
	onboarding: { done: true }
};
const poster = () => '<img>';

function makeViews(data, overrides = {}) {
	return createViews({
		getData: () => data,
		getMovieSearchMode: () => 'watchlist', getMovieSort: () => 'title-asc', getOmdbQuery: () => '', getSelectedMovieId: () => null,
		getWatchlistQuery: () => '', getWatchlistType: () => '',
		contentType, escapeHtml, meetingMovies, movieName, poster,
		emptyState: message => `<div class="empty-state">${message}</div>`,
		formatDate: value => `il ${value}`, infoButton: () => '', movieDetails: () => '', selectableMovies: () => [],
		titleWithInfo: (_movie, title) => title, today: () => '2026-11-22',
		...overrides
	});
}

test('the welcome asks where the watchlist is, shows only that service and offers diary and votes from the Letterboxd zip or the IMDb ratings', () => {
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	assert.match(importHowTo('imdb'), /<h2>Come scaricare il file<\/h2>[\s\S]*Your exports[\s\S]*Scegli tutti i file insieme/);
	assert.doesNotMatch(importHowTo('imdb'), /Letterboxd/);
	assert.match(importHowTo(), /<h2>Letterboxd<\/h2>[\s\S]*<h2>IMDb<\/h2>/, 'nella finestra dell’importazione restano tutti e due');
	const onboarding = read('../www/assets/js/onboarding.js');
	assert.match(onboarding, /data-ob-source="letterboxd"[\s\S]*data-ob-source="imdb"[\s\S]*data-ob-next><strong>\$\{t\('No, parto da zero'\)\}/);
	// Lo stesso .zip della watchlist porta anche diario e voti; da IMDb i voti sono un file a parte, scelto insieme o dopo.
	// I numeri arrivano dalla finestra dell'importazione.
	assert.match(onboarding, /const sorted = await sortImportFiles\(files\);\s+lastFiles = sorted\.diary;/);
	assert.match(onboarding, /if \(lastFiles\.length \|\| state\(\)\.importSource === 'imdb'\) return goTo\('import', \{ imported, offerDiary: true \}\);/);
	assert.match(onboarding, /openImport\(\{ files, kind: 'diary', afterImport: diaryImported, offerRest: false \}\)/);
	// I voti scelti con la watchlist vengono subito dopo nella stessa finestra, che li manda qui come diario.
	assert.match(onboarding, /openImport\(\{ files, offerRest: sorted\.diary\.length > 0, afterImport: result => watchlistImported\(result\)/);
	assert.match(onboarding, /if \(result\?\.kind === 'diary'\) return diaryImported\(result\);/);
	assert.match(onboarding, /main: fileInput\('data-ob-import-file', sourceFilesLabel\(source\)\)/);
	assert.match(onboarding, /\$\{imdb && !ready \? imdbRatingsHowTo\(\) : ''\}/);
	assert.match(imdbRatingsHowTo(), /<h2>Come scaricare i voti<\/h2>[\s\S]*Your Ratings/);
	const importUi = read('../www/assets/js/import-ui.js');
	assert.match(importUi, /onDone\(\{ kind: 'watchlist', count: added\.length \}\)/);
	assert.match(importUi, /onDone\(\{ kind: 'diary', \.\.\.result \}\)/);
	// Il saluto dice cosa è arrivato e ricorda il backup (prima era un passaggio a sé).
	assert.match(onboarding, /t\('È tutto pronto: ho portato \{items\}\.', \{ items: parts\.join\(t\(' e '\)\) \}\)/);
	assert.match(onboarding, /Dopo 30 giorni senza, te lo ricordo io\./);
	// La barra in alto non cambia lunghezza scegliendo la versione completa: la chiave sta sul trattino delle schede.
	assert.match(onboarding, /const PROGRESS = STEPS\.filter\(id => id !== 'key'\);/);
});

test('turns the birthday into wishes, and the onboarding asks only name, birthday and favourite film', () => {
	assert.equal(isBirthday('1990-11-22', '2026-11-22'), true);
	assert.equal(isBirthday('1990-11-21', '2026-11-22'), false);
	assert.equal(isBirthday('', '2026-11-22'), false);
	// Dal 0.6 si chiedono solo giorno e mese.
	assert.equal(isBirthday('11-22', '2026-11-22'), true);
	assert.equal(birthdayFromParts('22', '11'), '11-22');
	assert.equal(birthdayFromParts('30', '2'), '', 'il 30 febbraio non esiste');
	assert.equal(birthdayFromParts('', '2'), '');
	assert.equal(birthdayMonthDay('1990-02-29'), '02-29');
	assert.deepEqual(profileValues({ name: 'Dario', birthdayDay: '4', birthdayMonth: '5' }), { name: 'Dario', birthday: '05-04' });
	assert.deepEqual(profileValues({ name: 'Dario', birthdayDay: '', birthdayMonth: '' }), { name: 'Dario', birthday: '' });
	// "Due chiacchiere" non c'è più: il film del cuore è in "Chi sei?", con nome e compleanno. Nella 2.0 anche la conferma
	// della versione (sta con la scelta delle schede) e "I tuoi dati stanno qui" (è nel saluto finale).
	assert.deepEqual(STEPS, ['welcome', 'who', 'cards', 'key', 'import', 'end']);
	const onboarding = readFileSync(new URL('../www/assets/js/onboarding.js', import.meta.url), 'utf8');
	assert.doesNotMatch(onboarding, /name="(popcorn|spectator|language|director)"|chips\(|Popcorn|Che spettatore|non sbaglia mai/);
	assert.match(onboarding, /who: \(\) => frame\([\s\S]*?name="name"[\s\S]*?birthdayFields\('ob-birthday'[\s\S]*?renderMoviePicker\(getData\(\)\.favorite\)[\s\S]*?<\/form>/);
	// La versione web non ha notifiche: niente compleanno, solo nome e film del cuore.
	assert.match(onboarding, /\$\{isNativeApp\(\) \? `<div class="field full"><label for="ob-birthday-day">/);
	assert.match(onboarding, /const OLD_STEPS = \{ chat: 'who', confirm: 'cards', backup: 'import' \};/, 'chi si era fermato su un passaggio tolto riparte dal più vicino');
	assert.match(onboarding, /const savedStep = \(\) => OLD_STEPS\[state\(\)\.step\] \|\| state\(\)\.step;/);
});

test('shows the series card in four blocks: progress, seasons, verdict and the diary of the series', () => {
	const data = buildAppData(state);
	const info = data.seriesOf('tt11280740');
	assert.deepEqual(info.next, { s: 1, e: 3 });
	assert.equal(info.remaining, 3);
	const html = renderSeriesSection(data.movieById('tt11280740'), info, { mode: 'light' });
	// Stato e avanzamento: un menù, la barra, il pulsante e la data (oggi) per tutto quello che si segna.
	assert.match(html, /<select class="series-status-select" data-series-status aria-label="Stato della serie"><option value="watching" selected>In corso<\/option>/);
	assert.match(html, /<span class="series-count">2 di 5 episodi<\/span>/);
	assert.match(html, /data-series-next data-movie-id="tt11280740"[^>]*>.*Visto S1·E3/s);
	assert.match(html, /<span class="series-date-text">oggi<\/span>/);
	assert.match(html, /<div class="series-date" data-date-picker data-max="[\d-]+" data-today="[\d-]+" data-clearable="false">\s*<input type="hidden" value="[\d-]+" data-series-date>/);
	assert.match(html, /Prossimo: <strong>S1·E3 «Tre»<\/strong> · 3 episodi rimasti/);
	// Stagioni: righe con avanzamento e voto, la griglia dentro; nessun campo data per stagione.
	assert.match(html, /<details class="series-season" data-season="1" open>/);
	assert.match(html, /<span class="series-season-count">2\/3 · <strong aria-label="9 spipe su 10">9<\/strong><\/span>/);
	assert.match(html, /data-episode="1-1" aria-pressed="true" aria-label="S1·E1 Pilota, visto il [^"]+"/);
	assert.match(html, /<span class="series-season-name">Stagione 2<\/span>/);
	assert.match(html, /data-series-vote="season" data-season="1" data-saved="9"/);
	assert.doesNotMatch(html, /data-season-date|data-series-restart|La struttura non è giusta|Aggiungi una stagione/);
	assert.match(html, /data-series-structure>Modifica stagioni</);
	// Il tuo giudizio: voto alla serie e nota; il diario della serie, un giorno per riga.
	assert.match(html, /data-series-vote="series" data-saved="8.5"/);
	assert.match(html, /data-series-note>Scrivi una nota sulla serie</);
	assert.match(html, /data-series-day="2026-11-20"[^>]*>\s*<span><strong>[^<]+<\/strong> · S1 · E1–E2<\/span>/);
	// Senza struttura: il pulsante per indicarla.
	const empty = renderSeriesSection({ id: 'tt1', has_details: false }, { seasons: null, watched: new Set(), status: null }, { mode: 'light' });
	assert.match(empty, /data-series-structure>Indica stagioni ed episodi/);
	assert.match(empty, /<option value="" selected>Nessuno stato<\/option>/);
	assert.match(empty, /indica le stagioni della serie/);
	assert.match(renderSeriesSection({ id: 'tt1', has_details: false }, { seasons: null, watched: new Set() }, { mode: 'full' }), /Caricamento delle stagioni da OMDb/);
});

test('lists series in progress under "Stai guardando" with a quick button for the next episode', () => {
	const data = buildAppData(state);
	assert.equal(data.watching.length, 1);
	const row = renderWatchingRow(data.watching[0], { poster });
	// Il prossimo episodio in evidenza, con il titolo; sotto quanti ne mancano.
	assert.match(row, /<p class="watching-next"><span class="watching-next-label">Prossimo<\/span><strong>S1·E3<\/strong><span class="watching-next-title">«Tre»<\/span><\/p>/);
	assert.match(row, /<p class="movie-year">3 episodi rimasti<\/p>/);
	assert.match(row, /aria-label="Segna S1·E3 di Severance come visto"/);
	const paused = renderWatchingRow({ ...data.watching[0], status: 'paused' }, { poster });
	assert.match(paused, /In pausa/);
	assert.doesNotMatch(paused, /data-series-next/);
	const home = makeViews(data).renderHome();
	assert.match(home, /<h2 id="watching-title" class="home-section-title">Stai guardando<\/h2>/);
	// Subito sotto la serata: è la prima sezione della Home.
	assert.match(home, /<div class="home-extras">\s*<section[^>]*>\s*<div class="home-section-head">\s*<h2 id="watching-title"/);
	assert.match(makeViews(data).renderMovieList(), /Stai guardando/);
});

test('keeps "I miei voti" for films only: series have everything in their card', () => {
	const data = buildAppData(state);
	const views = makeViews(data);
	assert.equal(views.renderMyViewings(data.movieById('tt11280740')), '');
	assert.deepEqual(data.viewings.map(viewing => viewing.label), ['Stagione 1', 'Voto alla serie', 'S1·E1–E2']);
});

test('asks no place or company for a new film viewing, even with old onboarding answers', () => {
	const data = buildAppData(state);
	const film = makeViews(data).renderViewingForm({ movie: data.movieById('tt0084787') });
	assert.doesNotMatch(film, /name="place"|name="withWhom"|Divano|la mia metà/);
	assert.doesNotMatch(film, /data-scope/);
});

// Disegna come nell'APK: senza Capacitor è la versione web (niente notifiche, PIANO.md, §20).
const inApp = render => {
	globalThis.Capacitor = { isNativePlatform: () => true };
	try {
		return render();
	} finally {
		delete globalThis.Capacitor;
	}
};

test('shows profile, detail mode, key actions, info page and credit in Settings', () => {
	const views = makeViews(buildAppData(state));
	const waiting = inApp(() => views.renderSettings());
	assert.match(waiting, /<h1>Ciao, Dario<\/h1>/);
	// Gli argomenti stanno in gruppi richiudibili, chiusi, con lo stato nel titolo.
	assert.deepEqual([...waiting.matchAll(/data-settings-group="([^"]+)"( open)?/g)].map(match => [match[1], match[2]]), ['profile', 'colors', 'mode', 'backup', 'import', 'notifications'].map(name => [name, undefined]));
	assert.match(waiting, /<span>Backup<\/span><span class="filter-fold-value">Mai fatto<\/span>/);
	assert.match(waiting, /data-notify="notifyBirthday">/, 'con il compleanno l’interruttore degli auguri si usa');
	assert.match(waiting, /<option value="11" selected>novembre<\/option>/);
	assert.match(waiting, /<option value="22" selected>22<\/option>/);
	// Senza nome si saluta e basta; senza compleanno gli auguri sono spenti e l'interruttore non si usa.
	const anonymous = inApp(() => makeViews(buildAppData({ ...state, profile: {} })).renderSettings());
	assert.match(anonymous, /<h1>Impostazioni<\/h1>/);
	// Film del cuore: card con la croce se c'è, altrimenti la ricerca; si salva con il resto del profilo.
	assert.match(waiting, /<input type="hidden" name="favoriteMovieId" value="tt0084787">/);
	assert.match(waiting, /data-movie-picker-chosen>[\s\S]*The Thing[\s\S]*data-movie-picker-clear/);
	assert.match(waiting, /data-movie-picker-search hidden>/);
	assert.match(anonymous, /name="favoriteMovieId" value="">/);
	assert.match(anonymous, /data-movie-picker-chosen hidden>/);
	assert.match(readFileSync(new URL('../www/assets/js/settings.js', import.meta.url), 'utf8'), /bindMoviePicker\(form, \{ onPick: movie => store\.saveMovie\(movie\) \}\)/, 'scegliere il film non salva il profilo');
	assert.doesNotMatch(anonymous, /Senza nome/);
	assert.match(anonymous, /aria-checked="false" aria-labelledby="notify-birthday-label" aria-describedby="notify-birthday-help" data-notify="notifyBirthday" disabled>/);
	// Nel profilo solo nome, compleanno e film del cuore, anche con le risposte vecchie salvate.
	assert.doesNotMatch(waiting, /Purista|Commento tutto|name="popcorn"|name="language"|name="spectator"|name="director"/);
	assert.match(waiting, /<p class="field-label">Film del cuore<\/p>\s*<p class="settings-name">The Thing \(1982\)<\/p>/);
	assert.match(waiting, /Completa, in attesa della chiave/);
	assert.match(waiting, /data-open-key>Inserisci la chiave/);
	assert.match(waiting, /data-settings-mode="light">Torna alla versione light/);
	assert.match(waiting, /href="#informazioni"/);
	const full = makeViews(buildAppData({ ...state, settings: { detailMode: 'full', omdbKey: 'a1b2c3d4', omdbKeyStatus: 'valid' } })).renderSettings();
	assert.match(full, /Chiave: ••••••d4\./);
	assert.doesNotMatch(full, /a1b2c3d4/, 'la chiave intera non si mostra');
	const light = makeViews(buildAppData({ ...state, settings: { detailMode: 'light' } })).renderSettings();
	assert.match(light, /data-settings-mode="full">Passa alla versione completa/);
	const info = inApp(() => views.renderInfo());
	assert.match(info, /CC BY-NC 4\.0/);
	assert.match(info, /myCimmena non è collegata a IMDb/);
	assert.match(info, /Nessuna pubblicità, nessuna statistica d’uso/);
	assert.match(info, /Le notifiche \(compleanno e serata\) le programma il telefono/);
	// Versione web: niente notifiche, e finché non è installata il gruppo con i passi per farlo, per primo.
	const web = makeViews(buildAppData(state), { getWebInstall: () => ({ kind: 'ios', canPrompt: false, installed: false }) }).renderSettings();
	assert.match(web, /<p>Profilo, schede e backup\.<\/p>/);
	assert.deepEqual([...web.matchAll(/data-settings-group="([^"]+)"/g)].map(match => match[1]), ['install', 'profile', 'colors', 'mode', 'backup', 'import']);
	assert.match(web, /<ol class="install-steps">[\s\S]*Aggiungi alla schermata Home[\s\S]*Apri come app web/);
	assert.match(web, /class="backup-warning">L’app installata non vede i dati che hai qui in Safari/);
	assert.doesNotMatch(web, /data-notify=/);
	// Senza notifiche il profilo chiede solo nome e film del cuore; il compleanno salvato resta nei dati.
	assert.match(web, /id="profile-name"/);
	assert.match(web, /name="favoriteMovieId"/);
	assert.doesNotMatch(web, /birthday|Compleanno/);
	assert.match(waiting, /id="profile-birthday-day"/);
	const android = makeViews(buildAppData(state), { getWebInstall: () => ({ kind: 'android', canPrompt: true, installed: false }) }).renderSettings();
	assert.match(android, /Tocca «Installa»[\s\S]*<button class="button" type="button" data-web-install>Installa<\/button>/);
	assert.doesNotMatch(android, /backup-warning">L’app installata/);
	assert.doesNotMatch(makeViews(buildAppData(state)).renderSettings(), /data-settings-group="install"/, 'installata, o nell’APK, il gruppo non c’è');
	assert.match(views.renderInfo(), /La versione web arriva da GitHub Pages/);
	assert.match(views.renderInfo(), new RegExp(`myCimmena versione web ${APP_VERSION.replaceAll('.', '\\.')}`), 'nella versione web lo dice');
});

test('greets on the birthday and wires onboarding, banner, key dialog and Android back', () => {
	const home = inApp(() => makeViews(buildAppData(state)).renderHome());
	assert.match(home, /🎂 Buon compleanno, Dario!/);
	assert.doesNotMatch(makeViews(buildAppData(state)).renderHome(), /Buon compleanno/, 'la versione web non ha il compleanno');
	assert.match(home, /Per festeggiare: The Thing \(1982\), il tuo film del cuore\?/);
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	const index = read('../www/index.html');
	for (const id of ['onboarding', 'mode-banner', 'completion-indicator', 'omdb-key-dialog', 'series-structure-dialog', 'movie-info-series']) assert.match(index, new RegExp(`id="${id}"`));
	assert.match(read('../www/style.css'), /html\[data-onboarding="true"\] \.site-shell > :not\(dialog\) \{ display: none; \}/, 'le finestre restano visibili durante l’onboarding');
	const pkg = JSON.parse(read('../package.json'));
	for (const plugin of ['@capacitor/app', '@capacitor/browser', '@capacitor/clipboard']) assert.ok(pkg.dependencies[plugin], plugin);
	const keySetup = read('../www/assets/js/key-setup.js');
	assert.match(keySetup, /Capacitor\?\.Plugins\?\.Clipboard/);
	assert.match(keySetup, /document\.addEventListener\('visibilitychange', onVisible\)/);
});

test('lets the user pick any status, invites to vote a finished season and keeps a note', () => {
	const seasons = { source: 'custom', list: [{ n: 1, episodes: 2, titles: null, source: 'custom' }] };
	const info = { seasons, watched: new Set(['1-1', '1-2']), next: null, status: 'finished', remaining: 0, total: 2, seen: 2, episodes: new Map(), notes: '', seasonVotes: new Map(), seriesVote: null, days: [] };
	const movie = { id: 'tt11280740', title: 'Severance', type: 'series', has_details: true };
	const html = renderSeriesSection(movie, info, { mode: 'light' });
	assert.deepEqual([...html.matchAll(/<option value="(\w+)"( selected)?>([^<]+)</g)].map(match => [match[1], match[3]]), [['watching', 'In corso'], ['paused', 'In pausa'], ['finished', 'Completata'], ['dropped', 'Abbandonata']]);
	assert.match(html, /<option value="finished" selected>Completata/);
	assert.match(html, /Hai visto tutti gli episodi\./);
	assert.match(html, /<span class="series-season-invite">Finita! Vota la stagione<\/span>/);
	assert.doesNotMatch(html, /data-season-all/, 'stagione già vista tutta');
	const voted = renderSeriesSection(movie, { ...info, status: null, notes: '<p>Da finire</p>', seasonVotes: new Map([[1, 8]]) }, { mode: 'light' });
	assert.doesNotMatch(voted, /series-season-invite/);
	assert.match(voted, /data-series-vote-clear>Togli il voto/);
	assert.match(voted, /<div class="review-content series-note-text"><p>Da finire<\/p><\/div>/);
	assert.match(voted, /<option value="" selected>Nessuno stato<\/option><option value="watching">In corso/, 'gli stati si scelgono anche prima di iniziare');
});

test('replaces every drop-down with a sheet in the app style, and Back closes it first', () => {
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	assert.match(read('../www/script.js'), /initCustomSelects\(\);/);
	const module = read('../www/assets/js/custom-select.js');
	assert.match(module, /select\.dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/, 'il <select> vero resta e avvisa chi lo ascolta');
	assert.match(module, /observer\.observe\(document\.body, \{ childList: true, subtree: true \}\)/, 'anche i menù disegnati dopo');
	assert.match(read('../www/style.css'), /\.select-sheet-option\.selected \{[^}]*color: var\(--rust\)/);
	// Indietro: prima la finestra aperta (anche il pannello di un menù nel benvenuto), poi il passo dell'onboarding.
	const back = read('../www/assets/js/back-button.js');
	assert.ok(back.indexOf("querySelectorAll('dialog[open]')") < back.indexOf('const handled = onBack();'));
});
