// Diario (PIANO.md, §6): ricerca, ordine e filtri dell'elenco, e il foglio per segnare una visione, leggerla,
// modificarla o eliminarla. Le visioni si salvano con store.js; voto (slider dei gatti) e note usano l'editor delle
// recensioni del sito. Chiudendo il foglio senza salvare quello che si è scritto resta come bozza (review-drafts.js).
import { bindDatePickers } from './date-picker.js';
import { DEFAULT_DIARY_FILTERS, diaryFiltered, diaryRatingLabel, diaryRatingSliderValue, diaryVotedLabel } from './diary-view.js';
import { hydrateIcons } from './icons.js';
import { redrawKeepingHeights } from './kept-heights.js';
import { morphDialog } from './modals.js';
import { clearDraft, flushDrafts, getDraft, inheritForm, queueDraft, rememberForm } from './review-drafts.js';
import { showErrorToast, showToast } from './toasts.js';
import { applyReviewFormat, handleRatingKeydown, handleRatingPointerDown, handleReviewInput, reviewTextLength, updateReviewCounter, updateReviewRating } from './review-editor.js';

// Gli episodi delle serie non hanno un modulo loro: un giorno di episodi si apre con openEpisodeDay (data, dove, con chi).
// resolveEpisodes(viewingId): "Quali episodi?" su una serie vista "come un film" (script.js, episode-picker.js).
export function createDiary({ app, store, getData, viewRenderer, askConfirmation, refresh, resolveEpisodes = () => {} }) {
	const dialog = document.getElementById('viewing-dialog');
	const dialogTitle = document.getElementById('viewing-dialog-title');
	const dialogBody = document.getElementById('viewing-dialog-body');
	const dialogClose = document.getElementById('viewing-dialog-close');
	let diaryQuery = '';
	const filters = { ...DEFAULT_DIARY_FILTERS };
	let scrollPosition = null;

	const findMovie = movieId => getData().movieById?.(movieId) || getData().movies.find(movie => movie.id === movieId)
		|| getData().viewings.find(viewing => viewing.movieId === movieId)?.movie
		|| getData().upcoming?.movies?.find(movie => movie.id === movieId)
		|| null;
	const findViewing = viewingId => (getData().viewings || []).find(item => item.id === viewingId) || null;
	const viewingForm = () => dialogBody.querySelector('[data-viewing-form]');
	const dayForm = () => dialogBody.querySelector('[data-episode-day-form]');
	const currentForm = () => viewingForm() || dayForm();

	function showDialog() {
		if (dialog.open) return;
		scrollPosition = { left: window.scrollX, top: window.scrollY };
		dialog.showModal();
	}

	// Disegna il modulo con i dati salvati e, se c'è una bozza, lo ridisegna con quella: così si sa com'era in partenza.
	function drawForm(render) {
		dialogBody.innerHTML = render(null);
		const clean = currentForm();
		rememberForm(clean);
		const draft = getDraft(clean.dataset.draftKey);
		if (draft) {
			dialogBody.innerHTML = render(draft);
			inheritForm(currentForm(), clean);
		}
		const target = currentForm();
		hydrateIcons(dialogBody);
		bindDatePickers(dialogBody);
		if (target.matches('[data-viewing-form]')) {
			updateReviewRating(target);
			updateReviewCounter(target);
			syncClearRating(target);
		}
		return target;
	}

	// Cosa mostra il foglio: serve a ridisegnarlo con "Scarta bozza".
	let redrawForm = null;

	// `movieId` per una visione nuova, `viewingId` per modificarne una esistente.
	function openViewingForm({ movieId = null, viewingId = null }) {
		const viewing = viewingId ? findViewing(viewingId) : null;
		const movie = viewing?.movie || findMovie(movieId);
		if (!movie) return;
		const inWatchlist = getData().movies.some(item => item.id === movie.id);
		const wasReading = dialog.open;
		const draw = () => {
			dialog.classList.remove('reading');
			dialogTitle.textContent = viewing ? 'Modifica la visione' : 'Segna come visto';
			return drawForm(draft => viewRenderer.renderViewingForm({ movie, viewing, inWatchlist, draft }));
		};
		redrawForm = draw;
		// Dalla lettura alla modifica il foglio è già aperto: si allunga fino al modulo.
		if (wasReading) morphDialog(dialog, draw);
		else draw();
		showDialog();
		scrollToFirstEmpty(viewingForm());
	}

	// Un giorno di episodi di una serie: data, dove e con chi per tutti, o toglierli dal diario.
	function openEpisodeDay({ movieId, date }) {
		const movie = findMovie(movieId);
		const viewings = (getData().viewings || []).filter(item => item.movieId === movieId && item.scope === 'episodes' && item.date === date);
		if (!movie || !viewings.length) return;
		dialogTitle.textContent = 'Il giorno';
		dialog.classList.remove('reading');
		redrawForm = () => drawForm(draft => viewRenderer.renderEpisodeDayForm({ movie, date, viewings, draft }));
		redrawForm();
		showDialog();
		document.activeElement?.blur?.();
		scrollBody(0);
	}

	// Una visione in sola lettura: data, dove, voto e note per intero. La matita passa al modulo, nello stesso foglio.
	function openViewingRead(viewingId) {
		const viewing = findViewing(viewingId);
		if (!viewing) return;
		redrawForm = null;
		dialogTitle.textContent = 'La visione';
		dialog.classList.add('reading');
		dialogBody.innerHTML = viewRenderer.renderViewingSummary(viewing);
		hydrateIcons(dialogBody);
		showDialog();
		// Il foglio mette il focus sulla croce: in sola lettura non serve (e si vedrebbe il bordo).
		document.activeElement?.blur?.();
		scrollBody(0);
	}

	const scroller = () => dialogBody.closest('.dialog-scroll') || dialog;
	const scrollBody = top => { scroller().scrollTop = top; };

	// All'apertura del modulo: nessun campo col focus (niente tastiera), e il foglio scorre fino al primo campo
	// ancora vuoto, che può essere anche il voto o le note.
	function scrollToFirstEmpty(target) {
		document.activeElement?.blur?.();
		const fields = [
			[target.querySelector('.review-rating'), () => !target.querySelector('input[name="rating"]').value],
			[target.querySelector('input[name="place"]'), element => !element.value.trim()],
			[target.querySelector('input[name="withWhom"]'), element => !element.value.trim()],
			[target.querySelector('.review-editor-wrap'), () => !reviewTextLength(target.querySelector('[data-review-editor]'))]
		];
		const empty = fields.findIndex(([element, isEmpty]) => element && isEmpty(element));
		scrollBody(0);
		// Il voto è già in cima: si scorre solo per i campi sotto.
		if (empty > 0) window.requestAnimationFrame(() => fields[empty][0].scrollIntoView({ block: 'center', behavior: 'instant' }));
	}

	function syncClearRating(target) {
		const button = target?.querySelector('.viewing-clear-rating');
		if (button) button.hidden = !target.querySelector('input[name="rating"]').value;
	}

	async function saveEpisodeDay(target) {
		const data = new FormData(target);
		const submit = target.querySelector('button[type="submit"]');
		submit.disabled = true;
		try {
			await store.updateEpisodeDay(target.dataset.movieId, target.dataset.date, {
				date: String(data.get('date') || ''),
				place: String(data.get('place') || ''),
				withWhom: String(data.get('withWhom') || '')
			});
			clearDraft(target.dataset.draftKey);
			dialog.close();
			showToast('viewingUpdated');
			await refresh();
		} catch (error) {
			showErrorToast(error);
			submit.disabled = false;
		}
	}

	async function deleteEpisodeDay(target) {
		const viewings = (getData().viewings || []).filter(item => item.movieId === target.dataset.movieId && item.scope === 'episodes' && item.date === target.dataset.date);
		if (!(await askConfirmation('Gli episodi di questo giorno escono dal diario e tornano da vedere.', { title: 'Togliere gli episodi?', submitText: 'Togli', danger: true }))) return;
		try {
			for (const viewing of viewings) await store.deleteViewing(viewing.id);
			if (getData().seriesOf(target.dataset.movieId)?.status === 'finished') await store.setSeriesStatus(target.dataset.movieId, 'watching');
			clearDraft(target.dataset.draftKey);
			dialog.close();
			showToast('viewingDeleted');
			await refresh();
		} catch (error) {
			showErrorToast(error);
		}
	}

	async function saveViewing(target) {
		const data = new FormData(target);
		const editor = target.querySelector('[data-review-editor]');
		if (reviewTextLength(editor) > 20000) {
			showErrorToast('Le note superano il limite di 20.000 caratteri.');
			return;
		}
		const input = {
			movieId: target.dataset.reviewForm,
			date: String(data.get('date') || ''),
			place: String(data.get('place') || ''),
			withWhom: String(data.get('withWhom') || ''),
			rating: String(data.get('rating') || ''),
			notes: editor.innerHTML
		};
		const submit = target.querySelector('button[type="submit"]');
		submit.disabled = true;
		try {
			if (target.dataset.viewingId) {
				await store.updateViewing(target.dataset.viewingId, input);
				showToast('viewingUpdated');
			} else {
				const removeFromWatchlist = data.get('removeFromWatchlist') === 'on';
				await store.addViewing(input, { removeFromWatchlist });
				showToast('viewingSaved', { removed: removeFromWatchlist });
			}
			clearDraft(target.dataset.draftKey);
			dialog.close();
			await refresh();
		} catch (error) {
			showErrorToast(error);
			submit.disabled = false;
		}
	}

	async function deleteViewing(target) {
		const question = target.querySelector('.viewing-delete')?.dataset.confirm || 'Eliminare questa visione dal diario?';
		if (!(await askConfirmation(question, { title: 'Eliminare la visione?', submitText: 'Elimina', danger: true }))) return;
		try {
			await store.deleteViewing(target.dataset.viewingId);
			clearDraft(target.dataset.draftKey);
			dialog.close();
			showToast('viewingDeleted');
			await refresh();
		} catch (error) {
			showErrorToast(error);
		}
	}

	dialog.addEventListener('submit', event => {
		const day = event.target.closest('[data-episode-day-form]');
		if (day) {
			event.preventDefault();
			return void saveEpisodeDay(day);
		}
		const target = event.target.closest('[data-viewing-form]');
		if (!target) return;
		event.preventDefault();
		saveViewing(target);
	});
	// Si chiude anche toccando fuori: niente si perde, resta la bozza. Il tocco deve cominciare fuori: una selezione di
	// testo nell'editor che finisce oltre il bordo non chiude.
	let pressedOutside = false;
	dialog.addEventListener('pointerdown', event => { pressedOutside = event.target === dialog; }, true);
	dialog.addEventListener('click', event => {
		if (event.target === dialog) {
			if (pressedOutside) dialog.close();
			return;
		}
		const target = viewingForm();
		const summaryEdit = event.target.closest('.viewing-summary-edit');
		if (summaryEdit) return void openViewingForm({ viewingId: summaryEdit.dataset.viewingId });
		if (event.target.closest('.episode-day-delete')) return void deleteEpisodeDay(dayForm());
		if (event.target.closest('.review-draft-discard')) {
			clearDraft(currentForm().dataset.draftKey);
			morphDialog(dialog, redrawForm);
		} else if (event.target.closest('.viewing-cancel')) dialog.close();
		else if (event.target.closest('.viewing-delete')) deleteViewing(target);
		else if (event.target.closest('.viewing-clear-rating')) {
			target.querySelector('input[name="rating"]').value = '';
			updateReviewRating(target);
			syncClearRating(target);
			queueDraft(target);
		} else {
			const format = event.target.closest('[data-review-format]');
			if (format) applyReviewFormat(format);
		}
	});
	dialog.addEventListener('mousedown', event => {
		if (event.target.closest('[data-review-format]')) event.preventDefault();
	});
	dialog.addEventListener('input', event => {
		handleReviewInput(event);
		queueDraft(currentForm());
	});
	dialog.addEventListener('pointerdown', handleRatingPointerDown);
	dialog.addEventListener('keydown', handleRatingKeydown);
	// Il voto cambia con lo slider senza eventi propri: "Togli il voto" e la bozza si aggiornano a fine gesto.
	['pointerup', 'pointercancel', 'keyup'].forEach(type => dialog.addEventListener(type, event => {
		syncClearRating(viewingForm());
		if (event.target.closest?.('[data-rating-slider]')) window.setTimeout(() => queueDraft(viewingForm()), 0);
	}));
	dialogClose.addEventListener('click', () => dialog.close());
	dialog.addEventListener('close', () => {
		flushDrafts();
		dialogBody.innerHTML = '';
		redrawForm = null;
		updateEditButtons();
		if (scrollPosition) {
			window.scrollTo({ ...scrollPosition, behavior: 'instant' });
			scrollPosition = null;
		}
	});
	window.addEventListener('pagehide', flushDrafts);
	document.addEventListener('visibilitychange', () => document.hidden && flushDrafts());

	// Le penne nelle righe e nella scheda: il pallino della bozza compare o sparisce.
	function updateEditButtons() {
		document.querySelectorAll('.viewing-edit[data-viewing-id]').forEach(button => {
			const viewing = findViewing(button.dataset.viewingId);
			if (!viewing) return;
			const holder = document.createElement('div');
			holder.innerHTML = viewRenderer.editButton(viewing);
			hydrateIcons(holder);
			button.replaceWith(holder.firstElementChild);
		});
	}

	function updateDiaryRows() {
		const list = document.getElementById('diary-rows');
		if (!list) return;
		redrawKeepingHeights(() => { list.innerHTML = viewRenderer.renderDiaryRows(); });
		hydrateIcons(list);
	}

	// "Segna come visto" (scheda e menu ⋮), il voto e la penna (diario, Home, "I miei voti"): un solo ascoltatore per
	// tutta l'app, così funziona anche sulle righe ridisegnate. La scheda resta aperta sotto il foglio.
	document.addEventListener('click', event => {
		const target = event.target.closest?.('.mark-seen, .viewing-edit, .viewing-read, .diary-day-edit, .resolve-episodes');
		if (!target || !(app.contains(target) || target.closest('#movie-info-dialog'))) return;
		if (target.matches('.resolve-episodes')) resolveEpisodes(target.dataset.viewingId);
		else if (target.matches('.mark-seen')) openViewingForm({ movieId: target.dataset.movieId });
		else if (target.matches('.viewing-edit')) openViewingForm({ viewingId: target.dataset.viewingId });
		else if (target.matches('.viewing-read')) openViewingRead(target.dataset.viewingId);
		else openEpisodeDay({ movieId: target.dataset.movieId, date: target.dataset.date });
	});

	// La X di una pillola toglie quel filtro; il focus passa alla pillola che resta al suo posto, o al pulsante
	// dei filtri se non ne resta nessuna.
	function clearFilter(name) {
		const pills = [...document.querySelectorAll('[data-diary-clear]')].map(pill => pill.dataset.diaryClear);
		const index = pills.indexOf(name);
		const [field, value] = name.split(':');
		if (field === 'rating') Object.assign(filters, { minRating: 0, maxRating: null });
		else if (field === 'sort') Object.assign(filters, { sort: 'date', order: 'desc' });
		else if (value !== undefined) filters[field] = filters[field].filter(item => item !== value);
		else filters[field] = '';
		renderFilters();
		showFilterState();
		const remaining = document.querySelectorAll('[data-diary-clear]');
		(remaining[Math.min(index, remaining.length - 1)] || document.getElementById('diary-filter-open'))?.focus();
	}

	function showFilterState() {
		document.getElementById('diary-filter-open')?.setAttribute('aria-pressed', String(diaryFiltered(filters)));
		updateDiaryRows();
	}

	// Ridisegna il contenuto del pannello (dopo una chip o lo switch): le righe aperte restano aperte e il focus torna
	// sul controllo usato.
	function renderFilters(focusSelector) {
		const container = document.getElementById('diary-filters');
		if (!container) return;
		const open = [...container.querySelectorAll('[data-diary-fold][open]')].map(fold => fold.dataset.diaryFold);
		container.innerHTML = viewRenderer.renderDiaryFilters();
		open.forEach(name => container.querySelector(`[data-diary-fold="${name}"]`)?.setAttribute('open', ''));
		hydrateIcons(container);
		if (focusSelector) container.querySelector(focusSelector)?.focus();
	}

	// Pannello "Ordina e filtra": si chiude con la X, con Indietro o toccando fuori, e la pagina torna dov'era.
	function bindFilterDialog() {
		const panel = document.getElementById('diary-filter-dialog');
		if (!panel) return;
		let panelScroll = null;
		document.getElementById('diary-filter-open')?.addEventListener('click', () => {
			panelScroll = { left: window.scrollX, top: window.scrollY };
			renderFilters();
			panel.showModal();
		});
		document.getElementById('diary-filter-close')?.addEventListener('click', () => panel.close());
		panel.addEventListener('click', event => {
			if (event.target === panel) return void panel.close();
			const chip = event.target.closest('[data-diary-filter]');
			if (chip) {
				const { diaryFilter: name, value } = chip.dataset;
				// Anni e mesi si sommano: ogni chip si accende o si spegne, "Tutti" le spegne tutte.
				if (Array.isArray(filters[name])) {
					filters[name] = !value ? [] : filters[name].includes(value) ? filters[name].filter(item => item !== value) : [...filters[name], value].sort();
				} else filters[name] = value;
				// "Da votare" e i limiti del cursore non stanno insieme.
				if (name === 'voted' && value === 'todo') Object.assign(filters, { minRating: 0, maxRating: null });
				renderFilters(`[data-diary-filter="${name}"][data-value="${CSS.escape(value)}"]`);
				showFilterState();
				return;
			}
			// La freccia dell'ordine lo inverte (dal più alto al più basso, dalla visione più recente alla prima).
			if (event.target.closest('[data-diary-order]')) {
				filters.order = filters.order === 'asc' ? 'desc' : 'asc';
				renderFilters('[data-diary-order]');
				showFilterState();
				return;
			}
			// La riga appena aperta si porta tutta in vista.
			const fold = event.target.closest('summary')?.parentElement;
			if (fold) {
				requestAnimationFrame(() => fold.open && fold.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
				return;
			}
			const mode = event.target.closest('[data-diary-rating-mode]')?.dataset.diaryRatingMode;
			if (!mode || mode === filters.ratingMode) return;
			// Cambiando verso il numero resta: "Da 8 in su" diventa "Fino a 8"; "Tutti" resta "Tutti".
			if (mode === 'max') Object.assign(filters, { maxRating: filters.minRating > 0 ? filters.minRating : null, minRating: 0 });
			else Object.assign(filters, { minRating: filters.maxRating ?? 0, maxRating: null });
			filters.ratingMode = mode;
			renderFilters(`[data-diary-rating-mode="${mode}"]`);
			showFilterState();
		});
		// Il cursore del voto è un minimo o un massimo (in fondo = tutti), come l'Hypometro del randomizer.
		panel.addEventListener('input', event => {
			if (event.target.id !== 'diary-rating') return;
			const value = Number(event.target.value);
			if (filters.ratingMode === 'max') filters.maxRating = value >= 10 ? null : value;
			else filters.minRating = value;
			event.target.setAttribute('aria-valuetext', diaryRatingLabel(filters));
			event.target.value = String(diaryRatingSliderValue(filters));
			const output = document.getElementById('diary-rating-value');
			const label = diaryVotedLabel(filters);
			if (output) output.value = label;
			output?.parentElement.classList.toggle('is-set', label !== 'Tutti');
			showFilterState();
		});
		panel.addEventListener('close', () => {
			if (panelScroll) window.scrollTo({ ...panelScroll, behavior: 'instant' });
			panelScroll = null;
		});
	}

	function bind() {
		document.getElementById('diary-search-form')?.addEventListener('submit', event => event.preventDefault());
		document.getElementById('diary-query')?.addEventListener('input', event => {
			diaryQuery = event.target.value;
			updateDiaryRows();
		});
		document.getElementById('diary-rows')?.addEventListener('click', event => {
			const clear = event.target.closest('[data-diary-clear]');
			if (clear) clearFilter(clear.dataset.diaryClear);
		});
		bindFilterDialog();
	}

	return { bind, getDiaryFilters: () => ({ ...filters }), getDiaryQuery: () => diaryQuery, openEpisodeDay, openViewingForm, openViewingRead, updateDiaryRows };
}
