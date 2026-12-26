// Estrazione del Randomizer: filtri, pesi, probabilità e scelta del film. Niente DOM, così si può testare da solo.
import { contentType } from './domain.js';
import { watchlistVotes } from './hype.js';
import { locale } from './i18n.js';

// Hypometro: votesMode 'min' usa minVotes (almeno quel livello), 'max' usa maxVotes (al massimo quel livello, per pescare
// i titoli meno attesi; null = nessun tetto). Si usa uno dei due alla volta, l'altro resta neutro.
export const DEFAULT_DRAW_FILTERS = Object.freeze({ type: '', minVotes: 0, maxVotes: null, votesMode: 'min' });

// Estrazione pesata con l'Hypometro: a ogni livello in più la probabilità di un titolo raddoppia (un 🔥 esce il doppio di
// un 🤩 e otto volte un 🙂). Anche un titolo senza voto (o votato 0) può uscire, solo molto meno spesso. Senza peso
// valgono tutti uguale.
export const drawWeight = (movie, weighted) => (weighted ? 2 ** Math.max(0, watchlistVotes(movie).total) : 1);

// Il filtro dell'Hypometro, lo stesso per la watchlist: con un minimo o un massimo restano solo i titoli votati (quelli
// senza voto si trovano con "Da votare").
export function matchesVotes(movie, { minVotes = 0, maxVotes = null } = {}) {
	const min = Number(minVotes) || 0;
	const max = maxVotes === null || maxVotes === undefined ? null : Number(maxVotes);
	if (!min && max === null) return true;
	const { mine } = watchlistVotes(movie);
	return mine !== null && mine >= min && (max === null || mine <= max);
}

// Film in gioco: quelli selezionabili che passano i filtri e non sono stati esclusi.
export function drawPool(movies, { filters = DEFAULT_DRAW_FILTERS, excluded = new Set() } = {}) {
	return movies.filter(movie => !excluded.has(movie.id)
		&& (!filters.type || contentType(movie) === filters.type)
		&& matchesVotes(movie, filters));
}

// Probabilità di ogni film, dalla più alta (a parità, per titolo).
export function drawChances(pool, weighted) {
	const weights = pool.map(movie => drawWeight(movie, weighted));
	const sum = weights.reduce((total, weight) => total + weight, 0);
	return pool
		.map((movie, index) => ({ movie, weight: weights[index], chance: sum ? weights[index] / sum : 0 }))
		.sort((first, second) => second.chance - first.chance
			|| String(first.movie.title).localeCompare(String(second.movie.title), 'it', { sensitivity: 'base' }));
}

// Sceglie un film del gruppo in proporzione al suo peso. `random` è sostituibile nei test.
export function drawMovie(pool, weighted, random = Math.random) {
	if (!pool.length) return null;
	const weights = pool.map(movie => drawWeight(movie, weighted));
	let ticket = random() * weights.reduce((total, weight) => total + weight, 0);
	for (let index = 0; index < pool.length; index += 1) {
		ticket -= weights[index];
		if (ticket < 0) return pool[index];
	}
	return pool[pool.length - 1];
}

// "12%", "0,8%": un decimale solo sotto l'1%.
export const formatChance = chance => `${new Intl.NumberFormat(locale(), { maximumFractionDigits: chance > 0 && chance < 0.01 ? 1 : 0 }).format(chance * 100)}%`;
