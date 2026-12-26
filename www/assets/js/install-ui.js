// Come installare la versione web (PIANO.md, §20): i passaggi per iPhone, Android o computer. Compaiono nel benvenuto,
// prima di cominciare (aperta da una scheda del browser), e nelle Impostazioni finché non è installata. Solo disegno:
// il pulsante "Installa" (data-web-install) lo collega chi lo mostra.
import { icon } from './icons.js';
import { t } from './i18n.js';

// `install`: { kind: 'ios' | 'android' | 'other' (deviceKind, web-app.js), canPrompt: Chrome offre il suo "Installa",
// installed: appena installata da qui }.
export function installSteps({ kind, canPrompt = false, installed = false }) {
	if (installed) return `<p class="install-done">${icon('task_alt')}<span>${t('Installata: aprila dalla sua icona sulla schermata Home.')}</span></p>`;
	if (kind === 'ios') {
		return `
			<ol class="install-steps">
				<li>${t('Tocca {icon} <strong>Condividi</strong>: in Safari è in basso (su iOS 26 nel menu <strong>⋯</strong>), in Chrome in alto a destra.', { icon: icon('ios_share') })}</li>
				<li>${t('Scegli {icon} <strong>Aggiungi alla schermata Home</strong>; se non lo vedi, scorri l’elenco.', { icon: icon('add_box') })}</li>
				<li>${t('Lascia attivo <strong>Apri come app web</strong>, se c’è, e tocca <strong>Aggiungi</strong>.')}</li>
				<li>${t('Apri myCimmena dalla nuova icona.')}</li>
			</ol>
		`;
	}
	if (canPrompt) return `<p class="help-text">${t('Tocca «Installa»: l’icona compare tra le app e sulla schermata Home.')}</p>`;
	if (kind === 'android') {
		return `
			<ol class="install-steps">
				<li>${t('Apri il menu {icon} di Chrome, in alto a destra.', { icon: icon('more_vert') })}</li>
				<li>${t('Tocca <strong>Installa app</strong> (o <strong>Aggiungi a schermata Home</strong>) e conferma.')}</li>
				<li>${t('Apri myCimmena dalla nuova icona.')}</li>
			</ol>
		`;
	}
	return `<p class="help-text">${t('myCimmena è fatta per il telefono: apri questo indirizzo dal telefono e installala da lì. Intanto puoi usarla anche qui.')}</p>`;
}

export const installButton = () => `<button class="button" type="button" data-web-install>${t('Installa')}</button>`;

// Gruppo delle Impostazioni: c'è solo nel browser, finché l'app non è installata. Sull'iPhone l'app installata ha dati
// suoi, separati da quelli di Safari: per portarli c'è il backup.
export function renderInstallSettings(install) {
	return `
		<p class="help-text">${t('Aggiungila alla schermata Home: si apre a tutto schermo come un’app e funziona anche senza rete.')}</p>
		${installSteps(install)}
		${install.kind === 'ios' && !install.installed ? `<p class="backup-warning">${t('L’app installata non vede i dati che hai qui in Safari: prima esporta un backup, poi ripristinalo nell’app.')}</p>` : ''}
		${install.canPrompt ? `<div class="button-row">${installButton()}</div>` : ''}
	`;
}
