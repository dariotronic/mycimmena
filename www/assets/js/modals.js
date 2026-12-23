// Finestre di tutta l'app (<dialog>): entrano ed escono con un'animazione (style.css: [open] per l'entrata,
// .is-closing per l'uscita), la pagina sotto resta ferma finché c'è un modale aperto (body.modal-open) e dove il
// contenuto scorre, senza barra, una sfumatura in alto e in basso dice che c'è altro (.dialog-scroll, con le classi
// fade-top e fade-bottom).
// close() e showModal() passano da qui: close() fa partire l'uscita e chiude davvero alla fine dell'animazione,
// quindi l'evento "close" arriva allora. Esc fa lo stesso.
// I metodi originali si prendono in enableModals (script.js), così il modulo si può importare anche senza DOM.
let nativeShowModal = null;
let nativeClose = function close(value) {
	return this.close(value);
};
let reducedMotion = { matches: true };
// Se l'animazione d'uscita non arriva alla fine (scheda in background, stile mancante) si chiude comunque.
const EXIT_FALLBACK_MS = 450;
const closing = new Map();
// Le finestre aperte, dalla prima all'ultima: il tasto Indietro (back-button.js) chiude quella sopra a tutte, che non è
// per forza l'ultima nella pagina.
const stack = [];

// { dialog, busy }: la finestra in cima che si può chiudere (null se non ce n'è), e se una sta già uscendo.
export function topDialog() {
	const open = stack.filter(dialog => dialog.open && dialog.isConnected);
	const ready = open.filter(dialog => !closing.has(dialog) && !dialog.classList.contains('is-dismissing'));
	return { dialog: ready.at(-1) || null, busy: ready.length < open.length };
}

const openModals = () => {
	try {
		return document.querySelectorAll('dialog:modal');
	} catch {
		return document.querySelectorAll('dialog[open]');
	}
};
function syncScrollLock() {
	document.body.classList.toggle('modal-open', openModals().length > 0);
}

// Chiude subito, senza animazione (es. un foglio ancora aperto quando si cambia pagina).
export function closeDialogNow(dialog, value) {
	settleMorph(dialog);
	closing.get(dialog)?.cancel();
	if (dialog.open) nativeClose.call(dialog, value);
	// Se la finestra sta per sparire dalla pagina il suo evento "close" non arriva a document: si aggiorna qui.
	if (stack.includes(dialog)) stack.splice(stack.indexOf(dialog), 1);
	syncScrollLock();
}

function animatedClose(dialog, value) {
	if (!dialog.open || closing.has(dialog)) return;
	// Una crescita ancora in corso coprirebbe l'uscita: finisce subito.
	settleMorph(dialog);
	// Trascinato giù dal dito (sheet-gestures.js) il foglio è già uscito: si chiude e basta.
	if (reducedMotion.matches || dialog.classList.contains('is-dismissing') || !dialog.isConnected) {
		nativeClose.call(dialog, value);
		return;
	}
	dialog.classList.add('is-closing');
	const animation = getComputedStyle(dialog).animationName;
	if (!animation || animation === 'none') {
		dialog.classList.remove('is-closing');
		nativeClose.call(dialog, value);
		return;
	}
	let timer = 0;
	const onEnd = event => {
		// Anche il velo (::backdrop) e i figli mandano animationend: conta solo quella del riquadro.
		if (event.target === dialog && !event.pseudoElement) finish();
	};
	const cleanup = () => {
		window.clearTimeout(timer);
		dialog.removeEventListener('animationend', onEnd);
		dialog.classList.remove('is-closing');
		closing.delete(dialog);
	};
	const finish = () => {
		cleanup();
		if (dialog.open) nativeClose.call(dialog, value);
	};
	dialog.addEventListener('animationend', onEnd);
	timer = window.setTimeout(finish, EXIT_FALLBACK_MS);
	closing.set(dialog, { cancel: cleanup });
}

// Contenuto che arriva dopo l'apertura (dettagli del film, recensioni): il modale si apre basso con uno skeleton
// e qui si allunga (o si accorcia) fino alla nuova misura, invece di saltare. `mutate` cambia il contenuto; a modale
// chiuso, mentre esce o è trascinato, o con meno movimento richiesto, il cambio è immediato. Un cambio durante
// l'animazione riparte dalla posizione di quel momento.
// Sul telefono il foglio, attaccato al fondo, sale invece di crescere: il contenuto prende subito la misura finale e
// il foglio parte spostato in giù di quanto è cresciuto (transform, mossa dalla scheda grafica, senza ricalcolare le
// misure a ogni fotogramma). Se sta ancora entrando, il contenuto aspetta che sia fermo (al più l'entrata, 340ms):
// il primo fotogramma col contenuto nuovo è pesante e, a metà di un movimento, lo farebbe scattare.
// Altrove, e per un foglio che si accorcia, si anima l'altezza.
const MORPH_ID = 'dialog-morph';
const MORPH_MS = 360;
const MORPH_EASING = 'cubic-bezier(.2, .8, .2, 1)';
let phoneSheets = { matches: false };
const morphs = new Map();
const waiting = new Map();

// Un cambio rimasto in attesa dell'entrata si fa subito (il modale si chiude, o arriva un altro cambio).
function flushWaiting(dialog) {
	const job = waiting.get(dialog);
	waiting.delete(dialog);
	job?.();
}

// Porta subito alla fine la crescita in corso, e fa il cambio ancora in attesa (chi chiude il modale o comincia a
// trascinarlo non li aspetta).
export function settleMorph(dialog) {
	flushWaiting(dialog);
	morphs.get(dialog)?.finish();
}

function startMorph(dialog, keyframes, { holdFirstFrame = false } = {}) {
	const animation = dialog.animate(keyframes, { duration: MORPH_MS, easing: MORPH_EASING });
	animation.id = MORPH_ID;
	morphs.set(dialog, animation);
	const done = () => {
		if (morphs.get(dialog) === animation) morphs.delete(dialog);
	};
	animation.addEventListener('finish', done);
	animation.addEventListener('cancel', done);
	if (!holdFirstFrame) return;
	// Il primo fotogramma col contenuto nuovo è il più pesante (stile, misure e disegno di tutto). Un'animazione
	// dell'altezza gira sul thread della pagina e il suo tempo partirebbe prima di quel fotogramma: se ne mangerebbe
	// un pezzo e il modale salterebbe avanti. Resta ferma alla misura di partenza e parte al fotogramma dopo.
	animation.pause();
	requestAnimationFrame(() => requestAnimationFrame(() => {
		if (animation.playState === 'paused') animation.play();
	}));
}

export function morphDialog(dialog, mutate) {
	const busy = dialog?.classList.contains('is-closing') || dialog?.classList.contains('is-dragging') || dialog?.classList.contains('is-dismissing');
	if (!dialog?.open || busy || reducedMotion.matches || typeof dialog.animate !== 'function') {
		if (dialog) flushWaiting(dialog);
		mutate();
		return;
	}
	const sheet = phoneSheets.matches && dialog.classList.contains('action-dialog');
	if (sheet) {
		// Entrata dal basso, o ritorno su dopo un trascinamento: il cambio aspetta la fine, poi si riparte da qui.
		const moving = dialog.getAnimations().filter(animation => animation.id !== MORPH_ID && animation.playState === 'running');
		if (moving.length) {
			const queued = waiting.get(dialog);
			waiting.set(dialog, queued ? () => { queued(); mutate(); } : mutate);
			if (!queued) {
				Promise.allSettled(moving.map(animation => animation.finished)).then(() => {
					const job = waiting.get(dialog);
					waiting.delete(dialog);
					if (job) morphDialog(dialog, job);
				});
			}
			return;
		}
	}
	flushWaiting(dialog);
	const fromHeight = dialog.offsetHeight;
	const fromTop = dialog.getBoundingClientRect().top;
	morphs.get(dialog)?.cancel();
	mutate();
	if (sheet) {
		const rise = fromTop - dialog.getBoundingClientRect().top;
		if (rise >= 1) {
			startMorph(dialog, [{ transform: `translateY(${rise}px)` }, { transform: 'none' }]);
			return;
		}
	}
	const toHeight = dialog.offsetHeight;
	if (Math.abs(toHeight - fromHeight) < 2) return;
	startMorph(dialog, [{ height: `${fromHeight}px` }, { height: `${toHeight}px` }], { holdFirstFrame: true });
}

// Sfumature dove il contenuto scorre: in alto se si è scesi, in basso se c'è altro sotto.
function updateFade(scroller) {
	const rest = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
	scroller.classList.toggle('fade-top', scroller.scrollTop > 2);
	scroller.classList.toggle('fade-bottom', rest > 2);
}
const pendingRoots = new Set();
let fadeFrame = 0;
function scheduleFades(root) {
	if (!root) return;
	pendingRoots.add(root);
	if (fadeFrame) return;
	fadeFrame = window.requestAnimationFrame(() => {
		fadeFrame = 0;
		pendingRoots.forEach(item => item.querySelectorAll('.dialog-scroll').forEach(updateFade));
		pendingRoots.clear();
	});
}
// Il contenuto cambia misura (dettagli caricati, immagini, gruppi aperti): si ricalcola.
const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => entries.forEach(entry => scheduleFades(entry.target.closest('dialog'))));
const watched = new Map();
function observeScrollers(dialog) {
	dialog.querySelectorAll('.dialog-scroll').forEach(scroller => {
		resizeObserver?.observe(scroller);
		[...scroller.children].forEach(child => resizeObserver?.observe(child));
	});
}
function watchFades(dialog) {
	if (!watched.has(dialog)) {
		const observer = new MutationObserver(() => {
			observeScrollers(dialog);
			scheduleFades(dialog);
		});
		observer.observe(dialog, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden'] });
		watched.set(dialog, observer);
	}
	observeScrollers(dialog);
	scheduleFades(dialog);
}

export function enableModals() {
	if (nativeShowModal) return;
	nativeShowModal = HTMLDialogElement.prototype.showModal;
	nativeClose = HTMLDialogElement.prototype.close;
	reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
	phoneSheets = window.matchMedia('(max-width: 640px)');
	HTMLDialogElement.prototype.close = function close(value) {
		animatedClose(this, value);
	};
	HTMLDialogElement.prototype.showModal = function showModal() {
		// Riaperto mentre usciva: l'uscita si ferma e il modale resta aperto (l'animazione d'entrata riparte).
		closing.get(this)?.cancel();
		if (!this.open) nativeShowModal.call(this);
		if (stack.includes(this)) stack.splice(stack.indexOf(this), 1);
		stack.push(this);
		document.body.classList.add('modal-open');
		watchFades(this);
	};
	// Esc: dopo gli altri ascoltatori del dialog. Chi l'ha già gestito (preventDefault, come la conferma) chiude da
	// sé; altrimenti si chiude qui, con l'animazione, invece della chiusura immediata del browser.
	document.addEventListener('cancel', event => {
		const dialog = event.target;
		if (!(dialog instanceof HTMLDialogElement)) return;
		dialog.addEventListener('cancel', late => {
			if (late.defaultPrevented || !late.cancelable) return;
			late.preventDefault();
			dialog.close();
		}, { once: true });
	}, true);
	document.addEventListener('close', event => {
		const dialog = event.target;
		if (!(dialog instanceof HTMLDialogElement)) return;
		if (stack.includes(dialog)) stack.splice(stack.indexOf(dialog), 1);
		morphs.get(dialog)?.cancel();
		watched.get(dialog)?.disconnect();
		watched.delete(dialog);
		dialog.querySelectorAll('.dialog-scroll').forEach(scroller => resizeObserver?.unobserve(scroller));
		syncScrollLock();
	}, true);
	document.addEventListener('scroll', event => {
		if (event.target instanceof Element && event.target.classList.contains('dialog-scroll')) updateFade(event.target);
	}, { capture: true, passive: true });
	// Un'immagine caricata dentro un modale aperto può allungarne il contenuto.
	document.addEventListener('load', event => {
		if (event.target instanceof HTMLImageElement) scheduleFades(event.target.closest('dialog[open]'));
	}, true);
}
