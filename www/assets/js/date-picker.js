// Calendario per scegliere un giorno, al posto di <input type="date"> (che ogni browser disegna a modo suo): si apre
// sotto il campo, nella lingua dell'app con la settimana da lunedì, e i giorni prima di `min` o dopo `max` non si possono scegliere.
// Il valore (AAAA-MM-GG, o vuoto: la data si può lasciare da definire) sta in un campo nascosto con il nome del
// modulo; a ogni scelta parte un evento "input", come da un campo vero (meeting.js ci tiene la bozza).
// Da tastiera: frecce tra i giorni, Pagina su/giù tra i mesi, Inizio/Fine della settimana, Invio o spazio per
// scegliere, Esc per chiudere. Si chiude anche toccando o andando col tab fuori dal campo.
import { icon } from './icons.js';
import { getLanguage, locale, t } from './i18n.js';

const pad = value => String(value).padStart(2, '0');
// Il mese si conta da 0, come in Date.
export const isoDate = (year, month, day) => `${year}-${pad(month + 1)}-${pad(day)}`;

// { year, month, day } da "AAAA-MM-GG"; null se non è una data vera (anche "2026-02-30").
export function parseIsoDate(value) {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
	if (!match) return null;
	const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
	const date = new Date(Date.UTC(year, month, day));
	return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? { year, month, day } : null;
}

// Si lavora in UTC: le date sono giorni del calendario, senza ora, e non devono spostarsi col fuso.
const utc = ({ year, month, day }) => new Date(Date.UTC(year, month, day));
const format = options => new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', ...options });
const capitalize = text => text.charAt(0).toLocaleUpperCase('it') + text.slice(1);
const shift = (value, days) => {
	const date = utc(parseIsoDate(value));
	date.setUTCDate(date.getUTCDate() + days);
	return isoDate(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};
const daysIn = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

// "Giovedì 25 dicembre 2026"; vuoto se la data non è valida.
export function longDate(value) {
	const parts = parseIsoDate(value);
	return parts ? capitalize(format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(utc(parts))) : '';
}

export const monthTitle = (year, month) => capitalize(format({ month: 'long', year: 'numeric' }).format(utc({ year, month, day: 1 })));

// In inglese dai nomi di Intl (il 5 gennaio 2026 è un lunedì).
const WEEKDAYS = getLanguage() === 'en'
	? Array.from({ length: 7 }, (_, index) => ['short', 'long'].map(weekday => format({ weekday }).format(utc({ year: 2026, month: 0, day: 5 + index }))))
	: [['lun', 'lunedì'], ['mar', 'martedì'], ['mer', 'mercoledì'], ['gio', 'giovedì'], ['ven', 'venerdì'], ['sab', 'sabato'], ['dom', 'domenica']];

// Le settimane del mese, da lunedì: righe di 7 caselle, null per i giorni fuori dal mese.
export function monthWeeks(year, month) {
	const lead = (utc({ year, month, day: 1 }).getUTCDay() + 6) % 7;
	const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn(year, month) }, (_, index) => index + 1)];
	while (cells.length % 7) cells.push(null);
	return Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7));
}

// Il campo: il valore nascosto per il modulo, il pulsante con la data scritta per intero (apre il calendario) e il
// riquadro del calendario, vuoto finché è chiuso. `today` segna il giorno di oggi; `clearable: false` toglie
// "Nessuna data" (una visione ne ha sempre una).
export function datePickerField({ id, name, value = '', min = '', max = '', today = '', placeholder = t('Scegli il giorno'), clearable = true }) {
	const valid = parseIsoDate(value) ? value : '';
	const attribute = text => (parseIsoDate(text) ? text : '');
	return `
		<div class="date-picker" data-date-picker data-min="${attribute(min)}" data-max="${attribute(max)}" data-clearable="${clearable}" data-today="${attribute(today)}" data-placeholder="${placeholder.replace(/[&"<>]/g, '')}">
			<input id="${id}" type="hidden" name="${name}" value="${valid}">
			<button id="${id}-button" class="detail-input date-picker-toggle" type="button" aria-expanded="false" aria-controls="${id}-calendar">
				<span class="date-picker-value${valid ? '' : ' empty'}">${valid ? longDate(valid) : placeholder.replace(/[&"<>]/g, '')}</span>
			</button>
			<div id="${id}-calendar" class="date-calendar" role="group" aria-label="${t('Calendario')}" hidden></div>
		</div>
	`;
}

// Il calendario di un mese: intestazione con le frecce (non si va prima del mese di `min` né dopo quello di `max`), i
// giorni (oggi con l'anello, il giorno scelto pieno, quelli fuori dai limiti spenti) e in fondo "Oggi" e "Nessuna data".
// Un solo giorno è raggiungibile col tab (`focus`): gli altri con le frecce.
export function calendarMarkup({ year, month, selected = '', min = '', max = '', today = '', focus = '', clearable = true }) {
	const minParts = parseIsoDate(min);
	const atStart = Boolean(minParts) && (year < minParts.year || (year === minParts.year && month <= minParts.month));
	const maxParts = parseIsoDate(max);
	const atEnd = Boolean(maxParts) && (year > maxParts.year || (year === maxParts.year && month >= maxParts.month));
	const title = monthTitle(year, month);
	const rows = monthWeeks(year, month).map(week => `<tr>${week.map(day => {
		if (!day) return '<td></td>';
		const value = isoDate(year, month, day);
		const classes = ['date-calendar-day', value === today ? 'today' : '', value === selected ? 'selected' : ''].filter(Boolean).join(' ');
		const disabled = (Boolean(min) && value < min) || (Boolean(max) && value > max);
		return `<td><button class="${classes}" type="button" data-date="${value}" tabindex="${value === focus ? 0 : -1}" aria-pressed="${value === selected}"${value === today ? ' aria-current="date"' : ''} aria-label="${longDate(value)}${value === today ? t(', oggi') : ''}"${disabled ? ' disabled' : ''}>${day}</button></td>`;
	}).join('')}</tr>`).join('');
	const todayDisabled = !today || (Boolean(min) && today < min) || (Boolean(max) && today > max);
	return `
		<div class="date-calendar-head">
			<button class="icon-button date-calendar-nav" type="button" data-calendar-step="-1" aria-label="${t('Mese precedente')}" title="${t('Mese precedente')}"${atStart ? ' disabled' : ''}>${icon('chevron_left')}</button>
			<p class="date-calendar-month" aria-live="polite">${title}</p>
			<button class="icon-button date-calendar-nav" type="button" data-calendar-step="1" aria-label="${t('Mese successivo')}" title="${t('Mese successivo')}"${atEnd ? ' disabled' : ''}>${icon('chevron_right')}</button>
		</div>
		<table class="date-calendar-grid" aria-label="${title}">
			<thead><tr>${WEEKDAYS.map(([short, full]) => `<th scope="col" abbr="${full}">${short}</th>`).join('')}</tr></thead>
			<tbody>${rows}</tbody>
		</table>
		<div class="date-calendar-foot">
			<button class="button secondary compact" type="button" data-calendar-today${todayDisabled ? ' disabled' : ''}>${t('Oggi')}</button>
			${selected && clearable ? `<button class="button secondary compact" type="button" data-calendar-clear>${t('Nessuna data')}</button>` : ''}
		</div>
	`;
}

// Il giorno raggiunto con la tastiera a partire da `from`: frecce ±1 e ±7 giorni, Pagina su/giù ±1 mese (stesso
// giorno, o l'ultimo del mese), Inizio/Fine lunedì e domenica. Mai prima di `min` né dopo `max`. null per gli
// altri tasti.
export function keyTarget(key, from, min = '', max = '') {
	const parts = parseIsoDate(from);
	if (!parts) return null;
	const weekday = (utc(parts).getUTCDay() + 6) % 7;
	const month = step => {
		const index = parts.year * 12 + parts.month + step;
		const year = Math.floor(index / 12);
		const next = index - year * 12;
		return isoDate(year, next, Math.min(parts.day, daysIn(year, next)));
	};
	const target = {
		ArrowLeft: () => shift(from, -1),
		ArrowRight: () => shift(from, 1),
		ArrowUp: () => shift(from, -7),
		ArrowDown: () => shift(from, 7),
		PageUp: () => month(-1),
		PageDown: () => month(1),
		Home: () => shift(from, -weekday),
		End: () => shift(from, 6 - weekday)
	}[key]?.();
	if (!target) return null;
	if (min && target < min) return min;
	return max && target > max ? max : target;
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// L'altezza del riquadro passa con calma da quella di prima a quella nuova (aperto, chiuso, mese con una riga in più).
// Il riquadro che si anima non ha padding, bordo né spazio sopra (stanno in .date-calendar-box, dentro): così chiuso
// arriva davvero a zero, e quando sparisce non lascia uno scatto finale.
function animateHeight(element, from, to, done) {
	if (!element.animate || reducedMotion() || Math.abs(to - from) < 2) {
		done?.();
		return;
	}
	element.style.overflow = 'hidden';
	const animation = element.animate([{ height: `${from}px`, opacity: from ? 1 : 0 }, { height: `${to}px`, opacity: to ? 1 : 0 }], { duration: 260, easing: 'cubic-bezier(.4, 0, .2, 1)' });
	animation.onfinish = () => {
		element.style.overflow = '';
		done?.();
	};
}

// Collega ogni calendario dentro `root`. `onChange(valore)` è facoltativo: l'evento "input" del campo nascosto basta.
export function bindDatePickers(root, { onChange } = {}) {
	root?.querySelectorAll?.('[data-date-picker]').forEach(picker => {
		const input = picker.querySelector('input[type="hidden"]');
		const toggle = picker.querySelector('.date-picker-toggle');
		const panel = picker.querySelector('.date-calendar');
		if (!input || !toggle || !panel) return;
		const { min = '', max = '', today = '', placeholder = '', clearable = 'true' } = picker.dataset;
		let view = null;
		let focusDate = '';

		const draw = () => {
			panel.innerHTML = `<div class="date-calendar-box">${calendarMarkup({ ...view, selected: input.value, min, max, today, focus: focusDate, clearable: clearable !== 'false' })}</div>`;
		};
		const focusDay = () => panel.querySelector(`[data-date="${focusDate}"]`)?.focus({ preventScroll: true });
		// Mese mostrato e giorno raggiungibile: quello scelto, altrimenti oggi (o il primo giorno possibile).
		const showMonthOf = value => {
			const parts = parseIsoDate(value);
			view = { year: parts.year, month: parts.month };
		};
		const outside = event => {
			if (!picker.contains(event.target)) close(false);
		};

		function open() {
			const start = input.value || (min && (!today || today < min) ? min : today) || min;
			if (!parseIsoDate(start)) return;
			focusDate = start;
			showMonthOf(start);
			draw();
			panel.hidden = false;
			toggle.setAttribute('aria-expanded', 'true');
			animateHeight(panel, 0, panel.offsetHeight);
			focusDay();
			document.addEventListener('pointerdown', outside);
			document.addEventListener('focusin', outside);
		}

		function close(returnFocus) {
			if (panel.hidden) return;
			document.removeEventListener('pointerdown', outside);
			document.removeEventListener('focusin', outside);
			toggle.setAttribute('aria-expanded', 'false');
			if (returnFocus) toggle.focus({ preventScroll: true });
			animateHeight(panel, panel.offsetHeight, 0, () => {
				if (toggle.getAttribute('aria-expanded') === 'false') panel.hidden = true;
			});
			if (!panel.animate || reducedMotion()) panel.hidden = true;
		}

		function choose(value) {
			input.value = value;
			const text = toggle.querySelector('.date-picker-value');
			if (text) {
				text.textContent = value ? longDate(value) : placeholder;
				text.classList.toggle('empty', !value);
			}
			input.dispatchEvent(new Event('input', { bubbles: true }));
			onChange?.(value);
			close(true);
		}

		// Cambio di mese: il riquadro si allunga o si accorcia con calma se il mese ha una riga in più o in meno.
		function redraw(keepFocus) {
			const before = panel.offsetHeight;
			draw();
			animateHeight(panel, before, panel.offsetHeight);
			keepFocus();
		}

		toggle.addEventListener('click', () => (panel.hidden || toggle.getAttribute('aria-expanded') === 'false' ? open() : close(false)));
		panel.addEventListener('click', event => {
			const step = event.target.closest('[data-calendar-step]');
			if (step && !step.disabled) {
				const delta = Number(step.dataset.calendarStep);
				const index = view.year * 12 + view.month + delta;
				view = { year: Math.floor(index / 12), month: index - Math.floor(index / 12) * 12 };
				const day = Math.min(parseIsoDate(focusDate)?.day || 1, daysIn(view.year, view.month));
				focusDate = isoDate(view.year, view.month, day);
				if (min && focusDate < min) focusDate = min;
				if (max && focusDate > max) focusDate = max;
				// Il focus resta sulla freccia (se nel mese nuovo non è spenta), così si può continuare a cliccarla.
				redraw(() => {
					const arrow = panel.querySelector(`[data-calendar-step="${delta}"]:not(:disabled)`);
					if (arrow) arrow.focus({ preventScroll: true });
					else focusDay();
				});
				return;
			}
			const day = event.target.closest('[data-date]');
			if (day && !day.disabled) return choose(day.dataset.date);
			if (event.target.closest('[data-calendar-today]')) return choose(today);
			if (event.target.closest('[data-calendar-clear]')) choose('');
		});
		panel.addEventListener('keydown', event => {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				close(true);
				return;
			}
			if (!event.target.closest('[data-date]')) return;
			const target = keyTarget(event.key, event.target.dataset.date, min, max);
			if (!target) return;
			event.preventDefault();
			focusDate = target;
			const parts = parseIsoDate(target);
			if (parts.year !== view.year || parts.month !== view.month) {
				view = { year: parts.year, month: parts.month };
				redraw(focusDay);
			} else {
				panel.querySelectorAll('[data-date]').forEach(button => { button.tabIndex = button.dataset.date === target ? 0 : -1; });
				focusDay();
			}
		});
		toggle.addEventListener('keydown', event => {
			if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
				event.preventDefault();
				event.stopPropagation();
				close(true);
			}
		});
	});
}
