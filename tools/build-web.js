// Versione web (PIANO.md, §20): copia www/ in dist/web e aggiunge sw.js (da tools/web/sw.js) con la versione,
// l'impronta di tutti i file e il loro elenco, per la copia offline. Il workflow web.yml la pubblica su GitHub Pages.
//   node tools/build-web.js              → dist/web
//   node tools/build-web.js <cartella>   → altrove
// Per provarla: `npm run web`, poi http://localhost:8080 (PORT per cambiare porta).
import { createHash } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

// Tutti i file di una cartella, con il percorso relativo in stile web ("assets/js/boot.js"), in ordine.
export function listFiles(dir, base = dir) {
	return readdirSync(dir, { withFileTypes: true })
		.flatMap(entry => (entry.isDirectory() ? listFiles(join(dir, entry.name), base) : [relative(base, join(dir, entry.name)).split(sep).join('/')]))
		.sort();
}

// La cartella di arrivo si svuota: non può essere (né contenere) la repo o www/, né stare dentro www/.
const outside = (dir, parent) => relative(resolve(parent), resolve(dir)).startsWith('..');
export const isSafeTarget = (target, { root: repo, source }) => outside(repo, target) && outside(source, target) && outside(target, source);

export function buildWeb({ source = join(root, 'www'), target = join(root, 'dist/web'), version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version } = {}) {
	if (!isSafeTarget(target, { root, source })) throw new Error(`Cartella di arrivo non valida: ${target}`);
	rmSync(target, { recursive: true, force: true });
	cpSync(source, target, { recursive: true });
	// Il testo segue la dimensione del carattere scelta nelle impostazioni del telefono, come nell'APK: la WebView di
	// Android la applica da sé, Chrome e Brave solo alle pagine che lo chiedono con questo meta (gli altri lo ignorano).
	const page = join(target, 'index.html');
	const html = readFileSync(page, 'utf8');
	const viewport = /<meta name="viewport"[^>]*>/;
	if (!viewport.test(html)) throw new Error('index.html: manca il meta viewport');
	writeFileSync(page, html.replace(viewport, match => `${match}\n  <meta name="text-scale" content="scale">`));
	const files = listFiles(target);
	const hash = createHash('sha256');
	for (const file of files) hash.update(`${file}\n`).update(readFileSync(join(target, file)));
	const id = `${version}-${hash.digest('hex').slice(0, 12)}`;
	const template = readFileSync(join(root, 'tools/web/sw.js'), 'utf8');
	const line = /^const BUILD = .*;$/m;
	if (!line.test(template)) throw new Error('tools/web/sw.js: manca la riga "const BUILD = …;"');
	writeFileSync(join(target, 'sw.js'), template.replace(line, () => `const BUILD = ${JSON.stringify({ version, id, files })};`));
	return { id, files };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const target = process.argv[2] ? resolve(process.argv[2]) : undefined;
	const { id, files } = buildWeb(target ? { target } : {});
	console.log(`Versione web ${id}: ${files.length} file in ${target || 'dist/web'}`);
}
