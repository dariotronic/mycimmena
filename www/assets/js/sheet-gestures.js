// Telefono: i modali salgono dal basso come fogli (style.css) e si chiudono anche trascinandoli verso il basso,
// come nelle app. Si trascina dalla maniglia e dall'intestazione, o dal contenuto quando è già in cima; i controlli
// che si trascinano o si tengono premuti (cursori, voto a gatti, grafici, editor, episodi) restano fuori. Chiudere così vale come Esc:
// parte l'evento "cancel" del dialog (chi lo gestisce, come la conferma, decide cosa fare) e poi close().
// Il foglio segue il dito senza attrito; al rilascio esce con la velocità che aveva il dito, o torna su morbido.
import { settleMorph } from './modals.js';

const OWN_GESTURES = 'input, textarea, select, [contenteditable="true"], .rating-slider, .movie-vote-control, .hype-plot, [data-episode], [data-structure-step]';
const START_SLOP = 6;
const VELOCITY_WINDOW = 100; // ms: la velocità è la media dell'ultimo tratto, non dell'ultimo evento
const STILL_MS = 80; // ms senza movimenti prima di staccare il dito: si era fermato, la spinta non conta
export const CLOSE_VELOCITY = 0.35; // px/ms: una spinta così chiude anche se il foglio è sceso poco
export const BACK_VELOCITY = -0.1; // px/ms: se al rilascio il dito risale, il foglio resta aperto
export const CLOSE_DISTANCE = 110; // px (o il 22% del foglio, se è più basso): oltre, lasciarlo andare chiude
const CLOSE_RATIO = 0.22;
const MOMENTUM_MS = 150; // dove arriverebbe il foglio con lo slancio del dito: conta quello, non dove si è staccato
// Uscita: alla velocità del dito, ma mai più lenta di così e mai più lunga di EXIT_MAX_MS.
const EXIT_MIN_SPEED = 1.5; // px/ms
const EXIT_MIN_MS = 140;
const EXIT_MAX_MS = 300;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Velocità del dito al rilascio (px/ms, positiva verso il basso), dagli spostamenti dell'ultimo tratto. Se il dito
// è rimasto fermo prima di staccarsi, la velocità è zero: conta l'ultimo movimento, non quello di prima.
export function releaseVelocity(samples, endTime) {
	const last = samples[samples.length - 1];
	if (!last || samples.length < 2 || endTime - last.time > STILL_MS) return 0;
	const recent = samples.filter(sample => last.time - sample.time <= VELOCITY_WINDOW);
	const first = recent.length > 1 ? recent[0] : samples[samples.length - 2];
	return (last.y - first.y) / Math.max(1, last.time - first.time);
}

// Al rilascio: chiudere o tornare su?
export function shouldDismiss({ offset, velocity, height }) {
	if (velocity <= BACK_VELOCITY) return false;
	if (velocity >= CLOSE_VELOCITY) return true;
	return offset + Math.max(0, velocity) * MOMENTUM_MS >= Math.min(CLOSE_DISTANCE, height * CLOSE_RATIO);
}

// Durata e curva dell'uscita, in modo che il foglio parta alla velocità del dito: con x1 = 1/3 e x2 = 2/3 la
// cubic-bezier avanza uniforme nel tempo e la sua pendenza iniziale è 3·y1. Un dito lento accelera (fino a una
// caduta che parte da ferma), uno veloce rallenta un poco verso la fine, quando il foglio è già quasi fuori.
export function dismissMotion({ offset, height, velocity }) {
	const remaining = Math.max(1, height - offset);
	const speed = Math.max(0, velocity);
	const duration = Math.round(clamp(remaining / Math.max(speed, EXIT_MIN_SPEED), EXIT_MIN_MS, EXIT_MAX_MS));
	const startSlope = clamp(speed * duration / remaining, 0, 3);
	const endSlope = clamp(2 - startSlope, 0.4, 2);
	const round = value => Number(value.toFixed(3));
	return { duration, easing: `cubic-bezier(0.333, ${round(startSlope / 3)}, 0.667, ${round(1 - endSlope / 3)})` };
}

function resetSheet(dialog) {
	dialog.classList.remove('is-dragging', 'is-dismissing');
	for (const property of ['transform', '--sheet-drag', '--sheet-exit-ms', '--sheet-exit-ease']) dialog.style.removeProperty(property);
}

// Il primo antenato (fino al dialog) che scorre davvero: se non è in cima il dito scorre il contenuto.
function scrollerOf(node, dialog) {
	for (let element = node; element; element = element.parentElement) {
		const { overflowY } = getComputedStyle(element);
		if (/(auto|scroll)/.test(overflowY) && element.scrollHeight > element.clientHeight + 1) return element;
		if (element === dialog) break;
	}
	return null;
}

export function enableSheetGestures() {
	const phone = window.matchMedia('(max-width: 640px)');
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
	let drag = null;

	document.addEventListener('touchstart', event => {
		drag = null;
		if (!phone.matches || event.touches.length !== 1) return;
		const dialog = event.target.closest?.('dialog.action-dialog[open]');
		if (!dialog || dialog.classList.contains('is-dismissing') || event.target.closest(OWN_GESTURES)) return;
		const touch = event.touches[0];
		drag = {
			dialog,
			startX: touch.clientX,
			startY: touch.clientY,
			samples: [{ y: touch.clientY, time: event.timeStamp }],
			offset: 0,
			height: 0,
			active: false,
			scroller: scrollerOf(event.target, dialog)
		};
	}, { passive: true });

	document.addEventListener('touchmove', event => {
		if (!drag) return;
		const touch = event.touches[0];
		const dx = touch.clientX - drag.startX;
		const dy = touch.clientY - drag.startY;
		if (!drag.active) {
			if (Math.abs(dx) < START_SLOP && Math.abs(dy) < START_SLOP) return;
			// Verso l'alto, di lato o con il contenuto non in cima: è uno scorrimento, non un trascinamento.
			if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || (drag.scroller && drag.scroller.scrollTop > 0)) {
				drag = null;
				return;
			}
			drag.active = true;
			// Il foglio che stava ancora salendo coi dettagli arrivati (modals.js) si ferma alla sua misura: da qui
			// lo muove il dito.
			settleMorph(drag.dialog);
			// L'altezza si legge una volta sola: rileggerla a ogni movimento costringerebbe il browser a ricalcolare
			// stile e misure prima di ogni fotogramma.
			drag.height = drag.dialog.offsetHeight || 1;
			drag.dialog.classList.add('is-dragging');
		}
		event.preventDefault();
		drag.samples.push({ y: touch.clientY, time: event.timeStamp });
		while (drag.samples.length > 2 && event.timeStamp - drag.samples[0].time > VELOCITY_WINDOW) drag.samples.shift();
		drag.offset = Math.max(0, dy);
		drag.dialog.style.transform = `translateY(${drag.offset}px)`;
		drag.dialog.style.setProperty('--sheet-drag', Math.min(1, drag.offset / drag.height).toFixed(3));
	}, { passive: false });

	function close(dialog) {
		if (dialog.open && dialog.dispatchEvent(new Event('cancel', { cancelable: true })) && dialog.open) dialog.close();
		resetSheet(dialog);
	}

	function finish(event) {
		if (!drag) return;
		const { dialog, active, offset, height, samples } = drag;
		drag = null;
		if (!active) return;
		const velocity = releaseVelocity(samples, event.timeStamp);
		dialog.classList.remove('is-dragging');
		if (!shouldDismiss({ offset, velocity, height })) {
			// Torna su (la transizione è in style.css), e il velo con lui.
			dialog.style.removeProperty('transform');
			dialog.style.removeProperty('--sheet-drag');
			return;
		}
		if (reducedMotion.matches) {
			close(dialog);
			return;
		}
		const { duration, easing } = dismissMotion({ offset, height, velocity });
		dialog.style.setProperty('--sheet-exit-ms', `${duration}ms`);
		dialog.style.setProperty('--sheet-exit-ease', easing);
		dialog.classList.add('is-dismissing');
		dialog.style.transform = 'translateY(100%)';
		dialog.style.setProperty('--sheet-drag', '1'); // il velo sfuma mentre il foglio esce
		let timer = 0;
		const done = transition => {
			if (transition && (transition.target !== dialog || transition.propertyName !== 'transform')) return;
			dialog.removeEventListener('transitionend', done);
			window.clearTimeout(timer);
			close(dialog);
		};
		dialog.addEventListener('transitionend', done);
		// Se la transizione non arriva alla fine (scheda in background) si chiude comunque.
		timer = window.setTimeout(done, duration + 120);
	}
	document.addEventListener('touchend', finish);
	document.addEventListener('touchcancel', finish);
	// Un foglio chiuso in altro modo a metà trascinamento non resta spostato alla prossima apertura.
	document.addEventListener('close', event => {
		if (event.target instanceof HTMLDialogElement) resetSheet(event.target);
	}, true);
}
