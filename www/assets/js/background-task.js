// Lavori lunghi che vanno avanti con il telefono bloccato o l'app in sottofondo (l'abbinamento di un'importazione):
// nell'app un servizio Android con la notifica dell'avanzamento (BackgroundTaskPlugin.java), che tiene sveglia la
// pagina; nel browser non serve e non fa niente. Le chiamate vanno in fila, e la notifica si aggiorna al massimo una
// volta ogni `every` millisecondi.
const nativePlugin = () => (globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins.BackgroundTask : null);

export function createBackgroundTask({ title, plugin = nativePlugin, every = 1000, now = () => Date.now() }) {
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
