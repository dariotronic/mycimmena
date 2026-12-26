// Modello dati delle viste: da quello che c'è in store.js all'oggetto `data` che le viste leggono
// (sul sito era la risposta del server). Niente DOM, così si testa da solo.
import { detailModeOf } from './details.js';
import { episodeDays, episodeDetails, episodeTitle, formatEpisodes, nextEpisode, progress, watchedEpisodes } from './series.js';
import { listText } from './watchlist-import.js';
import { t } from './i18n.js';

// Un titolo del catalogo nel formato delle viste: `poster` è l'URL di IMDb, `poster_local` la copia sul telefono.
// I dettagli (regista, trama…) arrivano da OMDb in modalità completa; in light ci sono gli attori principali di IMDb.
// I titoli arrivati da un file di IMDb hanno anche genere, regista, durata e voto IMDb del file (`facts`), che valgono
// finché OMDb non dà i suoi.
export function viewMovie(movie, posterUrlFor = () => '') {
	if (!movie) return null;
	const details = movie.details || {};
	const facts = movie.facts || {};
	return {
		id: movie.id,
		title: movie.title,
		year: movie.year || '',
		type: movie.type || details.type || '',
		poster: movie.posterUrl || '',
		poster_local: posterUrlFor(movie.id) || '',
		stars: movie.stars || '',
		director: details.director || listText(facts.director) || null,
		writer: details.writer || null,
		actors_full: details.actors || null,
		plot: details.plot || null,
		runtime: details.runtime || facts.runtime || null,
		genre: details.genre || listText(facts.genre) || null,
		awards: details.awards || null,
		imdb_rating: details.imdbRating || facts.imdbRating || null,
		original_title: facts.originalTitle && facts.originalTitle !== movie.title ? facts.originalTitle : null,
		// Gli altri nomi del titolo (quello del file di IMDb, quello internazionale, l'originale), per le ricerche nelle liste.
		other_titles: [...new Set([movie.fileTitle, movie.imdbTitle, facts.originalTitle])].filter(name => name && name !== movie.title).join(' · '),
		box_office: details.boxOffice || null,
		has_details: Boolean(movie.details),
		seasons: movie.seasons || null,
		// L'Hypometro che aveva quando lo si è visto (store.js, keepHype), null se non c'era.
		seen_hype: movie.seenHype ?? null
	};
}

// Titoli arrivati dai file di IMDb (store.js, fileTitle), per "Uniforma i titoli" nelle Impostazioni: quanti sono, quanti
// hanno un nome internazionale diverso da quello del file (con il primo per esempio), quanti aspettano ancora locandina,
// attori e nome internazionale (title-lookups.js).
export function importedTitlesOf(catalog) {
	const imported = [...catalog.values()].filter(movie => movie.fileTitle);
	const differ = imported.filter(movie => movie.imdbTitle && movie.imdbTitle !== movie.fileTitle);
	return {
		count: imported.length,
		differ: differ.length,
		pending: imported.filter(movie => movie.lookup).length,
		example: differ[0] ? { file: differ[0].fileTitle, imdb: differ[0].imdbTitle } : null
	};
}

const byDateDesc = (first, second) => (second.date || '').localeCompare(first.date || '') || (second.createdAt || '').localeCompare(first.createdAt || '');

// Avanzamento di una serie: episodi visti, prossimo episodio, quanti ne mancano, voti a stagioni e serie.
export function seriesProgress(state, movieId) {
	const record = state?.series?.get?.(movieId) || null;
	const movie = state?.movies?.get?.(movieId);
	const own = (state?.viewings || []).filter(viewing => viewing.movieId === movieId);
	const watched = watchedEpisodes(own, movieId);
	// Il voto più recente, se per una stagione (o la serie) ce n'è più d'uno (i giri delle versioni fino alla 1.0).
	const latestVotes = scope => [...own.filter(viewing => viewing.scope === scope && viewing.rating !== null && viewing.rating !== undefined)]
		.sort((first, second) => String(first.date || '').localeCompare(String(second.date || '')) || String(first.updatedAt || '').localeCompare(String(second.updatedAt || '')));
	const seasons = movie?.seasons || null;
	const next = seasons ? nextEpisode(seasons, watched) : null;
	return {
		status: record?.status || null,
		// Nota generale sulla serie (HTML filtrato), dalla scheda della serie.
		notes: record?.notes || '',
		// Voti dati alle stagioni: n → voto; e a tutta la serie (null se non c'è).
		seasonVotes: new Map(latestVotes('season').map(viewing => [viewing.season, Number(viewing.rating)])),
		seriesVote: latestVotes('series').map(viewing => Number(viewing.rating)).pop() ?? null,
		startedAt: record?.startedAt || null,
		watched,
		// Data e visione di ogni episodio visto (series.js, episodeDetails).
		episodes: episodeDetails(own, movieId),
		// Giorni con episodi visti, dal più recente: { date, episodes, viewings } (il diario della serie).
		days: episodeDays(own),
		seasons,
		next,
		...(seasons ? progress(seasons, watched) : { seen: watched.size, total: 0, remaining: 0 })
	};
}

// Etichetta di una visione nel diario: per le serie dice cosa si è visto o votato.
export function viewingLabel(viewing, seasons = null) {
	if (viewing.scope === 'episodes') {
		// Un episodio solo (dalla 0.6 è sempre così): anche il titolo, se si conosce.
		const title = viewing.episodes?.length === 1 ? episodeTitle(seasons, viewing.episodes[0]) : '';
		return `${formatEpisodes(viewing.episodes, seasons) || t('Episodi')}${title ? ` «${title}»` : ''}`;
	}
	if (viewing.scope === 'season') return t('Stagione {season}', { season: viewing.season });
	if (viewing.scope === 'series') return t('Voto alla serie');
	return '';
}

export function buildAppData(state, { posterUrlFor = () => '' } = {}) {
	const catalog = state?.movies instanceof Map ? state.movies : new Map();
	const movieFor = id => viewMovie(catalog.get(id), posterUrlFor);
	// Watchlist: l'Hypometro è personale (0–5, null se non votato). `votes` resta nel formato che leggono
	// ordinamento, filtri e randomizer: il totale è il voto stesso.
	const movies = (state?.watchlist || []).map(entry => {
		const movie = movieFor(entry.movieId);
		if (!movie) return null;
		const hype = entry.hype ?? null;
		return { ...movie, added_at: entry.addedAt, hype, votes: { total: hype ?? 0, count: hype === null ? 0 : 1, mine: hype } };
	}).filter(Boolean);
	const planned = state?.planned;
	const upcoming = planned ? {
		date: planned.date || null,
		movies: (planned.movieIds || []).map(id => movies.find(movie => movie.id === id) || movieFor(id)).filter(Boolean)
	} : null;
	const viewings = (state?.viewings || [])
		.map(viewing => {
			const movie = movieFor(viewing.movieId);
			if (!movie) return null;
			// Una serie vista "come un film" (le serate fino alla 1.1): il diario chiede quali episodi erano.
			if (!viewing.scope && movie.type === 'series') return { ...viewing, movie, label: t('Episodi da indicare'), needsEpisodes: true };
			return { ...viewing, movie, label: viewingLabel(viewing, movie.seasons) };
		})
		.filter(Boolean)
		.sort(byDateDesc);
	// "Stai guardando": serie in corso o in pausa, dall'ultima toccata.
	const watching = [...(state?.series?.values?.() || [])]
		.filter(record => ['watching', 'paused'].includes(record.status) && catalog.has(record.movieId))
		.sort((first, second) => (second.updatedAt || '').localeCompare(first.updatedAt || ''))
		.map(record => ({ movie: movieFor(record.movieId), ...seriesProgress(state, record.movieId) }));
	const settings = state?.settings || {};
	return {
		movies,
		upcoming,
		viewings,
		watching,
		profile: state?.profile || {},
		settings,
		mode: detailModeOf(settings),
		onboarding: state?.onboarding || {},
		meta: state?.meta || {},
		// Importazione della watchlist lasciata a metà (watchlist-import.js): solo quanto serve alle Impostazioni.
		importJob: state?.importJob ? { source: state.importJob.source, kind: state.importJob.kind || 'watchlist', total: state.importJob.items?.length || 0 } : null,
		importedTitles: importedTitlesOf(catalog),
		favorite: state?.profile?.favoriteMovieId ? movieFor(state.profile.favoriteMovieId) : null,
		movieById: id => movies.find(movie => movie.id === id) || movieFor(id),
		seriesOf: id => seriesProgress(state, id)
	};
}

// Visioni di un titolo, dalla più recente, con la media dei voti dati (null se nessuno ha un voto).
export function viewingsOf(data, movieId) {
	const list = (data?.viewings || []).filter(viewing => viewing.movieId === movieId);
	const rated = list.filter(viewing => viewing.rating !== null && viewing.rating !== undefined);
	const average = rated.length ? rated.reduce((sum, viewing) => sum + Number(viewing.rating), 0) / rated.length : null;
	return { list, average, ratedCount: rated.length };
}
