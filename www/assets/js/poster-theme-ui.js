// Colori dal film del cuore (Impostazioni → Colori dal film del cuore; nel benvenuto si accendono scegliendo il film):
// la locandina salvata sul telefono dà l'accento al posto del blu di myCimmena (poster-theme.js), per il tema chiaro e
// per quello scuro. Si calcola una volta per film e si tiene in localStorage, così boot.js lo applica prima del primo
// disegno (niente lampo blu all'apertura).
// Dalla locandina escono anche le alternative di "Rimescola colori": quella scelta si ricorda nelle impostazioni come
// tinta (posterAccent: { movieId, hue }), così regge anche se il calcolo cambia e si ritrova dopo un backup. Una
// locandina in bianco e nero fa l'app in bianco e nero (nera di giorno, bianca di notte).
import { escapeHtml, movieName } from './domain.js';
import { icon } from './icons.js';
import { posterColors, posterPalette } from './poster-theme.js';
import { t } from './i18n.js';

export const POSTER_THEME_KEY = 'mycimmena-poster-theme';
// Si alza quando cambia il calcolo dei colori: le palette salvate con un numero diverso si rifanno. Il numero è scritto
// anche in boot.js, che non può importare moduli.
export const POSTER_THEME_VERSION = 4;
const SAMPLE_WIDTH = 48;
const SAMPLE_HEIGHT = 72;
// Una tinta salvata vale per l'alternativa più vicina, se è entro questa distanza sulla ruota dei colori.
const HUE_MATCH = 20;

const readSaved = () => {
	try {
		return JSON.parse(localStorage.getItem(POSTER_THEME_KEY) || 'null');
	} catch {
		return null;
	}
};
const writeSaved = value => {
	try {
		if (value) localStorage.setItem(POSTER_THEME_KEY, JSON.stringify(value));
		else localStorage.removeItem(POSTER_THEME_KEY);
	} catch (error) {
		console.warn('Impossibile salvare i colori del film del cuore.', error);
	}
};

// I pixel della locandina rimpicciolita: [r, g, b, …].
async function samplePixels(blob) {
	const bitmap = await createImageBitmap(blob);
	const canvas = document.createElement('canvas');
	canvas.width = SAMPLE_WIDTH;
	canvas.height = SAMPLE_HEIGHT;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	context.drawImage(bitmap, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
	bitmap.close?.();
	const data = context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
	const pixels = [];
	for (let index = 0; index < data.length; index += 4) pixels.push(data[index], data[index + 1], data[index + 2]);
	return pixels;
}

const hueDistance = (first, second) => Math.min(Math.abs(first - second), 360 - Math.abs(first - second));

// L'alternativa da usare per una tinta salvata: la più vicina entro HUE_MATCH, altrimenti la prima (quella proposta).
// Il bianco e nero non ha tinta.
export function choiceIndex(choices, hue) {
	if (!Number.isFinite(hue) || !choices?.length) return 0;
	let best = -1;
	choices.forEach((choice, index) => {
		if (choice.accent && (best < 0 || hueDistance(choice.accent.H, hue) < hueDistance(choices[best].accent.H, hue))) best = index;
	});
	return best >= 0 && hueDistance(choices[best].accent.H, hue) <= HUE_MATCH ? best : 0;
}

// Il tema per le alternative di una locandina, con quella scelta (`pick`) già in palette: { v, movieId, choices, pick,
// day, night, swatches: { day, night } }. Le pastiglie sono l'accento di ogni alternativa, per le Impostazioni.
export function themeForChoices(movieId, choices, hue = null) {
	const pick = choiceIndex(choices, hue);
	const swatches = { day: [], night: [] };
	for (const choice of choices) {
		swatches.day.push(posterPalette(choice, 'day')['--accent']);
		swatches.night.push(posterPalette(choice, 'night')['--accent']);
	}
	return { v: POSTER_THEME_VERSION, movieId, choices, pick, day: posterPalette(choices[pick], 'day'), night: posterPalette(choices[pick], 'night'), swatches };
}

// Anteprima dei colori della locandina, nelle Impostazioni e nel benvenuto: un palco della serata e i pezzi d'accento
// sulla carta (pulsante, etichetta, barra di avanzamento), con le pastiglie dei colori adatti e "Rimescola colori". A
// colori spenti mostra come sarebbe l'app. `theme`: info() di createPosterTheme.
export function posterColorsPanel(favorite, on, theme) {
	const name = escapeHtml(movieName(favorite));
	if (theme?.status !== 'ready') {
		return `<p class="help-text poster-colors-note" role="status">${theme?.status === 'waiting' ? t('Scarico la locandina di {title} per leggerne i colori (serve la connessione)…', { title: name }) : t('Leggo i colori della locandina di {title}…', { title: name })}</p>`;
	}
	const vars = Object.entries(theme.vars).map(([variable, value]) => `${variable}: ${value}`).join('; ');
	return `
		<div class="poster-preview" data-poster-preview style="${escapeHtml(vars)}" aria-hidden="true">
			<div class="poster-preview-stage">
				<span class="poster-preview-eyebrow">${icon('event')}${t('Prossima serata')}</span>
				<strong class="poster-preview-title">${name}</strong>
				<span class="poster-preview-cta">${t('Com’è andata?')}</span>
			</div>
			<div class="poster-preview-paper">
				<span class="poster-preview-button">${icon('add')}${t('Aggiungi')}</span>
				<span class="poster-preview-chip">${t('Da vedere')}</span>
				<span class="poster-preview-progress"><span class="poster-preview-track"><span class="poster-preview-bar"></span></span><span class="poster-preview-label">${t('S1 · E6')}</span></span>
			</div>
		</div>
		<p class="help-text poster-colors-note">${on ? t('L’app adesso è così.') : t('Così sarebbe l’app: accendi l’interruttore per usare questi colori.')}</p>
		${theme.mono ? `<p class="help-text poster-colors-note">${t('La locandina di {title} è in bianco e nero, e così l’app: nera di giorno, bianca di notte.', { title: name })}</p>` : `
		<div class="poster-choices">
			<div class="poster-swatches" role="group" aria-label="${t('Colori della locandina adatti come accento')}">
				${theme.swatches.map((swatch, index) => `<button class="poster-swatch" type="button" data-poster-choice="${index}" style="--swatch: ${escapeHtml(swatch)}" aria-pressed="${index === theme.pick}" aria-label="${t('Colore {number} di {count}', { number: index + 1, count: theme.count })}${index === 0 ? t(', quello proposto') : ''}" title="${t('Colore {number}', { number: index + 1 })}"></button>`).join('')}
			</div>
			<button class="button secondary poster-shuffle" type="button" data-poster-shuffle${theme.count < 2 ? ' disabled' : ''}>${icon('shuffle')}${t('Rimescola colori')}</button>
		</div>
		${theme.count < 2 ? `<p class="help-text poster-colors-note">${t('La locandina ha un solo colore adatto come accento.')}</p>` : ''}`}
	`;
}

// Calcolo della palette per un film (themeForChoices); per una locandina in bianco e nero l'unica alternativa è { mono: true }.
export const themeForPixels = (movieId, pixels, hue = null) => themeForChoices(movieId, posterColors(pixels).choices, hue);

// Il tema salvato vale ancora per questo film e per questa tinta?
const fits = (theme, movieId, hue) => theme?.v === POSTER_THEME_VERSION && theme.movieId === movieId
	&& Array.isArray(theme.choices) && theme.choices.length > 0 && theme.pick === choiceIndex(theme.choices, hue);

// `ensurePoster(movieId)`: scarica subito la locandina che manca (posters.js, poi `sync` quando arriva).
// `onChange()`: il tema calcolato in sottofondo è cambiato (Impostazioni e benvenuto ridisegnano l'anteprima).
export function createPosterTheme({ store, getData, ensurePoster = () => {}, onChange = () => {} }) {
	const root = document.documentElement;
	let applied = [];
	let working = null;
	// Il tema del film del cuore, anche a colori spenti: serve all'anteprima delle Impostazioni.
	let current = null;
	// Film di cui si aspetta la locandina (non ancora scaricata, per esempio senza rete).
	let waiting = null;

	const mode = () => (root.dataset.theme === 'night' ? 'night' : 'day');
	const isOn = () => getData().settings?.posterTheme === true;
	const savedHue = movieId => {
		const choice = getData().settings?.posterAccent;
		return choice?.movieId === movieId ? Number(choice.hue) : null;
	};

	function clear() {
		applied.forEach(name => root.style.removeProperty(name));
		applied = [];
		delete root.dataset.posterThemeMovie;
	}

	// Le variabili della modalità in uso (giorno o notte) sopra quelle di style.css.
	function apply(theme) {
		clear();
		if (!theme) return;
		const vars = theme[mode()];
		for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
		applied = Object.keys(vars);
		root.dataset.posterThemeMovie = theme.movieId;
	}

	// Colori accesi: si salvano per boot.js e si applicano; spenti: via da localStorage e torna il blu.
	function settle() {
		if (isOn() && current) {
			writeSaved(current);
			apply(current);
		} else {
			writeSaved(null);
			clear();
		}
	}

	// Dopo ogni lettura dei dati e quando arriva una locandina. Se il tema c'è già (o basta cambiare alternativa) si
	// applica subito, senza attese: chi accende l'interruttore vede i colori al ridisegno che segue.
	async function sync() {
		const favorite = getData().favorite;
		if (!favorite) {
			current = null;
			waiting = null;
			settle();
			return;
		}
		const hue = savedHue(favorite.id);
		const known = [current, readSaved()].find(theme => theme?.v === POSTER_THEME_VERSION && theme.movieId === favorite.id);
		if (known?.choices?.length) {
			current = fits(known, favorite.id, hue) ? known : themeForChoices(favorite.id, known.choices, hue);
			settle();
			return;
		}
		// Un altro film: il tema vecchio non vale più, finché il nuovo non è pronto resta il blu.
		if (current && current.movieId !== favorite.id) current = null;
		settle();
		if (working === favorite.id) return;
		working = favorite.id;
		try {
			const blob = await store.getPoster(favorite.id);
			if (!blob) {
				// Locandina non ancora scaricata: si chiede subito e si riprova quando arriva (posters.js → sync).
				waiting = favorite.id;
				ensurePoster(favorite.id);
				onChange();
				return;
			}
			const theme = themeForPixels(favorite.id, await samplePixels(blob), savedHue(favorite.id));
			if (getData().favorite?.id !== favorite.id) return;
			current = theme;
			waiting = null;
			settle();
			onChange();
		} catch (error) {
			console.warn('Colori del film del cuore non disponibili.', error);
			current = null;
			settle();
		} finally {
			working = null;
		}
	}

	// Sceglie un'alternativa della locandina (pastiglia o "Rimescola colori"): la tinta va nelle impostazioni e il
	// tema si rifà subito. Il ridisegno lo fa chi chiama.
	async function choose(index) {
		const choice = current?.choices?.[index];
		if (!choice) return;
		const hue = choice.accent?.H ?? null;
		await store.updateKv('settings', { posterAccent: { movieId: current.movieId, hue } });
		current = themeForChoices(current.movieId, current.choices, hue);
		settle();
	}
	const shuffle = () => (current?.choices?.length > 1 ? choose((current.pick + 1) % current.choices.length) : Promise.resolve());

	// Per le Impostazioni e il benvenuto: { status, pick, count, mono, vars, swatches } con le variabili e le pastiglie della modalità in
	// uso; mono: la locandina è in bianco e nero. status: 'empty' (niente film del cuore), 'ready', 'waiting' (locandina
	// da scaricare) o 'loading'.
	function info() {
		const favorite = getData().favorite;
		if (!favorite) return { status: 'empty' };
		if (current?.movieId !== favorite.id) return { status: waiting === favorite.id ? 'waiting' : 'loading' };
		return {
			status: 'ready',
			pick: current.pick,
			count: current.choices.length,
			mono: current.choices.every(choice => choice.mono),
			vars: current[mode()],
			swatches: current.swatches[mode()]
		};
	}

	// L'anteprima e le pastiglie (Impostazioni, benvenuto) seguono il giorno e la notte senza ridisegnare la pagina.
	function paintPreview() {
		const details = info();
		if (details.status !== 'ready') return;
		document.querySelectorAll('[data-poster-preview]').forEach(preview => {
			for (const [name, value] of Object.entries(details.vars)) preview.style.setProperty(name, value);
		});
		document.querySelectorAll('[data-poster-choice]').forEach(swatch => {
			const value = details.swatches[Number(swatch.dataset.posterChoice)];
			if (value) swatch.style.setProperty('--swatch', value);
		});
	}

	// Cambio giorno/notte (theme.js): stessa palette, l'altra metà.
	document.addEventListener('colormodechange', () => {
		if (isOn() && current?.movieId === getData().favorite?.id) apply(current);
		else clear();
		paintPreview();
	});

	return { sync, choose, shuffle, info };
}
