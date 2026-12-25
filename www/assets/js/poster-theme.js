// Tema dalla locandina del film del cuore: dai pixel della locandina (rimpicciolita) si ricavano un colore di accento e
// uno secondario, e da questi l'accento dell'app di giorno e di notte (i neutri restano quelli di style.css). Solo funzioni pure, senza DOM: si provano da sole.
// I colori si calcolano in OKLCH (luminosità, croma, tinta), così luminosità e contrasto restano quelli giusti
// qualunque sia la tinta; alla fine si riportano in sRGB esadecimale, riducendo il croma se il colore non ci sta.

// --- Conversioni sRGB ⇄ OKLab ⇄ OKLCH -------------------------------------------------------------------------
const toLinear = value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toGamma = value => (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);

export function rgbToOklch([r, g, b]) {
	const [lr, lg, lb] = [r, g, b].map(value => toLinear(value / 255));
	const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
	const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
	const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
	const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
	const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
	const bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
	const C = Math.hypot(a, bb);
	const H = (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360;
	return { L, C, H };
}

function oklchToLinear({ L, C, H }) {
	const a = C * Math.cos(H * Math.PI / 180);
	const b = C * Math.sin(H * Math.PI / 180);
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
	];
}

const inGamut = linear => linear.every(value => value >= -0.0001 && value <= 1.0001);

// Colore OKLCH → "#rrggbb": se esce dallo spazio sRGB si riduce il croma (la tinta e la luminosità restano).
export function oklchToHex({ L, C, H }) {
	let chroma = C;
	let linear = oklchToLinear({ L, C: chroma, H });
	while (!inGamut(linear) && chroma > 0) {
		chroma = Math.max(0, chroma - 0.005);
		linear = oklchToLinear({ L, C: chroma, H });
	}
	return `#${linear.map(value => Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, value))))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

export function hexToRgb(hex) {
	const value = parseInt(hex.slice(1), 16);
	return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

// Contrasto WCAG fra due colori esadecimali (da 1 a 21).
export function contrast(first, second) {
	const luminance = hex => {
		const [r, g, b] = hexToRgb(hex).map(value => toLinear(value / 255));
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [a, b] = [luminance(first), luminance(second)].sort((x, y) => y - x);
	return (a + 0.05) / (b + 0.05);
}

// --- Colori della locandina -----------------------------------------------------------------------------------
const HUE_BINS = 24;
const MIN_CHROMA = 0.03;
// Quote minime della locandina: l'accento basta che si veda (1%, come un titolo), il secondario deve spiccare (1,5%,
// come il pesce blu di Sonatine).
const ACCENT_MIN_SHARE = 0.01;
const SECONDARY_MIN_SHARE = 0.015;
const SECONDARY_MIN_DISTANCE = 60;
// Le alternative di "Rimescola colori" (Impostazioni): colori che si vedono sulla locandina (almeno lo 0,5%), abbastanza
// colorati e lontani fra loro almeno 30° sulla ruota, fino a sei compreso l'accento scelto.
const CHOICE_MIN_SHARE = 0.005;
const CHOICE_MIN_MEDIAN = 0.05;
const CHOICE_MIN_DISTANCE = 30;
const MAX_CHOICES = 6;
// Luminosità a cui l'accento si usa davvero nel tema chiaro (scuro, per stare sulla carta): "acceso" si misura lì.
const ACCENT_LIGHTNESS = 0.5;
const hueDistance = (first, second) => Math.min(Math.abs(first - second), 360 - Math.abs(first - second));
const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];

// Croma massimo che una tinta può avere a una certa luminosità restando in sRGB (i gialli scuri diventano oliva).
export function maxChroma(L, H) {
	let low = 0;
	let high = 0.4;
	for (let i = 0; i < 20; i += 1) {
		const mid = (low + high) / 2;
		if (inGamut(oklchToLinear({ L, C: mid, H }))) low = mid;
		else high = mid;
	}
	return low;
}

const plain = color => ({ H: Math.round(color.H * 10) / 10, C: Math.round(color.C * 1000) / 1000 });

// Il secondario per un accento: fra i colori che spiccano (almeno 1,5%, abbastanza colorati) e sono lontani
// dall'accento sulla ruota dei colori, il più acceso e presente; null se non c'è.
function secondaryFor(ranked, accent) {
	const secondary = ranked
		.filter(bin => bin.share >= SECONDARY_MIN_SHARE && bin.median >= 0.05 && hueDistance(bin.H, accent.H) >= SECONDARY_MIN_DISTANCE)
		.sort((first, second) => second.vivid * Math.sqrt(second.share) - first.vivid * Math.sqrt(first.share))[0];
	return secondary ? plain(secondary) : null;
}

// `pixels`: [r, g, b, r, g, b, …] della locandina rimpicciolita. Raggruppa i pixel colorati per tinta (quasi neri,
// quasi bianchi e grigi non contano) e sceglie:
// - accento: il colore più acceso fra quelli presenti almeno per l'1%, misurato come resterebbe da accento (a parità,
//   entro il 10%, il più presente);
// - secondario: vedi secondaryFor. Se non c'è, il tema userà una tinta vicina all'accento;
// - choices: l'accento con il suo secondario e poi le alternative per "Rimescola colori", dalla più accesa e presente.
//   Una locandina in bianco e nero ha una sola alternativa, { mono: true }: l'app in bianco e nero (monoPalette).
// { accent: { H, C } | null, secondary: { H, C } | null, choices: [{ accent, secondary } | { mono: true }], bins: [{ H, C, share, vivid }] }
export function posterColors(pixels) {
	const total = Math.max(1, Math.floor(pixels.length / 3));
	const bins = Array.from({ length: HUE_BINS }, () => ({ count: 0, x: 0, y: 0, chromas: [] }));
	for (let index = 0; index + 2 < pixels.length; index += 3) {
		const color = rgbToOklch([pixels[index], pixels[index + 1], pixels[index + 2]]);
		if (color.L < 0.12 || color.L > 0.97 || color.C < MIN_CHROMA) continue;
		const bin = bins[Math.floor(color.H / (360 / HUE_BINS)) % HUE_BINS];
		bin.count += 1;
		bin.x += Math.cos(color.H * Math.PI / 180) * color.C;
		bin.y += Math.sin(color.H * Math.PI / 180) * color.C;
		bin.chromas.push(color.C);
	}
	const ranked = bins.filter(bin => bin.count).map(bin => {
		const H = (Math.atan2(bin.y, bin.x) * 180 / Math.PI + 360) % 360;
		const sorted = bin.chromas.sort((a, b) => a - b);
		const C = percentile(sorted, 0.9);
		return { H, C, median: percentile(sorted, 0.5), share: bin.count / total, vivid: Math.min(C, maxChroma(ACCENT_LIGHTNESS, H)) };
	}).sort((first, second) => second.share - first.share);
	const colorful = ranked.reduce((sum, bin) => sum + bin.share, 0);
	// Locandina in bianco e nero (o quasi): niente accento colorato, l'app diventa in bianco e nero.
	const candidates = ranked.filter(bin => bin.share >= ACCENT_MIN_SHARE && bin.median >= 0.04);
	if (colorful < 0.03 || !candidates.length) return { accent: null, secondary: null, choices: [{ mono: true }], bins: ranked };
	const best = Math.max(...candidates.map(bin => bin.vivid));
	const accent = candidates.filter(bin => bin.vivid >= best * 0.9).sort((first, second) => second.share - first.share)[0];
	const picked = [accent];
	ranked
		.filter(bin => bin !== accent && bin.share >= CHOICE_MIN_SHARE && bin.median >= CHOICE_MIN_MEDIAN)
		.sort((first, second) => second.vivid * Math.sqrt(second.share) - first.vivid * Math.sqrt(first.share))
		.forEach(bin => {
			if (picked.length < MAX_CHOICES && picked.every(other => hueDistance(other.H, bin.H) >= CHOICE_MIN_DISTANCE)) picked.push(bin);
		});
	const choices = picked.map(bin => ({ accent: plain(bin), secondary: secondaryFor(ranked, bin) }));
	return { ...choices[0], choices, bins: ranked };
}

// --- Palette ---------------------------------------------------------------------------------------------------
// Dalla luminosità `from`, a passi di `step`, la prima che dà almeno `ratio` di contrasto con tutti gli sfondi.
function readableLightness({ C, H }, backgrounds, ratio, from, step) {
	let L = from;
	for (let i = 0; i < 120 && backgrounds.some(background => contrast(oklchToHex({ L, C, H }), background) < ratio); i += 1) L += step;
	return Math.min(0.97, Math.max(0.1, L));
}

const rgba = (hex, alpha) => `rgba(${hexToRgb(hex).join(', ')}, ${alpha})`;

// Gli sfondi di style.css su cui l'accento si legge come testo: pagina, card e riquadri; di notte anche quelli rialzati.
const BACKGROUNDS = { day: ['#f4f2ee', '#ffffff', '#ebe8e3'], night: ['#0e0d0c', '#181614', '#24211e'] };
const WHITE = '#ffffff';
const DARK = '#16130f';

// Pieno d'accento (pulsanti, barre): il più acceso che regge la scritta bianca. Gialli e verdi chiari, scuriti fin lì,
// diventerebbero oliva: di notte e sui palchi scuri restano chiari, con la scritta scura.
function fill({ C, H }, dark) {
	if (dark && H > 60 && H < 200) return { L: 0.8, on: DARK };
	return { L: readableLightness({ C, H }, [WHITE], 4.6, 0.66, -0.005), on: WHITE };
}

// Bianco e nero, per le locandine senza colori: l'accento è il nero dell'inchiostro di giorno e il bianco della carta
// di notte (con la scritta del colore opposto); sui palchi scuri, anche di giorno, è bianco. Tinte calde come i neutri
// di style.css, non grigi freddi.
export function monoPalette(mode = 'day') {
	const night = mode === 'night';
	const ink = night ? '#f3f0eb' : '#16130f';
	const wash = night ? [243, 240, 235] : [22, 19, 15];
	const alpha = value => `rgba(${wash.join(', ')}, ${value})`;
	return {
		'--accent': ink,
		'--accent-hover': night ? '#ffffff' : '#2f2a25',
		'--on-accent': night ? '#16130f' : '#ffffff',
		'--rust': ink,
		'--apricot': night ? '#d9d4cd' : '#4a443e',
		'--on-ink-accent': night ? '#16130f' : '#e9e4dd',
		'--accent-wash': alpha(night ? 0.1 : 0.06),
		'--accent-wash-strong': alpha(night ? 0.16 : 0.1),
		'--accent-wash-hover': alpha(night ? 0.13 : 0.08),
		'--accent-focus': alpha(night ? 0.3 : 0.2),
		'--accent-border': alpha(night ? 0.45 : 0.4),
		'--rust-wash': alpha(night ? 0.1 : 0.05),
		'--loader-fill': ink,
		'--loader-accent': night ? '#6f685f' : '#9a938b',
		'--stage-accent': '#f6f3ee',
		'--stage-accent-hover': '#ffffff',
		'--stage-on-accent': '#16130f',
		'--stage-rust': '#d9d4cd',
		'--stage-glow': 'rgba(246, 243, 238, 0.16)'
	};
}

// Le variabili CSS del tema ("day" o "night") per un accento { H, C } e un secondario facoltativo (altrimenti una tinta
// vicina all'accento), oppure per { mono: true } (monoPalette). Cambia solo l'accento, con i suoi derivati e i palchi
// scuri (--stage-*); il secondario dà il bagliore dei palchi e il dettaglio del caricamento.
export function posterPalette({ accent, secondary = null, mono = false }, mode = 'day') {
	if (mono) return monoPalette(mode);
	const night = mode === 'night';
	const H = accent.H;
	const C = Math.min(Math.max(accent.C, 0.1), 0.24);
	const second = secondary || { H: (H + 35) % 360, C: 0.13 };
	const color = (L, chroma = C, hue = H) => oklchToHex({ L, C: chroma, H: hue });
	const main = fill({ C, H }, night);
	const stage = fill({ C, H }, true);
	const textC = night ? Math.min(C, 0.15) : C;
	const rust = color(readableLightness({ C: textC, H }, BACKGROUNDS[night ? 'night' : 'day'], 5, night ? 0.7 : 0.6, night ? 0.01 : -0.01), textC);
	const accentHex = color(main.L);
	const wash = night ? color(0.68, textC) : accentHex;
	const secondC = Math.min(Math.max(second.C, 0.1), 0.17);
	const hover = L => (night ? L + 0.05 : L - 0.05);
	return {
		'--accent': accentHex,
		'--accent-hover': color(hover(main.L)),
		'--on-accent': main.on,
		'--rust': rust,
		'--apricot': night ? color(0.72, textC) : color(Math.min(0.6, main.L + 0.04)),
		'--on-ink-accent': color(readableLightness({ C: Math.min(C, 0.14), H }, [night ? '#f3f0eb' : DARK], 5, night ? 0.6 : 0.72, night ? -0.01 : 0.01), Math.min(C, 0.14)),
		'--accent-wash': rgba(wash, night ? 0.12 : 0.08),
		'--accent-wash-strong': rgba(wash, night ? 0.2 : 0.13),
		'--accent-wash-hover': rgba(wash, night ? 0.17 : 0.11),
		'--accent-focus': rgba(wash, night ? 0.32 : 0.22),
		'--accent-border': rgba(wash, night ? 0.5 : 0.45),
		'--rust-wash': rgba(wash, night ? 0.12 : 0.07),
		'--loader-fill': accentHex,
		'--loader-accent': color(0.78, secondC, second.H),
		'--stage-accent': color(stage.L),
		'--stage-accent-hover': color(stage.L + 0.05),
		'--stage-on-accent': stage.on,
		'--stage-rust': color(0.8, Math.min(C, 0.13)),
		'--stage-glow': rgba(color(0.62, secondC, second.H), 0.36)
	};
}
