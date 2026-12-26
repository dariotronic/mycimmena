// Tasto Indietro di Android (plugin @capacitor/app). Senza questo gestore Capacitor chiude l'app al primo tocco.
// In ordine: chiude il menu ⋮ di una riga, poi la finestra sopra a tutte (rispettando chi la vuole tenere aperta, come un
// aggiornamento che si sta scaricando), poi torna alla vista precedente; dalla Home mette l'app in sottofondo invece di
// chiuderla, come fanno le app di sistema.
// Nella versione web (PIANO.md, §20) Indietro passa dalla cronologia del browser: initWebBack, più sotto.
import { route } from './navigation.js';
import { topDialog } from './modals.js';

// `onBack` (facoltativo) gestisce il tasto dopo le finestre aperte, per esempio nell'onboarding: se restituisce true
// basta così; con 'minimize' l'app va in sottofondo (il primo passaggio dell'onboarding).
export function initBackButton({ onBack = () => false } = {}) {
	const app = globalThis.Capacitor?.Plugins?.App;
	if (!app?.addListener) return;
	app.addListener('backButton', ({ canGoBack }) => handleBack({ app, canGoBack, onBack }));
}

// Quello che Indietro chiude prima di tutto. true se ha chiuso qualcosa, o se un foglio sta già uscendo: due tocchi
// veloci non devono anche cambiare pagina.
function closeTop() {
	// Il menu ⋮ si chiude da solo al tasto Esc (watchlist.js).
	if (document.querySelector('.row-menu')) {
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		return true;
	}
	// Prima la finestra aperta (anche sopra l'onboarding: il pannello di un menù, il backup), poi il resto.
	const { dialog, busy } = topDialog();
	if (dialog) {
		// Lo stesso evento del tasto Esc: i moduli che bloccano la chiusura lo annullano.
		const cancel = new Event('cancel', { cancelable: true });
		if (dialog.dispatchEvent(cancel) && dialog.open) dialog.close();
		return true;
	}
	return busy;
}

export function handleBack({ app, canGoBack, onBack = () => false }) {
	if (closeTop()) return;
	const handled = onBack();
	if (handled === 'minimize') return void app.minimizeApp();
	if (handled) return;
	if (route() !== 'home') {
		if (canGoBack) history.back();
		else location.hash = '#home';
		return;
	}
	app.minimizeApp();
}

// Nel browser, e nella versione web installata, il tasto o il gesto Indietro torna indietro nella cronologia. Sopra la
// prima voce se ne tiene una in più con lo stesso indirizzo (GUARD), così anche dalla prima vista Indietro arriva qui
// invece di uscire. A ogni Indietro:
// - se c'è qualcosa da chiudere (menu, finestra, passaggio dell'onboarding, modifica della serata) si chiude e si rimette
//   una voce con l'indirizzo di prima: la vista non cambia (script.js ignora il cambio d'hash che arriva subito dopo);
// - altrimenti si torna alla vista precedente, come in un sito;
// - arrivati in fondo (BASE) fuori dalla Home si va in Home; dalla Home `onExitHint` (un avviso) e, se entro poco arriva
//   un altro Indietro, si esce. Se no la voce in più torna.
const BASE = 'base';
const GUARD = 'guard';
const EXIT_WINDOW_MS = 2500;
let quietHash = null;

// Per script.js: true se questo cambio d'hash è solo l'indirizzo rimesso a posto dopo aver chiuso qualcosa.
export function takeQuietHashChange() {
	if (quietHash === null) return false;
	const quiet = quietHash === location.hash;
	quietHash = null;
	return quiet;
}

export function initWebBack({ onBack = () => false, onExitHint = () => {} } = {}) {
	if (globalThis.Capacitor?.isNativePlatform?.()) return;
	const kind = () => history.state?.mycimmena;
	if (kind() !== GUARD) {
		if (kind() !== BASE) history.replaceState({ mycimmena: BASE }, '');
		history.pushState({ mycimmena: GUARD }, '');
	}
	let current = location.href;
	let exitTimer = null;
	window.addEventListener('hashchange', () => {
		current = location.href;
	});
	window.addEventListener('popstate', () => {
		const from = current;
		current = location.href;
		clearTimeout(exitTimer);
		const stay = () => {
			if (location.href !== from) quietHash = new URL(from).hash;
			history.pushState({ mycimmena: GUARD }, '', from);
			current = from;
		};
		if (closeTop()) return stay();
		const handled = onBack();
		if (handled && handled !== 'minimize') return stay();
		// Una vista precedente: la disegna il cambio d'hash (script.js).
		if (kind() !== BASE) return;
		if (route() !== 'home' && handled !== 'minimize') {
			location.replace('#home');
			history.replaceState({ mycimmena: BASE }, '');
			history.pushState({ mycimmena: GUARD }, '');
			current = location.href;
			return;
		}
		onExitHint();
		exitTimer = setTimeout(() => {
			if (kind() === BASE) history.pushState({ mycimmena: GUARD }, '');
		}, EXIT_WINDOW_MS);
	});
}
