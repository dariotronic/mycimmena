// Ricerca su IMDb (imdb.js) e coda delle aggiunte alla watchlist. La stessa casella, nell'altra modalità, filtra la watchlist.
// La modalità di ricerca si chiama ancora 'omdb' come sul sito: è solo un nome interno.
import { escapeHtml, meetingMovies, today } from './domain.js';
import { searchImdb } from './imdb.js';
import { hydrateIcons, icon, setIcon } from './icons.js';
import { showErrorToast, showToast } from './toasts.js';
import { posterButton } from './movie-info.js';
import { t, tn } from './i18n.js';

export function createSearch({ getData, render, addMovies, getWatchlistType, matchesContentType, updateWatchlistRows, revealMovie, infoButton, titleWithInfo }) {
	let imdbResults = [];
	const pendingMovies = new Map();
	let pendingMovieConflicts = new Set();
	let movieSearchTimer = null;
	let movieSearchSequence = 0;
	let movieSearchMode = 'watchlist';
	let watchlistQuery = '';
	let omdbQuery = '';

	function toggleMovieSearchMode() {
		window.clearTimeout(movieSearchTimer);
		movieSearchSequence += 1;
		imdbResults = [];
		watchlistQuery = '';
		omdbQuery = '';
		movieSearchMode = movieSearchMode === 'watchlist' ? 'omdb' : 'watchlist';
		render();
		document.getElementById(movieSearchMode === 'omdb' ? 'movie-query' : 'watchlist-query')?.focus();
	}

	function scheduleMovieSearch(immediate = false) {
		const input = document.getElementById('movie-query');
		if (!input || movieSearchMode !== 'omdb') return;
		omdbQuery = input.value;
		const query = input.value.trim();
		const watchlist = document.getElementById('watchlist-section');
		const results = document.getElementById('search-results');
		const status = document.getElementById('search-status');
		const loader = document.getElementById('search-loader');
		const form = document.getElementById('movie-search-form');
		window.clearTimeout(movieSearchTimer);
		const sequence = ++movieSearchSequence;
		if (!query) {
			watchlist.hidden = true;
			results.hidden = true;
			results.innerHTML = '';
			status.textContent = '';
			loader.hidden = true;
			form.removeAttribute('aria-busy');
			imdbResults = [];
			return;
		}

		watchlist.hidden = true;
		results.hidden = false;
		results.innerHTML = '';
		status.textContent = t('Ricerca in corso.');
		loader.hidden = false;
		form.setAttribute('aria-busy', 'true');
		movieSearchTimer = window.setTimeout(() => searchMovies(query, sequence), immediate ? 0 : 1000);
	}

	async function searchMovies(query, sequence) {
		const status = document.getElementById('search-status');
		const results = document.getElementById('search-results');
		const loader = document.getElementById('search-loader');
		const form = document.getElementById('movie-search-form');
		try {
			const found = await searchImdb(query);
			if (sequence !== movieSearchSequence) return;
			imdbResults = found;
			renderSearchResults();
		} catch (error) {
			if (sequence !== movieSearchSequence) return;
			status.textContent = error.message;
			results.innerHTML = `
				<p class="search-empty error">${escapeHtml(status.textContent)}</p>
			`;
		} finally {
			if (sequence === movieSearchSequence) {
				loader.hidden = true;
				form.removeAttribute('aria-busy');
			}
		}
	}

	// Risultati del tipo scelto nei filtri, compresi i titoli già in watchlist: restano al loro posto, attenuati e senza
	// pulsante per la coda, con "In watchlist" che porta al titolo nella lista. "In programma" e "Già visto" (nel
	// diario) sono solo avvisi: un titolo già visto si può rimettere in watchlist.
	function renderSearchResults() {
		const status = document.getElementById('search-status');
		const results = document.getElementById('search-results');
		if (!status || !results) return;
		const data = getData();
		const inWatchlist = new Set(data.movies.map(movie => movie.id));
		// Come in Home: una serata con la data già passata non è più "in programma".
		const upcoming = data.upcoming && (!data.upcoming.date || data.upcoming.date >= today()) ? data.upcoming : null;
		const scheduled = new Set(meetingMovies(upcoming).map(movie => movie.id));
		const seen = new Set((data.viewings || []).map(viewing => viewing.movieId));
		const shown = imdbResults.filter(movie => matchesContentType(movie));
		if (!shown.length) {
			status.textContent = getWatchlistType() && imdbResults.length ? t('Nessun risultato corrisponde ai filtri selezionati.') : t('Nessun risultato. Prova con un altro titolo.');
			results.innerHTML = `
				<p class="search-empty">${escapeHtml(status.textContent)}</p>
			`;
			return;
		}
		const alreadyAdded = shown.filter(movie => inWatchlist.has(movie.id)).length;
		status.textContent = alreadyAdded ? t('{count} risultati trovati, {added} già in watchlist.', { count: shown.length, added: alreadyAdded }) : tn(shown.length, '{count} risultato trovato.', '{count} risultati trovati.');
		results.innerHTML = shown.map(movie => {
			const originalIndex = imdbResults.indexOf(movie);
			const added = inWatchlist.has(movie.id);
			const queued = pendingMovies.has(movie.id);
			const directorLine = movie.stars
				? `<p class="movie-director">${escapeHtml(movie.stars)}</p>`
				: '';
			const tags = [
				added ? `<button class="search-result-tag in-watchlist-tag" data-movie-id="${escapeHtml(movie.id)}" type="button" aria-label="${t('In watchlist: mostra {title} nella watchlist', { title: escapeHtml(movie.title) })}" title="${t('Mostra nella watchlist')}">${t('In watchlist')}</button>` : '',
				scheduled.has(movie.id) ? `<span class="search-result-tag scheduled-tag">${t('In programma')}</span>` : '',
				seen.has(movie.id) ? `<span class="search-result-tag seen-tag">${t('Già visto')}</span>` : ''
			].filter(Boolean).join('');
			const queueLabel = added ? t('Già in watchlist') : queued ? t('Già in coda') : t('Metti in coda');
			return `
				<article class="search-result${added ? ' in-watchlist' : ''}">
					${posterButton(movie, 'movie-poster', 'search-result-poster')}
					<div>
						<div class="search-result-copy">
							<h2 class="movie-title">${escapeHtml(movie.title)}</h2>
							${directorLine}
							<p class="movie-year">${escapeHtml(movie.year || t('Anno non indicato'))}</p>
						</div>
						${tags ? `<p class="search-result-tags">${tags}</p>` : ''}
					</div>
					<div class="movie-actions">
						${infoButton(movie)}
						${added
							? `<button class="button secondary icon-only already-in-watchlist" type="button" aria-label="${queueLabel}" title="${queueLabel}" disabled>${icon('check')}</button>`
							: `<button class="button secondary icon-only queue-search-result" data-index="${originalIndex}" type="button" aria-label="${queueLabel}" title="${queueLabel}" ${queued ? 'disabled' : ''}>
								${icon(queued ? 'playlist_add_check' : 'playlist_add')}
							</button>`}
					</div>
				</article>
			`;
		}).join('');
		hydrateIcons(results);
		results.querySelectorAll('.queue-search-result').forEach(button => {
			button.addEventListener('click', () => queueMovie(button.dataset.index));
		});
		results.querySelectorAll('.in-watchlist-tag').forEach(button => {
			button.addEventListener('click', () => showInWatchlist(button.dataset.movieId));
		});
	}

	// Da "In watchlist": si chiude la ricerca (la coda resta) e si va al titolo nella lista.
	function showInWatchlist(movieId) {
		window.clearTimeout(movieSearchTimer);
		movieSearchSequence += 1;
		imdbResults = [];
		watchlistQuery = '';
		omdbQuery = '';
		movieSearchMode = 'watchlist';
		render();
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		revealMovie(movieId);
	}

	function queueMovie(index) {
		const movie = imdbResults[Number(index)];
		if (!movie || getData().movies.some(existing => existing.id === movie.id) || pendingMovies.has(movie.id)) return;
		pendingMovies.set(movie.id, movie);
		pendingMovieConflicts.delete(movie.id);
		const resultButton = [...document.querySelectorAll('.queue-search-result')].find(button => Number(button.dataset.index) === Number(index));
		if (resultButton) {
			resultButton.disabled = true;
			resultButton.setAttribute('aria-label', t('Già in coda'));
			resultButton.setAttribute('title', t('Già in coda'));
			setIcon(resultButton.querySelector('.material-icons-outlined'), 'playlist_add_check');
		}
		renderPendingAdditions();
		showToast('movieQueued');
	}

	function renderPendingAdditions() {
		// Barra fissata in fondo mentre si scorrono i risultati: quanti sono, i titoli in fila, Svuota e Aggiungi.
		const container = document.getElementById('pending-additions');
		if (!container) return;
		if (!pendingMovies.size) {
			container.hidden = true;
			container.innerHTML = '';
			return;
		}
		container.hidden = false;
		const rows = [...pendingMovies.values()].map(movie => `
			<article class="pending-movie-row">
				${posterButton(movie, 'pending-movie-poster', 'pending-movie-poster-trigger')}
				<div class="pending-movie-copy">
					${titleWithInfo(movie, `<h3>${escapeHtml(movie.title)}</h3>`)}
					<p>${escapeHtml(movie.year || t('Anno non indicato'))}</p>
					${pendingMovieConflicts.has(movie.id) ? `<span class="pending-conflict">${t('Già presente nella watchlist')}</span>` : ''}
				</div>
				<button class="button secondary icon-only remove-pending-movie" data-movie-id="${escapeHtml(movie.id)}" type="button" aria-label="${t('Rimuovi {title} dalla coda', { title: escapeHtml(movie.title) })}" title="${t('Rimuovi dalla coda')}">
					${icon('close')}
				</button>
			</article>
		`).join('');
		container.innerHTML = `
			<section class="pending-additions-panel" aria-label="${t('Titoli da aggiungere alla watchlist')}">
				<div class="pending-additions-header">
					<div>
						<p class="eyebrow">${t('Da aggiungere')}</p>
						<p class="pending-additions-count">${tn(pendingMovies.size, '{count} titolo in coda', '{count} titoli in coda')}</p>
					</div>
				</div>
				<div class="pending-movie-list">${rows}</div>
				<div class="pending-additions-actions">
					<button id="clear-pending-movies" class="button secondary icon-only" type="button" aria-label="${t('Annulla tutte le aggiunte in coda')}" title="${t('Svuota la coda')}">
						${icon('delete')}
					</button>
					<button id="commit-pending-movies" class="button pending-commit" type="button" aria-label="${t('Aggiungi i titoli in coda alla watchlist')}" title="${t('Aggiungi alla watchlist')}">
						${icon('done_all')}<span>${t('Aggiungi')}</span>
					</button>
				</div>
			</section>
		`;
		hydrateIcons(container);
		container.querySelectorAll('.remove-pending-movie').forEach(button => button.addEventListener('click', () => removePendingMovie(button.dataset.movieId)));
		container.querySelector('#clear-pending-movies').addEventListener('click', clearPendingMovies);
		container.querySelector('#commit-pending-movies').addEventListener('click', addQueuedMovies);
	}

	function removePendingMovie(movieId) {
		pendingMovies.delete(movieId);
		pendingMovieConflicts.delete(movieId);
		const resultButton = [...document.querySelectorAll('.queue-search-result')].find(button => imdbResults[Number(button.dataset.index)]?.id === movieId);
		if (resultButton) {
			resultButton.disabled = false;
			resultButton.setAttribute('aria-label', t('Metti in coda'));
			resultButton.setAttribute('title', t('Metti in coda'));
			setIcon(resultButton.querySelector('.material-icons-outlined'), 'playlist_add');
		}
		renderPendingAdditions();
		showToast('movieUnqueued');
	}

	function clearPendingMovies() {
		document.querySelectorAll('.queue-search-result').forEach(button => {
			const movie = imdbResults[Number(button.dataset.index)];
			if (!movie || !pendingMovies.has(movie.id)) return;
			button.disabled = false;
			button.setAttribute('aria-label', t('Metti in coda'));
			button.setAttribute('title', t('Metti in coda'));
			setIcon(button.querySelector('.material-icons-outlined'), 'playlist_add');
		});
		pendingMovies.clear();
		pendingMovieConflicts.clear();
		renderPendingAdditions();
		showToast('queueCleared');
	}

	async function addQueuedMovies() {
		if (!pendingMovies.size) return;
		const button = document.getElementById('commit-pending-movies');
		button.disabled = true;
		try {
			const addedCount = await addMovies([...pendingMovies.values()]);
			showToast('moviesAdded', { count: addedCount });
			pendingMovies.clear();
			pendingMovieConflicts.clear();
			// Finite le aggiunte si torna alla watchlist, in cima alla pagina e senza lasciare il focus sulla ricerca.
			window.clearTimeout(movieSearchTimer);
			movieSearchSequence += 1;
			movieSearchMode = 'watchlist';
			omdbQuery = '';
			imdbResults = [];
			render();
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
			window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
		} catch (error) {
			button.disabled = false;
			showErrorToast(error);
		}
	}

	// Svuota ricerca e coda.
	function resetSearch() {
		pendingMovies.clear();
		pendingMovieConflicts.clear();
		movieSearchMode = 'watchlist';
		omdbQuery = '';
		imdbResults = [];
	}

	// Dopo un cambio di filtro i risultati già trovati si ridisegnano con il nuovo tipo.
	function refreshResults() {
		if (movieSearchMode === 'omdb' && imdbResults.length) renderSearchResults();
	}

	function bind(currentRoute) {
		const searchForm = document.getElementById('movie-search-form');
		searchForm?.addEventListener('submit', event => {
			event.preventDefault();
			if (movieSearchMode === 'omdb') scheduleMovieSearch(true);
			else updateWatchlistRows();
		});
		document.getElementById('watchlist-query')?.addEventListener('input', event => {
			watchlistQuery = event.target.value;
			updateWatchlistRows();
		});
		document.getElementById('search-mode-toggle')?.addEventListener('click', toggleMovieSearchMode);
		document.getElementById('movie-query')?.addEventListener('input', () => scheduleMovieSearch());
		if (currentRoute === 'lista' && movieSearchMode === 'omdb' && omdbQuery.trim()) scheduleMovieSearch();
	}

	return {
		getMovieSearchMode: () => movieSearchMode,
		getOmdbQuery: () => omdbQuery,
		getWatchlistQuery: () => watchlistQuery,
		refreshResults,
		renderPendingAdditions,
		resetSearch,
		bind
	};
}
