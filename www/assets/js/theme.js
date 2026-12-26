// Modalità colore (giorno o notte): l'interruttore è nelle Impostazioni e la scelta resta salvata sul dispositivo.
// boot.js applica la modalità salvata prima del primo disegno.
import { showToast } from './toasts.js';
import { t } from './i18n.js';

const COLOR_MODE_KEY = 'mycimmena-color-mode';
const themeColorMeta = document.querySelector('meta[name="theme-color"]');

// Icone della barra di stato e di quella di navigazione di Android: seguono il tema dell'app, non quello del
// telefono (altrimenti con il telefono in modalità scura le icone restano chiare sul fondo chiaro di giorno).
// SystemBars è un plugin del core di Capacitor 8: 'DARK' = icone chiare su fondo scuro, 'LIGHT' = il contrario.
// Nel browser (npm run serve) il plugin non c'è e non succede niente.
function syncSystemBars(isNight) {
	const systemBars = globalThis.Capacitor?.Plugins?.SystemBars;
	if (!systemBars?.setStyle) return;
	systemBars.setStyle({ style: isNight ? 'DARK' : 'LIGHT' }).catch(error => {
		console.error('Impossibile aggiornare lo stile delle barre di sistema.', error);
	});
}

function setColorMode(mode, persist = false) {
	const isNight = mode === 'night';
	document.documentElement.dataset.theme = isNight ? 'night' : 'day';
	document.querySelectorAll('[data-theme-toggle]').forEach(toggle => {
		toggle.setAttribute('aria-checked', String(isNight));
		toggle.title = isNight ? t('Passa alla modalità giorno') : t('Passa alla modalità notte');
	});
	document.querySelectorAll('[data-theme-label]').forEach(label => {
		label.textContent = isNight ? t('Modalità notte') : t('Modalità giorno');
	});
	if (themeColorMeta) themeColorMeta.content = isNight ? '#0e0d0c' : '#f4f2ee';
	syncSystemBars(isNight);
	// Per i colori dal film del cuore (poster-theme-ui.js), che hanno una palette per modalità.
	document.dispatchEvent(new CustomEvent('colormodechange', { detail: { mode: isNight ? 'night' : 'day' } }));
	if (persist) {
		try {
			localStorage.setItem(COLOR_MODE_KEY, isNight ? 'night' : 'day');
		} catch (error) {
			console.error('Impossibile salvare la modalità colore scelta.', error);
		}
	}
}

export function initColorMode() {
	setColorMode(document.documentElement.dataset.theme);
	document.addEventListener('click', event => {
		const toggle = event.target.closest('[data-theme-toggle]');
		if (!toggle) return;
		const nextMode = toggle.getAttribute('aria-checked') === 'true' ? 'day' : 'night';
		setColorMode(nextMode, true);
		showToast('themeChanged', { mode: nextMode });
	});
}
