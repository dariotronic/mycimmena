// "Quanti episodi avete visto?": alla fine di una serata con delle serie (meeting.js) e sulle visioni "da film" di una
// serie rimaste dalle versioni fino alla 1.1 (diario). Per ogni serie un contatore − N + che conta i prossimi episodi
// non ancora visti, in ordine anche a cavallo delle stagioni (series.js, nextEpisodes): quasi sempre si riprende da
// dove ci si era fermati. Per episodi sparsi c'è la scheda della serie.
import { escapeHtml, formatDate, movieName } from './domain.js';
import { hydrateIcons, icon } from './icons.js';
import { episodeTitle, formatEpisodes, missingOmdbSeasons, nextEpisodes } from './series.js';
import { t, tn } from './i18n.js';

// Stato di una serie nel selettore, dai dati com'erano all'apertura (o dopo che sono arrivate le stagioni).
// `already`: episodi già segnati nel giorno della serata (con quelli, di solito, non c'è altro da aggiungere).
export function pickState(info, { date = null, ongoing = false, loading = false } = {}) {
	const seasons = info?.seasons || null;
	const watched = info?.watched || new Set();
	const available = seasons ? nextEpisodes(seasons, watched, Infinity) : [];
	const already = date ? ((info?.days || []).find(day => day.date === date)?.episodes || []) : [];
	const waiting = Boolean(seasons && missingOmdbSeasons(seasons).length);
	return {
		seasons,
		available,
		already,
		ongoing,
		// Stagioni che OMDb deve ancora mandare: si aspetta prima di contare.
		loading: loading && (!seasons || waiting),
		count: available.length && !already.length ? 1 : 0
	};
}

// Cosa succede con il numero scelto, in una riga.
export function pickSummary(state, zeroText = null) {
	if (state.loading) return t('Carico gli episodi…');
	if (!state.seasons) return t('Non conosco ancora le stagioni: segna gli episodi dalla sua scheda.');
	if (!state.available.length) return t('Hai già visto tutti gli episodi che conosco.');
	if (!state.count) return zeroText || (state.ongoing ? t('Nessuno: resta in «Stai guardando».') : t('Nessuno: resta nella watchlist.'));
	const episodes = state.available.slice(0, state.count);
	const title = episodes.length === 1 ? episodeTitle(state.seasons, episodes[0]) : '';
	return `${formatEpisodes(episodes, state.seasons)}${title ? ` «${title}»` : ''}`;
}

function renderPick(movie, state, zeroText) {
	const max = state.loading || !state.seasons ? 0 : state.available.length;
	const stepper = max ? `
		<div class="structure-stepper">
			<button class="icon-button small" type="button" data-pick-step="-1" aria-label="${t('Un episodio in meno di {title}', { title: escapeHtml(movie.title) })}"${state.count ? '' : ' disabled'}>${icon('remove')}</button>
			<output class="structure-value" data-pick-count aria-label="${t('Episodi visti di {title}', { title: escapeHtml(movie.title) })}">${state.count}</output>
			<button class="icon-button small" type="button" data-pick-step="1" aria-label="${t('Un episodio in più di {title}', { title: escapeHtml(movie.title) })}"${state.count < max ? '' : ' disabled'}>${icon('add')}</button>
		</div>` : '';
	return `
		<section class="episode-pick" data-pick="${escapeHtml(movie.id)}">
			<div class="structure-row">
				<div class="structure-row-copy">
					<span class="structure-row-name">${escapeHtml(movieName(movie))}</span>
					<span class="episode-pick-summary" aria-live="polite">${escapeHtml(pickSummary(state, zeroText))}</span>
				</div>
				${stepper}
			</div>
			${state.already.length ? `<p class="help-text episode-pick-already">${t('Già segnati per quel giorno: {episodes}', { episodes: escapeHtml(formatEpisodes(state.already, state.seasons)) })}</p>` : ''}
		</section>
	`;
}

// getInfo(movieId): avanzamento della serie (data.seriesOf); loadSeasons(movieId): promessa che scarica le stagioni
// che mancano e rilegge i dati.
export function createEpisodePicker({ getData, loadSeasons }) {
	const dialog = document.getElementById('episode-picker-dialog');
	const body = document.getElementById('episode-picker-body');
	const title = document.getElementById('episode-picker-title');
	let current = null;

	function draw() {
		const { intro, items, submitText, cancelText, zeroText } = current;
		body.innerHTML = `
			<form class="episode-picker-form" data-episode-picker-form>
				${intro ? `<div class="episode-picker-intro">${intro}</div>` : ''}
				<p class="field-label">${t('Quanti episodi avete visto?')}</p>
				<div class="episode-picks">${items.map(item => renderPick(item.movie, item.state, zeroText)).join('')}</div>
				<p class="help-text">${t('Si parte dal primo episodio non ancora visto. Per episodi sparsi usa la scheda della serie.')}</p>
				<div class="button-row review-form-actions">
					<button class="button secondary" type="button" data-pick-cancel>${escapeHtml(cancelText)}</button>
					<button class="button" type="submit"${items.some(item => item.state.loading) ? ' disabled' : ''}>${icon('task_alt')}<span>${escapeHtml(submitText)}</span></button>
				</div>
			</form>
		`;
		hydrateIcons(body);
	}

	function redrawItem(item) {
		const section = body.querySelector(`[data-pick="${CSS.escape(item.movie.id)}"]`);
		if (!section) return;
		const holder = document.createElement('div');
		holder.innerHTML = renderPick(item.movie, item.state, current.zeroText);
		hydrateIcons(holder);
		section.replaceWith(holder.firstElementChild);
		// Finché una serie aspetta i suoi episodi non si conferma: partirebbe senza.
		const submit = body.querySelector('[type="submit"]');
		if (submit) submit.disabled = current.items.some(entry => entry.state.loading);
	}

	function finish(value) {
		const resolve = current?.resolve;
		current = null;
		if (dialog.open) dialog.close();
		resolve?.(value);
	}

	// series: [{ movie, ongoing }]; date: il giorno della serata (per "già segnati"); zeroText: cosa succede con zero
	// episodi, se non è "resta dov'era". Restituisce movieId → episodi, o null se si annulla.
	function open({ heading, intro = '', series, date, submitText, cancelText = t('Annulla'), zeroText = null }) {
		if (current) finish(null);
		return new Promise(resolve => {
			const items = series.map(({ movie, ongoing }) => {
				const info = getData().seriesOf(movie.id);
				const needsSeasons = !info.seasons || missingOmdbSeasons(info.seasons).length > 0;
				return { movie, ongoing, state: pickState(info, { date, ongoing, loading: needsSeasons }) };
			});
			current = { intro, items, submitText, cancelText, zeroText, resolve, date };
			title.textContent = heading;
			draw();
			dialog.showModal();
			document.activeElement?.blur?.();
			// Le stagioni che mancano arrivano in sottofondo: ogni serie si ridisegna quando ci sono.
			const session = current;
			for (const item of items.filter(entry => entry.state.loading)) {
				Promise.resolve(loadSeasons(item.movie.id)).catch(() => {}).then(() => {
					if (current !== session) return;
					item.state = pickState(getData().seriesOf(item.movie.id), { date, ongoing: item.ongoing });
					redrawItem(item);
				});
			}
		});
	}

	dialog.addEventListener('click', event => {
		if (!current) return;
		if (event.target === dialog || event.target.closest('[data-pick-cancel], #episode-picker-close')) return void finish(null);
		const step = event.target.closest('[data-pick-step]');
		if (!step) return;
		const item = current.items.find(entry => entry.movie.id === step.closest('[data-pick]').dataset.pick);
		const next = item.state.count + Number(step.dataset.pickStep);
		if (next < 0 || next > item.state.available.length) return;
		item.state = { ...item.state, count: next };
		redrawItem(item);
		body.querySelector(`[data-pick="${CSS.escape(item.movie.id)}"] [data-pick-step="${step.dataset.pickStep}"]:not(:disabled)`)?.focus();
	});
	dialog.addEventListener('submit', event => {
		event.preventDefault();
		if (!current) return;
		finish(Object.fromEntries(current.items.map(item => [item.movie.id, item.state.loading ? [] : item.state.available.slice(0, item.state.count)])));
	});
	dialog.addEventListener('cancel', event => {
		event.preventDefault();
		finish(null);
	});

	return { open, isOpen: () => Boolean(current), close: () => finish(null) };
}

// Testo in cima al selettore della serata: la data e i film che vanno nel diario.
export function eveningIntro({ date, films }) {
	const list = films.length
		? `<p class="help-text">${tn(films.length, 'Va nel diario ed esce dalla watchlist: {titles}.', 'Vanno nel diario ed escono dalla watchlist: {titles}.', { titles: films.map(movie => `<strong>${escapeHtml(movieName(movie))}</strong>`).join(', ') })}</p>`
		: '';
	return `<p class="episode-picker-when">${escapeHtml(formatDate(date))}</p>${list}`;
}
