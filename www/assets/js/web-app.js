// La versione web (PIANO.md, §20): la stessa app pubblicata su GitHub Pages, che dal browser si "installa" con
// "Aggiungi alla schermata Home" (iPhone) o "Installa app" (Android) e poi si apre dall'icona, a tutto schermo.
// Qui, senza toccare la pagina:
// - dove gira: nell'APK (Capacitor), in una scheda del browser o installata dal browser;
// - la copia per l'offline: sw.js, che tools/build-web.js genera solo per la versione web. Nell'APK non si registra, e
//   con `npm run serve` non c'è: la registrazione non riesce, senza danni;
// - gli aggiornamenti: con un sw.js nuovo i file della versione nuova si scaricano in sottofondo e aspettano. Si passa a
//   lei con "Aggiorna" nell'avviso (update-ui.js), oppure da sola quando l'app si chiude del tutto e si riapre: mai a
//   metà di un lavoro. Niente passaggio automatico appena aperta: Chrome lo fa solo quando il sw.js vecchio è fermo da
//   mezzo minuto, e la pagina si ricaricherebbe mentre la si usa;
// - "Installa" su Android e sui computer: Chrome manda l'evento beforeinstallprompt, che si tiene per il pulsante.
import { compareVersions } from './updates.js';

const HOUR_MS = 60 * 60 * 1000;
// "Aggiorna" subito dopo la pubblicazione: la Release su GitHub può arrivare prima dei file nuovi sul sito. Si riprova
// per qualche minuto.
const RETRY_MS = 15 * 1000;
const ATTEMPTS = 12;

export const isNativeApp = () => Boolean(globalThis.Capacitor?.isNativePlatform?.());

// Aperta dall'icona sulla schermata Home (o dall'elenco delle app), non da una scheda del browser. Nell'APK sì.
export function isInstalled({ matchMedia = globalThis.matchMedia, navigator = globalThis.navigator } = {}) {
	if (isNativeApp()) return true;
	try {
		if (['standalone', 'fullscreen', 'minimal-ui'].some(mode => matchMedia?.(`(display-mode: ${mode})`)?.matches)) return true;
	} catch {
		// Senza matchMedia si guarda solo navigator.standalone.
	}
	return navigator?.standalone === true;
}

// 'ios' (iPhone e iPad, anche l'iPad che si presenta come un Mac), 'android' o 'other' (un computer).
export function deviceKind({ userAgent = globalThis.navigator?.userAgent || '', maxTouchPoints = globalThis.navigator?.maxTouchPoints || 0 } = {}) {
	if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) return 'ios';
	if (/Android/i.test(userAgent)) return 'android';
	return 'other';
}

// La versione di un sw.js in attesa ('' se non risponde in tempo).
function workerVersion(worker, timeout = 2000) {
	return new Promise(resolve => {
		const channel = new MessageChannel();
		const done = version => {
			clearTimeout(timer);
			channel.port1.close();
			resolve(version);
		};
		const timer = setTimeout(() => done(''), timeout);
		channel.port1.onmessage = event => done(String(event.data?.version || ''));
		worker.postMessage({ type: 'version' }, [channel.port2]);
	});
}

// Il sw.js che si sta scaricando arriva in fondo (in attesa) o fallisce: poi quello in attesa, se c'è.
function settled(registration) {
	const worker = registration.installing;
	if (!worker) return Promise.resolve(registration.waiting);
	return new Promise(resolve => {
		const done = () => {
			if (worker.state !== 'installed' && worker.state !== 'redundant' && worker.state !== 'activated') return;
			worker.removeEventListener('statechange', done);
			resolve(registration.waiting);
		};
		worker.addEventListener('statechange', done);
	});
}

export function createWebApp({
	serviceWorker = globalThis.navigator?.serviceWorker,
	target = globalThis,
	location = globalThis.location,
	wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
	now = () => Date.now()
} = {}) {
	let ready = Promise.resolve(null);
	let lastUpdate = now();
	let reloadRequested = false;
	let installPrompt = null;
	let justInstalled = false;
	const listeners = new Set();
	const notify = () => listeners.forEach(listener => listener());

	// La versione in attesa prende il posto di quella che gira, e la pagina si ricarica con lei (controllerchange).
	function activate(worker) {
		reloadRequested = true;
		worker.postMessage({ type: 'activate' });
	}

	function start() {
		if (isNativeApp()) return ready;
		// Android e computer: Chrome propone di installare l'app. Il suo invito si tiene per il pulsante "Installa".
		target.addEventListener?.('beforeinstallprompt', event => {
			event.preventDefault();
			installPrompt = event;
			notify();
		});
		target.addEventListener?.('appinstalled', () => {
			installPrompt = null;
			justInstalled = true;
			notify();
		});
		if (!serviceWorker?.register) return ready;
		serviceWorker.addEventListener('controllerchange', () => {
			// Alla prima apertura sw.js prende la pagina senza ricaricarla: si ricarica solo per un aggiornamento chiesto.
			if (!reloadRequested) return;
			reloadRequested = false;
			location.reload();
		});
		ready = serviceWorker.register('./sw.js').catch(() => null);
		// Tornando all'app dopo più di un'ora (sull'iPhone resta aperta a lungo in sottofondo): si cerca sw.js nuovo,
		// che si scarica e aspetta la prossima apertura o "Aggiorna".
		target.document?.addEventListener?.('visibilitychange', () => {
			if (target.document.visibilityState !== 'visible' || now() - lastUpdate < HOUR_MS) return;
			lastUpdate = now();
			ready.then(registration => registration?.update()).catch(() => {});
		});
		return ready;
	}

	// "Aggiorna": cerca i file della versione `version` (o più nuova) e restituisce il sw.js pronto, 'reload' senza
	// sw.js (basta ricaricare) o null se dopo qualche minuto non sono ancora online. `onWait` alla prima attesa.
	async function prepareUpdate({ version = '', onWait = () => {} } = {}) {
		const registration = await ready;
		if (!registration) return 'reload';
		for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
			try {
				await registration.update();
			} catch {
				// Senza rete, o il sito non risponde: si riprova.
			}
			lastUpdate = now();
			const worker = await settled(registration);
			if (worker && (!version || compareVersions(await workerVersion(worker), version) >= 0)) return worker;
			if (attempt === 0) onWait();
			if (attempt < ATTEMPTS - 1) await wait(RETRY_MS);
		}
		return null;
	}

	function applyUpdate(worker) {
		if (worker === 'reload') location.reload();
		else if (worker) activate(worker);
	}

	// Il pulsante "Installa" di Chrome: 'accepted', 'dismissed' o 'unavailable'.
	async function promptInstall() {
		const event = installPrompt;
		if (!event) return 'unavailable';
		installPrompt = null;
		notify();
		await event.prompt();
		const { outcome } = await event.userChoice;
		return outcome;
	}

	return {
		start,
		prepareUpdate,
		applyUpdate,
		promptInstall,
		canPromptInstall: () => Boolean(installPrompt),
		wasJustInstalled: () => justInstalled,
		onChange: listener => listeners.add(listener)
	};
}
