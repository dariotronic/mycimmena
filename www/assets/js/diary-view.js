// Il diario (views.js lo compone con le altre viste): elenco delle visioni per giorno o in classifica, pannello
// "Ordina e filtra", una visione in lettura, i suoi moduli e "I miei voti" nella scheda. Solo disegno: lo stato dei
// filtri e gli eventi stanno in diary.js.
import { pageHeader } from './components.js';
import { icon } from './icons.js';
import { formatSpipe } from './domain.js';
import { catCells, ratingNumber, ratingSummary } from './cats.js';
import { datePickerField } from './date-picker.js';
import { sanitizeNotes } from './sanitize.js';
import { viewingLabel, viewingsOf } from './app-data.js';
import { episodesSummary, formatEpisodes } from './series.js';
import { startList } from './progressive.js';
import { locale, t, tn } from './i18n.js';

// Filtri del diario: anni e mesi delle visioni (più d'uno insieme: '2026', '06'), tipo, voto ('todo' da votare, 'done'
// votati) e il voto come minimo ("da 8 in su") o come massimo ("fino a 4", null = tutti). Gli elenchi non si cambiano
// mai sul posto: si rimpiazzano. `sort` e `order` sono l'ordine (DIARY_SORTS), che non conta come filtro.
export const DEFAULT_DIARY_FILTERS = Object.freeze({ years: Object.freeze([]), months: Object.freeze([]), type: '', voted: '', ratingMode: 'min', minRating: 0, maxRating: null, sort: 'date', order: 'desc' });
// Ordini: per giorno, oppure in un elenco unico per voto o per quanto il proprio voto si scosta da quello di IMDb
// (`imdb`: solo se le schede hanno quel dato). `desc`/`asc`: la frase dell'ordine nei due versi; `short`: la pillola
// sopra l'elenco; `empty`: il gruppo in fondo con i titoli che quel voto non ce l'hanno.
export const DIARY_SORTS = Object.freeze([
	{ sort: 'date', label: t('Data'), desc: t('Dalla visione più recente.'), asc: t('Dalla prima visione.'), short: { desc: t('Visioni più recenti'), asc: t('Dalla prima visione') } },
	{ sort: 'rating', label: t('Il mio voto'), desc: t('Dal tuo voto più alto.'), asc: t('Dal tuo voto più basso.'), short: { desc: t('Voto più alto'), asc: t('Voto più basso') }, empty: t('Senza voto') },
	{ sort: 'gap', label: t('Differenza da IMDb'), imdb: true, desc: t('Prima quelli che ti sono piaciuti più che su IMDb.'), asc: t('Prima quelli che ti sono piaciuti meno che su IMDb.'), short: { desc: t('Piaciuti più a me'), asc: t('Piaciuti meno a me') }, empty: t('Senza il tuo voto o senza quello di IMDb') }
]);
export const DIARY_MONTHS = [t('Gennaio'), t('Febbraio'), t('Marzo'), t('Aprile'), t('Maggio'), t('Giugno'), t('Luglio'), t('Agosto'), t('Settembre'), t('Ottobre'), t('Novembre'), t('Dicembre')];
const DIARY_TYPES = [['', t('Tutto')], ['movie', t('Film')], ['series', t('Serie TV')]];
const DIARY_VOTED = [['', t('Tutti')], ['todo', t('Da votare')], ['done', t('Votati')]];
const RATING_MODES = [
	{ mode: 'min', iconName: 'arrow_upward', label: t('Minimo: da quel voto in su') },
	{ mode: 'max', iconName: 'arrow_downward', label: t('Massimo: fino a quel voto') }
];
const lowerFirst = text => text.charAt(0).toLocaleLowerCase(locale()) + text.slice(1);
// Periodo scelto (anni e mesi insieme), com'è scritto nella riga chiusa del pannello: "Giugno 2026", "3 mesi".
const periodLabel = ({ years, months }) => {
	const named = months.length > 2 ? t('{count} mesi', { count: months.length }) : months.map(month => DIARY_MONTHS[Number(month) - 1]).join(', ');
	return [named, years.join(', ')].filter(Boolean).join(months.length === 1 && years.length === 1 ? ' ' : ' · ') || t('Tutto');
};
const ratingLimited = filters => (filters.ratingMode === 'max' ? filters.maxRating !== null && filters.maxRating !== undefined : filters.minRating > 0);
export const diaryRatingLabel = filters => (filters.ratingMode === 'max'
	? (ratingLimited(filters) ? t('Fino a {rating}', { rating: ratingNumber(filters.maxRating) }) : t('Tutti'))
	: (filters.minRating ? t('Da {rating} in su', { rating: ratingNumber(filters.minRating) }) : t('Tutti')));
export const diaryRatingSliderValue = filters => (filters.ratingMode === 'max' ? (filters.maxRating ?? 10) : filters.minRating);
// "Il tuo voto" nella riga chiusa: da votare o votati, e i limiti del cursore.
const votedLabel = filters => [DIARY_VOTED.find(([value]) => value && value === filters.voted)?.[1], ratingLimited(filters) ? diaryRatingLabel(filters) : ''].filter(Boolean).join(' · ') || t('Tutti');
export const diaryVotedLabel = votedLabel;
export const diaryFiltered = filters => Boolean(filters.years?.length || filters.months?.length || filters.type || filters.voted || filters.minRating > 0 || (filters.maxRating !== null && filters.maxRating !== undefined));

// Quello che si è visto: un film o un giorno di episodi. I voti a stagioni e serie intere stanno nella scheda.
const isWatch = viewing => !viewing.scope || viewing.scope === 'episodes';
const hasRating = viewing => viewing.rating !== null && viewing.rating !== undefined && viewing.rating !== '';
// Voto di IMDb del titolo, da 0 a 10 come le spipe; null se la scheda non ce l'ha.
export const imdbRating = movie => {
	const value = Number.parseFloat(String(movie?.imdb_rating ?? '').replace(',', '.'));
	return Number.isFinite(value) && value > 0 ? value : null;
};

// Film visti e mai votati, ognuno con la sua visione più recente (Home, "Da votare"; filtro del diario).
export function unratedViewings(viewings) {
	const rated = new Set((viewings || []).filter(hasRating).map(viewing => viewing.movieId));
	const seen = new Set();
	return (viewings || []).filter(viewing => !viewing.scope && !viewing.needsEpisodes && !rated.has(viewing.movieId) && !seen.has(viewing.movieId) && seen.add(viewing.movieId));
}

// In cima a un modulo riaperto con la sua bozza, e i pulsanti in fondo (visione, giorno di episodi, nota della serie).
export const draftNotice = draft => (draft ? `<p class="review-draft-notice" role="status">${t('Bozza non salvata ripristinata.')} <button type="button" class="review-draft-discard">${t('Scarta bozza')}</button></p>` : '');
export const formActions = `
	<div class="button-row review-form-actions">
		<button class="button secondary viewing-cancel" type="button">${t('Annulla')}</button>
		<button class="button" type="submit">${icon('save')}<span>${t('Salva')}</span></button>
	</div>
`;

export function createDiaryViews(context) {
	const {
		getData,
		getDiaryQuery = () => '',
		getDiaryFilters = () => ({ ...DEFAULT_DIARY_FILTERS }),
		hasViewingDraft = () => false,
		contentType,
		emptyState,
		escapeHtml,
		formatDate,
		movieDetails = () => '',
		movieName,
		moviePosterButton,
		poster,
		today
	} = context;

	const allViewings = () => getData().viewings || [];
	const hasImdb = () => allViewings().some(viewing => imdbRating(viewing.movie) !== null);
	const availableSorts = () => DIARY_SORTS.filter(item => !item.imdb || hasImdb());
	const sortOf = filters => availableSorts().find(item => item.sort === filters.sort) || DIARY_SORTS[0];
	const currentFilters = () => ({ ...DEFAULT_DIARY_FILTERS, ...getDiaryFilters() });

	const labelHtml = label => (label ? ` <span class="diary-label">· ${escapeHtml(label)}</span>` : '');
	// Data di una visione: quella vera, oppure "Senza data" per i film visti chissà quando (importati da IMDb o
	// Letterboxd con la data del voto, non della visione: store.js, `date` null). `ofViewingDay` va dentro le frasi:
	// "la visione del 3 novembre 2026", "la visione senza data".
	const viewingDay = date => (date ? formatDate(date) : t('Senza data'));
	const ofViewingDay = date => (date ? t('del {date}', { date: formatDate(date) }) : t('senza data'));

	function dayTitle(date) {
		const yesterday = new Date(`${today()}T12:00:00`);
		yesterday.setDate(yesterday.getDate() - 1);
		if (date === today()) return t('Oggi');
		return date === today(yesterday) ? t('Ieri') : formatDate(date);
	}

	function renderDiary() {
		const header = pageHeader(t('Diario'), t('Quello che hai visto.'), allViewings().length
			? `<a class="icon-button" href="#statistiche" aria-label="${t('Le tue statistiche')}" title="${t('Statistiche')}">${icon('bar_chart')}</a>`
			: '');
		if (!allViewings().length) {
			return `${header}${emptyState(t('Il diario è vuoto. Segna come visto un titolo dalla watchlist o dalla sua scheda.'), t('Vai alla Watchlist'), '#lista')}`;
		}
		return `
			${header}
			<section class="archive-search-area list-search-area">
				<form id="diary-search-form" class="search-bar" role="search" autocomplete="off">
					<div class="search-input-wrap">
						<label class="visually-hidden" for="diary-query">${t('Cerca un titolo o un regista nel diario')}</label>
						<input id="diary-query" type="search" placeholder="${t('Titolo o regista')}" aria-label="${t('Cerca un titolo o un regista nel diario')}" value="${escapeHtml(getDiaryQuery())}">
					</div>
				</form>
				<button id="diary-filter-open" class="icon-button watchlist-filter-open" type="button" aria-label="${t('Filtri')}" title="${t('Filtri')}" aria-haspopup="dialog" aria-controls="diary-filter-dialog" aria-pressed="${diaryFiltered(currentFilters())}">
					${icon('filter_list')}
				</button>
			</section>
			<dialog id="diary-filter-dialog" class="action-dialog movie-info-dialog watchlist-filter-dialog" aria-labelledby="diary-filter-title">
				<button id="diary-filter-close" class="icon-button movie-info-close" type="button" aria-label="${t('Chiudi')}" title="${t('Chiudi')}">
					${icon('close')}
				</button>
				<div class="watchlist-filter-content dialog-scroll">
					<h2 id="diary-filter-title" class="section-title">${t('Ordina e filtra')}</h2>
					<div id="diary-filters">${renderDiaryFilters()}</div>
				</div>
			</dialog>
			<div id="diary-rows" class="list-stack">${renderDiaryRows()}</div>
		`;
	}

	// Contenuto del pannello: l'ordine, poi i filtri, ognuno in una riga chiusa che dice il valore scelto.
	function renderDiaryFilters() {
		const filters = currentFilters();
		const chip = (filter, value, content, active) => `<button class="user-filter-chip${active ? ' active' : ''}" type="button" data-diary-filter="${filter}" data-value="${escapeHtml(value)}" aria-pressed="${active}">${content}</button>`;
		const watches = allViewings().filter(isWatch);
		// Anni (dal più recente) e mesi (da gennaio) in cui c'è almeno una visione; i mesi di tutti gli anni.
		const dates = watches.map(viewing => String(viewing.date || '')).filter(date => /^\d{4}-\d{2}/.test(date));
		const years = [...new Set(dates.map(date => date.slice(0, 4)))].sort().reverse();
		const months = [...new Set(dates.map(date => date.slice(5, 7)))].sort();
		const types = new Set(watches.map(viewing => (contentType(viewing.movie) === 'series' ? 'series' : 'movie')));
		const multi = (filter, values, label) => `
			<div class="user-filter" role="group" aria-label="${label}">
				${chip(filter, '', t('Tutti'), !filters[filter].length)}
				${values.map(([value, text]) => chip(filter, value, escapeHtml(text), filters[filter].includes(value))).join('')}
			</div>
		`;
		// Riga richiudibile: se ne apre una per volta (stesso `name`), e diary.js la lascia aperta quando ridisegna.
		const fold = (name, label, value, active, body) => `
			<details class="filter-fold" name="diary-filter" data-diary-fold="${name}">
				<summary><span>${label}</span><span class="filter-fold-value${active ? ' is-set' : ''}">${value}</span></summary>
				<div class="filter-fold-body">${body}</div>
			</details>
		`;
		const sort = sortOf(filters);
		const ascending = filters.order === 'asc';
		const direction = sort[ascending ? 'asc' : 'desc'];
		const type = DIARY_TYPES.find(([value]) => value === filters.type) || DIARY_TYPES[0];
		const rating = diaryRatingLabel(filters);
		return `
			<section class="filter-section">
				<h3 class="filter-label">${t('Ordina per')}</h3>
				<div class="user-filter" role="group" aria-label="${t('Ordina per')}">
					${availableSorts().map(item => chip('sort', item.sort, escapeHtml(item.label), item.sort === sort.sort)).join('')}
				</div>
				<button class="archive-order" type="button" data-diary-order aria-label="${escapeHtml(direction)} ${t('Inverti l’ordine')}" title="${t('Inverti l’ordine')}">${icon(ascending ? 'arrow_upward' : 'arrow_downward')}<span>${escapeHtml(direction.replace(/\.$/, ''))}</span></button>
			</section>
			<section class="filter-section">
				<h3 class="filter-label">${t('Filtra le visioni')}</h3>
				${types.size > 1 || filters.type ? fold('type', t('Tipo'), type[1], filters.type, `
					<div class="user-filter" role="group" aria-label="${t('Tipo')}">
						${DIARY_TYPES.map(([value, label]) => chip('type', value, label, filters.type === value)).join('')}
					</div>
				`) : ''}
				${fold('rating', t('Il tuo voto'), `<output id="diary-rating-value" for="diary-rating">${escapeHtml(votedLabel(filters))}</output>`, votedLabel(filters) !== t('Tutti'), `
					<div class="user-filter" role="group" aria-label="${t('Voto dato')}">
						${DIARY_VOTED.map(([value, label]) => chip('voted', value, label, filters.voted === value)).join('')}
					</div>
					<div class="vote-filter archive-rating-filter"${filters.voted === 'todo' ? ' hidden' : ''}>
						<input id="diary-rating" type="range" min="0" max="10" step="0.5" value="${diaryRatingSliderValue(filters)}" aria-label="${t('Il tuo voto')}" aria-valuetext="${escapeHtml(rating)}">
						<div class="pill-switch" role="group" aria-label="${t('Il cursore del voto indica')}">
							${RATING_MODES.map(({ mode, iconName, label }) => `<button class="pill-switch-option icon-only${filters.ratingMode === mode ? ' active' : ''}" type="button" data-diary-rating-mode="${mode}" aria-pressed="${filters.ratingMode === mode}" aria-label="${label}" title="${label}">${icon(iconName)}</button>`).join('')}
						</div>
					</div>
				`)}
				${months.length ? fold('period', t('Periodo'), escapeHtml(periodLabel(filters)), filters.years.length || filters.months.length, `
					${years.length > 1 ? multi('years', years.map(year => [year, year]), t('Anno')) : ''}
					${multi('months', months.map(month => [month, DIARY_MONTHS[Number(month) - 1]]), t('Mese'))}
				`) : ''}
			</section>
		`;
	}

	// Filtri attivi sopra l'elenco: una pillola per filtro con la X per toglierlo (diary.js, data-diary-clear).
	function activeFilterPills(filters, sort) {
		const pill = (name, content, label) => `
			<li><button class="archive-filter-pill" type="button" data-diary-clear="${name}" aria-label="${t('Togli il filtro: {label}', { label: escapeHtml(label) })}" title="${t('Togli il filtro')}">
				<span class="archive-filter-pill-text">${content}</span>${icon('close', 'archive-filter-pill-close')}
			</button></li>`;
		const order = filters.order === 'asc' ? 'asc' : 'desc';
		const type = DIARY_TYPES.find(([value]) => value && value === filters.type)?.[1];
		const voted = DIARY_VOTED.find(([value]) => value && value === filters.voted)?.[1];
		const month = value => DIARY_MONTHS[Number(value) - 1];
		const pills = [
			sort.sort !== 'date' || order === 'asc' ? pill('sort', escapeHtml(sort.short[order]), t('ordine: {order}', { order: lowerFirst(sort.short[order]) })) : '',
			...filters.years.map(year => pill(`years:${year}`, escapeHtml(year), t('anno {year}', { year }))),
			...filters.months.map(value => pill(`months:${value}`, escapeHtml(month(value)), lowerFirst(month(value)))),
			type ? pill('type', escapeHtml(type), lowerFirst(type)) : '',
			voted ? pill('voted', escapeHtml(voted), lowerFirst(voted)) : '',
			ratingLimited(filters) ? pill('rating', t('Voto {rating}', { rating: escapeHtml(lowerFirst(diaryRatingLabel(filters))) }), t('voto {rating}', { rating: lowerFirst(diaryRatingLabel(filters)) })) : ''
		].filter(Boolean);
		return pills.length ? `<ul class="archive-filter-pills" aria-label="${t('Filtri attivi')}">${pills.join('')}</ul>` : '';
	}

	// Con un filtro sul voto restano solo le visioni che ne hanno uno. Gli episodi non hanno voto: con quei filtri
	// spariscono, il voto alla serie si trova negli ordini per voto.
	function matchesFilters(viewing, filters, query, neverRated) {
		const { movie } = viewing;
		const date = String(viewing.date || '');
		if (query && ![movie.title, movie.other_titles, movie.director, movie.stars].some(value => String(value || '').toLocaleLowerCase('it').includes(query))) return false;
		if (filters.years.length && !filters.years.includes(date.slice(0, 4))) return false;
		if (filters.months.length && !filters.months.includes(date.slice(5, 7))) return false;
		if (filters.type && (contentType(movie) === 'series' ? 'series' : 'movie') !== filters.type) return false;
		if (filters.voted === 'todo') return !viewing.scope && neverRated.has(viewing.movieId);
		if (filters.voted === 'done' && !hasRating(viewing)) return false;
		if (!ratingLimited(filters)) return true;
		if (!hasRating(viewing)) return false;
		return filters.ratingMode === 'max' ? Number(viewing.rating) <= filters.maxRating : Number(viewing.rating) >= filters.minRating;
	}

	function renderDiaryRows() {
		const query = getDiaryQuery().trim().toLocaleLowerCase('it');
		const filters = currentFilters();
		const filtering = diaryFiltered(filters);
		const sort = sortOf(filters);
		const ascending = filters.order === 'asc';
		const neverRated = new Set(unratedViewings(allViewings()).map(viewing => viewing.movieId));
		// Per giorno: quello che si è visto, e il voto delle serie che hanno solo quello (importate dai voti di IMDb, o
		// votate senza segnare gli episodi), altrimenti dal diario mancherebbero. In classifica: i film e i voti alle
		// serie intere.
		const watched = new Set(allViewings().filter(isWatch).map(viewing => viewing.movieId));
		const listed = sort.sort === 'date'
			? viewing => isWatch(viewing) || (viewing.scope === 'series' && !watched.has(viewing.movieId))
			: viewing => !viewing.scope || viewing.scope === 'series';
		const viewings = allViewings().filter(viewing => listed(viewing) && matchesFilters(viewing, filters, query, neverRated));
		const pills = activeFilterPills(filters, sort);
		// Le righe arrivano a pezzi mentre si scorre (progressive.js); la chiave dice quando l'elenco è un altro.
		const key = JSON.stringify([filters, query]);
		if (!viewings.length) return pills + startList('diary', { key, sections: [] }) + emptyState(filtering ? t('Nessuna visione con questi filtri.') : t('Nessuna visione con questo titolo o regista.'));
		if (sort.sort !== 'date') return pills + renderRanking(viewings, sort, ascending, neverRated, filtering, key);
		const days = [];
		viewings.filter(viewing => viewing.date).forEach(viewing => {
			const last = days[days.length - 1];
			if (last && last.date === viewing.date) last.items.push(viewing);
			else days.push({ date: viewing.date, items: [viewing] });
		});
		const groups = days.map(day => ({ date: day.date, entries: groupEpisodes(day.items) }));
		// I film visti senza data (importati con la data del voto) stanno in fondo, in un gruppo a parte, in tutti e due i
		// versi, nell'ordine in cui sono entrati (quello del file importato: store.js importViewings).
		const undated = viewings.filter(viewing => !viewing.date)
			.sort((first, second) => String(first.createdAt || '').localeCompare(String(second.createdAt || '')));
		const found = groups.reduce((sum, day) => sum + day.entries.length, 0) + undated.length;
		const summary = filtering ? `<p class="archive-result-count">${tn(found, '{count} visione', '{count} visioni')}${groups.length ? ` ${tn(groups.length, 'in {count} giorno', 'in {count} giorni')}` : ''}${groups.length && undated.length ? ` ${t('e {count} senza data', { count: undated.length })}` : ''}</p>` : '';
		const sections = (ascending ? [...groups].reverse() : groups).map(day => ({
			open: count => `
				<article class="archive-entry" data-archive-entry="${escapeHtml(day.date)}-${day.entries.length}" style="--films: ${count}" data-list-section>
					<header class="archive-entry-head">
						<h2 class="archive-date${day.date === today() ? ' archive-date-today' : ''}"><time datetime="${escapeHtml(day.date)}">${escapeHtml(dayTitle(day.date))}</time></h2>
					</header>
					<div class="archive-films" data-rows>`,
			close: '</div></article>',
			items: day.entries,
			row: entry => (Array.isArray(entry) ? episodeDayRow(day.date, entry) : diaryRow(entry))
		}));
		if (undated.length) {
			sections.push({
				open: count => `
					<article class="archive-entry archive-undated" data-archive-entry="senza-data-${undated.length}" style="--films: ${count}" data-list-section>
						<header class="archive-entry-head">
							<h2 class="archive-date">${t('Senza data')}</h2>
							<p class="archive-ranking-note">${t('Visti, ma non si sa quando: la data, se te la ricordi, si aggiunge con la matita.')}</p>
						</header>
						<div class="archive-films" data-rows>`,
				close: '</div></article>',
				items: undated,
				row: viewing => diaryRow(viewing)
			});
		}
		return pills + summary + startList('diary', { key, sections });
	}

	// Nello stesso giorno gli episodi di una serie stanno in una riga sola, al posto della prima visione. Il resto non
	// cambia ordine.
	function groupEpisodes(items) {
		const groups = new Map();
		const entries = [];
		for (const viewing of items) {
			if (viewing.scope !== 'episodes') {
				entries.push(viewing);
				continue;
			}
			if (!groups.has(viewing.movieId)) {
				groups.set(viewing.movieId, []);
				entries.push(groups.get(viewing.movieId));
			}
			groups.get(viewing.movieId).push(viewing);
		}
		return entries;
	}

	// Valore su cui si ordina (null = in fondo, a parte). "Differenza da IMDb": il proprio voto meno quello di IMDb.
	function sortValue(viewing, sort) {
		if (!hasRating(viewing)) return null;
		if (sort === 'rating') return Number(viewing.rating);
		const imdb = imdbRating(viewing.movie);
		return imdb === null ? null : Number(viewing.rating) - imdb;
	}

	// Elenco unico ordinato per voto: in testa l'ordine, ogni riga con la posizione (a pari voto pari posizione) e il
	// giorno; in fondo, a parte, i titoli senza quel voto, dalla visione più recente.
	// In classifica un elenco solo: i titoli con il voto, poi (dopo il loro titoletto) quelli senza.
	function renderRanking(viewings, sort, ascending, neverRated, filtering, key) {
		const byDate = (first, second) => String(second.viewing.date || '').localeCompare(String(first.viewing.date || ''));
		const valued = viewings.map(viewing => ({ viewing, value: sortValue(viewing, sort.sort) }));
		const ranked = valued.filter(item => item.value !== null).sort((first, second) => (ascending ? first.value - second.value : second.value - first.value) || byDate(first, second));
		// Un film rivisto senza rivotarlo è già in classifica con il suo voto.
		const rest = valued.filter(item => item.value === null && (hasRating(item.viewing) || neverRated.has(item.viewing.movieId))).sort(byDate);
		let position = 0;
		ranked.forEach((item, index) => {
			if (!index || Math.abs(item.value - ranked[index - 1].value) > 1e-9) position = index + 1;
			item.position = position;
		});
		const found = ranked.length + rest.length;
		// Il titoletto dei titoli senza voto è una riga anche lui, così arriva al suo posto quando si scorre.
		const items = [...ranked, ...(rest.length ? [{ heading: sort.empty }] : []), ...rest.map(item => ({ ...item, position: 0 }))];
		return `
			${filtering ? `<p class="archive-result-count">${tn(found, '{count} visione', '{count} visioni')}</p>` : ''}
			${startList('diary', {
				key,
				sections: [{
					open: `
						<article class="archive-entry archive-ranking">
							<header class="archive-entry-head">
								<h2 class="archive-date">${escapeHtml(sort.label)}</h2>
								<p class="archive-ranking-note">${escapeHtml(sort[ascending ? 'asc' : 'desc'])}</p>
							</header>
							<div class="archive-films" data-rows>`,
					close: '</div></article>',
					items,
					row: item => (item.heading ? `<h3 class="archive-ranking-rest">${escapeHtml(item.heading)}</h3>` : diaryRow(item.viewing, rankingLine(item, sort, item.position)))
				}]
			})}
		`;
	}

	// Righe sotto il titolo in classifica: "1° · 21 dicembre 2026" e, per la differenza, "IMDb 7,4 +1,1 rispetto a IMDb"
	// (verde se ti è piaciuto di più, rosso se di meno).
	function rankingLine({ viewing, value }, sort, position) {
		const parts = [];
		if (position) parts.push(`<span class="archive-rank">${t('{position}°', { position })}</span>`);
		parts.push(`<span>${escapeHtml(viewingDay(viewing.date))}</span>`);
		const line = `<p class="archive-ranking-line">${parts.join('<span class="archive-ranking-dot" aria-hidden="true">·</span>')}</p>`;
		if (sort.sort !== 'gap' || value === null) return line;
		const gap = Math.abs(value) >= 0.05
			? `<span class="archive-gap ${value > 0 ? 'up' : 'down'}">${value > 0 ? '+' : '−'}${ratingNumber(Math.abs(value).toFixed(1))}</span>`
			: `<span class="archive-gap">${t('uguale')}</span>`;
		return `${line}<p class="archive-ranking-line archive-ranking-vote">IMDb <strong>${ratingNumber(imdbRating(viewing.movie))}</strong> ${gap}</p>`;
	}

	// Una visione: locandina, titolo, regista, voto e inizio della nota. Toccando la riga si apre la
	// scheda, toccando il voto (o la nota) la visione per intero; la penna la modifica.
	function diaryRow(viewing, line = '') {
		const { movie } = viewing;
		// Della nota solo il testo, con gli a capo diventati spazi: nel diario se ne vede una riga.
		const notes = sanitizeNotes(viewing.notes).text.replace(/\s+/g, ' ').trim();
		const what = t('la visione di {title} {day}', { title: movie.title, day: ofViewingDay(viewing.date) });
		return `
			<article class="archive-film-row diary-row" data-movie-row="${escapeHtml(movie.id)}">
				${moviePosterButton(movie, 'archive-film-poster')}
				<div class="archive-film-copy">
					<h3 class="archive-film-title">${escapeHtml(movieName(movie))}${labelHtml(viewing.label)}</h3>
					${line}
					${movieDetails(movie)}
					<button class="review-summary review-summary-button viewing-read" data-viewing-id="${escapeHtml(viewing.id)}" type="button" aria-label="${t('Leggi {what}', { what: escapeHtml(what) })}${viewing.rating ? `: ${escapeHtml(formatSpipe(viewing.rating))}` : ''}">${ratingSummary(viewing.rating)}</button>
					${notes ? `<p class="diary-notes viewing-read" data-viewing-id="${escapeHtml(viewing.id)}">${escapeHtml(notes)}</p>` : ''}
				</div>
				<div class="archive-film-actions">${editButton(viewing)}</div>
			</article>
		`;
	}

	// La penna di una visione: "+" del voto se non ne ha, matita se ne ha uno; un pallino se c'è una bozza non salvata.
	function editButton(viewing) {
		const { movie } = viewing;
		// Una serie vista "come un film": prima di tutto, quali episodi (episode-picker.js).
		if (viewing.needsEpisodes) {
			return `<button class="icon-button small resolve-episodes" data-viewing-id="${escapeHtml(viewing.id)}" type="button" aria-label="${escapeHtml(viewing.date ? t('Quali episodi di {title} hai visto il {date}?', { title: movie.title, date: formatDate(viewing.date) }) : t('Quali episodi di {title} hai visto?', { title: movie.title }))}" title="${t('Quali episodi?')}">${icon('playlist_add_check')}</button>`;
		}
		const draft = hasViewingDraft(viewing.id);
		const rated = hasRating(viewing);
		const label = `${t(rated ? 'Modifica la visione di {title} {day}' : 'Vota la visione di {title} {day}', { title: movie.title, day: ofViewingDay(viewing.date) })}${draft ? t(' (bozza non salvata)') : ''}`;
		return `<button class="icon-button small review-toggle viewing-edit${draft ? ' has-review-draft' : ''}" data-viewing-id="${escapeHtml(viewing.id)}" type="button" aria-label="${escapeHtml(label)}" title="${rated ? t('Modifica') : t('Vota')}${draft ? t(' (bozza non salvata)') : ''}">${icon(rated ? 'edit' : 'add_comment')}</button>`;
	}

	// Un giorno di episodi di una serie: quali e quanti. La matita apre il giorno (diary.js): la data per tutti, o
	// toglierli dal diario. Voti e note sono della stagione e della serie, nella scheda.
	function episodeDayRow(date, viewings) {
		const { movie } = viewings[0];
		const episodes = viewings.flatMap(viewing => viewing.episodes || []);
		const count = tn(episodes.length, '{count} episodio', '{count} episodi');
		return `
			<article class="archive-film-row diary-row diary-episodes-row" data-movie-row="${escapeHtml(movie.id)}">
				${moviePosterButton(movie, 'archive-film-poster')}
				<div class="archive-film-copy">
					<h3 class="archive-film-title">${escapeHtml(movieName(movie))}</h3>
					<p class="diary-episodes-label" title="${escapeHtml(formatEpisodes(episodes, movie.seasons))}">${escapeHtml(episodesSummary(episodes))}</p>
					<p class="diary-meta">${escapeHtml(count)}</p>
				</div>
				<div class="archive-film-actions">
					<button class="icon-button small diary-day-edit" data-movie-id="${escapeHtml(movie.id)}" data-date="${escapeHtml(date)}" type="button" aria-label="${t('Modifica gli episodi di {title} del {date}', { title: escapeHtml(movie.title), date: escapeHtml(formatDate(date)) })}" title="${t('Modifica')}">${icon('edit')}</button>
				</div>
			</article>
		`;
	}

	// Il campo in comune dei due moduli: la data, mai nel futuro.
	// `clearable`: la data si può togliere ("Nessuna data" nel calendario) per un film visto chissà quando; non per gli
	// episodi, che hanno sempre il loro giorno.
	const dateField = ({ id, date, clearable = false }) => `
		<div class="form-grid">
			<div class="field full date-field">
				<label for="${id}-date-button">${t('Data')}</label>
				${datePickerField({ id: `${id}-date`, name: 'date', value: date, max: today(), today: today(), clearable, placeholder: clearable ? t('Senza data: non ricordo quando') : t('Scegli il giorno') })}
			</div>
		</div>
	`;
	// Se il modulo era rimasto a metà (review-drafts.js) lo si dice in cima, con il modo di tornare com'era.

	// Un giorno di episodi di una serie (dal diario o dal diario della serie, diary.js): la data vale per tutti gli
	// episodi di quel giorno. `draft`: i campi rimasti da salvare.
	function renderEpisodeDayForm({ movie, date, viewings, draft = null }) {
		const episodes = viewings.flatMap(viewing => viewing.episodes || []).sort((first, second) => first.s - second.s || first.e - second.e);
		const list = episodes.map(episode => `<li>${escapeHtml(viewingLabel({ scope: 'episodes', episodes: [episode] }, movie.seasons))}</li>`).join('');
		const count = tn(episodes.length, 'questo episodio', 'questi {count} episodi');
		return `
			<form class="review-form viewing-form episode-day-form" data-episode-day-form data-draft-key="day:${escapeHtml(movie.id)}:${escapeHtml(date)}" data-movie-id="${escapeHtml(movie.id)}" data-date="${escapeHtml(date)}" novalidate>
				${draftNotice(draft)}
				<p class="viewing-form-title">${escapeHtml(movieName(movie))}${labelHtml(formatDate(date))}</p>
				<ul class="episode-day-list">${list}</ul>
				${dateField({ id: 'episode-day', date: draft?.fields?.date || date })}
				<p class="help-text">${t('Voti e note della serie stanno nella sua scheda: il voto alle stagioni, alla serie e la nota.')}</p>
				${formActions}
				<div class="viewing-delete-zone">
					<button class="text-button episode-day-delete" type="button">${icon('delete')}<span>${t('Togli dal diario {what}', { what: escapeHtml(count) })}</span></button>
					<p class="help-text">${t('Tornano da vedere.')}</p>
				</div>
			</form>
		`;
	}

	// Una visione in sola lettura (diary.js): data, voto e note per intero, con la matita per modificarla.
	function renderViewingSummary(viewing) {
		const { movie } = viewing;
		const notes = sanitizeNotes(viewing.notes).html;
		return `
			<article class="viewing-summary">
				<button class="icon-button viewing-summary-edit" data-viewing-id="${escapeHtml(viewing.id)}" type="button" aria-label="${t('Modifica questa visione')}" title="${t('Modifica')}">${icon('edit')}</button>
				<div class="viewing-summary-head">
					${poster(movie, 'movie-poster')}
					<div>
						<p class="viewing-form-title">${escapeHtml(movieName(movie))}${labelHtml(viewing.label)}</p>
						<p class="viewing-summary-date">${escapeHtml(viewingDay(viewing.date))}</p>
					</div>
				</div>
				<div class="viewing-summary-rating">${viewing.rating
					? `<span class="cat-rating" aria-hidden="true">${catCells(Number(viewing.rating))}</span><strong>${escapeHtml(ratingNumber(viewing.rating))}</strong><span class="visually-hidden">${escapeHtml(formatSpipe(viewing.rating))}</span>`
					: `<span class="cat-rating" aria-hidden="true">${catCells(0)}</span><span class="help-text">${t('Senza voto')}</span>`}</div>
				${notes ? `<div class="review-content viewing-summary-notes">${notes}</div>` : `<p class="help-text">${t('Nessuna nota.')}</p>`}
			</article>
		`;
	}

	// "I miei voti" nella scheda del titolo: tutte le visioni, dalla più recente, con la media se sono più di una.
	// "Segna come visto" sta sotto l'Hypometro (movie-info.js); le serie hanno tutto nella sezione Episodi (series-ui.js).
	function renderMyViewings(movie) {
		const { list, average, ratedCount } = viewingsOf(getData(), movie.id);
		if (!list.length || contentType(movie) === 'series') return '';
		const rounded = average === null ? null : Math.round(average * 2) / 2;
		const summary = ratedCount > 1
			? `<p class="my-viewings-average">${t('Media {rating} · {count} visioni', { rating: escapeHtml(formatSpipe(rounded)), count: list.length })}</p>`
			: list.length > 1 ? `<p class="my-viewings-average">${tn(list.length, '{count} visione', '{count} visioni')}</p>` : '';
		return `
			<h3 id="movie-info-viewings-title" class="section-title">${t('I miei voti')}</h3>
			${summary}
			<ul class="my-viewings">
				${list.map(viewing => myViewingItem(viewing)).join('')}
			</ul>
		`;
	}

	// Una visione nella lista di "I miei voti": toccandola si legge per intero, e da lì si modifica.
	function myViewingItem(viewing) {
		const notes = sanitizeNotes(viewing.notes).text;
		return `
			<li class="my-viewing-item">
				<button class="my-viewing viewing-read" type="button" data-viewing-id="${escapeHtml(viewing.id)}" aria-label="${t('Leggi la visione {day}', { day: escapeHtml(ofViewingDay(viewing.date)) })}${viewing.rating ? `: ${escapeHtml(formatSpipe(viewing.rating))}` : ''}">
					<span class="my-viewing-date">${escapeHtml(viewingDay(viewing.date))}</span>
					<span class="review-summary">${ratingSummary(viewing.rating)}</span>
					${notes ? `<span class="my-viewing-notes">${escapeHtml(notes.length > 140 ? `${notes.slice(0, 140).trim()}…` : notes)}</span>` : ''}
				</button>
				${editButton(viewing)}
			</li>
		`;
	}

	// Modulo della visione (nuova o da modificare) nel foglio del diario. Lo slider dei gatti e l'editor delle note sono
	// quelli delle recensioni del sito (review-editor.js), con il voto facoltativo. `draft`: quello che era rimasto da
	// salvare, al posto dei valori salvati.
	function renderViewingForm({ movie, viewing = null, inWatchlist = false, draft = null }) {
		const fields = draft?.fields || {};
		const rating = Number(fields.rating ?? viewing?.rating ?? 0) || 0;
		const id = viewing ? escapeHtml(viewing.id) : 'new';
		const content = sanitizeNotes(draft?.content ?? viewing?.notes ?? '').html;
		return `
			<form class="review-form viewing-form" data-review-form="${escapeHtml(movie.id)}" data-viewing-form data-draft-key="${viewing ? id : `new:${escapeHtml(movie.id)}`}"${viewing ? ` data-viewing-id="${id}"` : ''} novalidate>
				${draftNotice(draft)}
				<p class="viewing-form-title">${escapeHtml(movieName(movie))}${labelHtml(viewing?.label || '')}</p>
				<fieldset class="review-rating">
					<legend id="viewing-rating-label-${id}">${t('Il tuo voto <span>(facoltativo)</span>')}</legend>
					<input type="hidden" name="rating" value="${rating || ''}">
					<div class="rating-slider cat-rating" data-rating-slider role="slider" tabindex="0"
						aria-labelledby="viewing-rating-label-${id}" aria-valuemin="0.5" aria-valuemax="10"
						${rating ? `aria-valuenow="${rating}" aria-valuetext="${escapeHtml(formatSpipe(rating))}"` : `aria-valuetext="${t('Nessun voto')}"`}>${catCells(rating)}</div>
					<div class="rating-row">
						<output class="review-rating-output">${rating ? formatSpipe(rating) : t('Seleziona un punteggio da mezza spipa a dieci spipe')}</output>
						<button class="text-button viewing-clear-rating" type="button"${rating ? '' : ' hidden'}>${t('Togli il voto')}</button>
					</div>
				</fieldset>
				${dateField({ id: `viewing-${id}`, date: 'date' in fields ? fields.date : viewing ? viewing.date || '' : today(), clearable: true })}
				${richEditor({ label: t('Note <span>(facoltative)</span>'), toolbarLabel: t('Formattazione delle note'), textLabel: t('Note sulla visione'), content })}
				${!viewing && inWatchlist ? `
					<label class="viewing-remove-watchlist">
						<span>${t('Togli dalla watchlist')}</span>
						<input class="switch" name="removeFromWatchlist" type="checkbox" role="switch" checked>
					</label>
				` : ''}
				${formActions}
				${viewing ? deleteZone(viewing) : ''}
			</form>
		`;
	}

	// "Elimina" cancella tutta la visione, non solo la nota: sta in fondo, separato da Salva e Annulla, e dice
	// esattamente cosa toglie dal diario.
	function deleteZone(viewing) {
		const date = ofViewingDay(viewing.date);
		const [label, help, question] = viewing.scope === 'season' || viewing.scope === 'series'
			? [t('Elimina questo voto'), t('Toglie dal diario il voto con la sua nota.'), t('Eliminare questo voto dal diario, con la sua nota?')]
			: [t('Elimina questa visione dal diario'), t('Toglie dal diario tutta la visione {day}, con voto e note.', { day: date }), t('Eliminare dal diario la visione {day}, con voto e note?', { day: date })];
		return `
			<div class="viewing-delete-zone">
				<button class="text-button viewing-delete" type="button" data-confirm="${escapeHtml(question)}">${icon('delete')}<span>${escapeHtml(label)}</span></button>
				<p class="help-text">${escapeHtml(help)} ${t('Per cancellare solo la nota, svuotala e salva.')}</p>
			</div>
		`;
	}

	// Editor di testo formattato delle note: barra degli strumenti, area di testo e contatore (20.000 caratteri).
	// `label` è HTML già sicuro; i comandi sono gestiti in review-editor.js.
	function richEditor({ label, toolbarLabel, textLabel, content = '' }) {
		return `
			<div class="review-editor-wrap">
				<span class="review-editor-label">${label}</span>
				<div class="review-toolbar" role="toolbar" aria-label="${toolbarLabel}">
					<button type="button" data-review-format="bold" aria-label="${t('Grassetto')}" title="${t('Grassetto')}">${icon('format_bold')}</button>
					<button type="button" data-review-format="italic" aria-label="${t('Corsivo')}" title="${t('Corsivo')}">${icon('format_italic')}</button>
					<button type="button" data-review-format="strikeThrough" aria-label="${t('Barrato')}" title="${t('Barrato')}">${icon('strikethrough_s')}</button>
					<button type="button" data-review-format="formatBlock" data-review-value="blockquote" aria-label="${t('Citazione')}" title="${t('Citazione')}">${icon('format_quote')}</button>
					<button type="button" data-review-format="insertUnorderedList" aria-label="${t('Elenco puntato')}" title="${t('Elenco puntato')}">${icon('format_list_bulleted')}</button>
					<button type="button" data-review-format="insertOrderedList" aria-label="${t('Elenco numerato')}" title="${t('Elenco numerato')}">${icon('format_list_numbered')}</button>
					<button type="button" data-review-format="createLink" aria-label="${t('Inserisci link esterno')}" title="${t('Inserisci link esterno')}">${icon('link')}</button>
				</div>
				<div class="review-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${textLabel}" data-review-editor>${content}</div>
				<p class="review-character-count" aria-live="polite">${t('0 / 20.000 caratteri')}</p>
			</div>
		`;
	}

	return { editButton, renderDiary, renderDiaryFilters, renderDiaryRows, renderEpisodeDayForm, renderMyViewings, renderViewingForm, renderViewingSummary, richEditor };
}
