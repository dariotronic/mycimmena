// Versione web (PIANO.md, §20): manifest, build per GitHub Pages, copia offline (sw.js), aggiornamenti, installazione,
// tasto Indietro del browser e i piccoli adattamenti (calendario, backup, segnalazioni).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildWeb, isSafeTarget, listFiles } from '../tools/build-web.js';
import { createWebApp, deviceKind, isInstalled } from '../www/assets/js/web-app.js';
import { installSteps, renderInstallSettings } from '../www/assets/js/install-ui.js';
import { googleCalendarUrl } from '../www/assets/js/calendar-file.js';
import { IMDB_PROXY_URL, imdbSearchUrl, needsImdbProxy, searchImdb } from '../www/assets/js/imdb.js';
import { initWebBack, takeQuietHashChange } from '../www/assets/js/back-button.js';
import { APP_VERSION } from '../www/assets/js/app-info.js';
import { canShareFiles, saveBackupFile } from '../www/assets/js/backup.js';
import { webScreenLock } from '../www/assets/js/background-task.js';
import { createUpdates } from '../www/assets/js/update-ui.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

// PNG: larghezza e altezza stanno nell'intestazione IHDR.
const pngSize = path => {
	const bytes = readFileSync(new URL(path, import.meta.url));
	return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
};

test('the web manifest opens the app full screen from its own folder, with the right icons', () => {
	const manifest = JSON.parse(read('../www/manifest.webmanifest'));
	assert.equal(manifest.name, 'myCimmena');
	assert.equal(manifest.display, 'standalone');
	// Relativi: la versione web sta in /mycimmena/ su GitHub Pages.
	assert.deepEqual([manifest.id, manifest.start_url, manifest.scope], ['./', './', './']);
	for (const purpose of ['any', 'maskable']) {
		const sizes = manifest.icons.filter(icon => icon.purpose === purpose).map(icon => icon.sizes).sort();
		assert.deepEqual(sizes, ['192x192', '512x512'], purpose);
	}
	for (const icon of manifest.icons) assert.equal(pngSize(`../www/${icon.src}`), icon.sizes, icon.src);
	assert.equal(pngSize('../www/assets/favicon/apple-touch-icon.png'), '180x180');

	const html = read('../www/index.html');
	assert.match(html, /<link rel="manifest" href="manifest\.webmanifest">/);
	assert.match(html, /<link rel="apple-touch-icon" href="assets\/favicon\/apple-touch-icon\.png">/);
	assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
});

test('the web build copies www, lists every file for the offline copy and changes id with the files', context => {
	const dir = mkdtempSync(join(tmpdir(), 'mycimmena-web-'));
	context.after(() => rmSync(dir, { recursive: true, force: true }));
	const source = join(dir, 'www');
	mkdirSync(join(source, 'assets/js'), { recursive: true });
	writeFileSync(join(source, 'index.html'), '<!doctype html><head><meta name="viewport" content="width=device-width"></head>');
	writeFileSync(join(source, 'assets/js/app.js'), 'export const a = 1;');
	const target = join(dir, 'out');

	const first = buildWeb({ source, target, version: '9.8.7' });
	assert.deepEqual(first.files, ['assets/js/app.js', 'index.html']);
	assert.deepEqual(listFiles(target), ['assets/js/app.js', 'index.html', 'sw.js']);
	assert.match(first.id, /^9\.8\.7-[0-9a-f]{12}$/);
	const sw = readFileSync(join(target, 'sw.js'), 'utf8');
	assert.ok(sw.includes(`const BUILD = ${JSON.stringify({ version: '9.8.7', id: first.id, files: first.files })};`));
	assert.doesNotMatch(sw, /version: 'dev'/);
	// Solo nella versione web: il testo segue la dimensione del carattere del telefono (nell'APK lo fa la WebView).
	assert.match(readFileSync(join(target, 'index.html'), 'utf8'), /<meta name="viewport" content="width=device-width">\n {2}<meta name="text-scale" content="scale">/);
	assert.doesNotMatch(read('../www/index.html'), /text-scale/);

	assert.equal(buildWeb({ source, target, version: '9.8.7' }).id, first.id, 'stessi file, stessa impronta');
	writeFileSync(join(source, 'assets/js/app.js'), 'export const a = 2;');
	assert.notEqual(buildWeb({ source, target, version: '9.8.7' }).id, first.id, 'un file cambiato cambia sw.js');

	// La cartella di arrivo si svuota: mai la repo o www/.
	const root = join(dir, 'repo');
	const www = join(root, 'www');
	assert.equal(isSafeTarget(join(root, 'dist/web'), { root, source: www }), true);
	for (const bad of [root, www, join(www, 'web'), dir]) assert.equal(isSafeTarget(bad, { root, source: www }), false, bad);
	assert.throws(() => buildWeb({ source, target: source, version: '1.0.0' }), /non valida/);
});

// Gli oggetti nati nella sandbox hanno un altro Object: si confrontano dopo il giro in JSON.
const plain = value => JSON.parse(JSON.stringify(value));

// sw.js in una sandbox: self, caches e fetch finti. Restituisce i gestori registrati e quello che hanno fatto.
function loadServiceWorker({ files = ['index.html', 'assets/js/app.js'], cached = {}, oldCaches = [] } = {}) {
	const scope = 'https://example.test/mycimmena/';
	const code = read('../tools/web/sw.js').replace(/^const BUILD = .*;$/m, `const BUILD = ${JSON.stringify({ version: '3.0.0', id: '3.0.0-abc', files })};`);
	const handlers = {};
	const log = { added: [], deleted: [], claimed: 0, skipped: 0, fetched: [], matched: [] };
	const store = new Map(Object.entries(cached));
	const names = new Set(['mycimmena-3.0.0-abc', ...oldCaches]);
	const caches = {
		open: async name => {
			names.add(name);
			return {
				addAll: async requests => log.added.push(...requests.map(request => `${request.cache} ${request.url}`)),
				match: async (key, options) => {
					log.matched.push({ key, options });
					return store.get(key) || undefined;
				}
			};
		},
		keys: async () => [...names],
		delete: async name => log.deleted.push(name) && names.delete(name)
	};
	const self = {
		registration: { scope },
		clients: { claim: async () => { log.claimed += 1; } },
		skipWaiting: () => { log.skipped += 1; return Promise.resolve(); },
		addEventListener: (type, handler) => { handlers[type] = handler; }
	};
	const fetch = async request => {
		log.fetched.push(request.url);
		return 'dalla rete';
	};
	vm.runInNewContext(code, { self, caches, fetch, Request, URL, Promise, console });
	const event = (extra = {}) => {
		const waits = [];
		return { waits, waitUntil: promise => waits.push(promise), ...extra };
	};
	return { handlers, log, event, scope };
}

test('sw.js keeps every file of its version, bypassing the HTTP cache, and clears the old versions', async () => {
	const { handlers, log, event } = loadServiceWorker({ oldCaches: ['mycimmena-2.9.0-old', 'altro-sito'] });
	const install = event();
	handlers.install(install);
	await Promise.all(install.waits);
	assert.deepEqual(log.added, ['reload https://example.test/mycimmena/index.html', 'reload https://example.test/mycimmena/assets/js/app.js']);

	const activate = event();
	handlers.activate(activate);
	await Promise.all(activate.waits);
	assert.deepEqual(log.deleted, ['mycimmena-2.9.0-old'], 'solo le copie vecchie di myCimmena');
	assert.equal(log.claimed, 1);
});

test('sw.js answers from its copy, opens index.html for every page and leaves other sites alone', async () => {
	const { handlers, log, scope } = loadServiceWorker({ cached: { 'https://example.test/mycimmena/index.html': 'pagina', 'https://example.test/mycimmena/assets/js/app.js': 'codice' } });
	const respond = request => new Promise(resolve => {
		const result = handlers.fetch({ request, respondWith: promise => resolve(promise) });
		if (result === undefined) setTimeout(() => resolve('non gestita'), 0);
	});
	assert.equal(await respond({ method: 'GET', mode: 'navigate', url: `${scope}?da=icona#diario` }), 'pagina');
	assert.equal(await respond({ method: 'GET', mode: 'cors', url: `${scope}assets/js/app.js?v=3` }), 'codice');
	assert.deepEqual(plain(log.matched.at(-1).options), { ignoreSearch: true, ignoreVary: true });
	assert.equal(await respond({ method: 'GET', mode: 'cors', url: `${scope}nuovo.json` }), 'dalla rete', 'un file che non c’è: dalla rete');
	assert.deepEqual(log.fetched, [`${scope}nuovo.json`]);
	assert.equal(await respond({ method: 'GET', mode: 'cors', url: 'https://api.github.com/repos/x/y/releases/latest' }), 'non gestita');
	assert.equal(await respond({ method: 'POST', mode: 'cors', url: `${scope}index.html` }), 'non gestita');
	assert.equal(await respond({ method: 'GET', mode: 'cors', url: 'https://example.test/altro/index.html' }), 'non gestita', 'fuori dalla cartella');
});

test('sw.js tells its version and activates only when the app asks', async () => {
	const { handlers, log } = loadServiceWorker();
	const replies = [];
	handlers.message({ data: { type: 'version' }, ports: [{ postMessage: reply => replies.push(reply) }] });
	assert.deepEqual(plain(replies), [{ version: '3.0.0', id: '3.0.0-abc' }]);
	assert.equal(log.skipped, 0);
	handlers.message({ data: { type: 'activate' }, ports: [] });
	assert.equal(log.skipped, 1);
	handlers.message({ data: null, ports: [] });
	assert.equal(log.skipped, 1);
});

test('tells iPhone, Android and computers apart, and an app opened from its icon', () => {
	const ua = {
		iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
		ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
		android: 'Mozilla/5.0 (Linux; Android 9; SM-G950F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
		windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
	};
	assert.equal(deviceKind({ userAgent: ua.iphone }), 'ios');
	assert.equal(deviceKind({ userAgent: ua.ipad, maxTouchPoints: 5 }), 'ios', 'l’iPad che si presenta come un Mac');
	assert.equal(deviceKind({ userAgent: ua.ipad, maxTouchPoints: 0 }), 'other', 'un Mac vero');
	assert.equal(deviceKind({ userAgent: ua.android }), 'android');
	assert.equal(deviceKind({ userAgent: ua.windows }), 'other');

	const media = mode => query => ({ matches: query === `(display-mode: ${mode})` });
	assert.equal(isInstalled({ matchMedia: media('standalone'), navigator: {} }), true);
	assert.equal(isInstalled({ matchMedia: media('browser'), navigator: {} }), false);
	assert.equal(isInstalled({ matchMedia: media('browser'), navigator: { standalone: true } }), true, 'iPhone prima di iOS 16.4');
	assert.equal(isInstalled({ matchMedia: () => { throw new Error('no'); }, navigator: {} }), false);
});

// Un browser finto per createWebApp: service worker, finestra, documento.
function fakeBrowser({ waiting = null, registerFails = false } = {}) {
	const listeners = {};
	const on = (store, type, handler) => { (store[type] ||= []).push(handler); };
	const fire = (store, type, event = {}) => (store[type] || []).forEach(handler => handler(event));
	const registration = { waiting, installing: null, updates: 0, update: async () => { registration.updates += 1; } };
	const swListeners = {};
	const serviceWorker = {
		controller: {},
		registered: [],
		register: async url => {
			serviceWorker.registered.push(url);
			if (registerFails) throw new Error('niente sw.js');
			return registration;
		},
		addEventListener: (type, handler) => on(swListeners, type, handler)
	};
	const documentListeners = {};
	const document = { visibilityState: 'visible', addEventListener: (type, handler) => on(documentListeners, type, handler) };
	const target = { document, addEventListener: (type, handler) => on(listeners, type, handler) };
	const location = { reloads: 0, reload: () => { location.reloads += 1; } };
	let time = 0;
	return {
		registration, serviceWorker, target, location, document,
		clock: { now: () => time, advance: ms => { time += ms; } },
		fireWindow: (type, event) => fire(listeners, type, event),
		fireWorker: (type, event) => fire(swListeners, type, event),
		fireDocument: (type, event) => fire(documentListeners, type, event)
	};
}

// Un sw.js in attesa che risponde con la sua versione e ricorda i messaggi.
const fakeWorker = version => {
	const worker = {
		messages: [],
		postMessage: (message, ports = []) => {
			worker.messages.push(message.type);
			if (message.type === 'version' && version) ports[0].postMessage({ version });
		}
	};
	return worker;
};

test('the web app registers sw.js but never switches version by itself while open', async () => {
	const waiting = fakeWorker('2.1.0');
	const browser = fakeBrowser({ waiting });
	const app = createWebApp({ ...browser, now: browser.clock.now });
	await app.start();
	assert.deepEqual(browser.serviceWorker.registered, ['./sw.js']);
	assert.deepEqual(waiting.messages, [], 'la versione in attesa aspetta "Aggiorna" o la chiusura dell’app');
	// sw.js che prende la pagina alla prima apertura: niente ricarica.
	browser.fireWorker('controllerchange');
	assert.equal(browser.location.reloads, 0);
	// Tornando all'app dopo più di un'ora si cerca un sw.js nuovo, non prima.
	browser.clock.advance(30 * 60 * 1000);
	browser.fireDocument('visibilitychange');
	browser.clock.advance(31 * 60 * 1000);
	browser.fireDocument('visibilitychange');
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(browser.registration.updates, 1);
});

test('"Aggiorna" on the web waits for the files of the new version, then reloads with them', async () => {
	const waiting = fakeWorker('2.1.0');
	const browser = fakeBrowser();
	const waits = [];
	const app = createWebApp({ ...browser, wait: async ms => { waits.push(ms); if (waits.length === 2) browser.registration.waiting = waiting; } });
	await app.start();
	let waited = 0;
	const worker = await app.prepareUpdate({ version: '2.1.0', onWait: () => { waited += 1; } });
	assert.equal(worker, waiting);
	assert.equal(browser.registration.updates, 3, 'cerca finché la versione arriva sul sito');
	assert.equal(waited, 1, 'il messaggio "sta arrivando" una volta sola');
	assert.deepEqual(waits, [15000, 15000]);
	app.applyUpdate(worker);
	assert.deepEqual(waiting.messages.at(-1), 'activate');
	browser.fireWorker('controllerchange');
	browser.fireWorker('controllerchange');
	assert.equal(browser.location.reloads, 1);
});

test('"Aggiorna" on the web gives up after a few minutes, ignores older files and reloads without sw.js', async () => {
	const browser = fakeBrowser({ waiting: fakeWorker('2.0.5') });
	const app = createWebApp({ ...browser, wait: async () => {} });
	await app.start();
	assert.equal(await app.prepareUpdate({ version: '2.1.0' }), null, 'in attesa c’è una versione più vecchia');
	assert.equal(browser.registration.updates, 12);

	const offline = fakeBrowser({ registerFails: true });
	const plain = createWebApp(offline);
	await plain.start();
	assert.equal(await plain.prepareUpdate({ version: '2.1.0' }), 'reload');
	plain.applyUpdate('reload');
	assert.equal(offline.location.reloads, 1);
});

test('Chrome’s install prompt is kept for the "Installa" button', async () => {
	const browser = fakeBrowser();
	const app = createWebApp(browser);
	let changes = 0;
	app.onChange(() => { changes += 1; });
	await app.start();
	assert.equal(app.canPromptInstall(), false);
	assert.equal(await app.promptInstall(), 'unavailable');
	let prevented = false;
	let prompted = false;
	browser.fireWindow('beforeinstallprompt', { preventDefault: () => { prevented = true; }, prompt: async () => { prompted = true; }, userChoice: Promise.resolve({ outcome: 'accepted' }) });
	assert.equal(prevented, true, 'niente barra di Chrome: c’è il pulsante');
	assert.equal(app.canPromptInstall(), true);
	assert.equal(await app.promptInstall(), 'accepted');
	assert.equal(prompted, true);
	assert.equal(app.canPromptInstall(), false, 'l’invito vale una volta');
	browser.fireWindow('appinstalled');
	assert.equal(app.wasJustInstalled(), true);
	assert.equal(changes, 3);
});

test('inside the APK the web part stays off', async context => {
	globalThis.Capacitor = { isNativePlatform: () => true };
	context.after(() => { delete globalThis.Capacitor; });
	const browser = fakeBrowser();
	await createWebApp(browser).start();
	assert.deepEqual(browser.serviceWorker.registered, []);
	assert.equal(isInstalled({ matchMedia: () => ({ matches: false }), navigator: {} }), true);
});

test('install steps: Safari on iPhone, Chrome’s menu on Android, the button when Chrome offers it', () => {
	const ios = installSteps({ kind: 'ios' });
	assert.equal((ios.match(/<li>/g) || []).length, 4);
	assert.match(ios, /Aggiungi alla schermata Home/);
	assert.match(ios, /i-ios_share/);
	const android = installSteps({ kind: 'android' });
	assert.equal((android.match(/<li>/g) || []).length, 3);
	assert.match(android, /Installa app/);
	assert.match(installSteps({ kind: 'android', canPrompt: true }), /Tocca «Installa»/);
	assert.match(installSteps({ kind: 'other' }), /fatta per il telefono/);
	assert.match(installSteps({ kind: 'ios', installed: true }), /install-done/);

	assert.match(renderInstallSettings({ kind: 'ios' }), /backup-warning/, 'sull’iPhone i dati di Safari non passano all’app');
	assert.doesNotMatch(renderInstallSettings({ kind: 'android' }), /backup-warning|data-web-install/);
	assert.match(renderInstallSettings({ kind: 'android', canPrompt: true }), /data-web-install/);
});

// La cronologia di una scheda del browser, con i suoi eventi: popstate, poi hashchange se l'hash è cambiato.
function fakeTab(context, start) {
	const saved = Object.fromEntries(['window', 'history', 'location', 'document', 'KeyboardEvent'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
	context.after(() => {
		for (const [name, descriptor] of Object.entries(saved)) {
			if (descriptor) Object.defineProperty(globalThis, name, descriptor);
			else delete globalThis[name];
		}
	});
	const entries = [{ state: null, url: start }];
	let index = 0;
	const listeners = {};
	const fire = type => (listeners[type] || []).forEach(handler => handler({}));
	const tab = { exited: false, rowMenu: false, keys: [], shown: [], quiet: 0 };
	const hashOf = url => new URL(url).hash;
	const location = {
		get href() { return entries[index].url; },
		get hash() { return hashOf(entries[index].url); },
		set hash(value) {
			entries.splice(index + 1);
			entries.push({ state: null, url: new URL(value, entries[index].url).href });
			index += 1;
			fire('hashchange');
		},
		replace(url) {
			const before = this.hash;
			entries[index] = { state: null, url: new URL(url, entries[index].url).href };
			if (this.hash !== before) fire('hashchange');
		}
	};
	const history = {
		get state() { return entries[index].state; },
		pushState(state, _title, url) {
			const next = { state, url: url ? new URL(url, entries[index].url).href : entries[index].url };
			entries.splice(index + 1);
			entries.push(next);
			index += 1;
		},
		replaceState(state, _title, url) {
			entries[index] = { state, url: url ? new URL(url, entries[index].url).href : entries[index].url };
		},
		back() {
			if (index === 0) {
				tab.exited = true;
				return;
			}
			const changed = hashOf(entries[index - 1].url) !== hashOf(entries[index].url);
			index -= 1;
			fire('popstate');
			if (changed) fire('hashchange');
		}
	};
	Object.assign(globalThis, {
		window: { addEventListener: (type, handler) => (listeners[type] ||= []).push(handler) },
		history,
		location,
		document: { querySelector: selector => (selector === '.row-menu' && tab.rowMenu ? {} : null), dispatchEvent: event => tab.keys.push(event.key) },
		KeyboardEvent: class extends Event {
			constructor(type, init = {}) {
				super(type);
				this.key = init.key;
			}
		}
	});
	tab.entries = () => entries.map((entry, at) => `${at === index ? '>' : ''}${entry.state?.mycimmena || '-'} ${hashOf(entry.url)}`);
	// script.js: disegna la vista a ogni cambio d'hash, tranne l'indirizzo rimesso a posto.
	tab.listenLikeTheApp = () => globalThis.window.addEventListener('hashchange', () => {
		if (takeQuietHashChange()) tab.quiet += 1;
		else tab.shown.push(location.hash);
	});
	return tab;
}

test('in the browser Back closes what is open, then goes to the previous view, and asks twice before leaving', context => {
	context.mock.timers.enable({ apis: ['setTimeout'] });
	const tab = fakeTab(context, 'https://example.test/mycimmena/#home');
	let hints = 0;
	let onboardingStep = false;
	initWebBack({ onBack: () => onboardingStep, onExitHint: () => { hints += 1; } });
	tab.listenLikeTheApp();
	assert.deepEqual(tab.entries(), ['base #home', '>guard #home'], 'una voce in più sopra la prima');

	location.hash = '#diario';
	tab.rowMenu = true;
	history.back();
	assert.deepEqual(tab.keys, ['Escape'], 'il menu ⋮ si chiude come con Esc');
	assert.equal(location.hash, '#diario');
	assert.deepEqual(tab.shown, ['#diario'], 'la vista resta il diario');
	assert.equal(tab.quiet, 1);

	tab.rowMenu = false;
	onboardingStep = true;
	history.back();
	assert.equal(location.hash, '#diario', 'un passaggio dell’onboarding torna indietro, la vista no');
	onboardingStep = false;

	history.back();
	assert.equal(location.hash, '#home');
	assert.deepEqual(tab.shown, ['#diario', '#home'], 'senza niente da chiudere: la vista precedente');

	history.back();
	assert.equal(hints, 1, 'dalla Home: "Tocca di nuovo Indietro per uscire"');
	assert.equal(tab.exited, false);
	history.back();
	assert.equal(tab.exited, true, 'il secondo Indietro esce');
});

test('in the browser Back from the first view goes Home, and the extra entry comes back after the hint', context => {
	context.mock.timers.enable({ apis: ['setTimeout'] });
	const tab = fakeTab(context, 'https://example.test/mycimmena/#lista');
	let hints = 0;
	initWebBack({ onExitHint: () => { hints += 1; } });
	tab.listenLikeTheApp();
	history.back();
	assert.equal(location.hash, '#home');
	assert.deepEqual(tab.shown, ['#home']);
	assert.deepEqual(tab.entries(), ['base #home', '>guard #home']);

	history.back();
	assert.equal(hints, 1);
	assert.deepEqual(tab.entries(), ['>base #home', 'guard #home']);
	context.mock.timers.tick(2500);
	assert.deepEqual(tab.entries(), ['base #home', '>guard #home'], 'passato l’avviso, Indietro non esce più al primo tocco');
	assert.equal(tab.exited, false);
});

test('on the web the backup goes to the phone’s share menu (on iPhone also "Salva su File")', async context => {
	const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	context.after(() => Object.defineProperty(globalThis, 'navigator', saved));
	const shared = [];
	let answer = null;
	Object.defineProperty(globalThis, 'navigator', {
		configurable: true,
		value: {
			canShare: ({ files }) => files.length === 1,
			share: async ({ files }) => {
				if (answer) throw answer;
				shared.push(`${files[0].name} ${files[0].type} ${await files[0].text()}`);
			}
		}
	});
	assert.equal(canShareFiles(), true);
	assert.deepEqual(await saveBackupFile({ text: '{"a":1}', fileName: 'mycimmena-backup.json', how: 'share' }), { where: 'shared' });
	assert.deepEqual(shared, ['mycimmena-backup.json application/json {"a":1}']);
	answer = Object.assign(new Error('chiuso'), { name: 'AbortError' });
	assert.deepEqual(await saveBackupFile({ text: '{}', fileName: 'x.json', how: 'share' }), { where: 'cancelled' }, 'menu chiuso senza scegliere');
	Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
	assert.equal(canShareFiles(), false, 'senza il menu Condividi: solo "Scarica"');
});

test('on the web the import keeps the screen on while you stay, and takes it back on return', async () => {
	const requests = [];
	const released = [];
	const listeners = [];
	const document = { visibilityState: 'visible', addEventListener: (type, handler) => listeners.push(handler) };
	const navigator = {
		wakeLock: {
			request: async type => {
				const sentinel = { type, handlers: [], addEventListener: (event, handler) => sentinel.handlers.push(handler), release: async () => { released.push(type); } };
				requests.push(sentinel);
				return sentinel;
			}
		}
	};
	const lock = webScreenLock({ navigator, document });
	await lock.start();
	assert.equal(requests.length, 1);
	assert.equal(requests[0].type, 'screen');
	// In sottofondo il browser lo toglie; tornando all'app si riprende.
	document.visibilityState = 'hidden';
	requests[0].handlers.forEach(handler => handler());
	await listeners[0]();
	assert.equal(requests.length, 1, 'non in sottofondo');
	document.visibilityState = 'visible';
	await listeners[0]();
	assert.equal(requests.length, 2);
	await lock.stop();
	assert.deepEqual(released, ['screen']);
	await listeners[0]();
	assert.equal(requests.length, 2, 'finito il lavoro, tornando non si riprende');
	// Senza Wake Lock non succede niente.
	const none = webScreenLock({ navigator: {}, document });
	await none.start();
	await none.stop();
});

test('on GitHub Pages the IMDb search goes through imdb.php, in the APK and on localhost straight to IMDb', async context => {
	assert.equal(needsImdbProxy('https://dariotronic.github.io'), true);
	for (const origin of ['https://localhost', 'http://localhost', 'http://localhost:8080', undefined]) assert.equal(needsImdbProxy(origin), false, String(origin));
	assert.equal(imdbSearchUrl('  Interstellar   2014 ', { proxy: true }), `${IMDB_PROXY_URL}?q=interstellar%202014`);
	assert.equal(imdbSearchUrl('Interstellar 2014'), 'https://v2.sg.media-imdb.com/suggestion/i/interstellar%202014.json');
	assert.equal(IMDB_PROXY_URL, 'https://www.clubdelcimmena.it/mycimmena/imdb.php');

	const saved = Object.getOwnPropertyDescriptor(globalThis, 'location');
	context.after(() => {
		if (saved) Object.defineProperty(globalThis, 'location', saved);
		else delete globalThis.location;
		delete globalThis.Capacitor;
	});
	Object.defineProperty(globalThis, 'location', { configurable: true, value: { origin: 'https://dariotronic.github.io' } });
	const asked = [];
	const fetchImpl = async url => {
		asked.push(url);
		return { ok: true, json: async () => ({ d: [{ id: 'tt0000001', l: 'Titolo di prova', y: 2001 }] }) };
	};
	assert.equal((await searchImdb('Titolo', { fetchImpl }))[0].title, 'Titolo di prova');
	globalThis.Capacitor = { isNativePlatform: () => true };
	await searchImdb('Titolo', { fetchImpl });
	assert.deepEqual(asked, [`${IMDB_PROXY_URL}?q=titolo`, 'https://v2.sg.media-imdb.com/suggestion/t/titolo.json'], 'nell’APK IMDb risponde all’app');
});

test('the settings say "versione web" in the browser and "versione" in the APK', context => {
	const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
	context.after(() => {
		if (saved) Object.defineProperty(globalThis, 'document', saved);
		else delete globalThis.document;
		delete globalThis.Capacitor;
	});
	const element = () => ({ addEventListener: () => {}, querySelector: () => null, classList: { toggle: () => {} } });
	globalThis.document = { getElementById: element, querySelectorAll: () => [], addEventListener: () => {} };
	const updates = createUpdates({ store: {}, getData: () => ({}), refresh: async () => {} });
	const name = () => updates.renderVersionRow().match(/<p class="settings-version-name">(.*?)<\/p>/)[1].replace(/<[^>]+>/g, '');
	assert.equal(name(), `myCimmena versione web ${APP_VERSION}`);
	globalThis.Capacitor = { isNativePlatform: () => true };
	assert.equal(name(), `myCimmena versione ${APP_VERSION}`);
});

test('on Android the web version adds the evening to Google Calendar', () => {
	const url = new URL(googleCalendarUrl({ date: '2027-03-31', movies: ['a', 'b'] }, id => ({ a: 'Primo film', b: 'Secondo film' })[id]));
	assert.equal(url.origin + url.pathname, 'https://calendar.google.com/calendar/render');
	assert.equal(url.searchParams.get('action'), 'TEMPLATE');
	assert.equal(url.searchParams.get('dates'), '20270331/20270401', 'tutto il giorno');
	assert.match(url.searchParams.get('text'), /myCimmena/);
	assert.match(url.searchParams.get('details'), /Primo film\nSecondo film/);
	assert.equal(new URL(googleCalendarUrl({ date: '2027-12-31', movies: [] }, String)).searchParams.get('dates'), '20271231/20280101');
});

test('the web version is published on GitHub Pages with every release', () => {
	const web = read('../.github/workflows/web.yml');
	assert.match(web, /workflow_call:/);
	assert.match(web, /workflow_dispatch:/);
	assert.match(web, /pages: write/);
	assert.match(web, /id-token: write/);
	assert.match(web, /- run: npm test/);
	assert.match(web, /node tools\/build-web\.js/);
	assert.match(web, /actions\/upload-pages-artifact@v\d+\s+with:\s+path: dist\/web/);
	assert.match(web, /name: github-pages/);
	assert.match(web, /actions\/deploy-pages@v\d+/);

	const release = read('../.github/workflows/release.yml');
	assert.match(release, /\n {2}web:\n {4}needs: release\n {4}if: github\.event_name == 'push'\n {4}uses: \.\/\.github\/workflows\/web\.yml/);

	// Segnalazioni e ricerche su IMDb dalla versione web arrivano dall'indirizzo di GitHub Pages.
	for (const file of ['feedback.php', 'imdb.php']) assert.match(read(`../server/${file}`), /const ALLOWED_ORIGINS = \[[^\]]*'https:\/\/dariotronic\.github\.io'/, file);
	assert.match(read('../tools/copy-server.js'), /\['feedback\.php', 'imdb\.php', '\.htaccess'\]/);
	// La versione del sito è quella dell'app.
	assert.equal(JSON.parse(read('../package.json')).version, APP_VERSION);
});
