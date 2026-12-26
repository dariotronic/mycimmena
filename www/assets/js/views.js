// Le viste dell'app, in HTML: Home, Randomizer e Watchlist stanno qui, il diario in diary-view.js, Impostazioni e
// Informazioni in settings-view.js. createViews le mette insieme. Solo disegno: stato ed eventi stanno negli altri moduli.
import { pageHeader } from './components.js';
import { icon } from './icons.js';
import { formatHype, HYPE_TITLE, hypeLevel, watchlistVotes } from './hype.js';
import { DEFAULT_DRAW_FILTERS, drawChances, formatChance, matchesVotes } from './draw.js';
import { catCell, catCells, ratingNumber } from './cats.js';
import { datePickerField } from './date-picker.js';
import { createDiaryViews, unratedViewings } from './diary-view.js';
import { createSettingsViews } from './settings-view.js';
import { isBirthday } from './profile.js';
import { isNativeApp } from './web-app.js';
import { renderWatchingRow } from './series-ui.js';
import { episodesSummary, formatEpisode } from './series.js';
import { soundEnabled } from './slot-sounds.js';
import { startList } from './progressive.js';
import { t, tn, locale } from './i18n.js';

export { catCell, catCells };

// Locandine nel carosello della Home ("I più attesi" o "Da vedere").
export const HOME_CAROUSEL = 8;

// Ordinamenti della watchlist: le icone delle linguette (sprite in index.html, disegnate per il Club) si cambiano qui;
// `label` è il nome letto dagli screen reader e mostrato passando il mouse. Per l'Hypometro il secchiello di popcorn.
export const SORT_FIELDS = Object.freeze([
	{ field: 'added', icon: 'sort_added', label: t('Aggiunto') },
	{ field: 'title', icon: 'sort_title', label: t('Titolo') },
	{ field: 'year', icon: 'sort_year', label: t('Anno') },
	{ field: 'votes', icon: 'sort_votes', label: t('Hype') }
]);

export function createViews(context) {
	const {
		getData,
		getMeetingDraft = () => null,
		getMovieSearchMode,
		getMovieSort,
		getOmdbQuery,
		getRandomizerState,
		getSelectedMovieId,
		getWatchlistMobileCardsPerRow = () => 3,
		getWatchlistQuery,
		getWatchlistType,
		getWatchlistVotesFilter = () => ({ votesMode: 'min', minVotes: 0, maxVotes: null }),
		getWatchlistMyVote = () => '',
		getWatchlistView = () => 'list',
		random = Math.random,
		contentType,
		emptyState,
		escapeHtml,
		formatDate,
		infoButton,
		meetingMovies,
		movieDetails,
		movieName,
		poster,
		selectableMovies,
		titleWithInfo,
		today
	} = context;
	function moviePosterButton(movie, className, extraClass = '') {
		const buttonClass = ['movie-poster-trigger', extraClass].filter(Boolean).join(' ');
		return `<button class="${buttonClass}" data-movie-id="${escapeHtml(movie.id)}" type="button" aria-label="${t('Apri i dettagli di {title}', { title: escapeHtml(movie.title) })}">${poster(movie, className)}</button>`;
	}
	const diaryViews = createDiaryViews({ ...context, moviePosterButton });
	const settingsViews = createSettingsViews(context);

	// Una serie nella serata: da quale episodio si riprende (o che si comincia).
	function seriesNextLine(movie) {
		if (movie.type !== 'series') return '';
		const { next, seen } = getData().seriesOf?.(movie.id) || {};
		if (!next) return '';
		return `<p class="meeting-series-next">${escapeHtml(seen ? t('Si riprende da {episode}', { episode: formatEpisode(next) }) : t('Si comincia da {episode}', { episode: formatEpisode(next) }))}</p>`;
	}

	// Home: la prossima serata sul palco scuro, e sotto cosa c'è da vedere e da votare. La serata si modifica qui (matita):
	// la data diventa un campo, ogni titolo ha la croce per toglierlo. La bozza sta in meeting.js (getMeetingDraft),
	// così sopravvive ai ridisegni della pagina finché non si salva o si annulla.
	function renderHome() {
		const data = getData();
		const draft = getMeetingDraft();
		if (draft) return renderHomeEditor(draft);
		const page = (labelledBy, stage) => `
			<section class="home-view" aria-labelledby="${labelledBy}">
				${pageHeader(t('Home'), t('La prossima serata.'))}
				${renderBirthday(data)}
				${stage}
				${renderHomeExtras()}
			</section>
		`;
		const meeting = data.upcoming;
		if (!meeting) return page('home-title', emptyStage());
		if (meeting.date && meeting.date < today()) return page('past-meeting-title', pastStage(meeting));
		return page('home-title', meetingStage(meeting));
	}

	const backdrop = movie => (movie ? `<div class="home-hero-backdrop" aria-hidden="true">${poster(movie, 'home-hero-backdrop-img')}</div>` : '');
	const editMeetingButton = label => `
		<button class="icon-button" type="button" data-edit-meeting aria-label="${label}" title="${t('Modifica')}">
			${icon('edit')}
		</button>
	`;

	// Senza serata: lo stesso palco scuro, con l'invito a crearne una (o al Randomizer).
	const emptyStage = () => `
		<div class="home-hero home-hero-empty">
			<div class="home-eyebrow-row">
				<p class="eyebrow">${t('La prossima serata')}</p>
			</div>
			<div class="home-empty-copy">
				<span class="home-empty-icon" aria-hidden="true">${icon('event')}</span>
				<h2 id="home-title" class="display-title">${t('Nessuna serata in programma')}</h2>
				<p class="home-empty-text">${t('Scegli quando e cosa guardare: la serata compare qui.')}</p>
			</div>
			<div class="home-empty-actions">
				<button class="button" type="button" data-edit-meeting>${icon('add')}<span>${t('Nuova serata')}</span></button>
				<a class="button secondary" href="#prossimi">${icon('casino')}<span>Randomizer</span></a>
			</div>
		</div>
	`;

	function meetingStage(meeting) {
		const movies = meetingMovies(meeting);
		const movieRows = movies.length
			? movies.map((movie, index) => `
				<article class="home-film-row">
					${moviePosterButton(movie, 'home-movie-poster')}
					<div class="home-film-copy">
						${titleWithInfo(movie, `
							<h2${index === 0 ? ' id="home-title"' : ''} class="display-title">
								${escapeHtml(movieName(movie))}
							</h2>
						`)}
						${movieDetails(movie)}
						${seriesNextLine(movie)}
					</div>
				</article>
			`).join('')
			: `
				<article class="home-film-row">
					<button class="movie-poster-trigger" type="button" disabled aria-hidden="true"><div class="home-movie-poster placeholder">C</div></button>
					<h2 id="home-title" class="display-title">${t('Film da definire')}</h2>
				</article>
			`;
		return `
			<div class="home-hero">
				${backdrop(movies[0])}
				<div class="home-eyebrow-row">
					<p class="eyebrow">${t('La prossima serata')}</p>
					<button id="share-home" class="icon-button" type="button" aria-label="${t('Condividi la prossima serata')}" title="${t('Condividi')}">
						${icon('share')}
					</button>
					${meeting.date ? `
						<button id="calendar-home" class="icon-button" type="button" aria-label="${t('Aggiungi la prossima serata al calendario')}" title="${t('Aggiungi al calendario')}">
							${icon('event_available')}
						</button>
					` : ''}
					${editMeetingButton(t('Modifica la prossima serata'))}
				</div>
				<div class="home-details">
					<div>
						<span class="detail-label">
							${icon('event', 'detail-icon')}
							<span class="visually-hidden">${t('Quando')}</span>
						</span>
						<span class="detail-value">${escapeHtml(formatDate(meeting.date) || t('Data da definire'))}</span>
					</div>
				</div>
				<div class="home-film-list">${movieRows}</div>
			</div>
		`;
	}

	// Serata con la data già passata: si chiede com'è andata. "Segna come vista" mette i titoli nel diario
	// (meeting.js), "Non si è fatta" cancella la serata e lascia i titoli in watchlist; la matita la sposta.
	function pastStage(meeting) {
		const movies = meetingMovies(meeting);
		return `
			<div class="home-hero past-meeting">
				${backdrop(movies[0])}
				<div class="home-eyebrow-row">
					<p class="eyebrow">${t('Serata del {date}', { date: escapeHtml(formatDate(meeting.date)) })}</p>
					${editMeetingButton(t('Modifica la serata'))}
				</div>
				<h2 id="past-meeting-title" class="display-title">${t('Com’è andata?')}</h2>
				${movies.length ? `<ul class="past-meeting-titles">${movies.map(movie => `<li>${escapeHtml(movieName(movie))}</li>`).join('')}</ul>` : ''}
				<p class="help-text">${movies.length
					? tn(movies.length, 'Con «Segna come vista» il titolo va nel diario, dove puoi dare il voto.', 'Con «Segna come vista» i {count} titoli vanno nel diario, dove puoi dare i voti.')
					: t('Non c’erano titoli in programma.')}</p>
				<div class="button-row">
					${movies.length ? `<button id="complete-meeting" class="button" type="button">${icon('task_alt')}<span>${t('Segna come vista')}</span></button>` : ''}
					<button id="clear-meeting" class="button secondary" type="button">${t('Non si è fatta')}</button>
				</div>
			</div>
		`;
	}

	// Il giorno del compleanno (PIANO.md, §12): auguri in Home e il film del cuore "da riguardare". Solo nell'APK: la
	// versione web, che non ha notifiche, non chiede il compleanno (PIANO.md, §20), e uno arrivato da un backup resta
	// nei dati senza farsi vedere.
	function renderBirthday(data) {
		if (!isNativeApp() || !isBirthday(data.profile?.birthday, today())) return '';
		const name = data.profile?.name ? escapeHtml(data.profile.name) : '';
		const favorite = data.favorite ? `<p class="help-text">${t('Per festeggiare: {title}, il tuo film del cuore?', { title: escapeHtml(movieName(data.favorite)) })}</p>` : '';
		return `<div class="birthday-banner" role="status"><p class="birthday-title">${name ? t('🎂 Buon compleanno, {name}!', { name }) : t('🎂 Buon compleanno!')}</p>${favorite}</div>`;
	}

	// Scelte a caso della Home: tre film visti e mai votati ("Da votare") e, senza voti nell'Hypometro, otto titoli della
	// watchlist ("Da vedere"). Si scelgono di nuovo ogni volta che si arriva sulla Home (resetHomePicks, a ogni cambio di
	// pagina in script.js). Finché si resta sulla pagina la scelta non cambia agli altri render (un voto dato, locandine
	// arrivate in sottofondo): un titolo che esce (votato, visto, tolto) lascia il posto a un altro.
	let homeTodoIds = null;
	let homeWatchIds = null;
	function resetHomePicks() {
		homeTodoIds = null;
		homeWatchIds = null;
	}
	// Fino a `count` id a caso tra `ids`, tenendo, nello stesso ordine, quelli già scelti che ci sono ancora.
	function keepOrPick(previous, ids, count) {
		const available = new Set(ids);
		const picked = (previous || []).filter(id => available.has(id)).slice(0, count);
		const rest = [...available].filter(id => !picked.includes(id));
		while (picked.length < count && rest.length) picked.push(rest.splice(Math.floor(random() * rest.length), 1)[0]);
		return picked;
	}
	function pickHomeTodo(candidates) {
		homeTodoIds = keepOrPick(homeTodoIds, candidates.map(viewing => viewing.movieId), 3);
		return candidates.filter(viewing => homeTodoIds.includes(viewing.movieId));
	}
	function pickHomeWatch(movies) {
		const byId = new Map(movies.map(movie => [movie.id, movie]));
		homeWatchIds = keepOrPick(homeWatchIds, movies.map(movie => movie.id), HOME_CAROUSEL);
		return homeWatchIds.map(id => byId.get(id));
	}

	// Home, sotto la serata: prima le serie in corso (a portata di dito, per segnare il prossimo episodio), poi i più
	// attesi della watchlist (Hypometro; senza voti, otto titoli a caso), tre film visti ancora da votare e le ultime
	// visioni. Toccando una riga si apre la scheda (data-movie-row, movie-info.js).
	function renderHomeExtras() {
		const data = getData();
		const sections = [];
		const watching = renderWatching();
		if (watching) sections.push(watching);
		const byAdded = (first, second) => (second.added_at || '').localeCompare(first.added_at || '');
		const voted = (data.movies || []).filter(movie => watchlistVotes(movie).total);
		const awaited = voted.length
			? voted.sort((first, second) => watchlistVotes(second).total - watchlistVotes(first).total || byAdded(first, second)).slice(0, HOME_CAROUSEL)
			: pickHomeWatch(data.movies || []);
		if (awaited.length) {
			sections.push(homeSection(voted.length ? t('I più attesi') : t('Da vedere'), awaited.map(movie => homePosterCard(movie, voteMarker(movie))).join(''), '#lista', t('Watchlist'), 'carousel'));
		}
		// I film visti senza data (importati) non sono né da votare adesso né recenti: stanno nel diario, in fondo.
		const todo = pickHomeTodo(unratedViewings(data.viewings).filter(viewing => viewing.date));
		if (todo.length) {
			sections.push(homeSection(t('Da votare'), todo.map(viewing => homeMiniRow(viewing.movie, escapeHtml(formatDate(viewing.date)), diaryViews.editButton(viewing))).join(''), '#diario', t('Diario')));
		}
		// Un titolo visto più volte (o una serie, episodio dopo episodio) compare una volta sola, con l'ultima visione;
		// quelli già in "Da votare" non si ripetono.
		const seen = new Set(todo.map(viewing => viewing.movieId));
		const recent = (data.viewings || [])
			.filter(viewing => viewing.date && (!viewing.scope || viewing.scope === 'episodes') && !seen.has(viewing.movieId) && seen.add(viewing.movieId))
			.slice(0, 3);
		if (recent.length) {
			sections.push(homeSection(t('Visti di recente'), recent.map(viewing => {
				const parts = [
					viewing.rating ? `<span class="home-mini-score">${catCell('full')}${ratingNumber(viewing.rating)}</span>` : '',
					viewing.scope === 'episodes' ? escapeHtml(episodesSummary(viewing.episodes || [])) : '',
					escapeHtml(formatDate(viewing.date))
				].filter(Boolean);
				return homeMiniRow(viewing.movie, parts.join(' · '));
			}).join(''), '#diario', t('Diario')));
		}
		return sections.length ? `<div class="home-extras">${sections.join('')}</div>` : '';
	}
	function homeSection(title, rows, href, linkText, variant = 'list') {
		return `
			<section class="home-section${variant === 'carousel' ? ' home-section-carousel' : ''}">
				<div class="home-section-head">
					<h2 class="home-section-title">${escapeHtml(title)}</h2>
					<a class="home-section-link" href="${href}">${escapeHtml(linkText)}</a>
				</div>
				<div class="${variant === 'carousel' ? 'home-carousel' : 'home-mini-list'}"${variant === 'carousel' ? ` data-keep-scroll="home-${escapeHtml(href.slice(1))}"` : ''}>${rows}</div>
			</section>
		`;
	}
	// Carosello orizzontale di locandine (I più attesi): la locandina grande con l'emoji dell'Hypometro in una bolla sopra,
	// sotto il titolo su due righe al massimo (sempre due righe di spazio, così le locandine restano allineate).
	function homePosterCard(movie, badge) {
		return `
			<article class="home-poster-card" data-movie-row="${escapeHtml(movie.id)}">
				<div class="home-poster-card-poster">
					${moviePosterButton(movie, 'home-poster-card-img')}
					${badge ? `<span class="home-poster-card-badge">${badge}</span>` : ''}
				</div>
				<h3 class="home-poster-card-title">${escapeHtml(movieName(movie))}</h3>
			</article>
		`;
	}
	function homeMiniRow(movie, meta, action = '') {
		return `
			<article class="home-mini-row" data-movie-row="${escapeHtml(movie.id)}">
				${moviePosterButton(movie, 'home-mini-poster')}
				<div class="home-mini-copy">
					<h3 class="home-mini-title">${escapeHtml(movieName(movie))}</h3>
					<p class="home-mini-meta">${meta}</p>
				</div>
				${action ? `<div class="home-mini-action">${action}</div>` : ''}
			</article>
		`;
	}

	// "Stai guardando" (Home e Watchlist): serie in corso o in pausa, con il pulsante per segnare il prossimo episodio.
	function renderWatching(watching = getData().watching || []) {
		if (!watching.length) return '';
		return `
			<section class="home-section watching" aria-labelledby="watching-title">
				<div class="home-section-head"><h2 id="watching-title" class="home-section-title">${t('Stai guardando')}</h2></div>
				<div class="home-mini-list">${watching.map(item => renderWatchingRow(item, { poster })).join('')}</div>
			</section>
		`;
	}

	// Serata in modifica, nuova o già salvata: lo stesso palco scuro della Home in lettura (sfondo con la prima
	// locandina), con la data come campo, i titoli in programma con la croce per toglierli e in fondo le azioni con
	// il loro nome: salva e, per una serata già salvata, segnala come vista o eliminala (con conferma, meeting.js).
	// La croce in alto esce senza salvare. I titoli si aggiungono dalla Watchlist o dal Randomizer: la bozza della
	// data resta finché non si salva o si esce (meeting.js), anche passando da quelle pagine.
	function renderHomeEditor(draft) {
		const data = getData();
		const movies = meetingMovies(data.upcoming);
		const saved = Boolean(data.upcoming && (data.upcoming.date || movies.length));
		const movieRows = movies.map(movie => `
			<article class="home-film-row editing">
				<input type="hidden" name="movieIds" value="${escapeHtml(movie.id)}">
				${moviePosterButton(movie, 'home-movie-poster')}
				<div class="home-film-copy">
					<h3 class="meeting-film-title">${escapeHtml(movieName(movie))}</h3>
					${movieDetails(movie)}
					${seriesNextLine(movie)}
				</div>
				<button class="icon-button home-film-remove remove-scheduled-movie" data-movie-id="${escapeHtml(movie.id)}" type="button" aria-label="${t('Togli {title} dalla serata', { title: escapeHtml(movie.title) })}" title="${t('Togli dalla serata')}">
					${icon('close')}
				</button>
			</article>
		`).join('');
		const noMovies = `
			<div class="meeting-films-empty">
				<span class="meeting-films-empty-icon" aria-hidden="true">${icon('movie')}</span>
				<p>${t('<strong>Ancora nessun titolo.</strong> Aggiungili dalla Watchlist o estraili col Randomizer: la data scelta qui resta finché non salvi.')}</p>
				<div class="meeting-films-links">
					<a class="button secondary compact" href="#lista">${icon('playlist_add')}<span>${t('Watchlist')}</span></a>
					<a class="button secondary compact" href="#prossimi">${icon('casino')}<span>Randomizer</span></a>
				</div>
			</div>
		`;
		return `
			<section class="home-view home-editing" aria-labelledby="home-title">
				${pageHeader(t('Home'), t('La prossima serata.'))}
				<form id="meeting-form" class="home-hero meeting-form" autocomplete="off">
					${backdrop(movies[0])}
					<div class="home-eyebrow-row">
						<h2 id="home-title" class="eyebrow">${saved ? t('Modifica la serata') : t('Nuova serata')}</h2>
						<button id="cancel-meeting-edit" class="icon-button" type="button" aria-label="${t('Esci dalla modifica senza salvare')}" title="${t('Esci senza salvare')}">
							${icon('close')}
						</button>
					</div>
					<div class="meeting-fields">
						<div class="meeting-field">
							<label class="meeting-field-label" for="meeting-date-button">${icon('event', 'detail-icon')}<span>${t('Quando')}</span></label>
							${datePickerField({ id: 'meeting-date', name: 'date', value: draft.date || '', today: today(), placeholder: t('Scegli il giorno') })}
						</div>
						<p class="meeting-fields-note">${t('Si può lasciare vuota: in Home resta «da definire».')}</p>
					</div>
					<div class="meeting-films">
						<div class="meeting-films-head">
							<h3 class="meeting-films-title">${t('In programma')}</h3>
							${movies.length ? `<span class="meeting-films-count">${tn(movies.length, '{count} titolo', '{count} titoli')}</span>` : ''}
						</div>
						<div class="home-film-list">${movieRows || noMovies}</div>
					</div>
					<div class="meeting-form-actions">
						<button class="button meeting-save" type="submit">${icon('save')}<span>${t('Salva serata')}</span></button>
						${saved ? `
							<div class="meeting-form-manage">
								${movies.length ? `<button id="complete-meeting" class="button secondary compact" type="button">${icon('task_alt')}<span>${t('Segna come vista')}</span></button>` : ''}
								<button id="clear-meeting" class="button secondary compact meeting-delete" type="button">${icon('delete')}<span>${t('Elimina')}</span></button>
							</div>
						` : ''}
					</div>
				</form>
			</section>
		`;
	}

	// Randomizer: lo stato (film in gioco, opzioni, esclusi) arriva da randomizer.js; senza, si estrae fra tutti.
	const randomizerState = () => getRandomizerState?.() || {
		pool: selectableMovies(), weighted: false, filters: DEFAULT_DRAW_FILTERS, excludedCount: 0
	};
	const minVotesLabel = minVotes => (minVotes ? t('Almeno {level}', { level: hypeLevel(minVotes).emoji }) : t('Tutti'));
	// Hypometro massimo: null = tutti; altrimenti solo i titoli votati fino a quel livello.
	const maxVotesLabel = maxVotes => (maxVotes === null || maxVotes === undefined ? t('Tutti') : t('Fino a {rating}', { rating: hypeLevel(maxVotes).emoji }));
	// Un solo cursore per l'Hypometro, come minimo o come massimo (switch sotto il cursore). top: punteggio più alto.
	const votesFilterLabel = filters => (filters.votesMode === 'max' ? maxVotesLabel(filters.maxVotes) : minVotesLabel(filters.minVotes));
	// Lo stesso, a parole per gli screen reader: "Almeno «Volentieri»".
	const votesFilterText = filters => {
		const level = filters.votesMode === 'max' ? filters.maxVotes : filters.minVotes || null;
		return level === null || level === undefined ? t('Tutti') : t(filters.votesMode === 'max' ? 'Fino a «{label}»' : 'Almeno «{label}»', { label: hypeLevel(level).label });
	};
	// Modi del cursore: freccia in su = da quel livello in su (minimo), freccia in giù = fino a quel livello (massimo).
	const VOTES_MODES = [
		{ mode: 'min', iconName: 'arrow_upward', label: t('Minimo: da quel livello in su') },
		{ mode: 'max', iconName: 'arrow_downward', label: t('Massimo: fino a quel livello') }
	];
	const votesFilterActive = filters => filters.minVotes > 0 || (filters.maxVotes !== null && filters.maxVotes !== undefined);
	const votesSliderValue = (filters, top) => Math.min(filters.votesMode === 'max' ? (filters.maxVotes ?? top) : filters.minVotes, top);
	// Il pulsante dei filtri (mobile) risulta premuto se qualche opzione è diversa da quella di partenza.
	const randomizerFiltered = ({ weighted, filters }) => Boolean(filters.type || filters.minVotes > 0 || (filters.maxVotes !== null && filters.maxVotes !== undefined) || !weighted);

	function randomizerChip(filter, value, content, active, label = '') {
		return `<button class="user-filter-chip${active ? ' active' : ''}" type="button" data-randomizer-filter="${filter}" data-value="${escapeHtml(value)}" data-randomizer-control aria-pressed="${active}"${label ? ` aria-label="${escapeHtml(label)}"` : ''}>${content}</button>`;
	}

	// Opzioni prima di girare: tipo, Hypometro minimo o massimo e peso dei voti.
	// randomizer.js le sposta nel foglio "Opzioni" quando si apre.
	function randomizerOptions(movies, { weighted, filters }) {
		const maxVotes = Math.max(0, ...movies.map(movie => watchlistVotes(movie).total));
		const types = [['', t('Tutti')], ['movie', t('Film')], ['series', t('Serie TV')]];
		return `
			<section id="randomizer-options" class="randomizer-options" aria-label="${t('Opzioni dell’estrazione')}">
				<div class="randomizer-option">
					<p class="filter-label">${t('Tipo')}</p>
					<div class="user-filter" role="group" aria-label="${t('Tipo di contenuto')}">
						${types.map(([value, label]) => randomizerChip('type', value, label, filters.type === value)).join('')}
					</div>
				</div>
				${maxVotes ? `
					<div class="randomizer-option vote-filter randomizer-votes">
						<div class="vote-filter-head">
							<label class="filter-label" for="randomizer-votes">${escapeHtml(HYPE_TITLE)}</label>
							<div class="pill-switch" role="group" aria-label="${t('Il cursore dell’{title} indica il livello', { title: escapeHtml(HYPE_TITLE) })}">
								${VOTES_MODES.map(({ mode, iconName, label }) => `<button class="pill-switch-option icon-only${(filters.votesMode || 'min') === mode ? ' active' : ''}" type="button" data-votes-mode="${mode}" data-randomizer-control aria-pressed="${(filters.votesMode || 'min') === mode}" aria-label="${label}" title="${label}">${icon(iconName)}</button>`).join('')}
							</div>
						</div>
						<div class="vote-filter-control">
							<output id="randomizer-votes-value" for="randomizer-votes">${escapeHtml(votesFilterLabel(filters))}</output>
							<input id="randomizer-votes" type="range" min="0" max="${maxVotes}" step="1" value="${votesSliderValue(filters, maxVotes)}" data-randomizer-control
								aria-valuetext="${escapeHtml(votesFilterText(filters))}" aria-describedby="randomizer-votes-value">
						</div>
					</div>
				` : ''}
				<div class="randomizer-option">
					<p class="filter-label">${t('Calibrazione')}</p>
					<label class="randomizer-weighted">
						<input id="randomizer-weighted" class="switch" type="checkbox" role="switch" data-randomizer-control${weighted ? ' checked' : ''}>
						<span>${t('Pesa con l’{title}', { title: escapeHtml(HYPE_TITLE) })}<small>${t('Più voglia hai di vederlo, più spesso esce')}</small></span>
					</label>
				</div>
			</section>
		`;
	}

	// Sopra la slot: quanti titoli sono in gioco ed esclusi da ripristinare.
	function renderRandomizerCount() {
		const { pool, excludedCount } = randomizerState();
		const excludedText = excludedCount
			? ` · ${tn(excludedCount, '{count} escluso', '{count} esclusi')} <button id="restore-excluded" class="text-button" type="button" data-randomizer-control>${t('Ripristina')}</button>`
			: '';
		return pool.length
			? `${tn(pool.length, '<strong>{count}</strong> titolo in gioco', '<strong>{count}</strong> titoli in gioco')}${excludedText}`
			: `${t('Nessun titolo in gioco con queste opzioni')}${excludedText}`;
	}

	// Probabilità di ciascun film (barra proporzionale al più probabile), nel loro pannello: foglio dal
	// basso. Sopra, come pesa l'estrazione.
	function renderRandomizerOdds() {
		const { pool, weighted } = randomizerState();
		if (!pool.length) return `<p class="randomizer-odds-note">${t('Nessun titolo in gioco con queste opzioni.')}</p>`;
		const chances = drawChances(pool, weighted);
		const topChance = chances[0].chance || 1;
		const rows = chances.map(({ movie, chance }) => {
			const votes = watchlistVotes(movie);
			return `
				<li class="randomizer-odds-row" style="--bar: ${((chance / topChance) * 100).toFixed(1)}%">
					<span class="randomizer-odds-title">${escapeHtml(movieName(movie))}</span>
					<span class="randomizer-odds-votes" title="${escapeHtml(formatHype(votes.mine))}">${votes.mine === null ? '–' : escapeHtml(hypeLevel(votes.mine).emoji)}</span>
					<span class="randomizer-odds-chance">${formatChance(chance)}</span>
				</li>
			`;
		}).join('');
		const note = weighted
			? t('Pesata con l’{title}: a ogni livello in più un titolo esce il doppio delle volte.', { title: escapeHtml(HYPE_TITLE) })
			: t('Senza peso: tutti i titoli hanno la stessa probabilità.');
		return `
			<p class="randomizer-odds-note">${note}</p>
			<ol class="randomizer-odds-list">${rows}</ol>
		`;
	}

	function renderComingFilms() {
		const movies = selectableMovies();
		const state = randomizerState();
		const picked = movies.find(movie => movie.id === getSelectedMovieId());
		const header = pageHeader(t('Randomizer'), t('Scegli random il prossimo film!'));
		if (!movies.length) {
			return `${header}${emptyState(t('Tutti i film in watchlist sono già in programma o non ci sono titoli disponibili.'), t('Vai alla Watchlist'), '#lista')}`;
		}
		const soundLabel = soundEnabled() ? t('Spegni i suoni') : t('Accendi i suoni');
		// Una riga di sole icone con il dado grande al centro: a sinistra suoni ed escludi, a destra aggiungi e info.
		// I nomi restano in aria-label e tooltip.
		const spinLabel = picked ? t('Gira ancora') : t('Gira');
		const actions = `
			<div class="roulette-actions">
				<div class="roulette-actions-side start">
					<button id="roulette-sound" class="icon-button roulette-action" type="button" aria-pressed="${!soundEnabled()}" aria-label="${soundLabel}" title="${soundLabel}">
						${icon(soundEnabled() ? 'volume_up' : 'volume_off')}
					</button>
				${picked ? `
					<button id="exclude-picked" class="icon-button roulette-action" type="button" data-randomizer-control aria-label="${t('Escludi e rigira')}" title="${t('Escludi e rigira: il film resta in watchlist, è escluso solo fino al ricaricamento della pagina')}">
						${icon('close')}
					</button>
				` : ''}
				</div>
				<button id="choose-film" class="button icon-only roulette-spin" type="button" data-randomizer-control aria-label="${spinLabel}" title="${spinLabel}" ${state.pool.length ? '' : 'disabled'}>
					${icon('casino')}
				</button>
				<div class="roulette-actions-side end">
				${picked ? `
					<button id="add-picked" class="icon-button roulette-action" type="button" data-randomizer-control aria-label="${t('Aggiungi alla serata')}" title="${t('Aggiungi alla serata')}">
						${icon('add')}
					</button>
				` : ''}
				${picked ? infoButton(picked).replace('icon-button small movie-info-trigger', 'icon-button roulette-action movie-info-trigger') : ''}
				</div>
			</div>
		`;
		// Rullo: a riposo mostra il film estratto (o un punto di domanda); durante il giro randomizer.js lo riempie.
		const reelItem = picked
			? `<div class="reel-item">${moviePosterButton(picked, 'roulette-poster')}</div>`
			: '<div class="reel-item"><div class="roulette-poster placeholder" aria-hidden="true">?</div></div>';
		return `
			${header}
			<div id="randomizer-options-slot" class="randomizer-options-slot">${randomizerOptions(movies, state)}</div>
			<div class="randomizer-toolbar">
				<p id="randomizer-count" class="randomizer-count">${renderRandomizerCount()}</p>
				<div class="randomizer-toolbar-actions">
					<!-- Solo mobile: suoni e info stanno qui, fuori dalla slot e sempre visibili (su desktop sono nella riga dei pulsanti). -->
					<button id="roulette-sound-bar" class="icon-button randomizer-bar-button" type="button" aria-pressed="${!soundEnabled()}" aria-label="${soundLabel}" title="${soundLabel}">
						${icon(soundEnabled() ? 'volume_up' : 'volume_off')}
					</button>
					${picked
		? infoButton(picked).replace('class="icon-button small movie-info-trigger"', 'class="icon-button randomizer-bar-button movie-info-trigger" data-randomizer-control')
		: `<button class="icon-button randomizer-bar-button" type="button" disabled aria-label="${t('Informazioni sul film estratto')}" title="${t('Informazioni')}">${icon('info')}</button>`}
					<button id="randomizer-odds-open" class="icon-button randomizer-odds-open" type="button" aria-label="${t('Probabilità di uscita')}" title="${t('Probabilità di uscita')}" aria-haspopup="dialog" aria-controls="randomizer-odds-dialog" aria-expanded="false">
						${icon('percent')}
					</button>
					<button id="randomizer-filter-open" class="icon-button watchlist-filter-open randomizer-filter-open" type="button" aria-label="${t('Opzioni dell’estrazione')}" title="${t('Opzioni')}" aria-haspopup="dialog" aria-controls="randomizer-filter-dialog" aria-pressed="${randomizerFiltered(state)}" data-randomizer-control>
						${icon('filter_list')}
					</button>
				</div>
			</div>
			<div id="roulette" class="roulette">
				${picked ? `<div class="roulette-backdrop" aria-hidden="true">${poster(picked, 'roulette-backdrop-image')}</div>` : ''}
				<div class="roulette-inner">
					<div class="roulette-stage">
						<div class="roulette-window">
							<div id="roulette-reel" class="roulette-reel">${reelItem}</div>
						</div>
					</div>
					<p class="roulette-title"><span id="roulette-current" class="roulette-current">${escapeHtml(picked ? movieName(picked) : t('Chi sarà?'))}</span></p>
					${actions}
				</div>
			</div>
			<dialog id="randomizer-odds-dialog" class="action-dialog movie-info-dialog watchlist-filter-dialog randomizer-odds-dialog" aria-labelledby="randomizer-odds-title">
				<button id="randomizer-odds-close" class="icon-button movie-info-close" type="button" aria-label="${t('Chiudi')}" title="${t('Chiudi')}">
					${icon('close')}
				</button>
				<div class="watchlist-filter-content dialog-scroll">
					<h2 id="randomizer-odds-title" class="section-title">${t('Probabilità di uscita')}</h2>
					<div id="randomizer-odds" class="randomizer-odds">${renderRandomizerOdds()}</div>
				</div>
			</dialog>
			<dialog id="randomizer-filter-dialog" class="action-dialog movie-info-dialog watchlist-filter-dialog" aria-labelledby="randomizer-filter-title">
				<button id="randomizer-filter-close" class="icon-button movie-info-close" type="button" aria-label="${t('Chiudi')}" title="${t('Chiudi')}">
					${icon('close')}
				</button>
				<div class="watchlist-filter-content dialog-scroll">
					<h2 id="randomizer-filter-title" class="section-title">${t('Opzioni')}</h2>
					<div id="randomizer-filter-body"></div>
				</div>
			</dialog>
		`;
	}

	function sortToolbar() {
		const [sortField, sortDirection] = getMovieSort().split('-');
		const tabs = SORT_FIELDS.map(({ field, icon: iconName, label }) => `
			<button class="sort-tab sort-tab-icon${sortField === field ? ' active' : ''}" data-field="${field}" type="button" aria-label="${t('Ordina per {field}', { field: escapeHtml(label.toLocaleLowerCase(locale())) })}" title="${escapeHtml(label)}">
				${icon(iconName)}
			</button>
		`).join('');
		const directionIcon = sortDirection === 'desc' ? 'arrow_downward' : 'arrow_upward';
		const directionLabel = sortDirection === 'desc' ? t('Ordine discendente') : t('Ordine ascendente');
		return `
			<div class="list-toolbar">
				<div class="sort-switch" role="tablist" aria-label="${t('Ordina la watchlist')}">
					<span class="sort-switch-indicator" aria-hidden="true"></span>
					${tabs}
				</div>
				<button id="sort-direction" class="icon-button sort-direction" type="button" aria-label="${directionLabel}" title="${directionLabel}">
					${icon(directionIcon)}
				</button>
			</div>
		`;
	}

	function renderMovieList() {
		const adding = getMovieSearchMode() === 'omdb';
		const toggleLabel = adding ? t('Torna alla ricerca nella watchlist') : t('Cerca un titolo da aggiungere');
		return `
			${pageHeader(t('Watchlist'), t('Quello che vuoi vedere.'))}
			<section class="list-search-area">
				<form id="movie-search-form" class="search-bar" role="search" autocomplete="off">
					<div id="watchlist-search-input" class="search-input-wrap" ${adding ? 'hidden' : ''}>
						<label class="visually-hidden" for="watchlist-query">${t('Cerca nella watchlist')}</label>
						<input id="watchlist-query" type="search" placeholder="${t('Cerca un titolo')}" aria-label="${t('Cerca nella watchlist')}" value="${escapeHtml(getWatchlistQuery())}">
					</div>
					<div id="omdb-search-input" class="search-input-wrap" ${adding ? '' : 'hidden'}>
						<label class="visually-hidden" for="movie-query">${t('Cerca un titolo da aggiungere')}</label>
						<input id="movie-query" type="search" placeholder="${t('Cerca su IMDb')}" aria-label="${t('Cerca un film o una serie da aggiungere')}" value="${escapeHtml(getOmdbQuery())}">
					</div>
					<button id="search-mode-toggle" class="icon-button search-mode-toggle" type="button" aria-label="${toggleLabel}" title="${toggleLabel}" aria-controls="watchlist-search-input omdb-search-input" aria-expanded="${adding}">
						${icon(adding ? 'close' : 'add')}
					</button>
				</form>
				<button id="watchlist-filter-open" class="icon-button watchlist-filter-open" type="button" aria-label="${t('Filtri')}" title="${t('Filtri')}" aria-haspopup="dialog" aria-controls="watchlist-filter-dialog" aria-pressed="${watchlistFiltered()}">
					${icon('filter_list')}
				</button>
				<p id="search-status" class="visually-hidden" role="status" aria-live="polite"></p>
				<div id="search-loader" class="search-loader" hidden aria-hidden="true">
					<div class="loader"></div>
					<p>${t('Ricerca in corso…')}</p>
				</div>
				<div id="search-results" class="search-results" hidden></div>
			</section>
			<div id="pending-additions" data-toast-avoid hidden></div>
			<div id="watchlist-watching"${adding ? ' hidden' : ''}>${renderWatchingMatches()}</div>
			<section id="watchlist-section" ${adding ? 'hidden' : ''}>
				${sortToolbar()}
				<div id="watchlist-filter-pills">${renderWatchlistFilterPills()}</div>
				<div id="movie-list-rows" class="list-stack movie-list" data-view="${getWatchlistView()}" data-mobile-cards-per-row="${getWatchlistMobileCardsPerRow()}" style="--cards-per-row: ${getWatchlistMobileCardsPerRow()}; --mobile-cards-per-row: ${getWatchlistMobileCardsPerRow()}">${renderMovieRows()}</div>
			</section>
		`;
	}

	// Hypometro di un titolo votato: l'emoji del livello, sulla riga, sulla locandina delle card e in Home.
	function voteMarker(movie) {
		const { mine } = watchlistVotes(movie);
		if (mine === null) return '';
		const label = formatHype(mine);
		return `<span class="vote-marker" title="${escapeHtml(label)}"><span aria-hidden="true">${escapeHtml(hypeLevel(mine).emoji)}</span><span class="visually-hidden">${escapeHtml(label)}</span></span>`;
	}

	// Filtri attivi della watchlist sopra l'elenco: una pillola per filtro con la X per toglierlo (watchlist.js,
	// data-watchlist-clear), e quanti titoli restano. La vista a schede e l'ordine non sono filtri.
	const WATCHLIST_TYPES = { movie: t('Film'), series: t('Serie TV') };
	const WATCHLIST_MY_VOTES = { todo: t('Da votare'), done: t('Votati') };
	const watchlistFiltered = () => Boolean(getWatchlistType()) || votesFilterActive(getWatchlistVotesFilter()) || Boolean(getWatchlistMyVote());
	function renderWatchlistFilterPills() {
		const type = getWatchlistType();
		const votes = getWatchlistVotesFilter();
		const myVote = getWatchlistMyVote();
		const pill = (name, content, label) => `
			<li><button class="archive-filter-pill" type="button" data-watchlist-clear="${name}" aria-label="${t('Togli il filtro: {label}', { label: escapeHtml(label) })}" title="${t('Togli il filtro')}">
				<span class="archive-filter-pill-text">${content}</span>${icon('close', 'archive-filter-pill-close')}
			</button></li>`;
		const pills = [
			WATCHLIST_TYPES[type] ? pill('type', escapeHtml(WATCHLIST_TYPES[type]), WATCHLIST_TYPES[type].toLocaleLowerCase(locale())) : '',
			votesFilterActive(votes) ? pill('votes', `${escapeHtml(HYPE_TITLE)}: ${escapeHtml(votesFilterLabel(votes).toLocaleLowerCase(locale()))}`, `${HYPE_TITLE} ${votesFilterText(votes)}`) : '',
			WATCHLIST_MY_VOTES[myVote] ? pill('myVote', escapeHtml(WATCHLIST_MY_VOTES[myVote]), WATCHLIST_MY_VOTES[myVote].toLocaleLowerCase(locale())) : ''
		].filter(Boolean);
		if (!pills.length) return '';
		const shown = watchlistMatches().length;
		return `<ul class="archive-filter-pills" aria-label="${t('Filtri attivi')}">${pills.join('')}</ul><p class="archive-result-count">${tn(shown, '{count} titolo su {total}', '{count} titoli su {total}', { total: getData().movies.length })}</p>`;
	}

	// Titoli della watchlist che passano ricerca e filtri (senza ordinamento). "Il mio voto": 'todo' quelli ancora senza
	// Hypometro, 'done' quelli votati.
	function watchlistMatches() {
		const query = getWatchlistQuery().trim().toLocaleLowerCase('it');
		const type = getWatchlistType();
		const votesFilter = getWatchlistVotesFilter();
		const myVote = getWatchlistMyVote();
		return getData().movies.filter(movie => (!type || contentType(movie) === type)
			&& matchesVotes(movie, votesFilter)
			&& (!myVote || (watchlistVotes(movie).mine === null) === (myVote === 'todo'))
			&& [movie.title, movie.other_titles, movie.director, movie.stars, movie.year].some(value => String(value || '').toLocaleLowerCase('it').includes(query)));
	}

	// "Stai guardando" nella Watchlist segue la ricerca: scrivendo un titolo restano solo le serie che corrispondono, così
	// i risultati non finiscono sotto la tastiera.
	function renderWatchingMatches() {
		const query = getWatchlistQuery().trim().toLocaleLowerCase('it');
		return renderWatching((getData().watching || []).filter(({ movie }) => [movie.title, movie.other_titles, movie.director, movie.stars, movie.year]
			.some(value => String(value || '').toLocaleLowerCase('it').includes(query))));
	}

	// Card: locandina con i bollini (in programma in alto, l'emoji dell'Hypometro in basso), sotto l'anno con il menu dei tre
	// puntini (le azioni, come nelle righe) e il titolo. Toccando la riga o la card si apre la scheda.
	function renderMovieRows() {
		const data = getData();
		const scheduled = new Set(meetingMovies(data.upcoming).map(movie => movie.id));
		const [sortField, sortDirection] = getMovieSort().split('-');
		const cards = getWatchlistView() === 'cards';
		const movies = watchlistMatches().sort((first, second) => {
			let comparison;
			if (sortField === 'year') {
				const firstYear = Number(first.year);
				const secondYear = Number(second.year);
				const firstHasYear = first.year !== null && first.year !== undefined && String(first.year).trim() !== '' && Number.isFinite(firstYear);
				const secondHasYear = second.year !== null && second.year !== undefined && String(second.year).trim() !== '' && Number.isFinite(secondYear);
				if (firstHasYear !== secondHasYear) return firstHasYear ? -1 : 1;
				comparison = firstHasYear ? firstYear - secondYear : 0;
			} else if (sortField === 'votes') {
				// Più hype prima (in ordine discendente); a parità, i titoli votati prima di quelli senza voto.
				const firstVotes = watchlistVotes(first);
				const secondVotes = watchlistVotes(second);
				comparison = firstVotes.total - secondVotes.total || firstVotes.count - secondVotes.count;
			} else if (sortField === 'added') {
				comparison = (first.added_at || '').localeCompare(second.added_at || '');
			} else {
				comparison = first.title.localeCompare(second.title, 'it', { sensitivity: 'base' });
			}
			if (sortDirection === 'desc') comparison *= -1;
			return comparison || first.title.localeCompare(second.title, 'it', { sensitivity: 'base' });
		});
		const row = movie => `
			<article class="movie-row${cards ? ' movie-card' : ''}" data-movie-id="${escapeHtml(movie.id)}">
				${cards ? `
					<div class="movie-card-poster-wrap">
						${moviePosterButton(movie, 'movie-poster', 'movie-card-poster')}
						${scheduled.has(movie.id) ? `<span class="movie-card-badge">${t('In programma')}</span>` : ''}
						${voteMarker(movie) ? `<span class="movie-card-hype">${voteMarker(movie)}</span>` : ''}
					</div>
					<div class="movie-card-copy">
						<h2 class="movie-title">${escapeHtml(movie.title)}</h2>
						<p class="movie-card-meta">${movie.year ? `<span>${escapeHtml(movie.year)}</span>` : ''}</p>
					</div>
				` : `
					${moviePosterButton(movie, 'movie-poster')}
					<div>
						<h2 class="movie-title">${escapeHtml(movie.title)}</h2>
						${movieDetails(movie)}
						<p class="movie-year">
							${escapeHtml(movie.year || t('Anno non indicato'))}
							${scheduled.has(movie.id) ? `<span class="scheduled-marker">${t('In programma')}</span>` : ''}
							${voteMarker(movie)}
						</p>
					</div>
				`}
				<div class="movie-actions">
					${infoButton(movie)}
					<!-- Menu delle azioni (watchlist.js, openRowMenu): scheda, segna come visto, metti in programma, rimuovi. -->
					<button class="icon-button small movie-row-menu" data-movie-menu="${escapeHtml(movie.id)}"${scheduled.has(movie.id) ? ' data-scheduled' : ''} type="button" aria-label="${t('Altre azioni per {title}', { title: escapeHtml(movie.title) })}" title="${t('Altre azioni')}" aria-haspopup="menu" aria-expanded="false">
						${icon('more_vert')}
					</button>
				</div>
			</article>
		`;
		// Le righe arrivano a pezzi mentre si scorre (progressive.js); la chiave dice quando l'elenco è un altro.
		const key = JSON.stringify([getMovieSort(), getWatchlistView(), getWatchlistType(), getWatchlistVotesFilter(), getWatchlistMyVote(), getWatchlistQuery().trim()]);
		const rows = startList('watchlist', { key, sections: [{ open: '', close: '', items: movies, row }] });
		return rows || emptyState(data.movies.length && (getWatchlistQuery().trim() || watchlistFiltered())
			? t('Nessun titolo corrisponde alla ricerca o ai filtri.')
			: t('La watchlist è vuota. Cerca un titolo per aggiungere il primo film.'));
	}

	return {
		...diaryViews,
		...settingsViews,
		maxVotesLabel,
		minVotesLabel,
		votesFilterLabel,
		votesFilterText,
		votesSliderValue,
		randomizerFiltered,
		renderComingFilms,
		renderHome,
		renderMovieList,
		renderMovieRows,
		renderRandomizerCount,
		renderRandomizerOdds,
		renderWatching,
		renderWatchingMatches,
		renderWatchlistFilterPills,
		resetHomePicks
	};
}
