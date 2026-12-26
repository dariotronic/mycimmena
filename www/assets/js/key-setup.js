// Attivazione della chiave OMDb (PIANO.md, §4, passaggio 6): spiegazione, pagina di registrazione nel browser interno,
// chiave copiata riconosciuta negli appunti al ritorno nell'app, verifica immediata. Lo stesso blocco sta
// nell'onboarding e nel dialog che si apre dal banner "in attesa" o dalle Impostazioni.
import { escapeHtml } from './domain.js';
import { looksLikeOmdbKey, OMDB_SIGNUP_URL } from './omdb.js';
import { t } from './i18n.js';

// Pagina esterna: con Capacitor nel browser interno (Custom Tab), nel browser del PC in una scheda nuova.
export async function openExternal(url) {
	const browser = globalThis.Capacitor?.Plugins?.Browser;
	if (browser?.open) await browser.open({ url });
	else window.open(url, '_blank', 'noopener');
}

async function readClipboard() {
	try {
		const clipboard = globalThis.Capacitor?.Plugins?.Clipboard;
		if (clipboard?.read) return String((await clipboard.read())?.value || '').trim();
	} catch {
		// Appunti vuoti o non leggibili: niente proposta.
	}
	return '';
}

// `verified`: la chiave è già stata provata e funziona (onboarding, dopo la verifica): lo si dice al posto del modulo.
export function renderKeySetup({ later = true, verified = false } = {}) {
	if (verified) {
		return `
			<div class="key-setup" data-key-setup>
				<p class="key-verified" role="status">${t('<strong>La chiave funziona ✓</strong> Le schede complete sono attive: puoi andare avanti.')}</p>
			</div>
		`;
	}
	return `
		<div class="key-setup" data-key-setup>
			<ol class="key-steps">
				<li><p>${t('<strong>Registrati su OMDb</strong>, il servizio che fornisce trama, regista, cast e gli episodi delle serie. È gratuito: <strong>scegli <em>FREE</em></strong>, scrivi la tua mail e premi <em>Submit</em>.')}</p>
					<button class="button secondary" type="button" data-key-open>${t('Apri la pagina di registrazione')}</button>
				</li>
				<li><p>${t('<strong>Controlla la mail:</strong> arrivano la chiave e un link di attivazione da cliccare. Con Hotmail e Outlook può volerci fino a un’ora; guarda anche nella posta indesiderata.')}</p></li>
				<li><p>${t('<strong>Incolla la chiave qui.</strong> Se l’hai copiata, tornando nell’app te la proponiamo noi.')}</p>
					<p class="key-suggestion" data-key-suggestion hidden></p>
					<form class="key-form" data-key-form>
						<label class="visually-hidden" for="omdb-key-input">${t('Chiave OMDb')}</label>
						<input id="omdb-key-input" name="key" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="40" placeholder="${t('Es. a1b2c3d4')}" required>
						<button class="button" type="submit">${t('Verifica')}</button>
					</form>
					<p class="key-status" data-key-status role="status" aria-live="polite"></p>
				</li>
			</ol>
			${later ? `<button class="text-button" type="button" data-key-later>${t('La inserisco più tardi')}</button>` : ''}
		</div>
	`;
}

// Collega il blocco: `useKey` prova e salva la chiave (details.useKey), `onDone` dopo una chiave valida,
// `onLater` per "La inserisco più tardi".
export function bindKeySetup(root, { useKey, onDone = () => {}, onLater = () => {} }) {
	const container = root.querySelector('[data-key-setup]');
	if (!container?.querySelector('[data-key-form]')) return () => {};
	const form = container.querySelector('[data-key-form]');
	const input = form.elements.key;
	const status = container.querySelector('[data-key-status]');
	const suggestion = container.querySelector('[data-key-suggestion]');

	async function verify(key) {
		const submit = form.querySelector('button[type="submit"]');
		submit.disabled = true;
		status.className = 'key-status';
		status.textContent = t('Verifica in corso…');
		try {
			await useKey(key);
			status.classList.add('ok');
			status.textContent = t('Funziona ✓');
			window.setTimeout(onDone, 700);
		} catch (error) {
			status.classList.add('error');
			status.textContent = error.kind === 'network'
				? `${error.message} ${t('Riprova quando c’è la connessione.')}`
				: error.message;
		} finally {
			submit.disabled = false;
			// Con la tastiera aperta l'esito restava sotto.
			status.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
		}
	}

	async function checkClipboard() {
		if (!container.isConnected) return;
		const text = await readClipboard();
		if (!looksLikeOmdbKey(text) || text === input.value.trim()) return;
		suggestion.hidden = false;
		suggestion.innerHTML = `${t('Negli appunti c’è {key}.', { key: `<code>${escapeHtml(text)}</code>` })} <button class="text-button" type="button" data-key-use="${escapeHtml(text)}">${t('Usare questa?')}</button>`;
	}

	container.addEventListener('click', async event => {
		if (event.target.closest('[data-key-open]')) await openExternal(OMDB_SIGNUP_URL);
		else if (event.target.closest('[data-key-later]')) onLater();
		else {
			const use = event.target.closest('[data-key-use]');
			if (use) {
				input.value = use.dataset.keyUse;
				suggestion.hidden = true;
				verify(input.value);
			}
		}
	});
	form.addEventListener('submit', event => {
		event.preventDefault();
		verify(input.value);
	});
	// Al ritorno nell'app (dopo la mail) si guarda negli appunti.
	const onVisible = () => { if (!document.hidden) checkClipboard(); };
	document.addEventListener('visibilitychange', onVisible);
	return () => document.removeEventListener('visibilitychange', onVisible);
}
