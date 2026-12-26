// Serie TV (PIANO.md, §7): struttura delle stagioni, episodi visti, prossimo episodio e formati come "S2·E4–E6".
// Solo funzioni pure, senza DOM né IndexedDB, così si provano da sole.
//
// Struttura (movie.seasons):
//   { source: 'omdb' | 'custom' | 'mixed', list: [{ n, episodes, titles: string[] | null, source: 'omdb' | 'custom' }],
//     omdbTotal: numero di stagioni secondo OMDb o null, updatedAt, checkedAt }
// Episodi: { s, e } con numeri da 1. Le visioni di una serie hanno `episodes` (gli episodi visti in quella sessione),
// `scope` ('episodes', 'season' o 'series': a cosa si riferisce il voto) e `season` (per scope 'season'). Dalla 1.1
// non ci sono più i giri (`round`, che resta nei dati vecchi): un episodio è visto se ha almeno una visione.

import { t } from './i18n.js';

export const MAX_SEASONS = 60;
export const MAX_EPISODES = 500;
export const SERIES_STATUSES = Object.freeze({
	watching: t('In corso'),
	paused: t('In pausa'),
	finished: t('Completata'),
	dropped: t('Abbandonata')
});

export const episodeKey = ({ s, e }) => `${s}-${e}`;
export const parseEpisodeKey = key => {
	const [s, e] = String(key).split('-').map(Number);
	return { s, e };
};
const compareEpisodes = (first, second) => first.s - second.s || first.e - second.e;

// Episodi validi, senza doppioni e in ordine.
export function normalizeEpisodes(list) {
	const seen = new Map();
	for (const item of Array.isArray(list) ? list : []) {
		const s = Number(item?.s);
		const e = Number(item?.e);
		if (Number.isInteger(s) && Number.isInteger(e) && s >= 1 && e >= 1 && s <= MAX_SEASONS && e <= MAX_EPISODES) seen.set(`${s}-${e}`, { s, e });
	}
	return [...seen.values()].sort(compareEpisodes);
}

export const formatEpisode = ({ s, e }) => `S${s}·E${e}`;

// "S2·E4", "S2·E4–E6", "S1·E9–S2·E2" per una sequenza continua; altrimenti i pezzi separati da virgole.
export function formatEpisodes(list, seasons = null) {
	const episodes = normalizeEpisodes(list);
	if (!episodes.length) return '';
	const order = seasons ? allEpisodes(seasons) : null;
	const position = order ? new Map(order.map((item, index) => [episodeKey(item), index])) : null;
	const consecutive = (first, second) => (position && position.has(episodeKey(first)) && position.has(episodeKey(second))
		? position.get(episodeKey(second)) === position.get(episodeKey(first)) + 1
		: first.s === second.s && second.e === first.e + 1);
	const runs = [];
	for (const episode of episodes) {
		const run = runs[runs.length - 1];
		if (run && consecutive(run.end, episode)) run.end = episode;
		else runs.push({ start: episode, end: episode });
	}
	return runs.map(({ start, end }) => {
		if (start === end) return formatEpisode(start);
		return start.s === end.s ? `${formatEpisode(start)}–E${end.e}` : `${formatEpisode(start)}–${formatEpisode(end)}`;
	}).join(', ');
}

// Tutti gli episodi della struttura, in ordine.
export function allEpisodes(seasons) {
	return (seasons?.list || []).flatMap(season => Array.from({ length: season.episodes }, (_, index) => ({ s: season.n, e: index + 1 })));
}
export const totalEpisodes = seasons => (seasons?.list || []).reduce((sum, season) => sum + season.episodes, 0);
export const seasonOf = (seasons, n) => (seasons?.list || []).find(season => season.n === n) || null;
export const episodeTitle = (seasons, { s, e }) => seasonOf(seasons, s)?.titles?.[e - 1] || '';

// Episodi visti: l'unione degli episodi delle visioni della serie.
export function watchedEpisodes(viewings, movieId) {
	const watched = new Set();
	for (const viewing of viewings || []) {
		if (viewing.movieId !== movieId || viewing.scope !== 'episodes') continue;
		for (const episode of viewing.episodes || []) watched.add(episodeKey(episode));
	}
	return watched;
}

// Per ogni episodio visto: l'ultima volta (data) e la sua visione nel diario.
export function episodeDetails(viewings, movieId) {
	const details = new Map();
	const sessions = (viewings || [])
		.filter(viewing => viewing.movieId === movieId && viewing.scope === 'episodes')
		.sort((first, second) => String(first.date).localeCompare(String(second.date)));
	for (const viewing of sessions) {
		for (const episode of viewing.episodes || []) {
			const key = episodeKey(episode);
			details.set(key, { date: viewing.date, viewingId: viewing.id });
		}
	}
	return details;
}

// Giorni con episodi visti, dal più recente: { date, episodes (in ordine), viewings }.
export function episodeDays(viewings) {
	const days = new Map();
	for (const viewing of viewings || []) {
		if (viewing.scope !== 'episodes' || !(viewing.episodes || []).length) continue;
		if (!days.has(viewing.date)) days.set(viewing.date, { date: viewing.date, episodes: [], viewings: [] });
		const day = days.get(viewing.date);
		day.viewings.push(viewing);
		day.episodes.push(...viewing.episodes);
	}
	return [...days.values()]
		.map(day => ({ ...day, episodes: normalizeEpisodes(day.episodes) }))
		.sort((first, second) => String(second.date).localeCompare(String(first.date)));
}

// Etichetta corta degli episodi di un giorno, stagione per stagione: "S2 · E1–E3" se sono di fila, altrimenti
// "Stagione 1 · 11 episodi".
export function episodesSummary(list) {
	const bySeason = new Map();
	for (const episode of normalizeEpisodes(list)) bySeason.set(episode.s, [...(bySeason.get(episode.s) || []), episode.e]);
	return [...bySeason].map(([s, numbers]) => {
		if (numbers.length === 1) return `S${s} · E${numbers[0]}`;
		const contiguous = numbers.every((e, index) => !index || e === numbers[index - 1] + 1);
		return contiguous ? `S${s} · E${numbers[0]}–E${numbers[numbers.length - 1]}` : t('Stagione {season} · {count} episodi', { season: s, count: numbers.length });
	}).join(', ');
}

export function nextEpisode(seasons, watched) {
	return allEpisodes(seasons).find(episode => !watched.has(episodeKey(episode))) || null;
}

export function seasonProgress(seasons, watched, n) {
	const season = seasonOf(seasons, n);
	if (!season) return { seen: 0, total: 0 };
	let seen = 0;
	for (let e = 1; e <= season.episodes; e += 1) if (watched.has(`${n}-${e}`)) seen += 1;
	return { seen, total: season.episodes };
}

export function progress(seasons, watched) {
	const list = allEpisodes(seasons);
	const seen = list.filter(episode => watched.has(episodeKey(episode))).length;
	return { seen, total: list.length, remaining: list.length - seen };
}

// I prossimi `count` episodi non ancora visti, in ordine (la fine di una serata: "quanti episodi avete visto?").
export function nextEpisodes(seasons, watched, count) {
	if (!(count > 0)) return [];
	return allEpisodes(seasons).filter(episode => !watched.has(episodeKey(episode))).slice(0, count);
}

// Episodi da segnare con "Segna fino a qui": quelli prima di `target` (compreso) non ancora visti.
export function episodesUpTo(seasons, watched, target) {
	return allEpisodes(seasons).filter(episode => compareEpisodes(episode, target) <= 0 && !watched.has(episodeKey(episode)));
}

// Stagioni e serie appena completate dagli episodi aggiunti (per proporre il voto). Con stagioni ancora da scaricare la
// serie non è completa: ne mancano, solo che non si sa ancora quanti episodi hanno.
export function completedBy(seasons, watchedBefore, added) {
	const after = new Set([...watchedBefore, ...added.map(episodeKey)]);
	const touched = [...new Set(added.map(episode => episode.s))];
	const seasonsDone = touched.filter(n => {
		const { seen, total } = seasonProgress(seasons, after, n);
		return total > 0 && seen === total && seasonProgress(seasons, watchedBefore, n).seen < total;
	});
	const { total, remaining } = progress(seasons, after);
	const seriesDone = total > 0 && remaining === 0 && progress(seasons, watchedBefore).remaining > 0 && !missingOmdbSeasons(seasons).length;
	return { seasons: seasonsDone, series: seriesDone };
}

// Struttura da OMDb: `omdbTotal` stagioni, di cui alcune già scaricate (n → titoli degli episodi). Le stagioni non
// ancora scaricate hanno 0 episodi finché non si aprono.
export function structureFromOmdb(omdbTotal, fetchedSeasons = {}, now = new Date().toISOString()) {
	const count = Math.min(MAX_SEASONS, Math.max(0, Number(omdbTotal) || 0));
	return {
		source: 'omdb',
		list: Array.from({ length: count }, (_, index) => {
			const titles = fetchedSeasons[index + 1] || null;
			return { n: index + 1, episodes: titles ? Math.min(MAX_EPISODES, titles.length) : 0, titles, source: 'omdb' };
		}),
		omdbTotal: count || null,
		updatedAt: now,
		checkedAt: now
	};
}

// Titolo che IMDb mette agli episodi di cui sa solo il numero.
export const isPlaceholderTitle = title => /^Episode #\d+\.\d+$/.test(title || '');

const onlyPlaceholders = season => Boolean(season?.titles?.length) && season.titles.every(isPlaceholderTitle);

// Stagioni già scaricate da ricontrollare ogni tanto: l'ultima con episodi veri (può essere ancora in onda) e quelle
// salvate con un episodio segnaposto in fondo.
export function seasonsToRefresh(seasons) {
	const known = (seasons?.list || []).filter(season => season.source === 'omdb' && season.titles?.length);
	const last = known.filter(season => !onlyPlaceholders(season)).at(-1);
	return known.filter(season => season === last || isPlaceholderTitle(season.titles.at(-1))).map(season => season.n);
}

// Le stagioni appena scaricate (n → titoli) dentro la struttura com'è adesso: nel frattempo può essere stata cambiata a
// mano, quindi si riempiono solo quelle di OMDb che ci sono ancora e che aspettavano gli episodi, più quelle ricontrollate
// (`refresh`), che però non perdono mai episodi già visti e si svuotano solo se avevano solo segnaposto.
export function fillOmdbSeasons(seasons, fetched, { refresh = [], watched = new Set() } = {}) {
	const waiting = new Set(missingOmdbSeasons(seasons));
	for (const n of refresh) {
		const seen = [...watched].map(parseEpisodeKey).filter(episode => episode.s === n).map(episode => episode.e);
		if (!fetched[n] || fetched[n].length < Math.max(0, ...seen)) continue;
		if (fetched[n].length || onlyPlaceholders(seasonOf(seasons, n))) waiting.add(n);
	}
	return Object.entries(fetched).reduce((result, [n, titles]) => (waiting.has(Number(n)) ? withOmdbSeason(result, Number(n), titles) : result), seasons);
}

// Una stagione scaricata da OMDb entra nella struttura, se quella stagione non è stata scritta a mano.
export function withOmdbSeason(seasons, n, titles, now = new Date().toISOString()) {
	const list = [...(seasons?.list || [])];
	const index = list.findIndex(season => season.n === n);
	if (index >= 0 && list[index].source === 'custom') return seasons;
	const season = { n, episodes: Math.min(MAX_EPISODES, titles.length), titles: titles.slice(0, MAX_EPISODES), source: 'omdb' };
	if (index >= 0) list[index] = season;
	else list.push(season);
	list.sort((first, second) => first.n - second.n);
	return { ...seasons, source: seasons?.source || 'omdb', list, updatedAt: now };
}

// Stagioni di OMDb non ancora scaricate (0 episodi): da chiedere quando servono.
export const missingOmdbSeasons = seasons => (seasons?.list || []).filter(season => season.source === 'omdb' && !season.titles).map(season => season.n);

// Struttura scritta a mano (editor "La struttura non è giusta?"): `counts` è il numero di episodi di ogni stagione,
// in ordine. Le stagioni di OMDb con lo stesso numero di episodi tengono i titoli, e quelle non ancora scaricate (0)
// restano di OMDb, da scaricare quando si aprono; le altre diventano "inserite da te".
export function customStructure(seasons, counts, now = new Date().toISOString()) {
	const clean = counts.slice(0, MAX_SEASONS).map(value => Math.min(MAX_EPISODES, Math.max(0, Math.floor(Number(value) || 0))));
	const list = clean.map((episodes, index) => {
		const previous = seasonOf(seasons, index + 1);
		if (previous?.source === 'omdb' && (previous.titles ? previous.episodes === episodes : episodes === 0)) return previous;
		return { n: index + 1, episodes, titles: null, source: 'custom' };
	});
	const sources = new Set(list.map(season => season.source));
	return {
		source: sources.size > 1 ? 'mixed' : (sources.has('omdb') ? 'omdb' : 'custom'),
		list,
		omdbTotal: seasons?.omdbTotal ?? null,
		updatedAt: now,
		checkedAt: seasons?.checkedAt || null
	};
}

// Episodi visti che non esisterebbero più con la nuova struttura (l'editor avvisa prima di salvare).
export function lostEpisodes(watched, seasons) {
	const valid = new Set(allEpisodes(seasons).map(episodeKey));
	return [...watched].filter(key => !valid.has(key)).map(parseEpisodeKey).sort(compareEpisodes);
}
