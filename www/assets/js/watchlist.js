// Watchlist: filtri (tipo, Hypometro minimo o massimo, da votare o votati), vista a righe o a schede, ordinamento, menu ⋮
// delle righe e rimozione annullabile.
import { contentType } from './domain.js';
import { HYPE_TITLE, watchlistVotes } from './hype.js';
import { hydrateIcons, icon, setIcon } from './icons.js';
import { redrawKeepingHeights } from './kept-heights.js';
import { attachList, showItem } from './progressive.js';
import { t } from './i18n.js';

const WATCHLIST_VIEW_KEY = 'mycimmena-watchlist-view';
const WATCHLIST_MOBILE_CARDS_PER_ROW_KEY = 'mycimmena-watchlist-mobile-cards-per-row';

// Dove aprire il menu ⋮ (position: fixed). Sotto i tre puntini, o sopra se sotto non c'è posto (gli 80 px lasciano
// libera la barra in basso). In orizzontale finisce al bordo destro dei puntini, ma resta nello schermo con 8 px di
// margine: nella card più a sinistra della vista a tre colonne il menu, più largo della card, usciva a sinistra.
export function rowMenuPosition(box, menu, viewport) {
	const below = box.bottom + 6 + menu.height < viewport.height - 80;
	return {
		top: below ? box.bottom + 6 : Math.max(8, box.top - 6 - menu.height),
		left: Math.max(8, Math.min(box.right - menu.width, viewport.width - 8 - menu.width))
	};
}

// `commitRemoval` salva la rimozione di un titolo (store.js), quando non è più annullabile. `openViewing` apre il diario
// per segnare un titolo come visto; `openInfo` la sua scheda.
export function createWatchlist({ getData, viewRenderer, scheduleMovie, clearSelectedMovie, runUndoable, refreshSearchResults, commitRemoval, openViewing = () => {}, openInfo = () => {} }) {
	const watchlistFilterDialog = document.getElementById('watchlist-filter-dialog');
	let watchlistType = '';
	// Hypometro: un solo cursore, come minimo ("almeno quel livello") o come massimo ("fino a", null = tutti), come
	// nel randomizer (stessa forma dei suoi filtri: votesMode, minVotes, maxVotes).
	let votesFilter = { votesMode: 'min', minVotes: 0, maxVotes: null };
	const votesFiltered = () => votesFilter.minVotes > 0 || (votesFilter.maxVotes !== null && votesFilter.maxVotes !== undefined);
	// "Il mio voto": '' tutti, 'todo' da votare, 'done' già votati.
	let watchlistMyVote = '';
	let watchlistView = localStorage.getItem(WATCHLIST_VIEW_KEY) === 'cards' ? 'cards' : 'list';
	const savedMobileCardsPerRow = Number(localStorage.getItem(WATCHLIST_MOBILE_CARDS_PER_ROW_KEY));
	let watchlistMobileCardsPerRow = savedMobileCardsPerRow === 2 ? 2 : 3;
	let filterScrollPosition = null;
	let movieSort = 'added-desc';

	const matchesContentType = movie => !watchlistType || contentType(movie) === watchlistType;

	function updateFilterIndicator() {
		// La pillola dello switch del tipo, non la prima del modale: sopra c'è quella dell'ordinamento.
		const active = watchlistFilterDialog.querySelector('.filter-tab.active');
		const indicator = active?.closest('.sort-switch')?.querySelector('.sort-switch-indicator');
		if (!indicator) return;
		indicator.style.width = `${active.offsetWidth}px`;
		indicator.style.transform = `translateX(${active.offsetLeft}px)`;
	}
	function updateViewIndicator() {
		const active = watchlistFilterDialog.querySelector('.view-tab.active');
		const indicator = watchlistFilterDialog.querySelector('.view-option-switch .sort-switch-indicator');
		if (!active || !indicator) return;
		indicator.style.width = `${active.offsetWidth}px`;
		indicator.style.transform = `translateX(${active.offsetLeft}px)`;
	}
	function updateMyVoteIndicator() {
		const active = watchlistFilterDialog.querySelector('.my-vote-tab.active');
		const indicator = watchlistFilterDialog.querySelector('.my-vote-switch .sort-switch-indicator');
		if (!active || !indicator || !active.offsetWidth) return;
		indicator.style.width = `${active.offsetWidth}px`;
		indicator.style.transform = `translateX(${active.offsetLeft}px)`;
	}
	function renderMyVoteFilter() {
		const section = document.getElementById('watchlist-my-vote-filter-section');
		if (!section) return;
		section.querySelectorAll('.my-vote-tab').forEach(tab => {
			const active = tab.dataset.myVote === watchlistMyVote;
			tab.classList.toggle('active', active);
			tab.setAttribute('aria-pressed', String(active));
		});
		updateMyVoteIndicator();
	}
	watchlistFilterDialog.querySelectorAll('.my-vote-tab').forEach(button => button.addEventListener('click', () => {
		watchlistMyVote = button.dataset.myVote;
		renderMyVoteFilter();
		updateWatchlistFilterButton();
		updateWatchlistRows();
	}));
	function updateMobileCardsIndicator() {
		const active = watchlistFilterDialog.querySelector('.mobile-card-count-tab.active');
		const indicator = watchlistFilterDialog.querySelector('.mobile-card-count-switch .sort-switch-indicator');
		if (!active || !indicator) return;
		indicator.style.width = `${active.offsetWidth}px`;
		indicator.style.transform = `translateX(${active.offsetLeft}px)`;
	}
	function updateWatchlistFilterButton() {
		// Acceso solo con un filtro attivo: la vista a card e l'ordine non restringono l'elenco.
		document.getElementById('watchlist-filter-open')?.setAttribute('aria-pressed', String(Boolean(watchlistType) || votesFiltered() || Boolean(watchlistMyVote)));
	}
	// Filtro "Hypometro": slider da 0 al livello più alto in watchlist (nascosto se nessun titolo è votato).
	function renderVoteFilter() {
		const section = document.getElementById('watchlist-vote-filter-section');
		const slider = document.getElementById('watchlist-min-votes');
		if (!section || !slider) return;
		section.querySelector('.filter-label').textContent = HYPE_TITLE;
		const max = Math.max(0, ...getData().movies.map(movie => watchlistVotes(movie).total));
		// Se il livello più alto scende sotto il filtro, il filtro scende con lui (un massimo oltre il livello
		// più alto vuol dire "tutti").
		votesFilter.minVotes = Math.min(votesFilter.minVotes, max);
		if (votesFilter.maxVotes !== null && votesFilter.maxVotes >= max) votesFilter.maxVotes = null;
		section.hidden = !max;
		slider.max = String(Math.max(max, 1));
		showVotesFilter();
	}
	function showVotesFilter() {
		const slider = document.getElementById('watchlist-min-votes');
		const output = document.getElementById('watchlist-min-votes-value');
		const label = viewRenderer.votesFilterLabel(votesFilter);
		if (output) output.value = label;
		if (slider) {
			slider.value = String(viewRenderer.votesSliderValue(votesFilter, Number(slider.max)));
			slider.setAttribute('aria-valuetext', viewRenderer.votesFilterText(votesFilter));
		}
		watchlistFilterDialog.querySelectorAll('[data-watchlist-votes-mode]').forEach(button => {
			const active = button.dataset.watchlistVotesMode === votesFilter.votesMode;
			button.classList.toggle('active', active);
			button.setAttribute('aria-pressed', String(active));
		});
	}
	// Il massimo in fondo vuol dire "tutti" (null), così anche i titoli senza voto restano in elenco.
	document.getElementById('watchlist-min-votes')?.addEventListener('input', event => {
		const value = Number(event.currentTarget.value);
		if (votesFilter.votesMode === 'max') votesFilter.maxVotes = value >= Number(event.currentTarget.max) ? null : value;
		else votesFilter.minVotes = value;
		showVotesFilter();
		updateWatchlistFilterButton();
		updateWatchlistRows();
	});
	// Cambiando verso il numero resta: "Almeno 3" diventa "Fino a 3" e viceversa; "Tutti" resta "Tutti".
	watchlistFilterDialog.querySelectorAll('[data-watchlist-votes-mode]').forEach(button => button.addEventListener('click', () => {
		const mode = button.dataset.watchlistVotesMode;
		if (mode === votesFilter.votesMode) return;
		votesFilter = mode === 'max'
			? { votesMode: 'max', minVotes: 0, maxVotes: votesFilter.minVotes > 0 ? votesFilter.minVotes : null }
			: { votesMode: 'min', minVotes: votesFilter.maxVotes ?? 0, maxVotes: null };
		showVotesFilter();
		updateWatchlistFilterButton();
		updateWatchlistRows();
	}));
	function updateWatchlistViewControls() {
		watchlistFilterDialog.querySelectorAll('.view-tab').forEach(button => {
			const active = button.dataset.view === watchlistView;
			button.classList.toggle('active', active);
			button.setAttribute('aria-pressed', String(active));
		});
		const sliderSettings = document.getElementById('watchlist-card-count-settings');
		if (sliderSettings) sliderSettings.hidden = watchlistView !== 'cards';
		watchlistFilterDialog.querySelectorAll('.mobile-card-count-tab').forEach(button => {
			const active = Number(button.dataset.mobileCards) === watchlistMobileCardsPerRow;
			button.classList.toggle('active', active);
			button.setAttribute('aria-pressed', String(active));
		});
		updateViewIndicator();
		updateMobileCardsIndicator();
		updateWatchlistFilterButton();
	}
	document.getElementById('watchlist-filter-close').addEventListener('click', () => watchlistFilterDialog.close());
	watchlistFilterDialog.addEventListener('click', event => {
		if (event.target === watchlistFilterDialog) watchlistFilterDialog.close();
	});
	watchlistFilterDialog.addEventListener('close', () => {
		if (filterScrollPosition) {
			window.scrollTo({ ...filterScrollPosition, behavior: 'instant' });
			filterScrollPosition = null;
		}
	});
	// L'ordinamento sta nel foglio dei filtri, così sopra l'elenco resta una
	// riga sola (ricerca, +, filtri): a ogni disegno della pagina la barra passa nel pannello, con i suoi listener.
	const sortSlot = document.getElementById('watchlist-sort-slot');
	function placeSortToolbar() {
		const toolbar = document.querySelector('#watchlist-section .list-toolbar');
		if (!sortSlot || !toolbar) return;
		sortSlot.querySelector('.list-toolbar')?.remove();
		sortSlot.append(toolbar);
	}

	// Menu delle azioni di una riga o di una card (⋮, ovunque): scheda, segna come visto, metti in programma, rimuovi. Un solo menu alla
	// volta, appeso al body e posizionato accanto ai tre puntini; si chiude toccando fuori, con Esc o scorrendo.
	let rowMenu = null;
	let rowMenuToggle = null;
	function closeRowMenu(restoreFocus = false) {
		if (!rowMenu) return;
		rowMenu.remove();
		rowMenu = null;
		rowMenuToggle?.setAttribute('aria-expanded', 'false');
		if (restoreFocus) rowMenuToggle?.focus();
		rowMenuToggle = null;
	}
	function openRowMenu(toggle) {
		const id = toggle.dataset.movieMenu;
		const row = toggle.closest('.movie-row');
		const movie = getData().movies.find(item => item.id === id);
		if (!movie || !row) return;
		closeRowMenu();
		const scheduled = toggle.hasAttribute('data-scheduled');
		rowMenu = document.createElement('div');
		rowMenu.className = 'row-menu';
		rowMenu.setAttribute('role', 'menu');
		rowMenu.setAttribute('aria-label', t('Azioni per {title}', { title: movie.title }));
		rowMenu.innerHTML = `
			<button class="row-menu-item" type="button" role="menuitem" data-row-menu-action="info">${icon('info')}<span>${t('Apri la scheda')}</span></button>
			${contentType(movie) === 'series' ? '' : `<button class="row-menu-item" type="button" role="menuitem" data-row-menu-action="seen">${icon('task_alt')}<span>${t('Segna come visto')}</span></button>`}
			<button class="row-menu-item" type="button" role="menuitem" data-row-menu-action="schedule"${scheduled ? ' disabled' : ''}>${icon('movie')}<span>${scheduled ? t('Già in programma') : t('Metti in programma')}</span></button>
			<button class="row-menu-item danger" type="button" role="menuitem" data-row-menu-action="remove">${icon('delete')}<span>${t('Rimuovi dalla watchlist')}</span></button>
		`;
		document.body.append(rowMenu);
		rowMenuToggle = toggle;
		toggle.setAttribute('aria-expanded', 'true');
		const { top, left } = rowMenuPosition(
			toggle.getBoundingClientRect(),
			{ width: rowMenu.offsetWidth, height: rowMenu.offsetHeight },
			{ width: document.documentElement.clientWidth, height: window.innerHeight }
		);
		rowMenu.style.top = `${top}px`;
		rowMenu.style.left = `${left}px`;
		rowMenu.addEventListener('click', event => {
			const item = event.target.closest('[data-row-menu-action]');
			if (!item || item.disabled) return;
			const action = item.dataset.rowMenuAction;
			closeRowMenu();
			if (action === 'schedule') scheduleMovie(id);
			else if (action === 'remove') removeMovie(id);
			else if (action === 'seen') openViewing({ movieId: id });
			else openInfo(id);
		});
		rowMenu.addEventListener('keydown', event => {
			const items = [...rowMenu.querySelectorAll('.row-menu-item:not(:disabled)')];
			const index = items.indexOf(document.activeElement);
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
			} else if (event.key === 'Tab') closeRowMenu();
		});
		rowMenu.querySelector('.row-menu-item:not(:disabled)')?.focus({ preventScroll: true });
	}
	// Toccando fuori il menu si chiude e basta: quel tocco non deve anche aprire la scheda che c'è sotto. Fanno eccezione i
	// tre puntini, che chiudono il loro menu o passano a quello di un altro titolo.
	document.addEventListener('click', event => {
		if (!rowMenu || rowMenu.contains(event.target) || event.target.closest?.('.movie-row-menu')) return;
		event.preventDefault();
		event.stopPropagation();
		closeRowMenu();
	}, true);
	document.addEventListener('keydown', event => {
		if (event.key === 'Escape' && rowMenu) closeRowMenu(true);
	});
	window.addEventListener('scroll', () => closeRowMenu(), { passive: true });
	window.addEventListener('hashchange', () => closeRowMenu());

	function showTypeTabs() {
		watchlistFilterDialog.querySelectorAll('.filter-tab').forEach(tab => {
			const active = tab.dataset.type === watchlistType;
			tab.classList.toggle('active', active);
			tab.setAttribute('aria-pressed', String(active));
		});
	}
	watchlistFilterDialog.querySelectorAll('.filter-tab').forEach(button => button.addEventListener('click', () => {
		watchlistType = button.dataset.type;
		showTypeTabs();
		updateFilterIndicator();
		updateWatchlistFilterButton();
		updateWatchlistRows();
		refreshSearchResults();
	}));
	watchlistFilterDialog.querySelectorAll('.view-tab').forEach(button => button.addEventListener('click', () => {
		watchlistView = button.dataset.view;
		localStorage.setItem(WATCHLIST_VIEW_KEY, watchlistView);
		updateWatchlistViewControls();
		updateWatchlistRows();
	}));
	watchlistFilterDialog.querySelectorAll('.mobile-card-count-tab').forEach(button => button.addEventListener('click', () => {
		watchlistMobileCardsPerRow = Number(button.dataset.mobileCards);
		localStorage.setItem(WATCHLIST_MOBILE_CARDS_PER_ROW_KEY, String(watchlistMobileCardsPerRow));
		updateWatchlistViewControls();
		updateWatchlistRows();
	}));
	window.addEventListener('resize', () => {
		updateSortIndicator(false);
		if (watchlistFilterDialog.open) {
			updateFilterIndicator();
			updateMyVoteIndicator();
			updateViewIndicator();
			updateMobileCardsIndicator();
		}
	});

	// `animate` false: la barra è appena stata ridisegnata (ad esempio dopo aver aggiunto un film all'appuntamento),
	// quindi l'evidenziazione va subito sulla linguetta attiva invece di scorrere dalla prima a sinistra.
	function updateSortIndicator(animate = true) {
		const indicator = document.querySelector('.list-toolbar .sort-switch-indicator');
		const active = document.querySelector('.list-toolbar .sort-tab.active');
		if (!indicator || !active) return;
		if (!animate) indicator.style.transition = 'none';
		indicator.style.width = `${active.offsetWidth}px`;
		indicator.style.transform = `translateX(${active.offsetLeft}px)`;
		if (!animate) {
			void indicator.offsetWidth; // applica la posizione prima di riattivare la transizione
			indicator.style.transition = '';
		}
	}

	function applySort(nextField, nextDirection) {
		movieSort = `${nextField}-${nextDirection}`;
		document.querySelectorAll('.list-toolbar .sort-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.field === nextField));
		const directionButton = document.getElementById('sort-direction');
		if (directionButton) {
			const directionLabel = nextDirection === 'desc' ? t('Ordine discendente') : t('Ordine ascendente');
			setIcon(directionButton.querySelector('.material-icons-outlined'), nextDirection === 'desc' ? 'arrow_downward' : 'arrow_upward');
			directionButton.setAttribute('aria-label', directionLabel);
			directionButton.setAttribute('title', directionLabel);
		}
		updateSortIndicator();
		updateWatchlistRows();
	}

	function updateWatchlistRows() {
		const pills = document.getElementById('watchlist-filter-pills');
		if (pills) {
			pills.innerHTML = viewRenderer.renderWatchlistFilterPills();
			hydrateIcons(pills);
		}
		const list = document.getElementById('movie-list-rows');
		if (!list) return;
		const watching = document.getElementById('watchlist-watching');
		if (watching) {
			watching.innerHTML = viewRenderer.renderWatchingMatches();
			hydrateIcons(watching);
		}
		redrawKeepingHeights(() => {
			list.innerHTML = viewRenderer.renderMovieRows();
			list.dataset.view = watchlistView;
		});
		list.dataset.mobileCardsPerRow = String(watchlistMobileCardsPerRow);
		list.style.setProperty('--cards-per-row', watchlistMobileCardsPerRow);
		list.style.setProperty('--mobile-cards-per-row', watchlistMobileCardsPerRow);
		hydrateIcons(list);
		bindMovieActionEvents(list);
		attachList('watchlist', list, prepareRows);
	}

	// Le righe che arrivano scorrendo (progressive.js): icone e menu ⋮ prima di entrare nella pagina.
	function prepareRows(fragment) {
		hydrateIcons(fragment);
		bindMovieActionEvents(fragment);
	}

	// Porta a un titolo della lista (da "In watchlist" nella ricerca) e lo evidenzia per un attimo. Se lo nasconde
	// un filtro, si tolgono quelli che non valgono per la ricerca: il tipo di contenuto vale anche lì, quindi va già bene.
	function revealMovie(id) {
		const findRow = () => {
			// Il titolo può essere più in basso delle righe già scritte: si scrivono fino a lui.
			showItem('watchlist', movie => movie.id === id);
			return [...document.querySelectorAll('#movie-list-rows .movie-row')].find(row => row.dataset.movieId === id);
		};
		if (!findRow() && (votesFiltered() || watchlistMyVote)) {
			votesFilter = { ...votesFilter, minVotes: 0, maxVotes: null };
			watchlistMyVote = '';
			updateWatchlistFilterButton();
			updateWatchlistRows();
		}
		const row = findRow();
		if (!row) return;
		const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		row.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'instant' : 'smooth' });
		row.classList.remove('movie-row-highlight');
		void row.offsetWidth; // riavvia l'animazione se il film era già evidenziato
		row.classList.add('movie-row-highlight');
		row.addEventListener('animationend', () => row.classList.remove('movie-row-highlight'), { once: true });
	}

	function bindMovieActionEvents(root = document) {
		root.querySelectorAll('.movie-row-menu').forEach(button => button.addEventListener('click', () => {
			if (rowMenuToggle === button) closeRowMenu();
			else openRowMenu(button);
		}));
	}

	function removeMovie(id) {
		const index = getData().movies.findIndex(movie => movie.id === id);
		if (index < 0) return;
		const removed = getData().movies[index];
		runUndoable({
			toastKey: 'movieRemoved',
			apply: () => {
				getData().movies.splice(index, 1);
				clearSelectedMovie(id);
			},
			revert: () => getData().movies.splice(Math.min(index, getData().movies.length), 0, removed),
			commit: () => commitRemoval(id)
		});
	}

	// La X di una pillola sopra l'elenco toglie quel filtro (il foglio si aggiorna alla prossima apertura). Il focus passa alla pillola che resta al suo posto, o al pulsante dei filtri se
	// non ne resta nessuna.
	function clearFilter(name) {
		const pills = [...document.querySelectorAll('[data-watchlist-clear]')].map(pill => pill.dataset.watchlistClear);
		const index = pills.indexOf(name);
		if (name === 'type') {
			watchlistType = '';
			showTypeTabs();
			refreshSearchResults();
		} else if (name === 'votes') votesFilter = { ...votesFilter, minVotes: 0, maxVotes: null };
		else if (name === 'myVote') watchlistMyVote = '';
		updateWatchlistFilterButton();
		updateWatchlistRows();
		const remaining = document.querySelectorAll('[data-watchlist-clear]');
		(remaining[Math.min(index, remaining.length - 1)] || document.getElementById('watchlist-filter-open'))?.focus();
	}

	function bind() {
		document.getElementById('watchlist-filter-pills')?.addEventListener('click', event => {
			const clear = event.target.closest('[data-watchlist-clear]');
			if (clear) clearFilter(clear.dataset.watchlistClear);
		});
		placeSortToolbar();
		document.getElementById('watchlist-filter-open')?.addEventListener('click', () => {
			filterScrollPosition = { left: window.scrollX, top: window.scrollY };
			renderVoteFilter();
			renderMyVoteFilter();
			watchlistFilterDialog.showModal();
			updateSortIndicator(false);
			updateMyVoteIndicator();
			updateFilterIndicator();
			updateWatchlistViewControls();
		});
		bindMovieActionEvents();
		attachList('watchlist', document.getElementById('movie-list-rows'), prepareRows);
		if (document.querySelector('.sort-switch')) updateSortIndicator(false);
		document.querySelectorAll('.list-toolbar .sort-tab').forEach(tab => tab.addEventListener('click', () => {
			const [, direction] = movieSort.split('-');
			applySort(tab.dataset.field, direction);
		}));
		document.getElementById('sort-direction')?.addEventListener('click', () => {
			const [field, direction] = movieSort.split('-');
			applySort(field, direction === 'desc' ? 'asc' : 'desc');
		});
	}

	return {
		getMovieSort: () => movieSort,
		getWatchlistVotesFilter: () => ({ ...votesFilter }),
		getWatchlistMyVote: () => watchlistMyVote,
		getWatchlistMobileCardsPerRow: () => watchlistMobileCardsPerRow,
		getWatchlistType: () => watchlistType,
		getWatchlistView: () => watchlistView,
		matchesContentType,
		revealMovie,
		updateWatchlistRows,
		bind
	};
}
