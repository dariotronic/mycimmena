// Copia per l'offline della versione web di myCimmena (PIANO.md, §20). tools/build-web.js la mette in dist/web con
// BUILD compilato: la versione dell'app, un'impronta di tutti i file e il loro elenco. L'impronta cambia a ogni
// pubblicazione con file diversi, e con lei questo file: così il browser sa che c'è una versione nuova.
// - install: scarica tutti i file della versione nuova in una cache sua, saltando la cache HTTP (GitHub Pages la tiene
//   10 minuti: senza, una versione nuova poteva tenersi file della vecchia);
// - la versione nuova aspetta: l'app la attiva con "Aggiorna" (web-app.js, messaggio 'activate'), oppure il browser
//   quando l'app si chiude del tutto. Mai a metà di un lavoro;
// - activate: cancella le cache delle versioni vecchie e prende la pagina;
// - fetch: i file dell'app dalla cache, così funziona anche senza rete; ogni pagina apre index.html (le viste sono
//   nell'hash). IMDb, OMDb, GitHub e le locandine non passano da qui.
const BUILD = { version: 'dev', id: 'dev', files: [] };
const CACHE = `mycimmena-${BUILD.id}`;
const inScope = path => new URL(path, self.registration.scope).href;

self.addEventListener('install', event => {
	event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(BUILD.files.map(path => new Request(inScope(path), { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
	event.waitUntil((async () => {
		const names = await caches.keys();
		await Promise.all(names.filter(name => name.startsWith('mycimmena-') && name !== CACHE).map(name => caches.delete(name)));
		await self.clients.claim();
	})());
});

self.addEventListener('message', event => {
	if (event.data?.type === 'activate') self.skipWaiting();
	if (event.data?.type === 'version') event.ports[0]?.postMessage({ version: BUILD.version, id: BUILD.id });
});

self.addEventListener('fetch', event => {
	const { request } = event;
	if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
	event.respondWith((async () => {
		const url = new URL(request.url);
		const key = request.mode === 'navigate' ? inScope('index.html') : `${url.origin}${url.pathname}`;
		const cached = await (await caches.open(CACHE)).match(key, { ignoreSearch: true, ignoreVary: true });
		return cached || fetch(request);
	})());
});
