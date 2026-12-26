import { escapeHtml } from './domain.js';
import { getLanguage, LANGUAGE_NAMES, LANGUAGES, t } from './i18n.js';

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

// Switch IT | EN (benvenuto e Impostazioni): i pulsanti hanno data-language, e script.js cambia lingua al tocco.
export const languageSwitch = labelledBy => `
	<div class="pill-switch language-switch" role="group" aria-labelledby="${labelledBy}">
		${LANGUAGES.map(language => `<button class="pill-switch-option${language === getLanguage() ? ' active' : ''}" type="button" data-language="${language}" lang="${language}" aria-pressed="${language === getLanguage()}" aria-label="${LANGUAGE_NAMES[language]}">${language.toUpperCase()}</button>`).join('')}
	</div>
`;

export function emptyState(message, linkText, href) {
	return `
		<div class="empty-state">
			<p>${message}</p>
			${linkText ? `<a class="button secondary" href="${href}">${linkText}</a>` : ''}
		</div>
	`;
}
