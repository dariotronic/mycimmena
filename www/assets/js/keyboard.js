// Tastiera del telefono: Android accorcia la WebView e la barra in basso saliva sopra i tasti, togliendo spazio ai
// risultati. Mentre si scrive l'app segna `keyboard-open` sulla pagina e style.css la nasconde.
const KEYBOARD_MIN = 140; // px: meno di così è la barra dell'indirizzo di un browser, non una tastiera
const TEXT_FIELD = 'textarea, [contenteditable="true"], input:not([type="range"], [type="checkbox"], [type="radio"], [type="file"], [type="hidden"], [type="button"])';

export const keyboardOpen = ({ full, height, writing }) => Boolean(writing) && full - height >= KEYBOARD_MIN;

export function initKeyboard() {
	let width = window.innerWidth;
	let full = window.innerHeight;
	function update() {
		// Girando il telefono l'altezza intera è un'altra.
		if (window.innerWidth !== width) {
			width = window.innerWidth;
			full = window.innerHeight;
		}
		full = Math.max(full, window.innerHeight);
		const writing = document.activeElement?.matches?.(TEXT_FIELD);
		document.documentElement.classList.toggle('keyboard-open', keyboardOpen({ full, height: window.innerHeight, writing }));
	}
	window.addEventListener('resize', update);
	document.addEventListener('focusin', update);
	document.addEventListener('focusout', () => window.setTimeout(update, 0));
}
