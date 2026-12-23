// Colori dal film del cuore: scelta di accento e secondario dalla locandina e palette leggibili, giorno e notte.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { contrast, maxChroma, oklchToHex, posterColors, posterPalette, rgbToOklch } from '../www/assets/js/poster-theme.js';
import { POSTER_THEME_VERSION, themeForPixels } from '../www/assets/js/poster-theme-ui.js';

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

test('keeps the app colors for a black and white poster (Get Out)', () => {
	const getOut = poster([[[240, 240, 240], 0.5], [[120, 120, 120], 0.3]]);
	assert.deepEqual([posterColors(getOut).accent, posterColors(getOut).secondary], [null, null]);
	assert.deepEqual(themeForPixels('tt5052448', getOut), { v: 2, movieId: 'tt5052448', none: true });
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
	// Spenti finché non li si accende: il blu è il colore di myCimmena.
	assert.match(read('../www/assets/js/poster-theme-ui.js'), /posterTheme !== true/);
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
