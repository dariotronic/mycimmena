// Aggiornamenti nell'interfaccia (PIANO.md, §10): controlli all'apertura, ogni ora e al ritorno in primo piano;
// avviso "È disponibile myCimmena 1.2.0" con Aggiorna e Più tardi; pallino su Impostazioni; pulsante manuale.
// v2 (Fase 5): nell'app Android "Aggiorna" scarica l'APK con il plugin nativo Updater (UpdaterPlugin.java), che
// controlla impronta, versione e firma, e apre l'installer. La prima volta Android chiede di consentire a
// myCimmena di installare app: l'avviso porta alla pagina giusta e riprende da solo al ritorno.
// v1, se qualcosa va storto nell'app: l'APK si apre nel browser, che lo scarica.
// Versione web (PIANO.md, §20): stesso avviso, con le note della Release; "Aggiorna" prende i file nuovi dal sito
// (web-app.js, sw.js) e ricarica la pagina. Se la Release è arrivata prima dei file, aspetta qualche minuto.
import { APP_VERSION } from './app-info.js';
import { escapeHtml } from './domain.js';
import { openExternal } from './key-setup.js';
import { showToast } from './toasts.js';
import { createUpdateChecker, describeResult, HOUR_MS, isNewer, isSnoozed } from './updates.js';
import { t } from './i18n.js';
import { isNativeApp } from './web-app.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function createUpdates({ store, getData, refresh, canShowDialog = () => true, fetchImpl, webApp = null }) {
	const dialog = document.getElementById('update-dialog');
	const check = () => getData().meta?.updateCheck || {};
	let lastMessage = '';
	const checker = createUpdateChecker({
		getCheck: check,
		saveCheck: async patch => {
			await store.updateKv('meta', { updateCheck: { ...check(), ...patch } });
			await refresh();
		},
		currentVersion: APP_VERSION,
		...(fetchImpl ? { fetchImpl } : {})
	});

	const available = () => (isNewer(check().latest, APP_VERSION) ? check().latest : null);

	// Pallino su Impostazioni (menu e barra in basso) finché c'è una versione nuova.
	function updateBadge() {
		const hasUpdate = Boolean(available());
		document.querySelectorAll('a[href="#impostazioni"]').forEach(link => link.classList.toggle('has-update', hasUpdate));
	}

	function showDialog(latest) {
		document.getElementById('update-dialog-title').textContent = t('È disponibile myCimmena {version}', { version: latest.version });
		const notes = document.getElementById('update-dialog-notes');
		notes.textContent = latest.notes || t('Nessuna nota per questa versione.');
		document.getElementById('update-dialog-current').textContent = t('Hai la versione {version}.', { version: APP_VERSION });
		setStatus('');
		installButton.textContent = t('Aggiorna');
		delete installButton.dataset.mode;
		if (!dialog.open) dialog.showModal();
	}

	const updater = () => (globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins.Updater : null);
	const installButton = document.getElementById('update-dialog-install');
	const status = document.getElementById('update-dialog-status');
	const bar = document.getElementById('update-dialog-progress');
	let busy = false;
	let waitingPermission = false;

	function setStatus(text, { progress = null, error = false } = {}) {
		status.textContent = text;
		status.classList.toggle('error', error);
		bar.hidden = progress === null;
		if (progress !== null) bar.value = progress;
	}

	async function inBrowser(latest) {
		dialog.close();
		await openExternal(latest.apkUrl || latest.url);
		showToast('updateDownloading');
	}

	// Versione web: i file nuovi dal sito, poi la pagina si ricarica con loro.
	async function installWeb(latest) {
		busy = true;
		installButton.disabled = true;
		try {
			setStatus(t('Scarico la nuova versione…'), { progress: null });
			const worker = await webApp.prepareUpdate({
				version: latest.version,
				onWait: () => setStatus(t('La nuova versione sta arrivando sul sito: ancora qualche minuto…'))
			});
			if (!worker) {
				setStatus(t('La nuova versione non è ancora online: riprova più tardi.'), { error: true });
				return;
			}
			setStatus(t('Riavvio con la nuova versione…'));
			webApp.applyUpdate(worker);
		} finally {
			busy = false;
			installButton.disabled = false;
		}
	}

	async function install() {
		const latest = available();
		if (!latest || busy) return;
		if (webApp && !globalThis.Capacitor?.isNativePlatform?.()) return installWeb(latest);
		const plugin = updater();
		if (!plugin?.download || !latest.apkUrl) return inBrowser(latest);
		if (installButton.dataset.mode === 'browser') return inBrowser(latest);
		busy = true;
		installButton.disabled = true;
		let listener = null;
		try {
			if (!(await plugin.canInstall()).allowed) {
				waitingPermission = true;
				setStatus(t('Android chiede di consentire a myCimmena di installare gli aggiornamenti: nella pagina che si apre attiva l’interruttore, poi torna qui.'));
				installButton.textContent = t('Apri le impostazioni');
				installButton.dataset.mode = 'settings';
				await plugin.openInstallSettings();
				return;
			}
			setStatus(t('Download in corso…'), { progress: 0 });
			listener = await plugin.addListener('progress', ({ done, total }) => {
				const share = total > 0 ? done / total : 0;
				setStatus(t('Download in corso… {percent}%', { percent: Math.round(share * 100) }), { progress: share });
			});
			const { path } = await plugin.download({ url: latest.apkUrl, version: latest.version, sha256: latest.sha256 || '' });
			setStatus(t('Download completato: conferma l’installazione nella finestra di Android.'), { progress: 1 });
			await plugin.install({ path });
		} catch (error) {
			setStatus(`${error?.message || t('Aggiornamento non riuscito.')} ${t('Puoi riprovare, o scaricarlo dal browser.')}`, { error: true });
			installButton.textContent = t('Scarica dal browser');
			installButton.dataset.mode = 'browser';
		} finally {
			listener?.remove?.();
			busy = false;
			installButton.disabled = false;
		}
	}

	// Di ritorno dalla pagina del permesso: se ora è dato, si riparte da soli.
	document.addEventListener('visibilitychange', async () => {
		if (document.visibilityState !== 'visible' || !waitingPermission || !dialog.open) return;
		const plugin = updater();
		if (plugin && (await plugin.canInstall()).allowed) {
			waitingPermission = false;
			installButton.textContent = t('Aggiorna');
			delete installButton.dataset.mode;
			install();
		}
	});

	// Mentre l'aggiornamento si scarica la finestra resta aperta (tasto Indietro, foglio trascinato, "Più tardi").
	async function later() {
		if (busy) return;
		dialog.close();
		const latest = available();
		if (latest) await store.updateKv('meta', { updateCheck: { ...check(), dismissedVersion: latest.version, dismissedUntil: Date.now() + DAY_MS } });
		await refresh();
	}

	// Controllo automatico: silenzioso; l'avviso compare solo se la versione non è stata rimandata.
	async function autoCheck() {
		try {
			const result = await checker.check();
			updateBadge();
			if (result.kind === 'available' && !isSnoozed(check()) && canShowDialog()) showDialog(result.latest);
		} catch (error) {
			console.warn('Controllo degli aggiornamenti non riuscito.', error);
		}
	}

	// Pulsante "Controlla aggiornamenti": l'esito si mostra sempre.
	async function checkNow() {
		const result = await checker.check({ manual: true });
		// Con una versione nuova lo dice già la riga "Aggiornamento disponibile": niente doppione.
		lastMessage = result.kind === 'available' ? '' : describeResult(result, APP_VERSION);
		updateBadge();
		const status = document.querySelector('[data-update-status]');
		if (status) status.textContent = lastMessage;
		if (result.kind === 'available') showDialog(result.latest);
		else if (result.kind === 'current') showToast('updateNone', { message: lastMessage });
		else showToast('error', { message: lastMessage });
	}

	function start() {
		updateBadge();
		autoCheck();
		setInterval(autoCheck, HOUR_MS);
		// Al ritorno in primo piano, se l'ultimo controllo ha più di un'ora.
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible' && checker.isDue()) autoCheck();
		});
	}

	installButton.addEventListener('click', () => {
		if (installButton.dataset.mode === 'settings') updater()?.openInstallSettings();
		else install();
	});
	document.getElementById('update-dialog-later').addEventListener('click', later);
	dialog.addEventListener('cancel', event => {
		event.preventDefault();
		later();
	});

	// Riga "Versione" delle Impostazioni. Nella versione web lo dice: "versione web 2.0.0".
	function renderVersionRow() {
		const latest = available();
		return `
			<section class="settings-block settings-version" aria-label="${t('Versione')}">
				<p class="settings-version-name"><strong>myCimmena</strong> <span>${isNativeApp() ? t('versione {version}', { version: escapeHtml(APP_VERSION) }) : t('versione web {version}', { version: escapeHtml(APP_VERSION) })}</span></p>
				${latest ? `<p class="update-available">${t('Aggiornamento disponibile: {version}', { version: escapeHtml(latest.version) })}</p>` : ''}
				<p class="help-text" data-update-status aria-live="polite">${escapeHtml(lastMessage)}</p>
				<div class="button-row">
					${latest ? `<button class="button" type="button" data-update-open>${t('Aggiorna')}</button>` : ''}
					<button class="button secondary" type="button" data-update-check>${t('Controlla aggiornamenti')}</button>
				</div>
			</section>
		`;
	}

	function bind() {
		updateBadge();
		document.querySelector('[data-update-check]')?.addEventListener('click', event => {
			event.currentTarget.disabled = true;
			const button = event.currentTarget;
			checkNow().finally(() => { button.disabled = false; });
		});
		document.querySelector('[data-update-open]')?.addEventListener('click', () => showDialog(available()));
	}

	return { start, checkNow, bind, renderVersionRow, updateBadge };
}
