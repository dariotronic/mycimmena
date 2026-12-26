'use strict';

// Avvio dell'app: stato condiviso (i dati), routing delle viste hash ed eventi globali.
// Le funzionalità stanno nei moduli di assets/js/, creati qui sotto con le dipendenze che servono a ciascuno.
// I dati stanno sul telefono (store.js); app-data.js li prepara nel formato che leggono le viste.
import { contentType, escapeHtml, formatDate, meetingMovies, movieName, today } from './assets/js/domain.js';
import { store } from './assets/js/store.js';
import { buildAppData } from './assets/js/app-data.js';
import { createPosters, localPosterUrl } from './assets/js/posters.js';
import { shareHome as shareHomeImage } from './assets/js/share.js';
import { createViews } from './assets/js/views.js';
import { emptyState } from './assets/js/components.js';
import { hydrateIcons } from './assets/js/icons.js';
import { hideToast, showErrorToast, showToast } from './assets/js/toasts.js';
import { addMeetingToCalendar } from './assets/js/calendar-file.js';
import { initColorMode } from './assets/js/theme.js';
import { initKeyboard } from './assets/js/keyboard.js';
import { initNavigation, route, updateScrolled } from './assets/js/navigation.js';
import { closeDialogNow, enableModals } from './assets/js/modals.js';
import { enableSheetGestures } from './assets/js/sheet-gestures.js';
import { createDialogs } from './assets/js/dialogs.js';
import { createMovieInfo, movieDetails, poster } from './assets/js/movie-info.js';
import { createUndo } from './assets/js/undo.js';
import { createDiary } from './assets/js/diary.js';
import { createRandomizer } from './assets/js/randomizer.js';
import { createMeeting } from './assets/js/meeting.js';
import { createEpisodePicker, eveningIntro } from './assets/js/episode-picker.js';
import { completedBy, formatEpisodes } from './assets/js/series.js';
import { createWatchlist } from './assets/js/watchlist.js';
import { createSearch } from './assets/js/search.js';
import { initBackButton, initWebBack, takeQuietHashChange } from './assets/js/back-button.js';
import { createDetails } from './assets/js/details.js';
import { createSeriesUi, renderSeriesSection } from './assets/js/series-ui.js';
import { createOnboarding } from './assets/js/onboarding.js';
import { createSettings } from './assets/js/settings.js';
import { createBackupUi } from './assets/js/backup-ui.js';
import { createImportUi } from './assets/js/import-ui.js';
import { createTitleLookups } from './assets/js/title-lookups.js';
import { createUpdates } from './assets/js/update-ui.js';
import { createFeedbackUi } from './assets/js/feedback-ui.js';
import { createNotifications } from './assets/js/notifications.js';
import { createPosterTheme } from './assets/js/poster-theme-ui.js';
import { createStatsPage } from './assets/js/stats-ui.js';
import { initCustomSelects } from './assets/js/custom-select.js';
import { hasDraft } from './assets/js/review-drafts.js';
import { forgetLists } from './assets/js/progressive.js';
import { chooseLanguage, t, translateStatic } from './assets/js/i18n.js';
import { createWebApp, deviceKind, isInstalled } from './assets/js/web-app.js';

// Finestre animate e fogli trascinabili: prima di tutto, perché cambiano showModal() e close() per tutti i moduli.
enableModals();
enableSheetGestures();
// I testi fissi della pagina (barra in basso, finestre) nella lingua scelta, prima che qualcuno li legga o li copi.
translateStatic(document.body);
hydrateIcons(document);
// Menù a tendina nello stile dell'app (custom-select.js), per tutti quelli che compaiono nella pagina.
initCustomSelects();

const app = document.getElementById('app');
let state = null;
let data = buildAppData(null);
let dataLoadError = '';
const getData = () => data;

initColorMode();
initNavigation();
initKeyboard();
// Indietro, dopo le finestre: i passaggi dell'onboarding, poi in Home esce dalla modifica della serata.
initBackButton({ onBack: () => onboarding.handleBack() || (route() === 'home' && meetingActions.stopEditing()) });
// Nella versione web Indietro passa dalla cronologia del browser: stesse regole, e dalla Home un secondo tocco esce.
initWebBack({ onBack: () => onboarding.handleBack() || (route() === 'home' && meetingActions.stopEditing()), onExitHint: () => showToast('exitHint') });
// Versione web (PIANO.md, §20): copia offline e aggiornamenti (sw.js), e il pulsante "Installa" di Chrome. Nell'APK
// non fa niente. `webInstall()`: come installarla, per il benvenuto e le Impostazioni; null nell'APK o se è già installata.
const webApp = createWebApp();
webApp.start();
// Sull'iPhone non c'è un "Installa" del browser: si passa da Condividi, anche se un browser mandasse l'invito.
const webInstall = () => (isInstalled() ? null : { kind: deviceKind(), canPrompt: deviceKind() !== 'ios' && webApp.canPromptInstall(), installed: webApp.wasJustInstalled() });
webApp.onChange(() => {
	onboarding.render();
	if (route() === 'impostazioni') renderWhenIdle();
});
const { askConfirmation, openImageLightbox } = createDialogs();
// Colori dal film del cuore: si riallineano dopo ogni lettura dei dati e quando arriva la sua locandina. Se la locandina
// non c'è ancora (film appena scelto) si scarica subito; quando i colori sono pronti l'anteprima delle Impostazioni si
// ridisegna, e quella del benvenuto si aggiorna sul posto.
const posterTheme = createPosterTheme({
	store,
	getData,
	ensurePoster: movieId => state?.movies.has(movieId) && posters.ensure([state.movies.get(movieId)], { first: true }),
	onChange: () => {
		if (route() === 'impostazioni') renderWhenIdle();
		onboarding.updateColors();
	}
});
// Le locandine scaricate in sottofondo compaiono al ridisegno successivo, senza interrompere chi sta scrivendo.
const posters = createPosters({ store, onSaved: () => { rebuildData(); renderSoon(); posterTheme.sync(); } });
// Dettagli da OMDb (modalità completa): quando arrivano si rileggono i dati e si aggiornano vista e scheda aperta.
const details = createDetails({
	store,
	getState: () => state,
	onChange: async () => {
		await loadData();
		renderWhenIdle();
		refreshMovieInfo();
		settings.updateBanner();
	},
	onProgress: progress => settings.showProgress(progress),
	notify: message => showToast('error', { message })
});
// Watchlist e diario si creano più sotto: le funzioni li usano solo dopo un'azione, quando esistono già.
const { infoButton, titleWithInfo, refreshMovieInfo, openMovieInfo } = createMovieInfo({
	app,
	openImageLightbox,
	getData,
	saveHype: async (movieId, score) => {
		await store.setHype(movieId, score);
		await loadData();
	},
	renderMyViewings: movie => viewRenderer.renderMyViewings(movie),
	// Gli episodi solo per le serie salvate: un risultato della ricerca non ancora aggiunto ha la scheda semplice, come i film.
	renderSeries: movie => (data.movieById(movie.id) ? renderSeriesSection(movie, data.seriesOf(movie.id), { mode: data.mode }) : ''),
	// All'apertura della scheda: dettagli da OMDb se mancano (la promessa tiene lo skeleton), e per le serie prima le
	// stagioni che si vedono (la prima e quella in corso), poi le altre in sottofondo.
	onShow: movie => {
		const request = details.ensure(movie.id);
		if (movie.type === 'series' && data.movieById(movie.id)) {
			details.ensureSeasons(movie.id, [1, data.seriesOf(movie.id).next?.s || 1]);
			details.ensureSeasons(movie.id, 'all');
		}
		return details.isLoading(movie.id) ? request : null;
	},
	onVotesChanged: () => watchlist.updateWatchlistRows(),
	scheduleMovie: movieId => meetingActions.scheduleMovie(movieId)
});
// Le viste leggono lo stato dai moduli che lo possiedono. I getter vengono chiamati solo al render,
// quando tutti i moduli qui sotto esistono già.
const viewRenderer = createViews({
	getColorMode: () => document.documentElement.dataset.theme,
	getPosterTheme: () => posterTheme.info(),
	getDiaryFilters: () => diary.getDiaryFilters(),
	getDiaryQuery: () => diary.getDiaryQuery(),
	hasViewingDraft: hasDraft,
	getMeetingDraft: () => meetingActions.getDraft(),
	getRestoreNotice: () => restoreNotice,
	getData,
	getMovieSearchMode: () => search.getMovieSearchMode(),
	getMovieSort: () => watchlist.getMovieSort(),
	getOmdbQuery: () => search.getOmdbQuery(),
	getRandomizerState: () => randomizer.getState(),
	getSelectedMovieId: () => randomizer.getSelectedMovieId(),
	getWatchlistMobileCardsPerRow: () => watchlist.getWatchlistMobileCardsPerRow(),
	getWatchlistQuery: () => search.getWatchlistQuery(),
	getWatchlistType: () => watchlist.getWatchlistType(),
	getWatchlistVotesFilter: () => watchlist.getWatchlistVotesFilter(),
	getWatchlistMyVote: () => watchlist.getWatchlistMyVote(),
	getWatchlistView: () => watchlist.getWatchlistView(),
	contentType,
	emptyState,
	escapeHtml,
	formatDate,
	infoButton,
	meetingMovies,
	renderVersionRow: () => updates.renderVersionRow(),
	getWebInstall: webInstall,
	movieDetails,
	movieName,
	poster,
	selectableMovies: () => meetingActions.selectableMovies(),
	titleWithInfo,
	today
});
const { runUndoable, flushUndoable } = createUndo({ render });
// "Quanti episodi avete visto?" (fine serata e diario): le stagioni che mancano si scaricano e si rileggono i dati.
const episodePicker = createEpisodePicker({
	getData,
	loadSeasons: movieId => details.ensureSeasons(movieId, 'all').catch(() => {}).then(() => loadData())
});
// Una serie vista "come un film" (serate fino alla 1.1): quali episodi erano. Con zero resta solo voto o nota.
async function resolveSeriesViewing(viewingId) {
	const viewing = getData().viewings.find(item => item.id === viewingId);
	if (!viewing) return;
	const { movie } = viewing;
	const info = getData().seriesOf(movie.id);
	const picked = await episodePicker.open({
		heading: t('Quali episodi?'),
		intro: eveningIntro({ date: viewing.date, films: [] }),
		series: [{ movie, ongoing: ['watching', 'paused'].includes(info.status) }],
		date: viewing.date,
		submitText: t('Salva'),
		zeroText: t('Nessuno: la visione esce dal diario (voto e nota passano alla serie).')
	});
	if (!picked) return;
	const episodes = picked[movie.id] || [];
	try {
		await store.resolveSeriesViewing(viewingId, episodes);
		const before = info;
		if (episodes.length && before.seasons && completedBy(before.seasons, before.watched, episodes).series) await store.setSeriesStatus(movie.id, 'finished');
		await refresh();
		showToast(episodes.length ? 'episodesMarked' : 'viewingDeleted', { label: formatEpisodes(episodes, info.seasons) });
	} catch (error) {
		showErrorToast(error);
	}
}
const diary = createDiary({
	app,
	store,
	getData,
	viewRenderer,
	askConfirmation,
	refresh,
	resolveEpisodes: resolveSeriesViewing
});
const statsPage = createStatsPage({ getData, getToday: today });
const seriesUi = createSeriesUi({ app, store, details, getData, refresh, askConfirmation, refreshMovieInfo, renderEditor: options => viewRenderer.richEditor(options), openDay: target => diary.openEpisodeDay(target) });
// Notifiche locali: si riallineano da sole dopo ogni lettura dei dati; il permesso si chiede solo dopo un'azione.
const notifications = createNotifications({ getData });
const askNotifications = () => notifications.sync({ ask: true }).then(updateNotifyStatus);
const settings = createSettings({ store, details, getData, refresh, onProfileSaved: () => getData().profile?.birthday && askNotifications() });
const feedback = createFeedbackUi({ store, getData, refresh: loadData });
// Titoli arrivati dai file di IMDb: locandina, attori e titolo internazionale si cercano in sottofondo; le locandine si
// scaricano man mano, il resto compare ogni tanto, senza interrompere chi sta scrivendo.
const lookups = createTitleLookups({
	store,
	getState: () => state,
	onSaved: movie => posters.ensure([movie]),
	onBatch: async () => {
		await loadData();
		renderSoon();
		refreshMovieInfo();
	},
	onProgress: progress => settings.showProgress(progress, t('Locandine e attori'))
});
// Dopo un ripristino o un'importazione: locandine e dettagli dei titoli nuovi in sottofondo.
const completeNewTitles = ids => {
	if (!state) return;
	posters.ensure([...state.movies.values()].filter(movie => !ids || ids.includes(movie.id)));
	details.complete(ids);
	lookups.start();
};
// Esito dell'ultimo ripristino fatto dalle Impostazioni: avviso in cima alla pagina finché non si cambia vista.
let restoreNotice = null;
const backup = createBackupUi({
	store, getData, getState: () => state, refresh, askConfirmation,
	onRestored: result => {
		completeNewTitles();
		if (result?.fromOnboarding) return;
		restoreNotice = result;
		if (route() === 'impostazioni') render();
		else location.hash = '#impostazioni';
	}
});
const importer = createImportUi({ store, getData, refresh: loadData, askConfirmation, onImported: completeNewTitles });
// Gli aggiornamenti ridisegnano senza disturbare chi sta scrivendo; l'avviso non copre l'onboarding.
const updates = createUpdates({
	store,
	getData,
	refresh: async () => {
		await loadData();
		renderWhenIdle();
	},
	canShowDialog: () => !onboarding.isActive() && !document.querySelector('dialog[open]'),
	webApp
});
const onboarding = createOnboarding({
	store,
	details,
	getData,
	refresh: loadData,
	openBackup: options => backup.open(options),
	openImport: options => importer.open(options),
	onProfileSaved: askNotifications,
	getWebInstall: webInstall,
	promptInstall: () => webApp.promptInstall(),
	posterTheme,
	onFinish: () => {
		location.hash = '#lista';
		render();
	}
});
const randomizer = createRandomizer({
	render,
	viewRenderer,
	selectableMovies: () => meetingActions.selectableMovies(),
	scheduleMovie: movieId => meetingActions.scheduleMovie(movieId)
});
const meetingActions = createMeeting({ store, getData, render, loadData, askConfirmation, runUndoable, flushUndoable, clearSelectedMovie: randomizer.clearSelectedMovie, pickEpisodes: options => episodePicker.open(options), onPlannedSaved: () => getData().upcoming?.date && askNotifications() });
const watchlist = createWatchlist({
	getData,
	viewRenderer,
	scheduleMovie: meetingActions.scheduleMovie,
	clearSelectedMovie: randomizer.clearSelectedMovie,
	runUndoable,
	refreshSearchResults: () => search.refreshResults(),
	openViewing: target => diary.openViewingForm(target),
	openInfo: openMovieInfo,
	commitRemoval: async movieId => {
		await store.removeFromWatchlist(movieId);
		await loadData();
	}
});
const search = createSearch({
	getData,
	render,
	addMovies: async movies => {
		const added = await store.addToWatchlist(movies);
		await loadData();
		posters.ensure([...state.movies.values()].filter(movie => added.includes(movie.id)));
		// In modalità completa i dettagli dei titoli appena aggiunti arrivano subito, in sottofondo.
		details.complete(added);
		return added.length;
	},
	getWatchlistType: watchlist.getWatchlistType,
	matchesContentType: watchlist.matchesContentType,
	updateWatchlistRows: watchlist.updateWatchlistRows,
	revealMovie: watchlist.revealMovie,
	infoButton,
	titleWithInfo
});

// Dopo un salvataggio: dati riletti, vista ridisegnata, scheda aperta aggiornata.
async function refresh() {
	await loadData();
	render();
	refreshMovieInfo();
}

function rebuildData() {
	data = buildAppData(state, { posterUrlFor: localPosterUrl });
}

async function loadData() {
	await flushUndoable();
	try {
		state = await store.loadAll();
		dataLoadError = '';
	} catch (error) {
		dataLoadError = error.message;
		state = null;
	}
	rebuildData();
	notifications.sync();
	posterTheme.sync();
}

// Riga "Notifiche" delle Impostazioni: avviso se Android le ha bloccate.
async function updateNotifyStatus() {
	const status = document.querySelector('[data-notify-status]');
	if (!status) return;
	const state = await notifications.permission();
	status.textContent = state === 'denied' ? t('Android blocca le notifiche di myCimmena: riattivale da Impostazioni di Android → App → myCimmena → Notifiche.') : '';
}

const ROUTE_TITLES = { home: 'Home', diario: t('Diario'), statistiche: t('Statistiche'), prossimi: 'Randomizer', lista: 'Watchlist', impostazioni: t('Impostazioni'), informazioni: t('Informazioni') };
// Pagine senza una voce loro nella barra in basso: resta accesa quella da cui ci si arriva.
const PARENT_ROUTES = { statistiche: 'diario', informazioni: 'impostazioni' };
// Nomi delle pagine sul sito (e la vecchia pagina Serata, ora in Home): un link salvato porta comunque alla pagina giusta.
const OLD_ROUTES = { profilo: 'impostazioni', archivio: 'diario', calendario: 'home' };

// La pagina disegnata per ultima: tornando su un elenco lungo da un'altra pagina si riparte dalle prime righe
// (progressive.js); ridisegnando la stessa pagina restano quelle già mostrate.
let renderedRoute = null;
function render() {
	if (OLD_ROUTES[route()]) {
		location.replace(`#${OLD_ROUTES[route()]}`);
		return;
	}
	if (route() !== renderedRoute) forgetLists();
	renderedRoute = route();
	updateDocumentTitle();
	const views = {
		home: viewRenderer.renderHome,
		diario: viewRenderer.renderDiary,
		statistiche: statsPage.renderView,
		prossimi: viewRenderer.renderComingFilms,
		lista: viewRenderer.renderMovieList,
		impostazioni: viewRenderer.renderSettings,
		informazioni: viewRenderer.renderInfo
	};
	onboarding.render();
	// Il primo disegno: da qui la pagina si vede (boot.js la tiene nascosta all'avvio, vedi data-booting).
	delete document.documentElement.dataset.booting;
	settings.updateBanner();
	// I fogli della pagina (filtri, probabilità, elenchi delle statistiche) spariscono con lei: si chiudono prima.
	app.querySelectorAll('dialog[open]').forEach(dialog => closeDialogNow(dialog));
	// La pagina corrente, per gli stili di una vista sola (il Randomizer a tutto schermo).
	app.dataset.page = views[route()] ? route() : 'home';
	// Le file che scorrono di lato (il carosello della Home) restano dove le si era lasciate, se la pagina è la stessa.
	const sideScroll = new Map([...app.querySelectorAll('[data-keep-scroll]')].map(element => [element.dataset.keepScroll, element.scrollLeft]));
	app.innerHTML = (views[route()] || viewRenderer.renderHome)();
	app.querySelectorAll('[data-keep-scroll]').forEach(element => {
		const left = sideScroll.get(element.dataset.keepScroll);
		if (left) element.scrollLeft = left;
	});
	hydrateIcons(app);
	document.querySelectorAll('.touch-nav a').forEach(link => {
		if (link.getAttribute('href') === `#${PARENT_ROUTES[route()] || route()}`) link.setAttribute('aria-current', 'page');
		else link.removeAttribute('aria-current');
	});
	if (route() === 'lista') search.renderPendingAdditions();
	if (dataLoadError) {
		const warning = document.createElement('p');
		warning.className = 'status-message error';
		warning.textContent = t('Impossibile leggere i dati salvati. Dettaglio: {detail}', { detail: dataLoadError });
		app.prepend(warning);
	}
	bindViewEvents();
	updateScrolled();
}

// Ridisegno in sottofondo (locandine appena salvate, schede da OMDb): non mentre si scrive, con una finestra aperta,
// mentre girano i rulli del randomizer (il ridisegno rimpiazzerebbe la slot a metà giro) o mentre si tocca e si scorre
// la pagina (anche il carosello della Home: tornava all'inizio a ogni locandina arrivata), e alla stessa altezza.
let renderPending = false;
let touching = false;
let touchedAt = 0;
const TOUCH_QUIET_MS = 1200;
const noteTouch = () => { touchedAt = Date.now(); };
document.addEventListener('pointerdown', () => { touching = true; noteTouch(); }, { passive: true });
document.addEventListener('pointerup', () => { touching = false; noteTouch(); }, { passive: true });
document.addEventListener('pointercancel', () => { touching = false; noteTouch(); }, { passive: true });
// Lo scorrimento non risale fino al documento: si ascolta in cattura, per il carosello e per la pagina.
document.addEventListener('scroll', noteTouch, { capture: true, passive: true });
function userIsBusy() {
	const active = document.activeElement;
	return Boolean(document.querySelector('dialog[open]'))
		|| Boolean(active?.closest?.('input, textarea, select, [contenteditable="true"]'))
		|| randomizer.isSpinning()
		|| touching
		|| Date.now() - touchedAt < TOUCH_QUIET_MS;
}
// Tanti ridisegni in sottofondo ravvicinati (una locandina dopo l'altra) diventano uno solo.
let soonTimer = null;
function renderSoon() {
	if (soonTimer) return;
	soonTimer = window.setTimeout(() => {
		soonTimer = null;
		renderWhenIdle();
	}, 600);
}
function renderWhenIdle() {
	if (userIsBusy()) {
		if (!renderPending) {
			renderPending = true;
			window.setTimeout(() => {
				renderPending = false;
				renderWhenIdle();
			}, 1000);
		}
		return;
	}
	const top = window.scrollY;
	render();
	window.scrollTo({ top, left: 0, behavior: 'instant' });
}

function bindViewEvents() {
	document.getElementById('share-home')?.addEventListener('click', () => {
		const meeting = data.upcoming && (!data.upcoming.date || data.upcoming.date >= today()) ? data.upcoming : null;
		if (!meeting || document.getElementById('share-home').disabled) return;
		// "Preparo l'immagine…" finché il menu Condividi non è aperto (o finché non va storto).
		showToast('sharePreparing');
		shareHomeImage(meeting, formatDate, meetingMovies, { onReady: hideToast }).then(outcome => {
			if (outcome === 'shared') showToast('shareDone');
			else if (outcome === 'downloaded') showToast('shareDownloaded');
			else hideToast();
		}).catch(showErrorToast);
	});
	// Nell'app si apre il calendario con l'evento già compilato; nel browser Google Calendar (Android) o il file .ics.
	document.getElementById('calendar-home')?.addEventListener('click', () => {
		addMeetingToCalendar(data.upcoming, movieName).then(outcome => {
			if (outcome === 'downloaded') showToast('calendarDownloaded');
		}).catch(showErrorToast);
	});
	meetingActions.bind();
	watchlist.bind();
	randomizer.bind();
	search.bind(route());
	diary.bind();
	settings.bind();
	updates.bind();
	document.querySelector('[data-open-backup]')?.addEventListener('click', () => backup.open());
	document.querySelector('[data-restore-notice-close]')?.addEventListener('click', () => {
		restoreNotice = null;
		render();
	});
	document.querySelector('[data-open-feedback]')?.addEventListener('click', () => feedback.open());
	// "Installa" della versione web (Impostazioni): la finestra di Chrome; l'esito ridisegna la pagina (webApp.onChange).
	app.querySelector('[data-web-install]')?.addEventListener('click', () => webApp.promptInstall().catch(showErrorToast));
	document.querySelectorAll('[data-notify]').forEach(toggle => toggle.addEventListener('click', async event => {
		const on = event.currentTarget.getAttribute('aria-checked') !== 'true';
		await store.updateKv('settings', { [event.currentTarget.dataset.notify]: on });
		await refresh();
		showToast('notificationsChanged', { on });
		if (on) askNotifications();
	}));
	updateNotifyStatus();
	statsPage.bind();
	document.querySelector('button[data-poster-theme-switch]')?.addEventListener('click', async event => {
		const on = event.currentTarget.getAttribute('aria-checked') !== 'true';
		await store.updateKv('settings', { posterTheme: on });
		await refresh();
		showToast('posterThemeChanged', { on });
	});
	// Un altro colore della locandina (una pastiglia o "Rimescola colori"): i colori cambiano subito, la pagina resta lì.
	const choosePosterColor = async (pick, focusSelector) => {
		await pick();
		await loadData();
		renderWhenIdle();
		document.querySelector(focusSelector)?.focus({ preventScroll: true });
	};
	// Solo quelli della pagina: il benvenuto ha i suoi (onboarding.js).
	app.querySelectorAll('[data-poster-choice]').forEach(swatch => swatch.addEventListener('click', () => {
		const index = swatch.dataset.posterChoice;
		choosePosterColor(() => posterTheme.choose(Number(index)), `[data-poster-choice="${index}"]`).catch(showErrorToast);
	}));
	app.querySelector('[data-poster-shuffle]')?.addEventListener('click', () => {
		choosePosterColor(() => posterTheme.shuffle(), '[data-poster-shuffle]').catch(showErrorToast);
	});
	document.querySelector('[data-backup-reminder]')?.addEventListener('click', async event => {
		const on = event.currentTarget.getAttribute('aria-checked') !== 'true';
		await store.updateKv('settings', { backupReminder: on });
		await refresh();
		showToast('backupReminderChanged', { on });
	});
	document.querySelectorAll('[data-open-import]').forEach(button => button.addEventListener('click', () => importer.open({ kind: button.dataset.openImport || 'watchlist' })));
	// Da dove importare, come nel benvenuto: i passaggi per quel servizio, poi i file (watchlist, e diario e voti).
	document.querySelectorAll('[data-open-import-source]').forEach(button => button.addEventListener('click', () => importer.open({ source: button.dataset.openImportSource })));
	// "Uniforma i titoli": i titoli dei file di IMDb prendono il nome internazionale, o tornano come nel file.
	document.querySelector('[data-imported-titles]')?.addEventListener('click', async event => {
		const on = event.currentTarget.getAttribute('aria-checked') !== 'true';
		const mode = on ? 'imdb' : 'file';
		await store.updateKv('settings', { importedTitles: mode });
		const count = await store.setImportedTitles(mode);
		await refresh();
		showToast('importedTitlesChanged', { on, count });
	});
}

// Cambio di vista accessibile: <main> non è una regione aria-live (lo screen reader rileggerebbe tutta la pagina
// a ogni render). Dopo la navigazione il focus va sul titolo della vista e il titolo del documento si aggiorna.
function updateDocumentTitle() {
	const title = ROUTE_TITLES[route()];
	document.title = title && route() !== 'home' ? `${title} · myCimmena` : 'myCimmena';
}

// Switch della lingua (benvenuto e Impostazioni): la scelta si salva e l'app si riapre nella lingua nuova.
document.addEventListener('click', event => {
	const button = event.target.closest('[data-language]');
	if (button && button.getAttribute('aria-pressed') !== 'true') chooseLanguage(button.dataset.language);
});

window.addEventListener('hashchange', () => {
	// Versione web: Indietro ha chiuso un foglio e ha rimesso l'indirizzo com'era (back-button.js). La vista resta.
	if (takeQuietHashChange()) return;
	// Un foglio o il menu ⋮ ancora aperti restavano sopra la pagina nuova.
	document.querySelectorAll('dialog[open]').forEach(dialog => closeDialogNow(dialog));
	document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
	if (route() !== 'impostazioni') restoreNotice = null;
	viewRenderer.resetHomePicks();
	randomizer.stop();
	randomizer.clearSelectedMovie();
	render();
	// Le viste sono simulate nella stessa pagina: senza questo, la nuova vista si apre all'altezza di quella precedente.
	window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
	const heading = app.querySelector('h1');
	if (heading) {
		heading.setAttribute('tabindex', '-1');
		heading.focus({ preventScroll: true });
	}
});
// Tornando online, o tornando all'app (dopo un'altra app o con il telefono uscito dalla sospensione, quando le
// richieste in corso possono essere andate a vuoto), si scaricano le locandine rimaste indietro e si riprendono le
// ricerche dei titoli importati, senza aspettare la prossima apertura.
function resumeBackgroundWork() {
	if (!state) return;
	posters.ensure([...state.movies.values()]);
	lookups.start();
}
window.addEventListener('online', resumeBackgroundWork);
document.addEventListener('visibilitychange', () => {
	if (!document.hidden) resumeBackgroundWork();
});

// Apertura: le locandine già salvate, poi i dati, poi la vista. Intanto si chiede al sistema di non cancellare i dati
// per fare spazio, e si scaricano in sottofondo le locandine che mancano.
(async () => {
	store.requestPersistence();
	try {
		await posters.loadSaved();
	} catch (error) {
		console.warn('Locandine salvate non disponibili.', error);
	}
	// Serie delle versioni fino alla 1.0: voti e note degli episodi passano a stagione e serie (store.js).
	try {
		await store.simplifySeries();
	} catch (error) {
		console.warn('Serie non aggiornate.', error);
	}
	await loadData();
	render();
	if (state) posters.ensure([...state.movies.values()]);
	// Modalità completa: si completano in sottofondo le schede dei titoli salvati senza dettagli.
	details.complete();
	// Titoli dei file di IMDb ancora senza locandina e attori (importazione interrotta chiudendo l'app).
	lookups.start();
	// Aggiornamenti: subito, poi ogni ora e al ritorno in primo piano. Promemoria del backup se è vecchio.
	updates.start();
	backup.maybeRemind().catch(error => console.warn('Promemoria del backup non disponibile.', error));
})();
