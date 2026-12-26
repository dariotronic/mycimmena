// Serie TV nella scheda del titolo e in "Stai guardando" (PIANO.md, §7). Dalla 1.1 la scheda ha quattro blocchi:
// stato e avanzamento (con una data sola per tutto quello che si segna), stagioni (righe che si aprono sulla griglia
// degli episodi, con il voto alla stagione), il tuo giudizio (voto alla serie e nota) e il diario della serie (un
// giorno per riga). Gli episodi non hanno voto né note: un tocco li segna o toglie il segno. La logica pura sta in
// series.js, i dati in store.js.
import { escapeHtml, formatDate, formatSpipe, movieName, today } from './domain.js';
import { sanitizeNotes } from './sanitize.js';
import {
	applyReviewFormat, handleRatingKeydown, handleRatingPointerDown, handleReviewInput, reviewTextLength, updateReviewCounter
} from './review-editor.js';
import { hydrateIcons, icon } from './icons.js';
import { showErrorToast, showToast } from './toasts.js';
import { catCells } from './cats.js';
import { draftNotice, formActions } from './diary-view.js';
import { morphDialog } from './modals.js';
import { clearDraft, flushDrafts, getDraft, inheritForm, queueDraft, rememberForm } from './review-drafts.js';
import { t, tn } from './i18n.js';
import {
	completedBy, customStructure, episodeKey, episodesSummary, episodesUpTo, episodeTitle, formatEpisode, formatEpisodes, lostEpisodes,
	MAX_EPISODES, MAX_SEASONS, missingOmdbSeasons, parseEpisodeKey, seasonProgress, SERIES_STATUSES, structureFromOmdb
} from './series.js';

const LONG_PRESS_MS = 550;
const DAYS_SHOWN = 5;

// La stagione aperta nella scheda, per serie (una sola alla volta, o nessuna): la sezione si ridisegna a ogni salvataggio
// o quando arrivano gli episodi da OMDb, e senza questo si chiuderebbe la stagione appena aperta. Senza nessuna scelta
// si apre quella in corso.
const openSeasons = new Map();
// La data in cui si segnano gli episodi (in cima alla sezione), per serie, finché la scheda resta aperta.
const markDates = new Map();
// Serie con il diario della serie aperto per intero.
const allDays = new Set();

const episodeLabel = (seasons, episode) => {
	const title = episodeTitle(seasons, episode);
	return title ? `${formatEpisode(episode)} «${title}»` : formatEpisode(episode);
};
const remainingText = count => tn(count, '{count} episodio rimasto', '{count} episodi rimasti');
const markDate = movieId => markDates.get(movieId) || today();
// "oggi", "ieri" o "3 novembre 2026".
function dateChip(date) {
	if (date === today()) return t('oggi');
	const yesterday = new Date(`${today()}T12:00:00`);
	yesterday.setDate(yesterday.getDate() - 1);
	return date === today(yesterday) ? t('ieri') : formatDate(date);
}
// Voto corto per le righe delle stagioni: "8½", "7".
const shortVote = value => String(Math.floor(value)) + (value % 1 ? '½' : '');
const bar = (value, total) => `<span class="series-bar" aria-hidden="true"><span style="width: ${total ? Math.round((value / total) * 100) : 0}%"></span></span>`;

// Voto a una stagione o a tutta la serie: lo slider dei gatti delle recensioni, che salva da solo a fine gesto.
function voteForm(movieId, { scope, season = null, rating = null, label }) {
	const id = `series-vote-${scope}-${season || 0}`;
	return `
		<form class="review-form series-vote-form" data-review-form="${escapeHtml(movieId)}" data-series-vote="${scope}"${season ? ` data-season="${Number(season)}"` : ''} data-saved="${rating || ''}">
			<fieldset class="review-rating">
				<legend id="${id}">${escapeHtml(label)}</legend>
				<input type="hidden" name="rating" value="${rating || ''}">
				<div class="rating-slider cat-rating" data-rating-slider role="slider" tabindex="0" aria-labelledby="${id}" aria-valuemin="0.5" aria-valuemax="10"
					${rating ? `aria-valuenow="${rating}" aria-valuetext="${escapeHtml(formatSpipe(rating))}"` : `aria-valuetext="${t('Nessun voto')}"`}>${catCells(rating || 0)}</div>
				<div class="rating-row">
					<output class="review-rating-output">${rating ? escapeHtml(formatSpipe(rating)) : t('Tocca i gatti per votare')}</output>
					${rating ? `<button class="text-button" type="button" data-series-vote-clear>${t('Togli il voto')}</button>` : ''}
				</div>
			</fieldset>
		</form>
	`;
}

// Nota generale sulla serie: per intero se c'è, con la matita; altrimenti il pulsante per scriverla.
function seriesNote(info) {
	const html = sanitizeNotes(info.notes || '').html;
	return html
		? `<div class="series-note"><div class="series-note-head"><span class="field-label">${t('La tua nota')}</span><button class="icon-button small" type="button" data-series-note aria-label="${t('Modifica la nota sulla serie')}" title="${t('Modifica')}">${icon('edit')}</button></div><div class="review-content series-note-text">${html}</div></div>`
		: `<button class="text-button series-note-add" type="button" data-series-note>${t('Scrivi una nota sulla serie')}</button>`;
}

// Stato: un menù solo (nello stile dell'app, custom-select.js). "Completata" arriva anche da sola con l'ultimo episodio.
function statusSelect(movie, status) {
	const options = Object.entries(SERIES_STATUSES).map(([value, label]) => `<option value="${value}"${status === value ? ' selected' : ''}>${label}</option>`).join('');
	return `<select class="series-status-select" data-series-status aria-label="${t('Stato della serie')}">${status ? '' : `<option value="" selected>${t('Nessuno stato')}</option>`}${options}</select>`;
}

function seasonBlock(movie, info, season, current) {
	const { seasons, watched } = info;
	const { seen } = seasonProgress(seasons, watched, season.n);
	const vote = info.seasonVotes?.get(season.n) || null;
	const done = season.episodes > 0 && seen === season.episodes;
	const body = season.episodes
		? `<div class="episode-grid" role="group" aria-label="${t('Episodi della stagione {season}', { season: season.n })}">${Array.from({ length: season.episodes }, (_, index) => {
			const episode = { s: season.n, e: index + 1 };
			const seenIt = watched.has(episodeKey(episode));
			const title = episodeTitle(seasons, episode);
			const detail = info.episodes?.get(episodeKey(episode));
			const label = `${formatEpisode(episode)}${title ? ` ${title}` : ''}${seenIt ? (detail?.date ? t(', visto il {date}', { date: formatDate(detail.date) }) : t(', visto')) : ''}`;
			return `<button class="episode${seenIt ? ' seen' : ''}" type="button" data-episode="${episodeKey(episode)}" aria-pressed="${seenIt}" aria-label="${escapeHtml(label)}"${title ? ` title="${escapeHtml(title)}"` : ''}>${index + 1}</button>`;
		}).join('')}</div>
		<p class="series-hint">${t('Tocca: visto o non visto · tieni premuto: fino a qui')}</p>
		${done ? '' : `<button class="button secondary series-season-all" type="button" data-season-all="${season.n}">${t('Segna tutta la stagione')}</button>`}
		${voteForm(movie.id, { scope: 'season', season: season.n, rating: vote, label: t('Voto alla stagione {season}', { season: season.n }) })}`
		: `<p class="help-text" role="status">${season.titles ? t('Su OMDb questa stagione non ha ancora episodi.') : t('Caricamento degli episodi…')}</p>`;
	return `
		<details class="series-season" data-season="${season.n}"${(openSeasons.get(movie.id)?.has(season.n) ?? season.n === current) ? ' open' : ''}>
			<summary>
				<span class="series-season-name">${t('Stagione {season}', { season: season.n })}</span>
				<span class="series-season-count">${season.titles && !season.episodes ? t('In arrivo') : `${seen}/${season.episodes || '?'}`}${vote ? ` · <strong aria-label="${escapeHtml(formatSpipe(vote))}">${shortVote(vote)}</strong>` : ''}</span>
				${bar(seen, season.episodes)}
				${done && !vote ? `<span class="series-season-invite">${t('Finita! Vota la stagione')}</span>` : ''}
			</summary>
			<div class="series-season-body">${body}</div>
		</details>
	`;
}

// Diario della serie: un giorno per riga (i più recenti), che si apre sul giorno (diary.js) per data, dove e con chi.
function seriesDays(movie, info) {
	const days = info.days || [];
	if (!days.length) return '';
	const shown = allDays.has(movie.id) ? days : days.slice(0, DAYS_SHOWN);
	return `
		<div class="series-block">
			<h4 class="series-label">${t('Diario della serie')}</h4>
			<ul class="series-days">${shown.map(day => `
				<li><button class="series-day" type="button" data-series-day="${escapeHtml(day.date)}" aria-label="${escapeHtml(`${formatDate(day.date)}: ${formatEpisodes(day.episodes, info.seasons)}`)}">
					<span><strong>${escapeHtml(formatDate(day.date))}</strong> · ${escapeHtml(episodesSummary(day.episodes))}</span>
					<span class="series-day-count">${tn(day.episodes.length, '{count} ep', '{count} ep')} ${icon('chevron_right')}</span>
				</button></li>`).join('')}
			</ul>
			${days.length > shown.length ? `<button class="text-button" type="button" data-series-days-all>${t('Tutti i giorni ({count})', { count: days.length })}</button>` : ''}
		</div>
	`;
}

// Sezione "Episodi" della scheda di una serie.
export function renderSeriesSection(movie, info, { mode }) {
	const { seasons, next, status, remaining, total, seen } = info;
	const verdict = `
		<div class="series-block">
			<h4 class="series-label">${t('Il tuo giudizio')}</h4>
			<div class="series-verdict">
				${voteForm(movie.id, { scope: 'series', rating: info.seriesVote, label: t('Voto alla serie') })}
				${seriesNote(info)}
			</div>
		</div>
	`;
	if (!seasons || !seasons.list.length) {
		const loading = mode === 'full' && !movie.has_details;
		return `
			<h3 class="section-title">${t('Episodi')}</h3>
			<div class="series-head">${statusSelect(movie, status)}</div>
			${loading ? `<p class="help-text" role="status">${t('Caricamento delle stagioni da OMDb…')}</p>` : ''}
			<div class="series-quick-structure">
				<p class="help-text">${mode === 'full' && !loading ? t('OMDb non conosce le stagioni di questa serie.') : `${t('Per tenere il segno degli episodi, indica le stagioni della serie.')}${mode === 'full' ? '' : ` ${t('Con la versione completa (la chiave gratuita di OMDb, da Impostazioni → Schede dei film) stagioni ed episodi arrivano da soli.')}`}`}</p>
				<button class="button secondary" type="button" data-series-structure>${t('Indica stagioni ed episodi')}</button>
			</div>
			${verdict}
			${seriesDays(movie, info)}
		`;
	}
	const current = next?.s || missingOmdbSeasons(seasons)[0] || seasons.list[seasons.list.length - 1].n;
	const date = markDate(movie.id);
	// Stagioni che OMDb conosce ma non ancora scaricate: il totale vero non si sa, quindi non si mostra.
	const partial = missingOmdbSeasons(seasons).length > 0;
	const main = next
		? `<button class="button series-next" type="button" data-series-next data-movie-id="${escapeHtml(movie.id)}">${icon('task_alt')}<span>${t('Visto {episode}', { episode: escapeHtml(formatEpisode(next)) })}</span></button>`
		: `<p class="series-all-seen">${partial ? (mode === 'full' ? t('Le stagioni successive si caricano da OMDb appena c’è la connessione.') : t('Le stagioni successive arrivano da OMDb con la versione completa.')) : total ? t('Hai visto tutti gli episodi.') : ''}</p>`;
	return `
		<h3 class="section-title">${t('Episodi')}</h3>
		<div class="series-head">
			<div class="series-head-top">
				${statusSelect(movie, status)}
				<span class="series-count">${partial ? tn(seen, '{count} episodio visto', '{count} episodi visti') : total ? t('{seen} di {total} episodi', { seen, total }) : ''}</span>
			</div>
			${bar(seen, total)}
			<div class="series-mark-row">
				${main}
				<div class="series-date" data-date-picker data-max="${escapeHtml(today())}" data-today="${escapeHtml(today())}" data-clearable="false">
					<input type="hidden" value="${escapeHtml(date)}" data-series-date>
					<button class="series-date-chip date-picker-toggle" type="button" aria-expanded="false" aria-controls="series-date-calendar" title="${t('La data degli episodi che segni')}">
						<span class="visually-hidden">${t('Data degli episodi che segni:')} </span><span class="series-date-text">${escapeHtml(dateChip(date))}</span>
					</button>
					<div id="series-date-calendar" class="date-calendar" role="group" aria-label="${t('Calendario')}" hidden></div>
				</div>
			</div>
			${next ? `<p class="series-summary">${t('Prossimo:')} <strong>${escapeHtml(episodeLabel(seasons, next))}</strong>${partial ? '' : ` · ${escapeHtml(remainingText(remaining))}`}</p>` : ''}
		</div>
		<div class="series-block">
			<h4 class="series-label">${t('Stagioni')}</h4>
			<div class="series-seasons">${seasons.list.map(season => seasonBlock(movie, info, season, current)).join('')}</div>
			<button class="text-button series-structure-link" type="button" data-series-structure>${t('Modifica stagioni')}</button>
		</div>
		${verdict}
		${seriesDays(movie, info)}
	`;
}

// Riga di "Stai guardando" (Home e Watchlist).
export function renderWatchingRow(item, { poster }) {
	const { movie, next, remaining, status, seasons } = item;
	// Il prossimo episodio in evidenza (etichetta e titolo), sotto quanti ne mancano.
	const upNext = next && status !== 'paused';
	const meta = status === 'paused'
		? (next ? t('In pausa · prossimo {episode}', { episode: formatEpisode(next) }) : t('In pausa'))
		: missingOmdbSeasons(seasons).length ? (next ? '' : t('Prossima stagione in arrivo da OMDb'))
			: next ? remainingText(remaining) : seasons ? t('Tutti gli episodi visti') : t('Struttura da indicare');
	const nextTitle = upNext ? episodeTitle(seasons, next) : '';
	return `
		<article class="watching-row" data-movie-row="${escapeHtml(movie.id)}">
			<button class="movie-poster-trigger" data-movie-id="${escapeHtml(movie.id)}" type="button" aria-label="${t('Apri i dettagli di {title}', { title: escapeHtml(movie.title) })}">${poster(movie, 'movie-poster')}</button>
			<div class="watching-copy">
				<h3 class="movie-title">${escapeHtml(movieName(movie))}</h3>
				${upNext ? `<p class="watching-next"><span class="watching-next-label">${t('Prossimo')}</span><strong>${escapeHtml(formatEpisode(next))}</strong>${nextTitle ? `<span class="watching-next-title">«${escapeHtml(nextTitle)}»</span>` : ''}</p>` : ''}
				${meta ? `<p class="movie-year">${escapeHtml(meta)}</p>` : ''}
			</div>
			${upNext
				? `<button class="icon-button watching-seen" type="button" data-series-next data-movie-id="${escapeHtml(movie.id)}" aria-label="${t('Segna {episode} di {title} come visto', { episode: escapeHtml(formatEpisode(next)), title: escapeHtml(movie.title) })}" title="${t('Visto {episode}', { episode: escapeHtml(formatEpisode(next)) })}">${icon('task_alt')}</button>`
				: ''}
		</article>
	`;
}

// renderEditor: l'editor delle note del diario (views.js, richEditor), per la nota della serie.
// openDay({ movieId, date }): il giorno del diario della serie (diary.js).
export function createSeriesUi({ app, store, details, getData, refresh, askConfirmation, refreshMovieInfo, renderEditor = () => '', openDay = () => {} }) {
	// Nota sulla serie: un foglio con l'editor delle note del diario. Come lì, chiudendo senza salvare resta la bozza.
	const noteDialog = document.getElementById('series-note-dialog');
	const noteBody = document.getElementById('series-note-body');
	let noteMovieId = null;
	const noteForm = () => noteBody.querySelector('[data-series-note-form]');
	const renderNoteForm = draft => `
		<form class="series-note-form review-form" data-series-note-form data-draft-key="series:${escapeHtml(noteMovieId)}">
			${draftNotice(draft)}
			<p class="viewing-form-title">${escapeHtml(movieName(getData().movieById(noteMovieId)))}</p>
			${renderEditor({ label: t('La tua nota'), toolbarLabel: t('Formattazione della nota'), textLabel: t('Nota sulla serie'), content: sanitizeNotes(draft?.content ?? getData().seriesOf(noteMovieId).notes ?? '').html })}
			<p class="help-text">${t('Qui va tutto quello che vuoi ricordare: anche i commenti ai singoli episodi.')}</p>
			${formActions}
		</form>
	`;
	function drawNote() {
		noteBody.innerHTML = renderNoteForm(null);
		const clean = noteForm();
		rememberForm(clean);
		const draft = getDraft(clean.dataset.draftKey);
		if (draft) {
			noteBody.innerHTML = renderNoteForm(draft);
			inheritForm(noteForm(), clean);
		}
		hydrateIcons(noteBody);
		updateReviewCounter(noteForm());
	}
	function openNoteEditor(movieId) {
		noteMovieId = movieId;
		drawNote();
		noteDialog.showModal();
		document.activeElement?.blur?.();
	}
	noteDialog.addEventListener('submit', async event => {
		event.preventDefault();
		const editor = noteBody.querySelector('[data-review-editor]');
		if (reviewTextLength(editor) > 20000) return void showErrorToast(t('La nota supera il limite di 20.000 caratteri.'));
		try {
			await store.setSeriesNote(noteMovieId, editor.innerHTML);
			clearDraft(noteForm().dataset.draftKey);
			noteDialog.close();
			await refresh();
			showToast('seriesNoteSaved');
		} catch (error) {
			showErrorToast(error);
		}
	});
	let pressedOutsideNote = false;
	noteDialog.addEventListener('pointerdown', event => { pressedOutsideNote = event.target === noteDialog; });
	noteDialog.addEventListener('click', event => {
		if (event.target === noteDialog) return void (pressedOutsideNote && noteDialog.close());
		if (event.target.closest('.viewing-cancel, #series-note-close')) return void noteDialog.close();
		if (event.target.closest('.review-draft-discard')) {
			clearDraft(noteForm().dataset.draftKey);
			return void morphDialog(noteDialog, drawNote);
		}
		const format = event.target.closest('[data-review-format]');
		if (format) applyReviewFormat(format);
	});
	noteDialog.addEventListener('mousedown', event => {
		if (event.target.closest('[data-review-format]')) event.preventDefault();
	});
	noteDialog.addEventListener('input', event => {
		handleReviewInput(event);
		queueDraft(noteForm());
	});
	noteDialog.addEventListener('close', () => {
		flushDrafts();
		noteBody.innerHTML = '';
		noteMovieId = null;
	});

	const structureDialog = document.getElementById('series-structure-dialog');
	const structureBody = document.getElementById('series-structure-body');
	let structureMovieId = null;

	async function mark(movieId, episodes) {
		const before = getData().seriesOf(movieId);
		try {
			await store.markEpisodes(movieId, episodes, { date: markDate(movieId) });
			await finishIfDone(movieId, before, episodes);
			await refresh();
			showToast('episodesMarked', { label: formatEpisodes(episodes, before.seasons) });
			// Le stagioni non ancora scaricate, così il prossimo episodio c'è anche a cavallo tra due stagioni.
			if (missingOmdbSeasons(before.seasons).length) details.ensureSeasons(movieId, 'all');
		} catch (error) {
			showErrorToast(error);
		}
	}

	// Con l'ultimo episodio la serie è "Completata" (niente finestre: le stagioni finite invitano a votarle).
	async function finishIfDone(movieId, before, episodes) {
		if (before.seasons && completedBy(before.seasons, before.watched, episodes).series) await store.setSeriesStatus(movieId, 'finished');
	}

	async function unmark(movieId, episode) {
		try {
			await store.unmarkEpisodes(movieId, [episode]);
			await refresh();
			showToast('episodesUnmarked', { label: formatEpisode(episode) });
		} catch (error) {
			showErrorToast(error);
		}
	}

	// Voto a stagione o serie: si salva alla fine del gesto sui gatti (o dei tasti freccia), se è cambiato.
	async function saveVote(form, rating = form.querySelector('input[name="rating"]').value) {
		if (String(rating || '') === String(form.dataset.saved || '')) return;
		form.dataset.saved = String(rating || '');
		try {
			await store.setSeriesVote(form.dataset.reviewForm, {
				scope: form.dataset.seriesVote,
				season: form.dataset.season ? Number(form.dataset.season) : null,
				rating: rating ? Number(rating) : null
			});
			await refresh();
			if (rating) showToast('seriesRated');
			else showToast('seriesVoteRemoved');
		} catch (error) {
			showErrorToast(error);
		}
	}
	const voteFormOf = event => event.target.closest?.('.series-vote-form');

	function seriesTarget(event) {
		const section = event.target.closest('[data-series-section]');
		return section ? { section, movieId: section.dataset.movieId } : null;
	}

	// Tocco e pressione lunga sugli episodi: il tocco segna o toglie il segno, la pressione lunga segna fino a lì.
	let pressTimer = null;
	let longPressed = false;

	async function handleClick(event) {
		const next = event.target.closest('[data-series-next]');
		if (next) {
			const info = getData().seriesOf(next.dataset.movieId);
			if (info.next) await mark(next.dataset.movieId, [info.next]);
			return;
		}
		const target = seriesTarget(event);
		if (!target) return;
		const { movieId } = target;
		const episodeButton = event.target.closest('[data-episode]');
		if (episodeButton) {
			if (longPressed) {
				longPressed = false;
				return;
			}
			const episode = parseEpisodeKey(episodeButton.dataset.episode);
			if (getData().seriesOf(movieId).watched.has(episodeKey(episode))) await unmark(movieId, episode);
			else await mark(movieId, [episode]);
			return;
		}
		const all = event.target.closest('[data-season-all]');
		if (all) {
			const n = Number(all.dataset.seasonAll);
			const info = getData().seriesOf(movieId);
			const season = info.seasons.list.find(item => item.n === n);
			const episodes = Array.from({ length: season.episodes }, (_, index) => ({ s: n, e: index + 1 })).filter(episode => !info.watched.has(episodeKey(episode)));
			if (episodes.length) await mark(movieId, episodes);
			return;
		}
		const clear = event.target.closest('[data-series-vote-clear]');
		if (clear) return void await saveVote(voteFormOf(event), '');
		const day = event.target.closest('[data-series-day]');
		if (day) return void openDay({ movieId, date: day.dataset.seriesDay });
		if (event.target.closest('[data-series-days-all]')) {
			allDays.add(movieId);
			return void refreshMovieInfo();
		}
		if (event.target.closest('[data-series-note]')) return void openNoteEditor(movieId);
		if (event.target.closest('[data-series-structure]')) openStructureEditor(movieId);
	}

	async function handleChange(event) {
		const target = seriesTarget(event);
		if (!target) return;
		if (event.target.matches('[data-series-status]') && event.target.value) {
			try {
				await store.setSeriesStatus(target.movieId, event.target.value);
				await refresh();
			} catch (error) {
				showErrorToast(error);
			}
		}
	}

	// La data scelta nel calendario (date-picker.js manda "input" dal campo nascosto).
	function handleDate(event) {
		const target = event.target.matches?.('[data-series-date]') && seriesTarget(event);
		if (!target) return;
		const value = event.target.value && event.target.value <= today() ? event.target.value : today();
		markDates.set(target.movieId, value);
		const text = event.target.closest('.series-date').querySelector('.series-date-text');
		if (text) text.textContent = dateChip(value);
	}

	function handlePointerDown(event) {
		if (voteFormOf(event)) return void handleRatingPointerDown(event);
		const episodeButton = event.target.closest('[data-episode]');
		const target = episodeButton && seriesTarget(event);
		if (!target) return;
		longPressed = false;
		window.clearTimeout(pressTimer);
		pressTimer = window.setTimeout(async () => {
			longPressed = true;
			const info = getData().seriesOf(target.movieId);
			const episodes = episodesUpTo(info.seasons, info.watched, parseEpisodeKey(episodeButton.dataset.episode));
			if (window.matchMedia('(pointer: coarse)').matches && typeof navigator.vibrate === 'function') navigator.vibrate(15);
			if (episodes.length) await mark(target.movieId, episodes);
		}, LONG_PRESS_MS);
	}
	const cancelPress = () => window.clearTimeout(pressTimer);
	// Fine del gesto sui gatti: lo slider (review-editor.js) ha già aggiornato il valore.
	function handlePointerEnd(event) {
		cancelPress();
		const form = voteFormOf(event);
		if (form && event.type === 'pointerup') window.setTimeout(() => saveVote(form), 0);
	}

	// Le stagioni sono una fisarmonica: aprendone una si chiudono le altre. Aprire una stagione di OMDb non ancora
	// scaricata la chiede a OMDb.
	function handleToggle(event) {
		const season = event.target.closest?.('details[data-season]');
		const target = season && seriesTarget(event);
		if (!target) return;
		if (!openSeasons.has(target.movieId)) openSeasons.set(target.movieId, new Set());
		const open = openSeasons.get(target.movieId);
		if (!season.open) return void open.delete(Number(season.dataset.season));
		open.clear();
		open.add(Number(season.dataset.season));
		season.parentElement?.querySelectorAll('details[data-season][open]').forEach(other => { if (other !== season) other.open = false; });
		const info = getData().seriesOf(target.movieId);
		const n = Number(season.dataset.season);
		if (info.seasons?.list.find(item => item.n === n && item.source === 'omdb' && !item.titles)) details.ensureSeasons(target.movieId, [n]);
	}

	// Editor delle stagioni: una riga per stagione con − e + (niente tastiera), "Aggiungi una stagione" in fondo.
	const structureRow = (n, episodes, source) => `
		<div class="structure-row" data-structure-row>
			<div class="structure-row-copy"><span class="structure-row-name">${t('Stagione {season}', { season: n })}</span><span class="series-custom-badge">${source === 'omdb' ? (episodes ? t('da OMDb') : t('da OMDb, senza episodi')) : t('inserita da te')}</span></div>
			<div class="structure-stepper">
				<button class="icon-button small" type="button" data-structure-step="-1" aria-label="${t('Un episodio in meno alla stagione {season}', { season: n })}">${icon('remove')}</button>
				<output class="structure-value" data-structure-episodes aria-label="${t('Episodi della stagione {season}', { season: n })}">${episodes}</output>
				<button class="icon-button small" type="button" data-structure-step="1" aria-label="${t('Un episodio in più alla stagione {season}', { season: n })}">${icon('add')}</button>
			</div>
		</div>`;

	function renderStructureForm(movieId) {
		const movie = getData().movieById(movieId);
		const seasons = getData().seriesOf(movieId).seasons;
		const list = seasons?.list?.length ? seasons.list : [{ n: 1, episodes: 10, source: 'custom' }];
		return `
			<form class="structure-form" data-structure-form>
				<p class="viewing-form-title">${escapeHtml(movieName(movie))}</p>
				<p class="help-text">${t('Quanti episodi ha ogni stagione. Tieni premuto − o + per andare più veloce.')}</p>
				<div class="structure-rows">${list.map(season => structureRow(season.n, season.episodes, season.source)).join('')}</div>
				<div class="structure-add-row">
					<button class="button secondary" type="button" data-structure-add>${icon('add')}<span>${t('Aggiungi una stagione')}</span></button>
					<button class="text-button" type="button" data-structure-remove${list.length > 1 ? '' : ' hidden'}>${t('Togli l’ultima')}</button>
				</div>
				<div class="button-row review-form-actions">
					<button class="button secondary" type="button" data-structure-cancel>${t('Annulla')}</button>
					<button class="button" type="submit">${t('Salva')}</button>
				</div>
				${seasons?.omdbTotal ? `<button class="text-button structure-reset" type="button" data-structure-reset>${t('Ripristina da OMDb')}</button>` : ''}
			</form>
		`;
	}

	function openStructureEditor(movieId) {
		structureMovieId = movieId;
		structureBody.innerHTML = renderStructureForm(movieId);
		hydrateIcons(structureBody);
		structureDialog.showModal();
		document.activeElement?.blur?.();
	}

	function stepRow(row, delta) {
		const output = row.querySelector('[data-structure-episodes]');
		output.textContent = String(Math.min(MAX_EPISODES, Math.max(0, Number(output.textContent) + delta)));
	}
	function syncRemove(form) {
		form.querySelector('[data-structure-remove]').hidden = form.querySelectorAll('[data-structure-row]').length <= 1;
	}

	// − e + tenuti premuti: dopo mezzo secondo ripetono, sempre più veloci.
	let stepTimer = null;
	const stopStep = () => window.clearTimeout(stepTimer);
	structureDialog.addEventListener('pointerdown', event => {
		const step = event.target.closest('[data-structure-step]');
		if (!step) return;
		const row = step.closest('[data-structure-row]');
		const delta = Number(step.dataset.structureStep);
		let delay = 450;
		const repeat = () => {
			stepRow(row, delta);
			step.dataset.repeated = 'true';
			delay = Math.max(60, delay * 0.8);
			stepTimer = window.setTimeout(repeat, delay);
		};
		stopStep();
		stepTimer = window.setTimeout(repeat, delay);
	});
	['pointerup', 'pointercancel', 'pointerleave'].forEach(type => structureDialog.addEventListener(type, stopStep));
	structureDialog.addEventListener('contextmenu', event => {
		if (event.target.closest('[data-structure-step]')) event.preventDefault();
	});
	structureDialog.addEventListener('click', async event => {
		const form = structureDialog.querySelector('[data-structure-form]');
		const step = event.target.closest('[data-structure-step]');
		if (step) {
			// Il tocco dopo una ripetizione non aggiunge un passo in più.
			if (step.dataset.repeated) delete step.dataset.repeated;
			else stepRow(step.closest('[data-structure-row]'), Number(step.dataset.structureStep));
			return;
		}
		if (event.target === structureDialog || event.target.closest('[data-structure-cancel], #series-structure-close')) return void structureDialog.close();
		if (event.target.closest('[data-structure-add]')) {
			const rows = form.querySelector('.structure-rows');
			const count = rows.querySelectorAll('[data-structure-row]').length;
			if (count >= MAX_SEASONS) return;
			const last = rows.querySelector('[data-structure-row]:last-child [data-structure-episodes]');
			rows.insertAdjacentHTML('beforeend', structureRow(count + 1, Number(last?.textContent) || 10, 'custom'));
			hydrateIcons(rows);
			syncRemove(form);
			rows.lastElementChild.scrollIntoView({ block: 'center', behavior: 'instant' });
			return;
		}
		if (event.target.closest('[data-structure-remove]')) {
			const rows = form.querySelectorAll('[data-structure-row]');
			if (rows.length > 1) rows[rows.length - 1].remove();
			syncRemove(form);
			return;
		}
		if (event.target.closest('[data-structure-reset]')) {
			const info = getData().seriesOf(structureMovieId);
			if (!(await askConfirmation(t('Le stagioni inserite a mano spariscono e si torna a quelle di OMDb.'), { title: t('Ripristinare le stagioni?'), submitText: t('Ripristina'), danger: true }))) return;
			const seasons = structureFromOmdb(info.seasons.omdbTotal);
			const lost = lostEpisodes(info.watched, { list: seasons.list.map(season => ({ ...season, episodes: MAX_EPISODES })) });
			if (lost.length) await store.unmarkEpisodes(structureMovieId, lost);
			await store.saveSeasons(structureMovieId, seasons);
			structureDialog.close();
			await refresh();
			details.ensureSeasons(structureMovieId, [1, info.next?.s || 1]);
		}
	});
	structureDialog.addEventListener('submit', async event => {
		event.preventDefault();
		const form = event.target;
		const counts = [...form.querySelectorAll('[data-structure-episodes]')].map(output => Number(output.textContent) || 0);
		const info = getData().seriesOf(structureMovieId);
		const seasons = customStructure(info.seasons, counts);
		const lost = lostEpisodes(info.watched, seasons);
		if (lost.length && !(await askConfirmation(tn(lost.length, '{count} episodio visto non esisterebbe più ({episodes}): lo togliamo dal diario?', '{count} episodi visti non esisterebbero più ({episodes}): li togliamo dal diario?', { episodes: formatEpisodes(lost) }), { title: t('Togliere gli episodi?'), submitText: t('Togli'), danger: true }))) return;
		try {
			if (lost.length) await store.unmarkEpisodes(structureMovieId, lost);
			await store.saveSeasons(structureMovieId, seasons);
			structureDialog.close();
			await refresh();
			showToast('seriesStructureSaved');
		} catch (error) {
			showErrorToast(error);
		}
	});
	structureDialog.addEventListener('close', () => {
		stopStep();
		structureBody.innerHTML = '';
		refreshMovieInfo();
	});

	// Gli ascoltatori stanno su app (Stai guardando) e sulla scheda del titolo (sezione Episodi).
	const movieInfoDialog = document.getElementById('movie-info-dialog');
	[app, movieInfoDialog].forEach(root => {
		root.addEventListener('click', handleClick);
		root.addEventListener('pointerdown', handlePointerDown);
		['pointerup', 'pointercancel', 'pointerleave'].forEach(type => root.addEventListener(type, handlePointerEnd));
		root.addEventListener('toggle', handleToggle, true);
	});
	movieInfoDialog.addEventListener('change', handleChange);
	movieInfoDialog.addEventListener('input', handleDate);
	// Voti con la tastiera: frecce sui gatti, salvataggio al rilascio del tasto.
	movieInfoDialog.addEventListener('keydown', event => {
		if (voteFormOf(event)) handleRatingKeydown(event);
	});
	movieInfoDialog.addEventListener('keyup', event => {
		const form = voteFormOf(event);
		if (form && event.target.closest('[data-rating-slider]')) saveVote(form);
	});
	// La data scelta e le stagioni aperte valgono finché la scheda resta aperta: poi si riparte da quella in corso.
	movieInfoDialog.addEventListener('close', () => {
		openSeasons.clear();
		markDates.clear();
		allDays.clear();
	});
	// Il menu contestuale del tocco lungo sui pulsanti degli episodi non serve.
	movieInfoDialog.addEventListener('contextmenu', event => {
		if (event.target.closest('[data-episode]')) event.preventDefault();
	});

	return { renderSection: renderSeriesSection, openStructureEditor };
}

