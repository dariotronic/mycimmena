// Colori dal film del cuore: scelta di accento e secondario dalla locandina e palette leggibili, giorno e notte.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { contrast, maxChroma, monoPalette, oklchToHex, posterColors, posterPalette, rgbToOklch } from '../www/assets/js/poster-theme.js';
import { POSTER_THEME_KEY, POSTER_THEME_VERSION, choiceIndex, createPosterTheme, themeForChoices, themeForPixels } from '../www/assets/js/poster-theme-ui.js';

// Locandina finta: `parts` = [[r, g, b], quota] in ordine, su 48 × 72 pixel; il resto nero.
function poster(parts) {
	const total = 48 * 72;
	const pixels = [];
	for (const [rgb, share] of parts) for (let i = 0; i < Math.round(total * share); i += 1) pixels.push(...rgb);
	while (pixels.length < total * 3) pixels.push(5, 5, 5);
	return pixels;
}
const hueOf = hex => rgbToOklch([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]).H;
const near = (hue, target, tolerance = 25) => Math.min(Math.abs(hue - target), 360 - Math.abs(hue - target)) <= tolerance;

test('converts colors to OKLCH and back without drifting', () => {
	for (const hex of ['#8a1f2d', '#eaa83f', '#2a5f8a', '#5c600b']) {
		assert.equal(oklchToHex(rgbToOklch([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)])), hex);
	}
	assert.ok(maxChroma(0.5, 25) > maxChroma(0.5, 110), 'un rosso scuro può essere più acceso di un giallo scuro');
});

test('takes the red as accent and the small but striking blue as secondary (Sonatine)', () => {
	const sonatine = poster([[[200, 30, 25], 0.4], [[50, 80, 170], 0.05], [[240, 240, 240], 0.2]]);
	const { accent, secondary } = posterColors(sonatine);
	assert.ok(near(accent.H, 28), `accento rosso, non ${accent.H}`);
	assert.ok(secondary && near(secondary.H, 265, 30), 'il blu del pesce entra come secondario');
	const day = posterPalette({ accent, secondary }, 'day');
	assert.ok(near(hueOf(day['--accent']), 28), 'l’accento dei pulsanti è il rosso');
	assert.ok(near(hueOf(day['--loader-accent']), secondary.H, 30), 'il secondario resta nei dettagli');
});

test('lets the most vivid color win over a larger dull one (Blade Runner)', () => {
	const bladeRunner = poster([[[190, 200, 60], 0.2], [[215, 40, 30], 0.02]]);
	const { accent, secondary } = posterColors(bladeRunner);
	assert.ok(near(accent.H, 30), 'vince il rosso del titolo, non il giallo-verde dei neon');
	assert.ok(secondary && near(secondary.H, 110, 30), 'il giallo-verde resta come secondario');
});

test('turns the app black and white for a black and white poster: black by day, white by night', () => {
	const bw = poster([[[240, 240, 240], 0.5], [[120, 120, 120], 0.3]]);
	const colors = posterColors(bw);
	assert.deepEqual([colors.accent, colors.secondary, colors.choices], [null, null, [{ mono: true }]]);
	const theme = themeForPixels('tt0050083', bw);
	assert.equal(theme.pick, 0);
	assert.equal(theme.day['--accent'], '#16130f', 'di giorno l’accento è il nero dell’inchiostro');
	assert.equal(theme.night['--accent'], '#f3f0eb', 'di notte il bianco della carta');
	assert.deepEqual(theme.swatches, { day: ['#16130f'], night: ['#f3f0eb'] });
	// Leggibile come gli accenti colorati: scritta sui pulsanti, testo d'accento sulla carta, palchi scuri.
	const paper = { day: ['#f4f2ee', '#ffffff', '#ebe8e3'], night: ['#0e0d0c', '#181614', '#24211e'] };
	for (const mode of ['day', 'night']) {
		const palette = monoPalette(mode);
		assert.deepEqual(posterPalette({ mono: true }, mode), palette);
		assert.ok(contrast(palette['--accent'], palette['--on-accent']) >= 4.5, mode);
		assert.ok(contrast(palette['--stage-accent'], palette['--stage-on-accent']) >= 4.5, mode);
		for (const background of paper[mode]) assert.ok(contrast(palette['--rust'], background) >= 4.5, `${mode} su ${background}`);
		assert.ok(contrast(palette['--stage-rust'], '#1f1b18') >= 4.5, mode);
		// Stesse variabili degli accenti colorati: niente resta del blu di prima.
		assert.deepEqual(Object.keys(palette).sort(), Object.keys(posterPalette({ accent: { H: 28, C: 0.18 } }, mode)).sort());
	}
	// "Rimescola" e le pastiglie non hanno niente da proporre; una tinta salvata non cambia niente.
	assert.equal(choiceIndex(colors.choices, 30), 0);
	// Gli interruttori accesi: il pallino prende il colore della scritta sull'accento (scuro sul bianco della notte).
	const styles = readFileSync(new URL('../www/style.css', import.meta.url), 'utf8');
	assert.match(styles, /\.setting-switch\[aria-checked="true"\] \.setting-switch-thumb \{ background: var\(--on-accent\);/);
	assert.match(styles, /\.switch:checked::before \{ background: var\(--on-accent\);/);
});

test('offers the other striking colors of the poster for "Rimescola colori", the proposed accent first', () => {
	const sonatine = poster([[[200, 30, 25], 0.4], [[50, 80, 170], 0.05], [[40, 150, 70], 0.01], [[240, 240, 240], 0.2], [[205, 60, 30], 0.03]]);
	const { accent, choices } = posterColors(sonatine);
	assert.deepEqual(choices[0].accent, accent, 'la prima alternativa è l’accento proposto');
	assert.ok(choices.some(choice => near(choice.accent.H, 265, 30)), 'il blu del pesce è un’alternativa');
	assert.ok(choices.some(choice => near(choice.accent.H, 145, 30)), 'anche il verde, che è poco ma si vede');
	// Niente doppioni: due rossi quasi uguali sono una sola alternativa.
	for (const [index, choice] of choices.entries()) {
		for (const other of choices.slice(index + 1)) assert.ok(Math.min(Math.abs(choice.accent.H - other.accent.H), 360 - Math.abs(choice.accent.H - other.accent.H)) >= 30);
	}
	// Ogni alternativa ha il suo secondario, lontano da lei sulla ruota.
	const blue = choices.find(choice => near(choice.accent.H, 265, 30));
	assert.ok(blue.secondary && !near(blue.secondary.H, 265, 59));

	const theme = themeForChoices('tt0108188', choices, blue.accent.H);
	assert.equal(theme.pick, choices.indexOf(blue));
	assert.ok(near(hueOf(theme.day['--accent']), blue.accent.H, 30), 'la palette è quella del blu');
	assert.equal(theme.swatches.day.length, choices.length);
	assert.equal(theme.swatches.night.length, choices.length);
	// Una tinta salvata che non somiglia a nessuna alternativa (un'altra locandina, un calcolo cambiato): si torna alla proposta.
	assert.equal(choiceIndex(choices, (blue.accent.H + 180) % 360) === choices.indexOf(blue), false);
	assert.equal(choiceIndex(choices, null), 0);
});

// Finti documento e localStorage per il modulo che applica i colori.
function fakeDom() {
	const vars = new Map();
	const listeners = {};
	const storage = new Map();
	const root = { dataset: {}, style: { setProperty: (name, value) => vars.set(name, value), removeProperty: name => vars.delete(name) } };
	const previous = { document: globalThis.document, localStorage: globalThis.localStorage };
	globalThis.document = { documentElement: root, querySelectorAll: () => [], addEventListener: (name, listener) => { listeners[name] = listener; } };
	globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
	const restore = () => {
		for (const [name, value] of Object.entries(previous)) {
			if (value === undefined) delete globalThis[name];
			else globalThis[name] = value;
		}
	};
	return { vars, root, listeners, storage, restore };
}

test('applies the colors as soon as they are switched on, and fetches the poster of a favorite just chosen', async () => {
	const dom = fakeDom();
	try {
		const choices = posterColors(poster([[[200, 30, 25], 0.4], [[50, 80, 170], 0.05]])).choices;
		let data = { favorite: { id: 'tt0108188' }, settings: {} };
		const asked = [];
		const saved = [];
		const store = {
			getPoster: async () => null,
			updateKv: async (key, patch) => {
				saved.push([key, patch]);
				data = { ...data, [key]: { ...data[key], ...patch } };
			}
		};
		const theme = createPosterTheme({ store, getData: () => data, ensurePoster: id => asked.push(id) });
		// Film appena scelto, locandina non ancora sul telefono: si chiede subito (prima si aspettava il prossimo avvio).
		await theme.sync();
		assert.deepEqual(asked, ['tt0108188']);
		assert.equal(theme.info().status, 'waiting');
		assert.equal(dom.vars.size, 0);

		// Colori già calcolati (anche a interruttore spento, per l'anteprima): accenderli li applica subito, senza attese.
		dom.storage.set(POSTER_THEME_KEY, JSON.stringify(themeForChoices('tt0108188', choices)));
		data = { ...data, settings: { posterTheme: true } };
		theme.sync();
		assert.ok(near(hueOf(dom.vars.get('--accent')), choices[0].accent.H, 30), 'accento applicato nello stesso giro');
		assert.equal(dom.root.dataset.posterThemeMovie, 'tt0108188');

		// "Rimescola colori": la tinta nuova va nelle impostazioni e l'accento cambia subito.
		await theme.shuffle();
		assert.deepEqual(saved.at(-1), ['settings', { posterAccent: { movieId: 'tt0108188', hue: choices[1].accent.H } }]);
		assert.ok(near(hueOf(dom.vars.get('--accent')), choices[1].accent.H, 30));
		assert.equal(JSON.parse(dom.storage.get(POSTER_THEME_KEY)).pick, 1, 'boot.js all’avvio applica il colore scelto');
		theme.sync();
		assert.equal(theme.info().pick, 1, 'la scelta regge alla lettura successiva dei dati');

		// Spenti: torna il blu e boot.js non ha più niente da applicare, ma l'anteprima resta.
		data = { ...data, settings: { ...data.settings, posterTheme: false } };
		theme.sync();
		assert.equal(dom.vars.size, 0);
		assert.equal(dom.storage.has(POSTER_THEME_KEY), false);
		assert.equal(theme.info().status, 'ready');
	} finally {
		dom.restore();
	}
});

test('builds a readable accent for day, night and the dark stages, whatever the poster', () => {
	const paper = { day: ['#f4f2ee', '#ffffff'], night: ['#0e0d0c', '#181614', '#24211e'] };
	for (const H of [0, 30, 60, 110, 150, 200, 250, 300]) {
		for (const C of [0.05, 0.12, 0.25]) {
			for (const mode of ['day', 'night']) {
				const palette = posterPalette({ accent: { H, C } }, mode);
				const label = `${mode} H${H} C${C}`;
				assert.ok(contrast(palette['--accent'], palette['--on-accent']) >= 4.5, `scritta sui pulsanti, ${label}`);
				assert.ok(contrast(palette['--stage-accent'], palette['--stage-on-accent']) >= 4.5, `scritta sul dado, ${label}`);
				for (const background of paper[mode]) assert.ok(contrast(palette['--rust'], background) >= 4.5, `testo d'accento su ${background}, ${label}`);
				assert.ok(contrast(palette['--stage-rust'], '#1f1b18') >= 4.5, `testo d'accento sul palco, ${label}`);
			}
		}
	}
	// I neutri restano quelli di myCimmena: cambia solo l'accento.
	assert.equal('--paper' in posterPalette({ accent: { H: 28, C: 0.18 } }, 'day'), false);
});

test('applies the saved palette before the first paint and follows day and night', () => {
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	assert.match(read('../www/assets/js/boot.js'), /localStorage\.getItem\('mycimmena-poster-theme'\)/);
	assert.match(read('../www/assets/js/theme.js'), /new CustomEvent\('colormodechange'/);
	// Le palette della versione vecchia (tutto il tema rosso) non si applicano: il numero in boot.js è quello del modulo.
	assert.match(read('../www/assets/js/boot.js'), new RegExp(`posterTheme\\.v === ${POSTER_THEME_VERSION} `));
	// Spenti finché non li si accende (nelle Impostazioni o scegliendo il film nel benvenuto): il blu è il colore di myCimmena.
	assert.match(read('../www/assets/js/poster-theme-ui.js'), /settings\?\.posterTheme === true/);
	assert.match(read('../www/assets/js/onboarding.js'), /posterTheme === undefined\) await store\.updateKv\('settings', \{ posterTheme: true \}\)/);
	assert.match(read('../www/assets/js/settings-view.js'), /attributes: 'data-poster-theme-switch'/);
});

test('binds the settings switch to the button only, never to the page that carries the poster theme', () => {
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	// L'attributo sulla pagina e quello dell'interruttore si chiamavano uguali: il gestore finiva su <html> e ogni
	// tocco, ovunque, riaccendeva i colori (con un toast a raffica e la pagina ridisegnata di continuo).
	const script = read('../www/script.js');
	assert.match(script, /document\.querySelector\('button\[data-poster-theme-switch\]'\)/);
	assert.doesNotMatch(script, /querySelector\('\[data-poster-theme\]'\)/);
	for (const file of ['../www/assets/js/boot.js', '../www/assets/js/poster-theme-ui.js']) {
		assert.doesNotMatch(read(file), /dataset\.posterTheme\b(?!Movie)/, file);
	}
});

test('shows the colours of the favourite poster in the welcome too, with the swatches and the shuffle', async () => {
	const { posterColorsPanel } = await import('../www/assets/js/poster-theme-ui.js');
	const favorite = { id: 'tt0078748', title: 'Alien', year: '1979' };
	const ready = { status: 'ready', pick: 1, count: 3, mono: false, vars: { '--accent': '#123456' }, swatches: ['#111111', '#222222', '#333333'] };
	const panel = posterColorsPanel(favorite, true, ready);
	assert.match(panel, /class="poster-preview" data-poster-preview style="--accent: #123456"/);
	assert.match(panel, /data-poster-choice="1"[^>]*aria-pressed="true"/);
	assert.match(panel, /data-poster-shuffle>/);
	assert.match(posterColorsPanel(favorite, false, ready), /Così sarebbe l’app/);
	assert.match(posterColorsPanel(favorite, true, { status: 'waiting' }), /Scarico la locandina di Alien/);
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	const onboarding = read('../www/assets/js/onboarding.js');
	assert.match(onboarding, /<div class="onboarding-colors-panel" data-ob-colors-panel>\$\{colorsPanel\(\)\}<\/div>/);
	assert.match(onboarding, /await \(swatch \? posterTheme\.choose\(Number\(swatch\.dataset\.posterChoice\)\) : posterTheme\.shuffle\(\)\);/);
	assert.match(read('../www/assets/js/settings-view.js'), /posterColorsPanel\(data\.favorite, posterThemeOn, getPosterTheme\(\)\)/);
	const script = read('../www/script.js');
	assert.match(script, /onboarding\.updateColors\(\);/, 'colori letti dalla locandina: l’anteprima del benvenuto si aggiorna');
	assert.match(script, /app\.querySelectorAll\('\[data-poster-choice\]'\)/, 'le pastiglie del benvenuto non scattano due volte');
	// Il benvenuto non si ridisegna se non è cambiato niente (le locandine che arrivano dopo un'importazione).
	assert.match(onboarding, /if \(root\.dataset\.obStep === step\(\) && html === lastHtml\) return;/);
});
