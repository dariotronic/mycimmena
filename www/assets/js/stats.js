// Statistiche personali (PIANO.md, §6 e Fase 5): visioni per mese e per anno, voti, ore passate davanti allo
// schermo, generi, registi e decenni, più e meno amati, l'attesa nell'Hypometro e i voti di IMDb. Solo calcoli sui dati
// del diario e della watchlist (app-data.js); la vista è in stats-ui.js.
//
// Cosa conta come "visione": una serata con un film o una sessione di episodi. I voti dati a una stagione o a
// una serie intera (scope 'season' | 'series') sono voti, non visioni: entrano solo nella media dei voti. Una serie
// votata però l'hai vista: conta tra le serie, anche senza episodi (quelle importate dai voti di IMDb, per esempio).
import { getLanguage, locale, t, tn } from './i18n.js';

export const MONTHS = [t('gen'), t('feb'), t('mar'), t('apr'), t('mag'), t('giu'), t('lug'), t('ago'), t('set'), t('ott'), t('nov'), t('dic')];
const TOP = 8;
const BEST = 5;
// Grafici a locandine (Hype e realtà, Io e IMDb): servono almeno tanti titoli.
export const SCATTER_MINIMUM = 3;

const isWatch = viewing => !viewing.scope || viewing.scope === 'episodes';
// "117 min" → 117; per le serie OMDb dà la durata di un episodio.
const minutesOf = runtime => {
	const value = Number.parseInt(String(runtime || ''), 10);
	return Number.isFinite(value) && value > 0 && value < 1000 ? value : null;
};
// "Horror, Sci-Fi" → ['Horror', 'Sci-Fi']; per i registi lo stesso con le virgole.
const splitList = value => String(value || '').split(',').map(item => item.trim()).filter(item => item && item !== 'N/A');

// Generi di OMDb in italiano, con i nomi che usa IMDb in italiano (quelli dei file importati, che arrivano già così):
// le due fonti finiscono nelle stesse barre. Quelli che non sono qui restano come sono.
export const GENRES_IT = {
	Action: 'Azione', Adventure: 'Avventura', Animation: 'Animazione', Biography: 'Biografico', Comedy: 'Commedia', Crime: 'Poliziesco',
	Documentary: 'Documentario', Drama: 'Drammatico', Family: 'Per famiglie', Fantasy: 'Fantastico', 'Film-Noir': 'Noir', History: 'Storico',
	Horror: 'Horror', Music: 'Musica', Musical: 'Musical', Mystery: 'Giallo', Romance: 'Sentimentale', 'Sci-Fi': 'Fantascienza',
	Sport: 'Sportivo', Thriller: 'Thriller', War: 'Guerra', Western: 'Western', Short: 'Cortometraggio', 'Talk-Show': 'Talk show', 'Reality-TV': 'Reality', News: 'Notizie', 'Game-Show': 'Quiz'
};
// In inglese il contrario: i generi dei file importati da un profilo di IMDb in italiano tornano con il nome di OMDb.
const GENRES_EN = Object.fromEntries(Object.entries(GENRES_IT).map(([english, italian]) => [italian, english]));
const genreName = name => (getLanguage() === 'en' ? GENRES_EN[name] || name : GENRES_IT[name] || name);

// Anni che compaiono nel diario, dal più recente: per il filtro.
export function statsYears(viewings) {
	return [...new Set((viewings || []).map(viewing => String(viewing.date || '').slice(0, 4)).filter(year => /^\d{4}$/.test(year)))].sort().reverse();
}

// Voto in parole, come nel diario: 6.5 → "6 spipe e ½", 1 → "1 spipa", 0.5 → "½ spipa".
export const spipeLabel = value => {
	const whole = Math.floor(value);
	if (!whole) return t('½ spipa');
	return value % 1 ? tn(whole, '{count} spipa e ½', '{count} spipe e ½') : tn(whole, '{count} spipa', '{count} spipe');
};

const average = values => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
// Media con un decimale: 6.75 → "6,8" (in inglese "6.8").
export const formatAverage = value => (value === null || value === undefined
	? '—'
	: Number(value).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

const hasRating = viewing => viewing.rating !== null && viewing.rating !== undefined && viewing.rating !== '';
const byDate = (first, second) => String(second.date || '').localeCompare(String(first.date || ''));

// Classifica di nomi (generi o registi) per numero di titoli visti, con la media dei voti dati. Le voci con
// `seen: false` (titoli in watchlist) contano solo in `total`: serve almeno un titolo visto, e `minimum` vale sul totale.
// `seen` e `pending` sono i titoli di ogni voce, per l'elenco che si apre dalla barra.
function ranking(entries, { minimum = 1 } = {}) {
	const map = new Map();
	for (const { name, item, seen } of entries) {
		const entry = map.get(name) || { name, seen: [], pending: [] };
		entry[seen ? 'seen' : 'pending'].push(item);
		map.set(name, entry);
	}
	return [...map.values()]
		.map(entry => ({ name: entry.name, count: entry.seen.length, total: entry.seen.length + entry.pending.length, average: average(entry.seen.filter(item => item.count).map(item => item.average)), seen: entry.seen, pending: entry.pending }))
		.filter(entry => entry.count && entry.total >= minimum)
		.sort((first, second) => second.count - first.count || second.total - first.total || (second.average ?? 0) - (first.average ?? 0) || first.name.localeCompare(second.name, 'it'));
}

// Voto IMDb valido (da 0 a 10, zero escluso).
const imdbScore = movie => {
	const score = Number(String(movie.imdb_rating ?? '').replace(',', '.'));
	return score > 0 && score <= 10 ? score : null;
};
// Il primo e l'ultimo per `key` (dal più alto): il primo solo se è sopra zero, l'ultimo solo se è sotto.
function extremes(list, key) {
	const sorted = [...list].sort((first, second) => second[key] - first[key]);
	return [sorted[0]?.[key] > 0 ? sorted[0] : null, sorted.at(-1)?.[key] < 0 ? sorted.at(-1) : null];
}

// Mesi del grafico: dell'anno scelto, oppure dal primo mese con una visione a oggi (al massimo gli ultimi 12).
function monthKeys(year, today, firstDate) {
	if (year) return Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
	const [y, m] = String(today).split('-').map(Number);
	const keys = [];
	for (let back = 11; back >= 0; back -= 1) {
		const date = new Date(y, m - 1 - back, 1);
		keys.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
	}
	const start = keys.findIndex(key => key >= String(firstDate || '').slice(0, 7));
	return start > 0 ? keys.slice(start) : keys;
}

// Un titolo una volta sola, con tutte le sue visioni del periodo: l'ultima data, quante volte, i voti e la loro media.
// Per una serie conta il voto alla serie; se non c'è, quelli alle stagioni.
function titleItems(viewings) {
	const map = new Map();
	for (const viewing of viewings) {
		const item = map.get(viewing.movieId) || { movie: viewing.movie, date: '', times: 0, viewings: [] };
		item.viewings.push(viewing);
		if (viewing.date > item.date) item.date = viewing.date;
		if (isWatch(viewing)) item.times += 1;
		map.set(viewing.movieId, item);
	}
	return [...map.values()].map(({ viewings: list, ...item }) => {
		const rated = list.filter(hasRating);
		const whole = rated.filter(viewing => viewing.scope === 'series');
		const ratings = (whole.length ? whole : rated).map(viewing => Number(viewing.rating));
		return { ...item, count: ratings.length, average: average(ratings) };
	}).sort(byDate);
}

// Film e serie si contano a parte (l'interruttore in cima alla pagina): 'movies' o 'series'.
export const isSeriesViewing = viewing => viewing.movie?.type === 'series';
export const ofKind = (viewings, kind) => (viewings || []).filter(viewing => (kind === 'series' ? isSeriesViewing(viewing) : !isSeriesViewing(viewing)));

// year: '' per tutto il diario, oppure '2026'. today: 'AAAA-MM-GG' (per gli ultimi 12 mesi). kind: 'movies' | 'series'.
// Per le serie le visioni per mese contano gli episodi (una visione può averne più d'uno, dalle versioni fino alla 0.5).
// I film visti senza data (importati, store.js) contano solo per tutto il diario: non hanno un anno né un mese.
export function computeStats(data, { year = '', today, kind = 'movies' }) {
	const all = ofKind(data?.viewings, kind).filter(viewing => viewing.movie && (!viewing.date || /^\d{4}-\d{2}-\d{2}$/.test(String(viewing.date))));
	const units = viewing => (kind === 'series' ? (viewing.episodes || []).length : 1);
	const sumUnits = list => list.reduce((sum, viewing) => sum + units(viewing), 0);
	const inPeriod = year ? all.filter(viewing => String(viewing.date || '').startsWith(year)) : all;
	const watches = inPeriod.filter(isWatch);
	const films = watches.filter(viewing => viewing.movie.type !== 'series');
	const sessions = watches.filter(viewing => viewing.movie.type === 'series');
	const rated = inPeriod.filter(hasRating);

	// Ore: i film con la durata nota (schede complete), più gli episodi per la durata di un episodio della serie.
	let minutes = 0;
	let timedWatches = 0;
	let timedUnits = 0;
	for (const viewing of watches) {
		const runtime = minutesOf(viewing.movie.runtime);
		if (runtime === null) continue;
		const episodes = viewing.movie.type === 'series' ? (viewing.episodes || []).length : 1;
		minutes += runtime * episodes;
		timedWatches += 1;
		timedUnits += units(viewing);
	}

	const watchedAll = all.filter(viewing => isWatch(viewing) && viewing.date);
	const firstDate = watchedAll.reduce((first, viewing) => (!first || viewing.date < first ? viewing.date : first), '');
	const perMonth = monthKeys(year, today, firstDate).map(key => {
		const inMonth = watchedAll.filter(viewing => viewing.date.startsWith(key));
		return { key, label: MONTHS[Number(key.slice(5)) - 1], year: key.slice(0, 4), count: sumUnits(inMonth), viewings: [...inMonth].sort((first, second) => first.date.localeCompare(second.date)) };
	});
	const perYear = statsYears(all).reverse().map(key => ({ key, label: key, count: sumUnits(watchedAll.filter(viewing => viewing.date.startsWith(key))) }));

	// Voti: una colonna per ogni voto possibile, da ½ a 10 spipe (venti colonne). Le etichette sotto l'asse sono solo
	// sugli interi; le mezze hanno `half` per distinguerle.
	const ratingBuckets = Array.from({ length: 20 }, (_, index) => {
		const value = (index + 1) / 2;
		const half = value % 1 !== 0;
		const viewings = rated.filter(viewing => Math.round(Number(viewing.rating) * 2) - 1 === index).sort(byDate);
		return { key: String(value), value, half, label: half ? '' : String(value), tableLabel: spipeLabel(value), count: viewings.length, viewings };
	});

	// I titoli visti nel periodo, uno per uno, e quelli ancora in watchlist: questi solo per tutto il diario, perché sono
	// quelli di oggi e non hanno un anno. Servono alle barre sbiadite (visti + da vedere).
	const titles = titleItems(inPeriod);
	const seenIds = new Set(all.map(viewing => viewing.movieId));
	const watchlist = year ? [] : (data?.movies || []).filter(movie => (movie.type === 'series') === (kind === 'series') && !seenIds.has(movie.id));
	const pendingItems = watchlist.map(movie => ({ movie }));
	const pendingMinutes = kind === 'series' ? 0 : watchlist.reduce((sum, movie) => sum + (minutesOf(movie.runtime) || 0), 0);
	const named = (field, translate = name => name) => [...titles.map(item => ({ item, seen: true })), ...pendingItems.map(item => ({ item, seen: false }))]
		.flatMap(({ item, seen }) => splitList(item.movie[field]).map(name => ({ name: translate(name), item, seen })));

	const genres = ranking(named('genre', genreName)).slice(0, TOP);
	// Registi: solo chi ha almeno due film, tra visti e watchlist (con uno a testa la classifica non dice niente).
	const allDirectors = kind === 'series' ? [] : ranking(named('director'));
	const directors = allDirectors.filter(item => item.total >= 2).slice(0, TOP);

	// Decenni di uscita, dal più vecchio, compresi quelli vuoti in mezzo.
	const decadeOf = movie => {
		const released = Number.parseInt(movie.year, 10);
		return released >= 1880 ? Math.floor(released / 10) * 10 : null;
	};
	const known = [...titles, ...pendingItems].map(item => decadeOf(item.movie)).filter(decade => decade !== null);
	const decades = known.length
		? Array.from({ length: (Math.max(...known) - Math.min(...known)) / 10 + 1 }, (_, index) => {
			const decade = Math.min(...known) + index * 10;
			const seen = titles.filter(item => decadeOf(item.movie) === decade);
			const pending = pendingItems.filter(item => decadeOf(item.movie) === decade);
			return { key: String(decade), label: `’${String(decade).slice(2)}`, tableLabel: t('Anni {decade}', { decade }), count: seen.length, total: seen.length + pending.length, seen, pending };
		})
		: [];

	// Più e meno amati: per media dei propri voti. I meno amati solo quando ce ne sono abbastanza da non ripetere i primi.
	const byAverage = titles.filter(item => item.count).sort((first, second) => second.average - first.average || byDate(first, second));
	const best = byAverage.slice(0, BEST);
	const worst = byAverage.length > BEST * 2 ? byAverage.slice(-BEST).reverse() : [];

	// Hype e realtà: il voto nell'Hypometro prima di vedere il titolo (0-5, `seen_hype`) contro il voto dopo. L'attesa
	// portata su 10 è il voto "previsto"; `surprise` è quanto il voto la supera (negativo: delusione).
	const hype = titles
		.filter(item => item.count && item.movie.seen_hype !== null && item.movie.seen_hype !== undefined)
		.map(item => ({ ...item, hype: Number(item.movie.seen_hype), surprise: item.average - Number(item.movie.seen_hype) * 2 }));
	const [surprise, letdown] = extremes(hype, 'surprise');
	// Io e IMDb: `gap` è quanto il proprio voto supera quello di IMDb.
	const imdb = titles
		.filter(item => item.count && imdbScore(item.movie) !== null)
		.map(item => ({ ...item, imdb: imdbScore(item.movie), gap: item.average - imdbScore(item.movie) }));
	const [imdbLoved, imdbPanned] = extremes(imdb, 'gap');

	// Serie completate fra quelle viste nel periodo (stato "Completata" nella scheda).
	const seriesIds = [...new Set(sessions.map(viewing => viewing.movieId))];
	// Le serie del periodo: con episodi visti, o solo con un voto (alla serie o a una stagione).
	const allSeries = new Set(inPeriod.filter(viewing => viewing.movie.type === 'series').map(viewing => viewing.movieId));
	const completed = seriesIds.filter(id => data?.seriesOf?.(id)?.status === 'finished').length;
	return {
		year,
		kind,
		completed,
		watches: watches.length,
		films: new Set(films.map(viewing => viewing.movieId)).size,
		filmViewings: films.length,
		rewatches: films.length - new Set(films.map(viewing => viewing.movieId)).size,
		series: allSeries.size,
		votedOnly: allSeries.size - seriesIds.length,
		episodes: sessions.reduce((sum, viewing) => sum + (viewing.episodes || []).length, 0),
		hours: Math.round(minutes / 60),
		timedWatches,
		timedUnits,
		units: sumUnits(watches),
		rated: rated.length,
		average: average(rated.map(viewing => Number(viewing.rating))),
		perMonth,
		perYear,
		ratingBuckets,
		genres,
		directors,
		decades,
		// Quanti titoli hanno genere e regista: dalla scheda completa di OMDb o dal file di IMDb da cui sono arrivati.
		detailsShare: titles.length ? titles.filter(item => item.movie.has_details || item.movie.genre || item.movie.director).length / titles.length : 0,
		pending: watchlist.length,
		pendingHours: Math.round(pendingMinutes / 60),
		best,
		worst,
		hype,
		surprise,
		letdown,
		imdb,
		imdbLoved,
		imdbPanned,
		imdbGap: average(imdb.map(item => item.gap)),
	};
}
