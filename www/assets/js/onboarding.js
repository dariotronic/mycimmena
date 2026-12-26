// Onboarding del primo avvio (PIANO.md, §4): benvenuto, chi sei (nome, compleanno solo nell'APK e film del cuore),
// schede light o complete, chiave OMDb (solo per la completa), importazione da Letterboxd o IMDb e saluto, con il
// promemoria del backup. Ogni passaggio ha "Indietro"; il punto raggiunto e le risposte si salvano subito, così se
// l'app si chiude a metà si riparte da lì. Alla fine niente è definitivo: tutto si cambia dalle Impostazioni.
import { languageSwitch } from './components.js';
import { escapeHtml } from './domain.js';
import { hydrateIcons, icon } from './icons.js';
import { showErrorToast } from './toasts.js';
import { bindKeySetup, renderKeySetup } from './key-setup.js';
import { bindMoviePicker, renderMoviePicker } from './movie-picker.js';
import { birthdayFields, profileValues } from './profile.js';
import { fileInput, imdbRatingsHowTo, importHowTo, sourceFilesLabel } from './import-ui.js';
import { posterColorsPanel } from './poster-theme-ui.js';
import { IMPORT_SOURCES, sortImportFiles } from './watchlist-import.js';
import { readLetterboxdExport } from './letterboxd-import.js';
import { t, tn } from './i18n.js';
import { installButton, installSteps } from './install-ui.js';
import { isNativeApp } from './web-app.js';

export const STEPS = ['welcome', 'who', 'cards', 'key', 'import', 'end'];
// Passaggi che non ci sono più: chi si era fermato lì riparte dal più vicino. "Due chiacchiere" (fino alla 1.1) è finito
// in "Chi sei?"; nella 2.0 la conferma della versione sta con la scelta delle schede e il backup nel saluto finale.
const OLD_STEPS = { chat: 'who', confirm: 'cards', backup: 'import' };
// La barra in alto: la chiave fa parte della scelta delle schede (stesso trattino), così la barra non si allunga
// scegliendo la versione completa.
const PROGRESS = STEPS.filter(id => id !== 'key');

// Scheda di esempio, uguale per le due versioni: Alien (1979). La trama è un riassunto nostro.
const SAMPLE = {
	title: 'Alien',
	year: '1979',
	poster: 'https://m.media-amazon.com/images/M/MV5BN2NhMDk2MmEtZDQzOC00MmY5LThhYzAtMDdjZGFjOGZjMjdjXkEyXkFqcGc@._V1_SX400.jpg',
	stars: 'Sigourney Weaver, Tom Skerritt',
	full: [
		[t('Regia'), 'Ridley Scott'],
		[t('Trama'), t('L’equipaggio di un cargo spaziale risponde a un segnale da un pianeta sconosciuto e porta a bordo un ospite letale.')],
		[t('Durata'), '117 min'],
		[t('Genere'), t('Horror, fantascienza')],
		[t('Voto IMDb'), t('8,5/10')],
		[t('Premi'), t('1 Oscar')]
	]
};

const PLANS = {
	light: {
		title: 'Light',
		pros: [t('Funziona subito, non serve nient’altro'), t('Nessuna registrazione')],
		cons: [t('Niente trama, regista, durata e genere'), t('Stagioni ed episodi delle serie li indichi tu')]
	},
	full: {
		title: t('Completa'),
		pros: [t('Trama, regista, cast, durata, genere, voto IMDb e premi'), t('Stagioni ed episodi delle serie caricati da soli')],
		cons: [t('Serve una chiave gratuita di OMDb: solo la mail, 2–3 minuti'), t('Fino a 1000 schede al giorno (bastano e avanzano)')]
	}
};

// openBackup: ripristino di un backup (telefono nuovo), con `onResult` per l'esito; openImport: importazione della
// watchlist, con il file già scelto.
// onProfileSaved: dopo "Chi sei?" con il compleanno, per chiedere il permesso delle notifiche.
// posterTheme: i colori dal film del cuore (createPosterTheme in poster-theme-ui.js), per l'anteprima sotto il film.
// getWebInstall: nella versione web aperta dal browser, come installarla (web-app.js); promptInstall: l'"Installa" di
// Chrome.
const NO_POSTER_THEME = { info: () => ({ status: 'empty' }), choose: async () => {}, shuffle: async () => {} };
// Versione web: "Continua nel browser" scelto in questo browser (il benvenuto non chiede più di installarla).
const IN_BROWSER_KEY = 'mycimmena-web-in-browser';
export function createOnboarding({ store, details, getData, refresh, onFinish, openBackup = () => {}, openImport = () => {}, onProfileSaved = () => {}, posterTheme = NO_POSTER_THEME, getWebInstall = () => null, promptInstall = async () => 'unavailable' }) {
	const root = document.getElementById('onboarding');
	let unbindKey = () => {};
	// L'ultimo passaggio disegnato: un ridisegno in sottofondo che non cambia niente non lo rifà (render).
	let lastHtml = '';
	// I file con i voti di IMDb scelti insieme alla watchlist, per dopo (lo .zip di Letterboxd ha un percorso suo, a passi).
	let lastFiles = [];

	const state = () => getData().onboarding || {};
	const profile = () => getData().profile || {};
	const savedStep = () => OLD_STEPS[state().step] || state().step;
	const step = () => (STEPS.includes(savedStep()) ? savedStep() : 'welcome');
	const isActive = () => !state().done;
	let inBrowser = false;
	const inBrowserChosen = () => {
		try {
			return inBrowser || localStorage.getItem(IN_BROWSER_KEY) === '1';
		} catch {
			return inBrowser;
		}
	};
	// Versione web aperta da una scheda del browser (PIANO.md, §20): prima del benvenuto, come installarla. Sull'iPhone
	// l'app installata ha dati suoi, separati da Safari: meglio installarla prima di cominciare.
	const installGate = () => (step() === 'welcome' && !state().restore && !inBrowserChosen() ? getWebInstall() : null);
	const choice = () => state().choice || (getData().settings?.detailMode === 'full' ? 'full' : null);

	// Passaggi da saltare: la chiave serve solo a chi ha scelto la versione completa e non ne ha già una valida
	// (per esempio da un backup). Una volta mostrato, il passaggio resta anche dopo la verifica: senza, "Avanti" e
	// "Indietro" non lo troverebbero più nella lista (e si tornava al benvenuto).
	function stepsFor(plan) {
		return STEPS.filter(id => id !== 'key' || (plan === 'full' && (getData().mode !== 'full' || state().keyShown)));
	}

	async function goTo(id, patch = {}) {
		await store.updateKv('onboarding', { ...patch, ...(id === 'key' ? { keyShown: true } : {}), step: id });
		await refresh();
		render();
		root.scrollTo?.({ top: 0, behavior: 'instant' });
		window.scrollTo({ top: 0, behavior: 'instant' });
		root.querySelector('h1')?.focus({ preventScroll: true });
	}
	const neighbour = delta => {
		const list = stepsFor(choice());
		return list[Math.min(list.length - 1, Math.max(0, list.indexOf(step()) + delta))];
	};
	const next = patch => goTo(neighbour(1), patch);
	const back = () => goTo(neighbour(-1));

	// Pulsanti in fondo allo schermo, a tutta larghezza e uno sotto l'altro: prima l'azione principale (`main`, HTML
	// già pronto, oppure il pulsante `nextLabel`), poi le altre (`extra`), per ultimo "Indietro".
	const frame = (content, { showBack = true, nextLabel = t('Avanti'), nextAttrs = 'data-ob-next', main = '', extra = '' } = {}) => `
		<div class="onboarding-step" data-step="${step()}">
			<div class="onboarding-progress" aria-hidden="true">${PROGRESS.map(id => `<span${id === (step() === 'key' ? 'cards' : step()) ? ' class="active"' : ''}></span>`).join('')}</div>
			<div class="onboarding-content">
				${content}
				${restoreNotice()}
			</div>
			${state().restore?.ok ? '' : `
				<div class="onboarding-actions">
					${main || (nextLabel ? `<button class="button" type="button" ${nextAttrs}>${nextLabel}</button>` : '')}
					${extra}
					${showBack ? `<button class="button secondary" type="button" data-ob-back>${t('Indietro')}</button>` : ''}
				</div>
			`}
		</div>
	`;

	// Esito del ripristino di un backup fatto durante l'onboarding: riuscito (si può entrare subito) o no. Se è riuscito
	// restano solo le due scelte dell'avviso, senza i pulsanti del passaggio.
	function restoreNotice() {
		const result = state().restore;
		if (!result) return '';
		if (!result.ok) {
			return `
				<div class="onboarding-notice error" role="alert">
					<p><strong>${t('Ripristino non riuscito.')}</strong> ${escapeHtml(result.message || '')}</p>
					<p>${t('Puoi riprovare con un altro file, oppure andare avanti senza backup.')}</p>
				</div>
			`;
		}
		return `
			<div class="onboarding-notice" role="status">
				<p><strong>${t('Backup ripristinato ✓')}</strong></p>
				${result.text ? `<p>${escapeHtml(result.text)}</p>` : ''}
				<p>${t('Profilo e impostazioni sono quelli del backup: puoi entrare subito, oppure continuare e rivedere le scelte.')}</p>
				<div class="onboarding-notice-actions">
					<button class="button" type="button" data-ob-finish>${t('Entra nell’app')}</button>
					<button class="button secondary" type="button" data-ob-dismiss>${t('Continua la configurazione')}</button>
				</div>
			</div>
		`;
	}

	// Interruttore Light / Completa e, sotto, la scheda di esempio della versione scelta, a tutta larghezza.
	const planSwitch = plan => `
		<div class="onboarding-plan-switch" role="radiogroup" aria-label="${t('Versione delle schede')}">
			${['light', 'full'].map(id => `<button class="onboarding-plan-option${plan === id ? ' active' : ''}" type="button" role="radio" aria-checked="${plan === id}" data-ob-plan="${id}">${PLANS[id].title}</button>`).join('')}
		</div>
	`;
	const sampleCard = plan => `
		<article class="onboarding-sample">
			<img class="onboarding-sample-poster" src="${SAMPLE.poster}" alt="" loading="lazy">
			<div class="onboarding-sample-body">
				<span class="onboarding-sample-title">${SAMPLE.title} (${SAMPLE.year})</span>
				<dl>
					<div><dt>${t('Tipo')}</dt><dd>${t('Film@tipo')}</dd></div>
					<div><dt>${t('Attori')}</dt><dd>${escapeHtml(SAMPLE.stars)}</dd></div>
					${plan === 'full' ? SAMPLE.full.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('') : ''}
				</dl>
			</div>
			<div class="onboarding-sample-plan">
				<ul class="pros">${PLANS[plan].pros.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>
				<ul class="cons">${PLANS[plan].cons.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>
			</div>
		</article>
	`;

	// Sotto il film del cuore scelto: i colori dalla sua locandina, accesi (si vedono subito, su questa schermata), con
	// la stessa anteprima delle Impostazioni: le pastiglie dei colori adatti e "Rimescola colori".
	const colorsOn = () => getData().settings?.posterTheme === true;
	const colorsPanel = () => (getData().favorite ? posterColorsPanel(getData().favorite, colorsOn(), posterTheme.info()) : '');
	const colorsRow = () => `
		<div class="onboarding-colors" data-ob-colors${getData().favorite ? '' : ' hidden'}>
			<div class="setting-switch-row">
				<span><span id="ob-colors-label">${t('Colora l’app con la sua locandina')}</span><span id="ob-colors-help" class="help-text">${t('Si cambia quando vuoi dalle Impostazioni.')}</span></span>
				<button class="setting-switch" type="button" role="switch" aria-checked="${colorsOn()}" aria-labelledby="ob-colors-label" aria-describedby="ob-colors-help" data-ob-colors-switch><span class="setting-switch-thumb" aria-hidden="true"></span></button>
			</div>
			<div class="onboarding-colors-panel" data-ob-colors-panel>${colorsPanel()}</div>
		</div>
	`;

	// Film, interruttore o colori cambiati, o colori appena letti dalla locandina (updateColors da script.js): la riga si
	// aggiorna sul posto, perché "Chi sei?" non si ridisegna (si perderebbe quello che si sta scrivendo).
	// Dopo aver scelto il film del cuore, appena l'anteprima dei colori è pronta la pagina scorre fin lì: stava sotto,
	// fuori dallo schermo, con le pastiglie e "Rimescola colori".
	let revealColors = false;
	function updateColors() {
		const row = root.querySelector('[data-ob-colors]');
		if (!row) return;
		row.hidden = !getData().favorite;
		row.querySelector('[data-ob-colors-switch]').setAttribute('aria-checked', String(colorsOn()));
		const panel = row.querySelector('[data-ob-colors-panel]');
		panel.innerHTML = colorsPanel();
		hydrateIcons(panel);
		if (revealColors && (panel.querySelector('.poster-preview') || !colorsOn())) {
			revealColors = false;
			row.scrollIntoView({ block: 'end', behavior: 'smooth' });
		}
	}

	// Film del cuore scelto o tolto: va subito nel profilo, e la prima volta accende i colori dalla locandina.
	async function saveFavorite(movieId) {
		await store.updateKv('profile', { favoriteMovieId: movieId });
		if (movieId && getData().settings?.posterTheme === undefined) await store.updateKv('settings', { posterTheme: true });
		revealColors = Boolean(movieId);
		await refresh();
		updateColors();
	}

	// Il primo passaggio della versione web nel browser: i passi per installarla, con "Installa" di Chrome se c'è, e
	// "Continua nel browser" per chi vuole provarla subito (su un computer è l'azione principale).
	function installView(install) {
		const inBrowser = primary => `<button class="button${primary ? '' : ' secondary'}" type="button" data-ob-browser>${t('Continua nel browser')}</button>`;
		const main = install.canPrompt ? installButton() : (install.kind === 'other' ? inBrowser(true) : '');
		return frame(`
			<div class="onboarding-language">
				<span id="ob-language-label" class="visually-hidden">${t('Lingua')}</span>
				${languageSwitch('ob-language-label')}
			</div>
			<img class="onboarding-logo" src="assets/logo.svg" alt="">
			<h1 tabindex="-1">${t('Installa myCimmena')}</h1>
			<p class="onboarding-lead">${t('Aggiungila alla schermata Home: si apre a tutto schermo come un’app, funziona anche senza rete e i dati restano sul telefono.')}</p>
			<div class="onboarding-install">${installSteps(install)}</div>
			${install.kind === 'ios' ? `<p class="onboarding-privacy">${t('Installala prima di cominciare: quello che inserisci qui in Safari non passa all’app sulla schermata Home.')}</p>` : ''}
		`, { showBack: false, nextLabel: '', main, extra: install.kind === 'other' && !install.canPrompt ? '' : inBrowser(false) });
	}

	const VIEWS = {
		welcome: () => (installGate() ? installView(installGate()) : frame(`
			<div class="onboarding-language">
				<span id="ob-language-label" class="visually-hidden">${t('Lingua')}</span>
				${languageSwitch('ob-language-label')}
			</div>
			<img class="onboarding-logo" src="assets/logo.svg" alt="">
			<h1 tabindex="-1">${t('Ti do il benvenuto in myCimmena')}</h1>
			<p class="onboarding-lead">${t('Sì, hai letto bene.')}</p>
			<ul class="onboarding-features">
				<li>${icon('movie')}<span><strong>${t('Cosa vuoi vedere')}</strong><small>${t('Film e serie in watchlist, con l’Hypometro per dire quanta voglia hai di ognuno.')}</small></span></li>
				<li>${icon('casino')}<span><strong>${t('Cosa guardare stasera')}</strong><small>${t('La serata in programma e il Randomizer, che sceglie a caso dalla watchlist.')}</small></span></li>
				<li>${icon('inventory_2')}<span><strong>${t('Cosa hai visto')}</strong><small>${t('Il diario con voti, note ed episodi, e le statistiche su quanto e cosa guardi.')}</small></span></li>
			</ul>
			<p class="onboarding-privacy">${t('Niente account e niente pubblicità: tutto resta sul tuo telefono.')}</p>
		`, { showBack: false, nextLabel: t('Iniziamo'), extra: `<button class="button secondary" type="button" data-ob-restore>${t('Ho un backup: ripristinalo')}</button>` })),
		who: () => frame(`
			<h1 tabindex="-1">${t('Chi sei?')}</h1>
			<form class="form-grid onboarding-form" data-ob-form>
				<div class="field full"><label for="ob-name">${t('Come ti chiami?')}</label><input id="ob-name" name="name" type="text" maxlength="60" autocomplete="given-name" enterkeyhint="done" value="${escapeHtml(profile().name || '')}" placeholder="${t('Il nome con cui ti saluto')}"></div>
				${isNativeApp() ? `<div class="field full"><label for="ob-birthday-day">${t('Quando compi gli anni?')} <span>${t('(facoltativo, per farti gli auguri)')}</span></label>${birthdayFields('ob-birthday', profile().birthday)}</div>` : ''}
				<div class="field full">
					<span class="field-label">${t('Il tuo film del cuore')} <span>${t('(facoltativo)')}</span></span>
					${renderMoviePicker(getData().favorite)}
					${colorsRow()}
				</div>
			</form>
		`),
		// Scelta e conferma insieme: la scheda d'esempio della versione scelta, con i suoi pro e contro.
		cards: () => {
			const plan = choice() || 'light';
			return frame(`
				<h1 tabindex="-1">${t('Quanto dettagliate vuoi le schede?')}</h1>
				<p class="onboarding-lead">${t('Lo stesso film nelle due versioni. Si cambia quando vuoi dalle Impostazioni.')}</p>
				${planSwitch(plan)}
				${sampleCard(plan)}
			`, { nextLabel: t('Scelgo {plan}', { plan: PLANS[plan].title }), nextAttrs: 'data-ob-confirm' });
		},
		key: () => frame(`
			<h1 tabindex="-1">${t('La chiave di OMDb')}</h1>
			<p class="onboarding-lead">${t('È gratuita e personale: con questa l’app scarica da OMDb trama, regista, durata e genere dei titoli, e le stagioni con gli episodi delle serie, senza passare da altri server. Finché non c’è, le schede restano light e gli episodi delle serie li indichi tu.')}</p>
			${renderKeySetup({ later: false, verified: getData().mode === 'full' })}
		`, getData().mode === 'full'
			? {}
			: { nextLabel: '', extra: `<button class="button secondary" type="button" data-ob-key-later>${t('La inserisco più tardi')}</button>` }),
		// Prima da dove (Letterboxd, IMDb o da zero), poi i passaggi solo per quel servizio. Da Letterboxd, finita la
		// watchlist, lo stesso file porta anche diario e voti (diaryOffer).
		import: () => {
			if (state().offerDiary) return diaryOffer();
			const source = IMPORT_SOURCES[state().importSource] ? state().importSource : '';
			if (!source) {
				return frame(`
					<h1 tabindex="-1">${t('Hai già una watchlist altrove?')}</h1>
					<p class="onboarding-lead">${t('Se tieni i film da vedere su Letterboxd o IMDb, puoi portarli in myCimmena.')}</p>
					<div class="onboarding-sources">
						<button class="onboarding-source" type="button" data-ob-source="letterboxd"><strong>${t('Sì, su Letterboxd')}</strong><span>${t('Watchlist, diario, voti e cuori: ti guido passo per passo')}</span></button>
						<button class="onboarding-source" type="button" data-ob-source="imdb"><strong>${t('Sì, su IMDb')}</strong><span>${t('La Watchlist, e se vuoi anche i voti')}</span></button>
						<button class="onboarding-source" type="button" data-ob-next><strong>${t('No, parto da zero')}</strong><span>${t('Si può importare anche dopo, dalle Impostazioni')}</span></button>
					</div>
					<p class="onboarding-restore-link">${t('Hai un backup di myCimmena?')} <button class="text-button" type="button" data-ob-restore>${t('Ripristinalo')}</button></p>
				`, { nextLabel: '' });
			}
			return frame(`
				<h1 tabindex="-1">${t('Da {source}', { source: IMPORT_SOURCES[source] })}</h1>
				<p class="onboarding-lead">${t('Scarica il file così, poi sceglilo qui sotto.')}</p>
				${importHowTo(source)}
				<p class="help-text">${t('Non hai il file adesso? Puoi importare quando vuoi da Impostazioni → Importa da Letterboxd o IMDb.')}</p>
			`, {
				main: fileInput('data-ob-import-file', sourceFilesLabel(source)),
				extra: `<button class="button secondary" type="button" data-ob-next>${t('Non ho il file adesso')}</button><button class="button secondary" type="button" data-ob-source="">${t('Indietro')}</button>`,
				showBack: false
			});
		},
		// Il saluto, con quello che è arrivato dall'importazione e il promemoria del backup (i dati stanno solo qui).
		end: () => {
			const imported = state().imported || {};
			const parts = [
				imported.watchlist ? tn(imported.watchlist, 'un titolo nella watchlist', '{count} titoli nella watchlist') : '',
				imported.diary ? tn(imported.diary, 'una visione nel diario', '{count} visioni nel diario') : ''
			].filter(Boolean);
			return frame(`
				<img class="onboarding-logo" src="assets/logo.svg" alt="">
				<h1 tabindex="-1">${profile().name ? t('Ciao, {name}!', { name: escapeHtml(profile().name) }) : t('Ciao!')}</h1>
				<p class="onboarding-lead">${parts.length ? t('È tutto pronto: ho portato {items}.', { items: parts.join(t(' e ')) }) : t('È tutto pronto. Cerca il primo film da aggiungere alla watchlist con il {icon} in alto.', { icon: icon('add') })}</p>
				<div class="onboarding-backup">
					${icon('save')}
					<p><strong>${t('I tuoi dati stanno solo su questo telefono.')}</strong> ${t('Ogni tanto esporta un backup da Impostazioni → Backup: serve anche per cambiare telefono. Dopo 30 giorni senza, te lo ricordo io.')}</p>
				</div>
			`, { nextLabel: t('Entra'), nextAttrs: 'data-ob-finish' });
		}
	};

	// Dopo la watchlist, diario e voti. Da IMDb i voti sono un file a parte: se non è stato scelto insieme alla
	// watchlist, ecco come scaricarlo. Scelto insieme, va nel diario subito dopo, nella stessa finestra: questa pagina,
	// sotto, serve se la finestra si chiude prima. Da Letterboxd sono nello stesso .zip (se l'app si è chiusa nel
	// frattempo il file non c'è più in memoria e lo si sceglie di nuovo).
	function diaryOffer() {
		const count = state().imported?.watchlist || 0;
		const arrived = count ? `${tn(count, 'Un titolo è arrivato nella tua watchlist.', '{count} titoli sono arrivati nella tua watchlist.')} ` : '';
		const imdb = state().importSource === 'imdb';
		const ready = lastFiles.length > 0;
		const lead = imdb
			? (ready ? t('Tra i file che hai scelto ci sono anche i tuoi voti: li porto nel diario?') : t('Hai dato dei voti su IMDb? Esportali anche quelli e li porto nel diario.'))
			: t('Nello stesso file di Letterboxd ci sono anche il tuo diario e i voti: li porto in myCimmena?');
		return frame(`
			<h1 tabindex="-1">${t('Watchlist importata ✓')}</h1>
			<p class="onboarding-lead">${arrived}${lead}</p>
			${imdb && !ready ? imdbRatingsHowTo() : ''}
			<p class="help-text">${imdb
				? t('Ogni voto entra nel diario. IMDb però dà il giorno del voto, non della visione: prima di importare scegli tu quali date tenere.')
				: t('Ogni visione entra nel diario con la sua data e il suo voto (le stelle di Letterboxd raddoppiate: 3½ stelle = 7 spipe).')}</p>
		`, {
			main: ready
				? `<button class="button" type="button" data-ob-import-diary>${t('Importa diario e voti')}</button>`
				: fileInput('data-ob-diary-file', imdb ? t('Scegli i file dei voti .csv') : t('Scegli di nuovo il file .zip')),
			extra: `<button class="button secondary" type="button" data-ob-next>${t('No, grazie')}</button>`,
			showBack: false
		});
	}

	// Quanto è arrivato, sommato a quello di prima, per il saluto: { watchlist, diary }.
	function importedSoFar(result) {
		const before = state().imported || {};
		const letterboxd = result?.kind === 'letterboxd';
		return {
			...before,
			watchlist: (before.watchlist || 0) + (letterboxd ? result.watchlist || 0 : result?.kind === 'watchlist' ? result.count || 0 : 0),
			diary: (before.diary || 0) + (letterboxd ? result.diary || 0 : result?.kind === 'diary' ? result.added || 0 : 0)
		};
	}
	// Da Letterboxd arriva tutto insieme (il percorso a passi): si va dritti al saluto.
	const letterboxdImported = result => next({ imported: importedSoFar(result), offerDiary: false });

	// Fine di un'importazione partita dal benvenuto: si contano i titoli e le visioni arrivati, per il saluto.
	// Poi diario e voti di IMDb: i file scelti insieme vengono subito dopo nella stessa finestra, e arrivano qui con
	// `kind: 'diary'`; senza, la proposta con come scaricarli (diaryOffer).
	async function watchlistImported(result) {
		if (result?.kind === 'letterboxd') return letterboxdImported(result);
		if (result?.kind === 'diary') return diaryImported(result);
		const imported = importedSoFar(result);
		if (lastFiles.length || state().importSource === 'imdb') return goTo('import', { imported, offerDiary: true });
		return next({ imported });
	}
	const diaryImported = result => next({ imported: importedSoFar(result), offerDiary: false });
	const importDiary = files => openImport({ files, kind: 'diary', afterImport: diaryImported, offerRest: false });

	// Risposte del modulo del passaggio corrente (nome, compleanno e film del cuore).
	function formValues() {
		const form = root.querySelector('[data-ob-form]');
		if (!form) return null;
		const values = {};
		for (const element of form.elements) {
			if (!element.name || (element.type === 'radio' && !element.checked)) continue;
			values[element.name] = element.value.trim();
		}
		return profileValues(values);
	}

	function render() {
		const active = isActive();
		document.documentElement.dataset.onboarding = String(active);
		root.hidden = !active;
		if (!active) {
			unbindKey();
			root.innerHTML = '';
			lastHtml = '';
			delete root.dataset.obStep;
			return;
		}
		// "Chi sei?" non si ridisegna per i ridisegni in sottofondo (una locandina appena scaricata, i dettagli di OMDb):
		// si perderebbe quello che si sta scrivendo.
		if (step() === 'who' && root.dataset.obStep === 'who' && root.querySelector('[data-ob-form]')) return;
		// Gli altri passaggi neanche, se non è cambiato niente: dopo un'importazione arrivano centinaia di locandine, e
		// a ogni ridisegno la pagina lampeggiava e un tocco a metà andava perso.
		const html = VIEWS[step()]();
		if (root.dataset.obStep === step() && html === lastHtml) return;
		unbindKey();
		lastHtml = html;
		root.dataset.obStep = step();
		root.innerHTML = html;
		hydrateIcons(root);
		if (step() === 'who') {
			// Il film scelto entra nel catalogo e subito nel profilo (per i colori); nome e compleanno vanno con "Avanti".
			bindMoviePicker(root, { onPick: movie => store.saveMovie(movie) });
			const favorite = root.querySelector('input[name="favoriteMovieId"]');
			favorite?.addEventListener('change', () => saveFavorite(favorite.value).catch(showErrorToast));
			// Il ✓ della tastiera chiude la tastiera: aperta, copriva "Avanti".
			root.querySelector('#ob-name')?.addEventListener('keydown', event => {
				if (event.key !== 'Enter') return;
				event.preventDefault();
				event.currentTarget.blur();
			});
		}
		if (step() === 'key') {
			// Chiave valida: si resta qui con l'esito e il pulsante "Avanti"; si prosegue quando lo decide l'utente.
			unbindKey = bindKeySetup(root, {
				useKey: details.useKey,
				onDone: async () => {
					await refresh();
					render();
				}
			});
		}
	}

	root.addEventListener('click', async event => {
		try {
			if (event.target.closest('[data-ob-browser]')) {
				inBrowser = true;
				try {
					localStorage.setItem(IN_BROWSER_KEY, '1');
				} catch {
					// Senza localStorage il benvenuto lo richiederà alla prossima apertura.
				}
				render();
				root.querySelector('h1')?.focus({ preventScroll: true });
				return;
			}
			if (event.target.closest('[data-web-install]')) {
				await promptInstall();
				return void render();
			}
			if (event.target.closest('[data-ob-back]')) return void await back();
			const colors = event.target.closest('[data-ob-colors-switch]');
			if (colors) {
				const on = colors.getAttribute('aria-checked') !== 'true';
				await store.updateKv('settings', { posterTheme: on });
				await refresh();
				updateColors();
				return;
			}
			// Un altro colore della locandina (una pastiglia o "Rimescola colori"): cambia subito, la pagina resta lì.
			const swatch = event.target.closest('[data-poster-choice]');
			if (swatch || event.target.closest('[data-poster-shuffle]')) {
				await (swatch ? posterTheme.choose(Number(swatch.dataset.posterChoice)) : posterTheme.shuffle());
				await refresh();
				updateColors();
				root.querySelector(swatch ? `[data-poster-choice="${swatch.dataset.posterChoice}"]` : '[data-poster-shuffle]')?.focus({ preventScroll: true });
				return;
			}
			const plan = event.target.closest('[data-ob-plan]');
			if (plan) return void await goTo('cards', { choice: plan.dataset.obPlan });
			const source = event.target.closest('[data-ob-source]');
			if (source) return void await goTo('import', { importSource: source.dataset.obSource || null });
			if (event.target.closest('[data-ob-import-diary]') && lastFiles.length) return void importDiary(lastFiles);
			if (event.target.closest('[data-ob-skip]')) return void await next();
			if (event.target.closest('[data-ob-restore]')) return void openBackup({ onResult: saveRestoreResult });
			if (event.target.closest('[data-ob-dismiss]')) return void await goTo(step(), { restore: null });
			if (event.target.closest('[data-ob-key-later]')) {
				await store.updateKv('settings', { detailMode: 'full', omdbKeyStatus: getData().settings?.omdbKeyStatus || 'missing' });
				return void await next();
			}
			if (event.target.closest('[data-ob-confirm]')) {
				const full = choice() === 'full';
				const settings = getData().settings || {};
				await store.updateKv('settings', full
					? { detailMode: 'full', omdbKeyStatus: settings.omdbKey && settings.omdbKeyStatus === 'valid' ? 'valid' : (settings.omdbKeyStatus || 'missing') }
					: { detailMode: 'light' });
				return void await next({ choice: full ? 'full' : 'light' });
			}
			if (event.target.closest('[data-ob-finish]')) {
				await store.updateKv('onboarding', { done: true, restore: null, finishedAt: new Date().toISOString() });
				await refresh();
				render();
				onFinish();
				return;
			}
			if (event.target.closest('[data-ob-next]')) {
				const values = formValues();
				if (values) await store.updateKv('profile', values);
				await next();
				if (values?.birthday) onProfileSaved();
			}
		} catch (error) {
			showErrorToast(error);
		}
	});

	// I file scelti dal pulsante: si smistano (IMDb ne fa uno per lista, con nomi a caso) e la finestra dell'importazione
	// parte con quelli della watchlist; diario e voti vengono subito dopo, nella stessa finestra. Senza una watchlist tra
	// i file si passa subito al diario. Dalla proposta del diario: i voti di IMDb, o di nuovo lo .zip di Letterboxd.
	root.addEventListener('change', async event => {
		const input = event.target.closest('[data-ob-import-file], [data-ob-diary-file]');
		const files = [...(input?.files || [])];
		if (!files.length) return;
		input.value = '';
		try {
			// Lo .zip di Letterboxd (anche scelto di nuovo dalla proposta del diario): il percorso a passi, con tutto.
			if (await readLetterboxdExport(files)) {
				lastFiles = [];
				return void openImport({ files, offerRest: false, afterImport: result => letterboxdImported(result).catch(showErrorToast) });
			}
			if (input.matches('[data-ob-diary-file]')) {
				lastFiles = files;
				return void importDiary(files);
			}
			const sorted = await sortImportFiles(files);
			lastFiles = sorted.diary;
			if (!sorted.watchlist.length && sorted.diary.length) return void importDiary(sorted.diary);
			// Tutti i file: la finestra prende quelli della watchlist e dagli altri sa quali titoli hai già visto; poi passa a
			// quelli (offerRest). Senza voti, la finestra si chiude dopo la watchlist e qui c'è come scaricarli.
			openImport({ files, offerRest: sorted.diary.length > 0, afterImport: result => watchlistImported(result).catch(showErrorToast) });
		} catch (error) {
			showErrorToast(error);
		}
	});

	// Esito del ripristino (backup-ui.js), salvato prima che l'app si ridisegni. Il backup può contenere un onboarding
	// già finito: qui resta aperto, con l'avviso, finché l'utente non sceglie se entrare subito o continuare.
	async function saveRestoreResult(result) {
		await store.updateKv('onboarding', { done: false, step: step(), restore: result });
	}

	// Tasto Indietro di Android durante l'onboarding: passaggio precedente; dai passaggi per un servizio si torna alla
	// domanda "da dove?". Dal primo l'app va in sottofondo ('minimize', back-button.js), come dalla Home.
	function handleBack() {
		if (!isActive()) return false;
		if (step() === 'welcome') return 'minimize';
		if (step() === 'import' && state().importSource && !state().offerDiary) goTo('import', { importSource: null });
		else back();
		return true;
	}

	return { render, isActive, handleBack, updateColors };
}
