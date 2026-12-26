// Lingua dell'app (PIANO.md, §19): italiano o inglese. I testi restano scritti in italiano nel codice, dentro t():
// t('Impostazioni') in inglese dà 'Settings' (lang/en.js); con i valori, t('{count} titoli', { count }). Senza
// traduzione il testo resta in italiano (un test controlla che ogni t() del codice l'abbia).
// La lingua si decide una volta, prima di tutto il resto (questo modulo è il primo che i moduli leggono): quella scelta
// nel benvenuto o nelle Impostazioni, salvata sul dispositivo come la modalità colore; se non c'è, quella del telefono.
// Per cambiarla chooseLanguage salva e riapre l'app, così anche i testi preparati all'avvio sono nella lingua nuova.
// Fuori dal browser (i test) resta l'italiano.
import { EN } from './lang/en.js';

export const LANGUAGES = Object.freeze(['it', 'en']);
export const LANGUAGE_NAMES = Object.freeze({ it: 'Italiano', en: 'English' });
const LANGUAGE_KEY = 'mycimmena-language';

// La scelta salvata, se c'è; altrimenti italiano con il telefono in italiano, inglese con qualsiasi altra lingua.
export const startingLanguage = (saved, deviceLanguage = globalThis.navigator?.language || 'it') =>
	(LANGUAGES.includes(saved) ? saved : String(deviceLanguage).toLowerCase().startsWith('it') ? 'it' : 'en');

function savedLanguage() {
	try {
		return localStorage.getItem(LANGUAGE_KEY);
	} catch {
		return null;
	}
}

let current = typeof window !== 'undefined' && typeof localStorage !== 'undefined' ? startingLanguage(savedLanguage()) : 'it';
export const getLanguage = () => current;
// Per date e numeri (Intl).
export const locale = () => (current === 'en' ? 'en-GB' : 'it-IT');

export function setLanguage(language) {
	current = language === 'en' ? 'en' : 'it';
	if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = current;
	return current;
}
setLanguage(current);

// Salva la lingua scelta e riapre l'app nella stessa pagina.
export function chooseLanguage(language) {
	const next = language === 'en' ? 'en' : 'it';
	try {
		localStorage.setItem(LANGUAGE_KEY, next);
	} catch (error) {
		console.error('Impossibile salvare la lingua scelta.', error);
	}
	if (next !== current) location.reload();
}

const fill = (text, values) => (values
	? text.replace(/\{(\w+)\}/g, (match, key) => (Object.hasOwn(values, key) ? String(values[key]) : match))
	: text);

// Una parola italiana con due traduzioni si distingue con un contesto dopo la @: t('Film@tipo') è "Movie", t('Film')
// "Movies". In italiano (o senza traduzione) il contesto non si vede.
const CONTEXT = /@[a-z]+$/;

export function t(text, values) {
	const source = String(text ?? '');
	return fill(current === 'en' && Object.hasOwn(EN, source) ? EN[source] : source.replace(CONTEXT, ''), values);
}

// Singolare o plurale, con il numero in {count}: tn(3, '{count} titolo', '{count} titoli') → "3 titoli".
export const tn = (count, one, many, values = {}) => t(Number(count) === 1 ? one : many, { count, ...values });

// Se un testo italiano ha la traduzione inglese (per i test).
export const hasTranslation = text => Object.hasOwn(EN, text);

// Testi fissi della pagina (index.html: barra in basso, finestre), all'avvio e prima che le viste disegnino il resto.
// Le frasi con dentro un link o un grassetto hanno data-t: si traduce tutto il loro HTML insieme (la chiave è l'HTML
// con gli spazi ridotti a uno), le altre un testo alla volta.
const ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt'];
const squash = text => text.trim().replace(/\s+/g, ' ');
export function translateStatic(root) {
	if (current === 'it' || !root || typeof document === 'undefined') return;
	for (const element of root.querySelectorAll('[data-t]')) element.innerHTML = t(squash(element.innerHTML));
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const trimmed = node.nodeValue.trim();
		if (!trimmed || node.parentElement?.closest('script, style')) continue;
		node.nodeValue = node.nodeValue.replace(trimmed, t(squash(trimmed)));
	}
	for (const element of [root, ...root.querySelectorAll('*')]) {
		for (const name of ATTRIBUTES) {
			if (element.hasAttribute?.(name)) element.setAttribute(name, t(element.getAttribute(name)));
		}
	}
}
