// Lavori lunghi che vanno avanti con il telefono bloccato o l'app in sottofondo (l'abbinamento di un'importazione):
// nell'app un servizio Android con la notifica dell'avanzamento (BackgroundTaskPlugin.java), che tiene sveglia la
// pagina. Le chiamate vanno in fila, e la notifica si aggiorna al massimo una volta ogni `every` millisecondi.
// Nella versione web (PIANO.md, §20) niente servizio né notifica: con l'app in sottofondo il browser la ferma. Resta
// lo schermo acceso finché si è lì (webScreenLock), dove il browser lo permette.
const nativePlugin = () => (globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins.BackgroundTask : null);

// Il Wake Lock dello schermo (Chrome su Android, Safari da iOS 16.4). Il browser lo toglie quando l'app va in
// sottofondo: tornando si riprende, se il lavoro non è finito. Senza, non succede niente.
export function webScreenLock({ navigator = globalThis.navigator, document = globalThis.document } = {}) {
	let wanted = false;
	let lock = null;
	const acquire = async () => {
		if (!wanted || lock || !navigator?.wakeLock?.request || document?.visibilityState === 'hidden') return;
		try {
			const sentinel = await navigator.wakeLock.request('screen');
			if (!wanted) return void sentinel.release().catch(() => {});
			lock = sentinel;
			sentinel.addEventListener?.('release', () => {
				if (lock === sentinel) lock = null;
			});
		} catch {
			// Batteria scarsa, o il browser non lo concede: lo schermo fa come sempre.
		}
	};
	document?.addEventListener?.('visibilitychange', acquire);
	return {
		start: () => {
			wanted = true;
			return acquire();
		},
		update: async () => {},
		stop: async () => {
			wanted = false;
			const sentinel = lock;
			lock = null;
			await sentinel?.release().catch(() => {});
		}
	};
}

let screenLock = null;
const defaultPlugin = () => nativePlugin() || (screenLock ||= webScreenLock());

export function createBackgroundTask({ title, plugin = defaultPlugin, every = 1000, now = () => Date.now() }) {
	let running = false;
	let last = 0;
	let queue = Promise.resolve();
	const call = (method, options) => {
		const target = plugin();
		if (!target?.[method]) return queue;
		queue = queue.then(() => target[method]({ title, ...options })).catch(() => {});
		return queue;
	};
	return {
		start(text, progress = 0, max = 0) {
			running = true;
			last = now();
			return call('start', { text, progress, max });
		},
		update(text, progress = 0, max = 0) {
			if (!running || now() - last < every) return;
			last = now();
			call('update', { text, progress, max });
		},
		// `done`: il testo della notifica che resta a lavoro finito (solo se l'app non è sullo schermo).
		stop(done = '') {
			if (!running) return queue;
			running = false;
			return call('stop', { done });
		}
	};
}
