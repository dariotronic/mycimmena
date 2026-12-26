// Grafici a locandine delle Statistiche (stats-ui.js): Hype e realtà (attesa nell'Hypometro contro il proprio voto) e
// Io e IMDb (voto IMDb contro il proprio voto). Zoom e spostamento, perché con tanti film le locandine si ammassano.
// Lo zoom è sui dati: si restringe l'intervallo mostrato e le locandine restano grandi uguali, quindi quelle vicine
// si separano. La griglia e la diagonale si ridisegnano per l'intervallo mostrato e i film che ne escono si
// nascondono. Assi, griglia e diagonale di ogni grafico vengono dalla sua scala (chartScale), scritta sul grafico.
//
// Si ingrandisce con i pulsanti + e − (un passo è ×√2: due clic raddoppiano), con Ctrl o ⌘ + rotellina (anche il
// pinch del trackpad), con due dita sul telefono, col doppio clic sul fondo o con la tastiera (+, −, 0 per la vista
// intera) sul grafico. Lo stesso grafico si apre anche a tutto schermo (stats-ui.js), con il suo zoom.
// Quando è ingrandito ci si sposta trascinando, col mouse o col dito, o con le frecce; un trascinamento non apre
// la scheda del film su cui è partito. La rotellina senza Ctrl resta allo scorrimento della pagina. Lo zoom a
// passi (pulsanti, tastiera, doppio clic, rotellina) è animato; trascinamento e pinch seguono il gesto.
import { HYPE_LEVELS } from './hype.js';
import { escapeHtml } from './domain.js';
import { t, getLanguage } from './i18n.js';

export const HYPE_FULL_VIEW = Object.freeze({ x0: 0, x1: 5, y0: 0, y1: 10 });
export const HYPE_MAX_ZOOM = 8;
// Un passo dei pulsanti, della tastiera e del doppio clic: dalla vista intera allo zoom massimo sono sei passi.
export const HYPE_ZOOM_STEP = Math.SQRT2;
// Rotellina: uno scatto (100 px) vale circa un passo; il pinch del trackpad, a piccoli delta, va più fine.
const WHEEL_ZOOM = Math.log(HYPE_ZOOM_STEP) / 100;
// Durata (ms) dell'animazione di un passo di zoom.
const ZOOM_DURATION = 260;
// Spostamento di un trascinamento (in px) oltre il quale non è più un clic.
const DRAG_THRESHOLD = 5;

const percent = value => `${Math.round(value * 10000) / 100}%`;
const tickText = value => (getLanguage() === 'en' ? String(value) : String(value).replace('.', ','));
const round1 = value => Math.round(value * 10) / 10;

// Scala di un grafico. `full`: l'intervallo intero dei dati. `columns(view)`: le colonne della griglia mostrate,
// con etichetta ed eventuale titolo. `diagonal`: gli estremi [x0, y0, x1, y1] della diagonale "come previsto".
// `expected`: dove e cosa scrivere accanto alla diagonale nella vista intera. `axis`: il nome dell'asse
// orizzontale nel testo per i lettori di schermo.
// - 'hype': attesa nell'Hypometro da 0 a 5 (colonne con le emoji dei livelli), diagonale = l'attesa portata su 10.
// - 'imdb': voto IMDb da `from` a `to` (colonne numerate) e nostro voto da `low` a `high`, diagonale = lo stesso
//   voto di IMDb, dove le due scale si sovrappongono.
export function chartScale(kind = 'hype', from = 0, to = 10, low = 0, high = 10) {
	if (kind === 'imdb') {
		const label = Math.max(from, low) + (to - from) * 0.08;
		const start = Math.max(from, low);
		const end = Math.min(to, high);
		return {
			full: { x0: from, x1: to, y0: low, y1: high },
			columns: view => {
				const span = view.x1 - view.x0;
				const step = span > 3 ? 1 : span >= 1 ? 0.5 : 0.2;
				const values = [];
				for (let value = Math.ceil(view.x0 / step - 1e-9) * step; value <= view.x1 + 1e-9; value += step) values.push(round1(value));
				return values.map(value => ({ value, label: tickText(value) }));
			},
			diagonal: [start, start, end, end],
			expected: { x: label, y: label + 0.5, text: t('↗ come IMDb') },
			axis: 'IMDb'
		};
	}
	return {
		full: HYPE_FULL_VIEW,
		columns: () => HYPE_LEVELS.map((level, value) => ({ value, label: level.emoji, title: level.label })),
		diagonal: [0, 0, 5, 10],
		expected: { x: 0.5, y: 2, text: t('↗ come previsto') },
		axis: t('attesa')
	};
}

// La scala scritta sul grafico (data-scale, data-x0, data-x1, data-y0, data-y1): la card e la copia a tutto
// schermo la ritrovano.
export const scaleAttributes = (kind, from, to, low, high) => kind === 'imdb' ? `data-scale="imdb" data-x0="${from}" data-x1="${to}" data-y0="${low}" data-y1="${high}"` : 'data-scale="hype"';
const scaleOf = plot => chartScale(plot.dataset.scale, Number(plot.dataset.x0), Number(plot.dataset.x1), Number(plot.dataset.y0), Number(plot.dataset.y1));

export const viewZoom = (view, full = HYPE_FULL_VIEW) => (full.x1 - full.x0) / (view.x1 - view.x0);

// Tiene l'intervallo dentro i dati (`full`) e lo zoom tra 1 e HYPE_MAX_ZOOM, a parità di centro.
export function clampView(view, full = HYPE_FULL_VIEW) {
	const fit = (start, end, low, high) => {
		const whole = high - low;
		const span = Math.min(whole, Math.max(whole / HYPE_MAX_ZOOM, end - start));
		const from = Math.min(Math.max((start + end) / 2 - span / 2, low), high - span);
		return [from, from + span];
	};
	const [x0, x1] = fit(view.x0, view.x1, full.x0, full.x1);
	const [y0, y1] = fit(view.y0, view.y1, full.y0, full.y1);
	return { x0, x1, y0, y1 };
}

// Ingrandisce di `factor` (sotto 1 riduce) tenendo fermo il punto del grafico a `fx`, `fy` (frazioni da 0 a 1 da
// sinistra e dal basso): quello sotto il cursore o tra le dita resta lì.
export function zoomView(view, factor, fx = 0.5, fy = 0.5, full = HYPE_FULL_VIEW) {
	const zoom = Math.min(HYPE_MAX_ZOOM, Math.max(1, viewZoom(view, full) * factor));
	const spanX = (full.x1 - full.x0) / zoom;
	const spanY = (full.y1 - full.y0) / zoom;
	const focusX = view.x0 + fx * (view.x1 - view.x0);
	const focusY = view.y0 + fy * (view.y1 - view.y0);
	const x0 = focusX - fx * spanX;
	const y0 = focusY - fy * spanY;
	return clampView({ x0, x1: x0 + spanX, y0, y1: y0 + spanY }, full);
}

// Sposta di `dx`, `dy` (frazioni della larghezza e dell'altezza, verso destra e verso il basso): il contenuto
// segue il dito o il mouse.
export function panView(view, dx, dy, full = HYPE_FULL_VIEW) {
	const spanX = view.x1 - view.x0;
	const spanY = view.y1 - view.y0;
	return clampView({ x0: view.x0 - dx * spanX, x1: view.x1 - dx * spanX, y0: view.y0 + dy * spanY, y1: view.y1 + dy * spanY }, full);
}

// Locandine troppo vicine sullo schermo (meno del 6% della larghezza e del 15% dell'altezza mostrate) fanno gruppo
// e si allargano di lato, metà a sinistra e metà a destra del loro punto. `items` hanno `x` e `y` nei dati.
// Restituisce lo spostamento (in larghezze di locandina) di ogni film, nell'ordine di `items`.
export function hypeShifts(items, view = HYPE_FULL_VIEW) {
	const nearX = 0.06 * (view.x1 - view.x0);
	const nearY = 0.15 * (view.y1 - view.y0);
	const near = (first, second) => Math.abs(first.x - second.x) < nearX && Math.abs(first.y - second.y) < nearY;
	const order = items.map((item, index) => ({ ...item, index })).sort((first, second) => first.x - second.x || first.y - second.y);
	const groups = [];
	for (const item of order) {
		const group = groups.find(members => members.some(other => near(other, item)));
		if (group) group.push(item);
		else groups.push([item]);
	}
	const shifts = new Array(items.length).fill(0);
	for (const group of groups) group.forEach((item, position) => { shifts[item.index] = position - (group.length - 1) / 2; });
	return shifts;
}

// Griglia per l'intervallo mostrato: righe dei voti fino al 10 (ogni 2, 1 o ½ spipa, secondo lo zoom), colonne della scala,
// la diagonale e, nella vista intera, la sua etichetta.
export function hypeGridHtml(view = HYPE_FULL_VIEW, scale = chartScale()) {
	const spanX = view.x1 - view.x0;
	const spanY = view.y1 - view.y0;
	const x = value => (value - view.x0) / spanX;
	const y = value => (value - view.y0) / spanY;
	const step = spanY > 6 ? 2 : spanY > 3 ? 1 : 0.5;
	const rows = [];
	for (let value = Math.ceil(view.y0 / step - 1e-9) * step; value <= Math.min(view.y1, 10) + 1e-9; value += step) rows.push(Math.round(value * 2) / 2);
	const columns = scale.columns(view).filter(column => column.value >= view.x0 - 1e-9 && column.value <= view.x1 + 1e-9);
	const full = viewZoom(view, scale.full) < 1.001;
	const [dx0, dy0, dx1, dy1] = scale.diagonal;
	const { expected } = scale;
	return `
		${rows.map(value => `<span class="scatter-grid-y" style="--y: ${percent(y(value))}"><span>${tickText(value)}</span></span>`).join('')}
		${columns.map(column => `<span class="scatter-grid-x" style="--x: ${percent(x(column.value))}"><span${column.title ? ` title="${escapeHtml(column.title)}"` : ''}>${column.label}</span></span>`).join('')}
		<svg class="hype-diagonal" viewBox="0 0 100 100" preserveAspectRatio="none"><line x1="${round4(x(dx0) * 100)}" y1="${round4(100 - y(dy0) * 100)}" x2="${round4(x(dx1) * 100)}" y2="${round4(100 - y(dy1) * 100)}" vector-effect="non-scaling-stroke"></line></svg>
		${full ? `<span class="hype-expected" style="--x: ${percent(x(expected.x))}; --y: ${percent(y(expected.y))}">${escapeHtml(expected.text)}</span>` : ''}
	`;
}
const round4 = value => Math.round(value * 10000) / 10000;

// Collega lo zoom al grafico dentro `root` (la card di Hype e realtà o il modale a tutto schermo), partendo da
// `view` (di solito la vista intera). Ogni ridisegno delle Statistiche crea un grafico nuovo. Restituisce
// `getView` e `setView`, per portare la vista dalla card al modale e ritorno.
export function bindHypeZoom(root, view) {
	const plot = root?.querySelector('[data-hype-plot]');
	if (!plot) return;
	const scale = scaleOf(plot);
	const { full } = scale;
	const grid = plot.querySelector('.hype-grid');
	const points = [...plot.querySelectorAll('.hype-point')].map(element => ({ element, x: Number(element.dataset.x), y: Number(element.dataset.y) }));
	const buttons = Object.fromEntries([...root.querySelectorAll('[data-hype-zoom]')].map(button => [button.dataset.hypeZoom, button]));
	const status = root.querySelector('.hype-zoom-status');
	view = clampView(view || full, full);

	// `announce`: aggiorna anche il testo per i lettori di schermo (non a ogni fotogramma di un'animazione).
	function render(announce = true) {
		const spanX = view.x1 - view.x0;
		const spanY = view.y1 - view.y0;
		grid.innerHTML = hypeGridHtml(view, scale);
		const shifts = hypeShifts(points, view);
		points.forEach((point, index) => {
			const x = (point.x - view.x0) / spanX;
			const y = (point.y - view.y0) / spanY;
			point.element.hidden = x < -0.02 || x > 1.02 || y < -0.02 || y > 1.02;
			point.element.style.setProperty('--x', percent(x));
			point.element.style.setProperty('--y', percent(y));
			point.element.style.setProperty('--shift', String(shifts[index]));
		});
		const zoom = viewZoom(view, full);
		const zoomed = zoom > 1.001;
		plot.classList.toggle('zoomed', zoomed);
		// I pulsanti seguono la meta di un'animazione in corso, non il fotogramma.
		const goal = viewZoom(animation?.target || view, full);
		if (buttons.out) buttons.out.disabled = goal <= 1.001;
		if (buttons.in) buttons.in.disabled = goal >= HYPE_MAX_ZOOM - 0.001;
		if (status && announce) status.textContent = zoomed ? t('Zoom {zoom}×: {axis} da {x0} a {x1}, voto da {y0} a {y1}.', { zoom: tickText(Math.round(zoom * 10) / 10), axis: scale.axis, x0: tickText(Math.round(view.x0 * 10) / 10), x1: tickText(Math.round(view.x1 * 10) / 10), y0: tickText(Math.round(view.y0 * 10) / 10), y1: tickText(Math.round(view.y1 * 10) / 10) }) : '';
	}
	// Zoom animato (pulsanti, tastiera, doppio clic, rotellina): la vista scivola verso `target` rallentando alla
	// fine. Interpolare gli estremi tiene fermo il punto di fuoco. I clic ravvicinati si sommano: il passo dopo
	// parte dalla meta di quello in corso. Trascinamento e pinch restano immediati (update) e fermano l'animazione.
	let animation = null;
	const stopAnimation = () => {
		if (animation) cancelAnimationFrame(animation.frame);
		animation = null;
	};
	const update = next => {
		stopAnimation();
		view = next;
		render();
	};
	const target = () => animation?.target || view;
	const animateTo = next => {
		if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
			update(next);
			return;
		}
		stopAnimation();
		const from = { ...view };
		const start = performance.now();
		const frame = now => {
			const progress = Math.min(1, (now - start) / ZOOM_DURATION);
			const eased = 1 - (1 - progress) ** 3;
			view = Object.fromEntries(Object.keys(from).map(key => [key, from[key] + (next[key] - from[key]) * eased]));
			const done = progress >= 1;
			if (done) {
				view = next;
				animation = null;
			} else animation.frame = requestAnimationFrame(frame);
			render(done);
		};
		animation = { target: next, frame: requestAnimationFrame(frame) };
	};
	// Punto del grafico sotto il cursore, in frazioni da sinistra e dal basso.
	const focusAt = (clientX, clientY) => {
		const rect = plot.getBoundingClientRect();
		return [Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)), Math.min(1, Math.max(0, 1 - (clientY - rect.top) / rect.height))];
	};

	buttons.in?.addEventListener('click', () => animateTo(zoomView(target(), HYPE_ZOOM_STEP, 0.5, 0.5, full)));
	buttons.out?.addEventListener('click', () => animateTo(zoomView(target(), 1 / HYPE_ZOOM_STEP, 0.5, 0.5, full)));

	plot.addEventListener('wheel', event => {
		if (!event.ctrlKey && !event.metaKey) return;
		event.preventDefault();
		const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
		animateTo(zoomView(target(), Math.exp(-delta * WHEEL_ZOOM), ...focusAt(event.clientX, event.clientY), full));
	}, { passive: false });

	plot.addEventListener('dblclick', event => {
		if (event.target.closest('.hype-point')) return;
		animateTo(zoomView(target(), HYPE_ZOOM_STEP, ...focusAt(event.clientX, event.clientY), full));
	});

	plot.addEventListener('keydown', event => {
		if (event.target !== plot) return;
		const moves = { ArrowLeft: [0.1, 0], ArrowRight: [-0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] };
		if (event.key === '+' || event.key === '=') animateTo(zoomView(target(), HYPE_ZOOM_STEP, 0.5, 0.5, full));
		else if (event.key === '-') animateTo(zoomView(target(), 1 / HYPE_ZOOM_STEP, 0.5, 0.5, full));
		else if (event.key === '0') animateTo({ ...full });
		else if (moves[event.key]) update(panView(view, ...moves[event.key], full));
		else return;
		event.preventDefault();
	});

	// Trascinamento (un dito o il mouse, solo con lo zoom) e pinch (due dita). Il puntatore si cattura solo quando
	// il gesto diventa un trascinamento, così un tocco sulla locandina resta un clic che apre la scheda.
	const pointers = new Map();
	let dragged = false;
	let pinch = null;
	plot.addEventListener('pointerdown', event => {
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY });
		if (pointers.size === 1) dragged = false;
		if (pointers.size === 2) {
			const [first, second] = [...pointers.values()];
			pinch = { distance: Math.hypot(first.x - second.x, first.y - second.y) || 1 };
		}
	});
	plot.addEventListener('pointermove', event => {
		const pointer = pointers.get(event.pointerId);
		if (!pointer) return;
		const rect = plot.getBoundingClientRect();
		if (pointers.size >= 2 && pinch) {
			const [first, second] = [...pointers.values()];
			const before = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
			pointer.x = event.clientX;
			pointer.y = event.clientY;
			const [a, b] = [...pointers.values()];
			const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
			const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
			const zoomed = zoomView(view, distance / pinch.distance, ...focusAt(middle.x, middle.y), full);
			pinch.distance = distance;
			dragged = true;
			update(panView(zoomed, (middle.x - before.x) / rect.width, (middle.y - before.y) / rect.height, full));
			return;
		}
		const dx = event.clientX - pointer.x;
		const dy = event.clientY - pointer.y;
		if (!dragged && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < DRAG_THRESHOLD) return;
		if (viewZoom(view, full) <= 1.001) return;
		if (!dragged) {
			dragged = true;
			plot.setPointerCapture?.(event.pointerId);
			plot.classList.add('dragging');
		}
		pointer.x = event.clientX;
		pointer.y = event.clientY;
		update(panView(view, dx / rect.width, dy / rect.height, full));
	});
	const release = event => {
		pointers.delete(event.pointerId);
		if (pointers.size < 2) pinch = null;
		if (!pointers.size) plot.classList.remove('dragging');
	};
	plot.addEventListener('pointerup', release);
	plot.addEventListener('pointercancel', release);
	// Dopo un trascinamento il clic che segue non apre la scheda del film.
	plot.addEventListener('click', event => {
		if (!dragged) return;
		dragged = false;
		event.preventDefault();
		event.stopPropagation();
	}, true);

	// Da che parte aprire la pillola dei voti (stats-ui.js, scorePill), misurata quando compare col mouse o col
	// focus: sopra se ci sta tra la locandina ingrandita e la barra del titolo (che la coprirebbe), altrimenti sotto;
	// allineata a un lato se uscirebbe dal grafico. Dipende dall'altezza della pillola, dallo zoom e dalla misura del
	// grafico (card o tutto schermo), quindi la sola posizione della locandina non basta.
	const bar = root.querySelector('.stats-scatter-bar, .stats-hype-dialog-bar');
	function placePill(element) {
		const pill = element.querySelector('.hype-pill');
		if (!pill) return;
		pill.style.display = 'inline-flex';
		pill.style.visibility = 'hidden';
		const { offsetWidth: width, offsetHeight: height } = pill;
		pill.style.display = '';
		pill.style.visibility = '';
		const area = plot.getBoundingClientRect();
		const zoom = Number.parseFloat(getComputedStyle(element).getPropertyValue('--hover-scale')) || 1;
		// translate(-50%, 50%) mette il centro della locandina sul suo punto (left, bottom).
		const centerX = area.left + element.offsetLeft;
		const centerY = area.top + element.offsetTop + element.offsetHeight;
		const limit = bar ? bar.getBoundingClientRect().bottom : area.top;
		const pillTop = centerY - (element.offsetHeight * zoom) / 2 - 6 * zoom - height;
		const start = centerX - width / 2 < area.left;
		element.classList.toggle('pill-below', pillTop < limit + 4);
		element.classList.toggle('pill-start', start);
		element.classList.toggle('pill-end', !start && centerX + width / 2 > area.right);
	}
	plot.addEventListener('pointerover', event => {
		const point = event.target.closest?.('.hype-point');
		if (point && !point.contains(event.relatedTarget)) placePill(point);
	});
	plot.addEventListener('focusin', event => {
		const point = event.target.closest?.('.hype-point');
		if (point) placePill(point);
	});

	render();
	return { getView: () => ({ ...target() }), setView: next => update(clampView(next, full)) };
}
