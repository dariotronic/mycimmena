// Icona dell'app (PIANO.md, §13 e §18): il rapace del Club del Cimmena, a colori, sul blu di myCimmena (sul sito sta sul
// vermiglio: è il colore a distinguere i due).
// Rigenera tutte le immagini da www/assets/logo.svg:
//   node tools/icons.js
// - www/assets/favicon/               favicon.svg, le icone del manifest della versione web e quella dell'iPhone
//                                       (solo queste: node tools/icons.js --web)
// - android/.../mipmap-*/              icona adattiva (primo piano trasparente + sfondo blu), icone classiche e tonde
// - android/.../drawable*/splash.png  schermata di avvio fino ad Android 11 (dal 12 la disegna Android con l'icona)
// Le PNG le disegna Chrome senza finestra (CHROME_PATH, o il percorso standard di Windows) via DevTools Protocol.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const res = join(root, 'android/app/src/main/res');
export const ACCENT = '#2a4dff';

// Il rapace senza l'involucro <svg>. Sul blu l'occhio è quello acceso della versione notte e il collare è più scuro; il
// busto continua sotto il bordo del disegno (`extend`), così nelle icone esce dal fondo invece di restare sospeso.
export function raptor(logo, { extend = false } = {}) {
	const body = logo.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
		.replace('fill="#d63c17"', 'fill="#ff6a42"').replace('fill="#4a4038"', 'fill="#3a322b"').replace(/ class="[^"]*"/g, '');
	return `${extend ? '<rect x="12" y="99" width="69" height="120" fill="#3a322b"/>' : ''}${body}`;
}

// Un'icona 100 × 100: il rapace a `scale`, spostato in (x, y), sullo sfondo della forma scelta: 'square' (angoli tondi),
// 'round' o 'none' (trasparente, per il primo piano dell'icona adattiva).
const tile = (logo, { x, y, scale, shape = 'none', extend = true, radius = 24 }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${shape === 'none' ? '' : `<clipPath id="c"><rect width="100" height="100" rx="${shape === 'round' ? 50 : radius}"/></clipPath>`}<g${shape === 'none' ? '' : ' clip-path="url(#c)"'}>${shape === 'none' ? '' : `<rect width="100" height="100" fill="${ACCENT}"/>`}<g transform="translate(${x} ${y}) scale(${scale})">${raptor(logo, { extend })}</g></g></svg>`;

// Pagina con il disegno al centro: `share` = quota del lato corto occupata; `background` = tinta di tutta la pagina.
const page = (svg, { share = 1, background = 'transparent' } = {}) => `<!doctype html><html><head><style>
html,body{margin:0;width:100%;height:100%;background:${background}}
img{position:fixed;left:50%;top:50%;width:${share * 100}vmin;height:${share * 100}vmin;transform:translate(-50%,-50%)}
</style></head><body><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body></html>`;

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

function targets(logo) {
	// Icona adattiva: 108 dp di cui se ne vedono 72 al centro (un cerchio, sui telefoni più severi). Il rapace sta lì
	// dentro e il busto scende fino in fondo.
	const foreground = page(tile(logo, { x: 23.5, y: 22, scale: 0.56 }));
	const square = page(tile(logo, { x: 6, y: 8, scale: 0.92, shape: 'square', radius: 22 }), { share: 0.92 });
	const round = page(tile(logo, { x: 10, y: 14, scale: 0.84, shape: 'round' }), { share: 0.96 });
	const list = [];
	for (const [density, scale] of Object.entries(DENSITIES)) {
		list.push({ file: `mipmap-${density}/ic_launcher_foreground.png`, width: 108 * scale, height: 108 * scale, html: foreground });
		// Icone per i launcher senza icone adattive (Android 7).
		list.push({ file: `mipmap-${density}/ic_launcher.png`, width: 48 * scale, height: 48 * scale, html: square });
		list.push({ file: `mipmap-${density}/ic_launcher_round.png`, width: 48 * scale, height: 48 * scale, html: round });
	}
	const splash = { drawable: [480, 320], 'drawable-land-mdpi': [480, 320], 'drawable-land-hdpi': [800, 480], 'drawable-land-xhdpi': [1280, 720], 'drawable-land-xxhdpi': [1600, 960], 'drawable-land-xxxhdpi': [1920, 1280], 'drawable-port-mdpi': [320, 480], 'drawable-port-hdpi': [480, 800], 'drawable-port-xhdpi': [720, 1280], 'drawable-port-xxhdpi': [960, 1600], 'drawable-port-xxxhdpi': [1280, 1920] };
	const floating = page(tile(logo, { x: 0, y: -8, scale: 1, extend: false }), { share: 0.4, background: ACCENT });
	for (const [dir, [width, height]] of Object.entries(splash)) list.push({ file: `${dir}/splash.png`, width, height, html: floating });
	// Versione web (PIANO.md, §20): icone del manifest e dell'iPhone, a tutto quadrato (iPhone e Android arrotondano da
	// sé). Quelle "maskable" Android le ritaglia anche a cerchio: il rapace sta nel cerchio centrale (80% del lato).
	const web = page(tile(logo, { x: 6, y: 8, scale: 0.92, shape: 'square', radius: 0 }));
	const maskable = page(tile(logo, { x: 13, y: 16, scale: 0.78, shape: 'square', radius: 0 }));
	const favicon = name => `../../../../../www/assets/favicon/${name}`;
	list.push({ file: favicon('web-app-manifest-512x512.png'), width: 512, height: 512, html: web });
	list.push({ file: favicon('web-app-manifest-192x192.png'), width: 192, height: 192, html: web });
	list.push({ file: favicon('apple-touch-icon.png'), width: 180, height: 180, html: web });
	list.push({ file: favicon('maskable-512x512.png'), width: 512, height: 512, html: maskable });
	list.push({ file: favicon('maskable-192x192.png'), width: 192, height: 192, html: maskable });
	return list;
}

async function render(list) {
	const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
	const profile = mkdtempSync(join(tmpdir(), 'mycimmena-icons-'));
	const port = 9300 + Math.floor(Math.random() * 500);
	const browser = spawn(chrome, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
	try {
		let targetsJson = null;
		for (let i = 0; i < 50 && !targetsJson; i++) {
			try { targetsJson = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await new Promise(resolve => setTimeout(resolve, 200)); }
		}
		const ws = new WebSocket(targetsJson.find(target => target.type === 'page').webSocketDebuggerUrl);
		await new Promise(resolve => { ws.onopen = resolve; });
		let id = 0;
		const pending = new Map();
		ws.onmessage = event => { const msg = JSON.parse(event.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } };
		const send = (method, params = {}) => new Promise(resolve => { const n = ++id; pending.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
		await send('Page.enable');
		await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
		for (const target of list) {
			await send('Emulation.setDeviceMetricsOverride', { width: target.width, height: target.height, deviceScaleFactor: 1, mobile: false });
			await send('Page.navigate', { url: `data:text/html;base64,${Buffer.from(target.html).toString('base64')}` });
			await new Promise(resolve => setTimeout(resolve, 250));
			const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: target.width, height: target.height, scale: 1 } });
			writeFileSync(join(res, target.file), Buffer.from(shot.result.data, 'base64'));
			console.log(`${target.width}×${target.height}  ${target.file.replace('../../../../../', '')}`);
		}
		ws.close();
	} finally {
		const closed = new Promise(resolve => browser.once('exit', resolve));
		browser.kill();
		await closed;
		// Su Windows Chrome lascia andare i file un attimo dopo: qualche tentativo, poi si lascia stare (è in %TEMP%).
		try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* resta nella cartella temporanea */ }
	}
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const logo = readFileSync(join(root, 'www/assets/logo.svg'), 'utf8').trim();
	const onlyWeb = process.argv.includes('--web');
	writeFileSync(join(root, 'www/assets/favicon/favicon.svg'), `${tile(logo, { x: 6, y: 8, scale: 0.92, shape: 'square' })}\n`);
	if (!onlyWeb) writeFileSync(join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<!-- Sfondo dell'icona adattiva e della schermata di avvio: il blu di myCimmena (tools/icons.js). -->\n<resources>\n    <color name="ic_launcher_background">${ACCENT.toUpperCase()}</color>\n</resources>\n`);
	await render(targets(logo).filter(target => !onlyWeb || target.file.includes('www/assets/favicon/')));
}
