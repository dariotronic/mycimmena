// Tasto Indietro di Android (plugin @capacitor/app). Senza questo gestore Capacitor chiude l'app al primo tocco.
// In ordine: chiude il menu ⋮ di una riga, poi la finestra sopra a tutte (rispettando chi la vuole tenere aperta, come un
// aggiornamento che si sta scaricando), poi torna alla vista precedente; dalla Home mette l'app in sottofondo invece di
// chiuderla, come fanno le app di sistema.
import { route } from './navigation.js';
import { topDialog } from './modals.js';

// `onBack` (facoltativo) gestisce il tasto dopo le finestre aperte, per esempio nell'onboarding: se restituisce true
// basta così; con 'minimize' l'app va in sottofondo (il primo passaggio dell'onboarding).
export function initBackButton({ onBack = () => false } = {}) {
	const app = globalThis.Capacitor?.Plugins?.App;
	if (!app?.addListener) return;
	app.addListener('backButton', ({ canGoBack }) => handleBack({ app, canGoBack, onBack }));
}

export function handleBack({ app, canGoBack, onBack = () => false }) {
	// Il menu ⋮ si chiude da solo al tasto Esc (watchlist.js).
	if (document.querySelector('.row-menu')) {
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		return;
	}
	// Prima la finestra aperta (anche sopra l'onboarding: il pannello di un menù, il backup), poi il resto.
	const { dialog, busy } = topDialog();
	if (dialog) {
		// Lo stesso evento del tasto Esc: i moduli che bloccano la chiusura lo annullano.
		const cancel = new Event('cancel', { cancelable: true });
		if (dialog.dispatchEvent(cancel) && dialog.open) dialog.close();
		return;
	}
	// Un foglio sta già uscendo: due tocchi veloci non devono anche cambiare pagina.
	if (busy) return;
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
