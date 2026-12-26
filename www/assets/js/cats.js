// Gatto SVG (simboli #cat-full e #cat-empty in index.html): la sagoma vuota sotto, quella calico sopra,
// ritagliata da CSS in base allo stato della cella (full, half, empty).
import { catState, escapeHtml, formatSpipe } from './domain.js';
import { getLanguage, t } from './i18n.js';

export const catCell = state => `<span class="cat-cell ${state}"><svg class="cat cat-empty-icon" aria-hidden="true" focusable="false"><use href="#cat-empty"/></svg><svg class="cat cat-fill" aria-hidden="true" focusable="false"><use href="#cat-full"/></svg></span>`;
export const catCells = rating => Array.from({ length: 10 }, (_, index) => catCell(catState(rating, index))).join('');

// "8", "8,5" (in inglese "8.5"): il voto in cifre, come nelle classifiche e nei riepiloghi.
export const ratingNumber = value => (getLanguage() === 'en' ? String(value) : String(value).replace('.', ','));

// Il voto nelle righe: dieci gatti (uno solo dove la colonna è stretta, style.css) e il numero; senza voto, gatti vuoti.
export function ratingSummary(rating) {
	if (!rating) {
		return `<span class="review-stars cat-rating" aria-hidden="true">${catCells(0)}</span><span class="review-stars-compact" aria-hidden="true">${catCell('empty')}</span><span class="review-rating-label">${t('Senza voto')}</span>`;
	}
	const value = Number(rating);
	return `<span class="review-stars cat-rating" role="img" aria-label="${escapeHtml(formatSpipe(value))}">${catCells(value)}</span><span class="review-stars-compact" aria-hidden="true">${catCell('full')}</span><span class="review-rating-label" title="${escapeHtml(formatSpipe(value))}">${ratingNumber(value)}</span>`;
}
