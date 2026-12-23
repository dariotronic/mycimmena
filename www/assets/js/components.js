import { escapeHtml } from './domain.js';

// Titolo della pagina. `actions`: HTML già pronto (pulsanti a icona) da allineare a destra del titolo.
export function pageHeader(title, description = '', actions = '') {
	return `
		<header class="page-heading${actions ? ' with-actions' : ''}">
			<div>
				<p class="eyebrow">myCimmena</p>
				<h1>${escapeHtml(title)}</h1>
				${description ? `<p>${escapeHtml(description)}</p>` : ''}
			</div>
			${actions ? `<div class="page-heading-actions">${actions}</div>` : ''}
		</header>
	`;
}

export function emptyState(message, linkText, href) {
	return `
		<div class="empty-state">
			<p>${message}</p>
			${linkText ? `<a class="button secondary" href="${href}">${linkText}</a>` : ''}
		</div>
	`;
}
