// Pagina "Statistiche" (#statistiche, dal Diario): riquadri con i numeri, colonne per mesi, anni, voti e decenni, barre per
// generi e registi, i più e i meno amati e i due grafici a locandine (Hype e realtà, Io e IMDb). Un solo colore
// (l'accento del tema): ogni grafico è una serie sola e il titolo dice cosa mostra. Ogni barra è un pulsante che apre
// l'elenco dei suoi titoli, e ogni grafico ha "Vedi come tabella". Grafici e stile sono quelli del sito del club, qui con
// il diario di una persona sola. I calcoli stanno in stats.js.
import { ratingNumber } from './cats.js';
import { pageHeader } from './components.js';
import { escapeHtml, movieName } from './domain.js';
import { formatHype, HYPE_TITLE, hypeLevel, watchlistVotes } from './hype.js';
import { bindHypeZoom, chartScale, hypeGridHtml, hypeShifts, scaleAttributes } from './hype-zoom.js';
import { icon } from './icons.js';
import { morphDialog } from './modals.js';
import { poster } from './movie-info.js';
import { computeStats, formatAverage, MONTHS, ofKind, SCATTER_MINIMUM, spipeLabel, statsYears } from './stats.js';
import { t, tn, locale } from './i18n.js';

const visioni = count => tn(count, '{count} visione', '{count} visioni');
const filmCount = count => tn(count, '{count} film', '{count} film');
const voti = count => tn(count, '{count} voto', '{count} voti');
const spipe = value => t('{value} spipe', { value: formatAverage(value) });
// Un voto dato è a mezze spipe ("8", "8,5"); una media ha sempre un decimale ("8,3").
const scoreText = value => (Number.isInteger(value * 2) ? ratingNumber(value) : formatAverage(value));
// "2026-11-28" → "28/11/2026" (in inglese uguale, all'inglese britannico).
const shortDate = value => String(value || '').split('-').reverse().join('/');

function tile(value, label, note = '') {
	return `<div class="stat-tile"><span class="stat-value">${escapeHtml(String(value))}</span><span class="stat-label">${escapeHtml(label)}</span>${note ? `<span class="stat-note">${escapeHtml(note)}</span>` : ''}</div>`;
}

// detail(riga): la chiave del modale con i film di quella riga (vedi detailContent), oppure ''. Con la chiave i
// numeri della riga diversi da zero sono pulsanti che aprono il modale, come le barre.
const tableCell = (cell, key) => (key && typeof cell === 'number' && cell > 0
	? `<button class="chart-table-link" type="button" data-stats-detail="${escapeHtml(key)}" aria-haspopup="dialog">${cell}</button>`
	: escapeHtml(String(cell)));
const table = (head, rows, detail = () => '') => `
	<details class="chart-table">
		<summary>${t('Vedi come tabella')}</summary>
		<table>
			<thead><tr>${head.map(cell => `<th scope="col">${escapeHtml(cell)}</th>`).join('')}</tr></thead>
			<tbody>${rows.map((row, rowIndex) => `<tr>${row.map((cell, index) => (index ? `<td>${tableCell(cell, detail(rowIndex))}</td>` : `<th scope="row">${escapeHtml(String(cell))}</th>`)).join('')}</tr>`).join('')}</tbody>
		</table>
	</details>
`;

// Attributi della barra o colonna che apre il modale dei suoi film (`detail`: prefisso della chiave, es. 'genres').
// Le voci a zero non aprono niente.
const detailKey = (detail, item, index) => (detail && (item.count || item.total) ? `${detail}:${index}` : '');
const detailAttributes = key => (key ? ` data-stats-detail="${escapeHtml(key)}" aria-haspopup="dialog"` : '');
const detailLabel = (text, key) => escapeHtml(key ? t('{text}. Vedi i film', { text }) : text);

// actions: HTML già pronto da mettere a destra del titolo.
const card = (id, title, subtitle, body, actions = '') => `
	<section class="stats-card" aria-labelledby="${id}-title">
		${actions
		? `<div class="stats-card-head"><h2 id="${id}-title" class="stats-card-title">${escapeHtml(title)}</h2>${actions}</div>`
		: `<h2 id="${id}-title" class="stats-card-title">${escapeHtml(title)}</h2>`}
		${subtitle ? `<p class="help-text">${escapeHtml(subtitle)}</p>` : ''}
		${body}
	</section>
`;

// Colonne dal basso: l'altezza segue il valore; il numero si scrive solo sulle colonne più alte, tutte se sono
// a pari merito (le altre nel suggerimento e nella tabella).
// Con un `total` più grande di `count` (i titoli in watchlist) la colonna sbiadita è il totale e quella piena
// dentro sono i visti; in cima "visti/totale", sulla colonna più alta.
function columns({ id, title, subtitle, items, describe, head = ['', t('Visioni')], row = item => [item.tableLabel || item.label, item.count], actions = '', detail = '' }) {
	const stacked = items.some(item => item.total > item.count);
	const size = item => (stacked ? item.total : item.count);
	const max = Math.max(1, ...items.map(size));
	return card(id, title, subtitle, `
		${stacked ? STACK_LEGEND : ''}
		<div class="column-chart${stacked ? ' stacked' : ''}" style="--columns: ${items.length}">
			${items.map((item, index) => `
				<div class="column">
					<span class="column-value">${size(item) && size(item) === max ? (stacked ? `${item.count}/${item.total}` : item.count) : ''}</span>
					<button class="column-bar${size(item) ? '' : ' empty'}${item.half ? ' half' : ''}${stacked ? ' column-total' : ''}" type="button" style="--size: ${(size(item) / max) * 100}%" data-tip="${escapeHtml(describe(item))}" aria-label="${detailLabel(describe(item), detailKey(detail, item, index))}"${detailAttributes(detailKey(detail, item, index))}>${stacked ? `<span class="column-seen" style="--part: ${item.total ? (item.count / item.total) * 100 : 0}%"></span>` : ''}</button>
					<span class="column-label">${escapeHtml(item.label)}</span>
				</div>
			`).join('')}
		</div>
		${table(head, items.map(row), index => detailKey(detail, items[index], index))}
	`, actions);
}

// Barre orizzontali con il nome sopra e il numero in fondo alla barra. La lunghezza (--ratio, da 0 a 1) è una
// parte dello spazio che resta tolto il numero, così due valori vicini non finiscono entrambi a tutta riga.
// `scale`: il valore che riempie la barra (di solito il più grande); `label`: come scrivere il numero.
// Se qualche voce ha un `total` più grande di `count` (i film ancora in watchlist), la barra chiara è il totale e
// quella scura dentro sono i visti; il numero diventa "visti / totale" e sopra c'è la legenda.
const STACK_LEGEND = `<p class="bar-legend" aria-hidden="true"><span class="bar-key seen"></span>${t('Visti')} <span class="bar-key pending"></span>${t('Ancora in watchlist')}</p>`;

function bars({ id, title, subtitle, items, empty, describe, head, row, scale = 0, label = item => item.count, detail = '' }) {
	const stacked = items.some(item => item.total > item.count);
	const max = scale || Math.max(1, ...items.map(item => (stacked ? item.total : item.count)));
	return card(id, title, subtitle, items.length ? `
		${stacked ? STACK_LEGEND : ''}
		<ol class="bar-chart${stacked ? ' stacked' : ''}">
			${items.map((item, index) => `
				<li>
					<span class="bar-name">${escapeHtml(item.name)}</span>
					<span class="bar-track">
						${stacked ? `
							<button class="bar-fill bar-total" type="button" style="--ratio: ${item.total / max}" data-tip="${escapeHtml(describe(item))}" aria-label="${detailLabel(describe(item), detailKey(detail, item, index))}"${detailAttributes(detailKey(detail, item, index))}><span class="bar-seen" style="--part: ${item.total ? item.count / item.total : 0}"></span></button>
							<span class="bar-value">${item.count}<span class="bar-value-total"> / ${item.total}</span></span>
						` : `
							<button class="bar-fill" type="button" style="--ratio: ${item.count / max}" data-tip="${escapeHtml(describe(item))}" aria-label="${detailLabel(describe(item), detailKey(detail, item, index))}"${detailAttributes(detailKey(detail, item, index))}></button>
							<span class="bar-value">${escapeHtml(String(label(item)))}</span>
						`}
					</span>
				</li>
			`).join('')}
		</ol>
		${table(head, items.map(row), index => detailKey(detail, items[index], index))}
	` : `<p class="help-text">${escapeHtml(empty)}</p>`);
}

// Con i titoli in watchlist (`total` più grande di `count`) la tabella ha anche la colonna di quelli da vedere.
const pendingText = item => (item.total > item.count ? t(' (e {count} in watchlist)', { count: item.total - item.count }) : '');
const rankingBars = (id, title, items, empty, subtitle = '', detail = '', titleCount = filmCount) => {
	const stacked = items.some(item => item.total > item.count);
	return bars({
		id,
		detail,
		title,
		subtitle,
		items,
		empty,
		describe: item => `${item.name}: ${titleCount(item.count)}${pendingText(item)}${item.average !== null ? t(', media {rating}', { rating: spipe(item.average) }) : ''}`,
		head: stacked ? ['', t('Visti'), t('In watchlist'), t('Voto medio')] : ['', t('Visti'), t('Voto medio')],
		row: item => (stacked ? [item.name, item.count, item.total - item.count, formatAverage(item.average)] : [item.name, item.count, formatAverage(item.average)])
	});
};

// Al posto dei numeri delle classifiche: le medaglie per i più amati, i titoli di demerito per i meno amati.
export const BEST_MARKS = ['🥇', '🥈', '🥉', '🍿', '🎟️'];
export const WORST_MARKS = ['💩', '🍅', '🥱', '😴', '🙈'];

// Il voto grande con "/10" piccolo: nei podi e negli elenchi che si aprono dalle barre.
const scoreContent = (item, className) => `<span class="${className}" aria-label="${escapeHtml(t(item.count > 1 ? 'Media {score} su 10' : 'Voto {score} su 10', { score: scoreText(item.average) }))}">${escapeHtml(scoreText(item.average))}<small aria-hidden="true">/10</small></span>`;
const seenLine = item => [item.date ? t('Visto il {date}', { date: shortDate(item.date) }) : t('Visto, senza data'), item.times > 1 ? t('{count} volte', { count: item.times }) : ''].filter(Boolean).join(' · ');

// Classifica dei più o meno amati (`tone`: 'best' o 'worst'): locandina con la medaglia sull'angolo, titolo e data, e a
// destra il voto. Il primo posto è in evidenza. Toccando la riga si apre la scheda (movie-info.js).
function filmList(id, title, subtitle, items, marks, tone) {
	return card(id, title, subtitle, `
		<ol class="stats-podium stats-podium-${tone}">
			${items.map((item, index) => `
				<li class="stats-podium-item${index ? '' : ' lead'}" data-movie-row="${escapeHtml(item.movie.id)}">
					<button class="movie-poster-trigger stats-podium-poster" type="button" data-movie-id="${escapeHtml(item.movie.id)}" aria-label="${t('Apri i dettagli di {title}', { title: escapeHtml(movieName(item.movie)) })}">
						${poster(item.movie, 'stats-podium-cover')}
						<span class="stats-podium-mark" aria-hidden="true">${marks[index] || ''}</span>
					</button>
					<span class="stats-podium-copy">
						<span class="stats-podium-title"><span class="visually-hidden">${t('{position}°', { position: index + 1 })}: </span>${escapeHtml(movieName(item.movie))}</span>
						<span class="stats-podium-meta">${escapeHtml(seenLine(item))}</span>
					</span>
					<span class="stats-score-block">${scoreContent(item, 'stats-podium-score')}</span>
				</li>
			`).join('')}
		</ol>
	`);
}

// Pulsanti − e + dello zoom (hype-zoom.js) e, nella card, quello che apre il grafico a tutto schermo.
const hypeZoomButton = (action, iconName, label, disabled) => `<button class="pill-switch-option icon-only" type="button" data-hype-zoom="${action}" aria-label="${label}" title="${label}"${disabled ? ' disabled' : ''}>${icon(iconName)}</button>`;
const hypeZoomControls = fullscreen => `
	<div class="pill-switch hype-zoom" role="group" aria-label="${t('Zoom del grafico')}">
		${hypeZoomButton('out', 'remove', t('Riduci'), true)}
		${hypeZoomButton('in', 'add', t('Ingrandisci'), false)}
		${fullscreen ? `<button class="pill-switch-option icon-only" type="button" data-hype-fullscreen aria-label="${t('Apri il grafico a tutto schermo')}" title="${t('Apri a tutto schermo')}">${icon('zoom_out_map')}</button>` : ''}
	</div>
`;

// Grafico a locandine con zoom (hype-zoom.js), comune a Hype e realtà e a Io e IMDb. Ogni film è la sua
// locandina, che apre la scheda; le locandine vicine si allargano di lato (hypeShifts) e con lo zoom i gruppi si
// rifanno. `points`: { movie, x, y, describe } nei dati; `kind`, `from`, `to`, `low`, `high` descrivono la scala
// (chartScale) sul grafico, per la copia a tutto schermo. `zones`: le scritte negli angoli (in alto a sinistra, in
// basso a destra); `axis`: le due scritte sotto l'asse orizzontale; `yLabel`: quella dell'asse verticale.
function posterScatter({ id, title, subtitle, kind, from, to, low, high, points, zones, axis, yLabel = t('Il tuo voto →'), after }) {
	const scale = chartScale(kind, from, to, low, high);
	const { full } = scale;
	const x = value => `${((value - full.x0) / (full.x1 - full.x0)) * 100}%`;
	const y = value => `${((value - full.y0) / (full.y1 - full.y0)) * 100}%`;
	const sorted = [...points].sort((first, second) => first.x - second.x || first.y - second.y);
	const shifts = hypeShifts(sorted, full);
	// Titolo, zoom e sottotitolo in una barra opaca sopra il grafico: le locandine in alto ci passano sotto
	// invece di coprire i pulsanti.
	return `
	<section class="stats-card stats-scatter-card" aria-labelledby="${id}-title">
		<div class="stats-scatter-bar">
			<div class="stats-card-head"><h2 id="${id}-title" class="stats-card-title">${escapeHtml(title)}</h2>${hypeZoomControls(true)}</div>
			<p class="help-text">${escapeHtml(subtitle)}</p>
		</div>
		<div class="scatter hype-scatter ${kind}-scatter">
			<span class="scatter-axis-y" aria-hidden="true">${escapeHtml(yLabel)}</span>
			<div class="scatter-plot hype-plot" data-hype-plot ${scaleAttributes(kind, from, to, low, high)} tabindex="0" role="group" aria-label="${t('Grafico {title}: + e − per lo zoom, 0 per la vista intera, le frecce per spostarsi', { title: escapeHtml(title) })}">
				<span class="hype-grid" aria-hidden="true">${hypeGridHtml(full, scale)}</span>
				<span aria-hidden="true">
					<span class="scatter-zone top left">${escapeHtml(zones[0])}</span>
					<span class="scatter-zone bottom right">${escapeHtml(zones[1])}</span>
				</span>
				${sorted.map((item, index) => `
					<button class="movie-poster-trigger hype-point" type="button" data-movie-id="${escapeHtml(item.movie.id)}" data-x="${item.x}" data-y="${item.y}" style="--x: ${x(item.x)}; --y: ${y(item.y)}; --shift: ${shifts[index]}" data-tip="${escapeHtml(item.describe)}" aria-label="${escapeHtml(t('{text}. Apri i dettagli', { text: item.describe }))}">
						${poster(item.movie, 'hype-cover')}
						${scorePill(item.pill)}
					</button>
				`).join('')}
			</div>
			<span class="scatter-axis-x" aria-hidden="true"><span>${escapeHtml(axis[0])}</span><span>${escapeHtml(axis[1])}</span></span>
		</div>
		<p class="help-text hype-zoom-hint"><span class="mouse">${t('Per guardare da vicino usa + e −, Ctrl + rotellina o il doppio clic; con lo zoom trascina il grafico per spostarti.')}</span><span class="touch">${t('Per guardare da vicino usa + e − o allarga con due dita; con lo zoom trascina il grafico per spostarti.')}</span></p>
		<p class="visually-hidden hype-zoom-status" role="status"></p>
		${after}
	</section>
	`;
}

// Pillola che compare sopra la locandina al passaggio del mouse (solo da desktop) o col focus da tastiera: il
// riferimento (Hypometro o IMDb), il proprio voto e lo scarto dal previsto. `pill`: { ref: [nome,
// valore], score: [chi, valore], gap }. Il testo per i lettori di schermo è già nell'aria-label del pulsante.
function scorePill({ ref, score, gap }) {
	const direction = gap > 0.05 ? 'up' : gap < -0.05 ? 'down' : 'even';
	const gapText = direction === 'even' ? '=' : `${direction === 'up' ? '▲ +' : '▼ −'}${formatAverage(Math.abs(gap))}`;
	return `<span class="hype-pill" aria-hidden="true"><span>${escapeHtml(ref[0])} <strong>${escapeHtml(ref[1])}</strong></span><span>${escapeHtml(score[0])} <strong>${escapeHtml(score[1])}</strong></span><span class="hype-pill-gap ${direction}">${gapText}</span></span>`;
}

// Hype e realtà: in orizzontale l'attesa nell'Hypometro prima di vedere il titolo (da 😶 a 🔥), in verticale il voto dato.
// La diagonale è il voto "previsto" (l'attesa portata su 10): sopra le sorprese, sotto le delusioni.
function hypeCard(stats) {
	const strong = movie => `<strong>${escapeHtml(movieName(movie))}</strong>`;
	const sentence = [
		stats.surprise ? t('La sorpresa più grande è {title}: dall’Hypometro ti aspettavi un {expected}, gli hai dato {score}.', { title: strong(stats.surprise.movie), expected: escapeHtml(scoreText(stats.surprise.hype * 2)), score: escapeHtml(scoreText(stats.surprise.average)) }) : '',
		stats.letdown ? t('La delusione più grande è {title}: ti aspettavi un {expected}, gli hai dato {score}.', { title: strong(stats.letdown.movie), expected: escapeHtml(scoreText(stats.letdown.hype * 2)), score: escapeHtml(scoreText(stats.letdown.average)) }) : ''
	].filter(Boolean).join(' ');
	return posterScatter({
		id: 'stats-hype',
		title: t('Hype e realtà'),
		subtitle: t('Quanta voglia avevi di vederlo, nell’Hypometro, e quanto poi ti è piaciuto. Contano i titoli votati nell’Hypometro prima di vederli: per ora sono {count}.', { count: stats.hype.length }),
		kind: 'hype',
		points: stats.hype.map(item => ({
			movie: item.movie,
			x: item.hype,
			y: item.average,
			describe: t('{title}: attesa {hype} su 5, voto {score}', { title: movieName(item.movie), hype: item.hype, score: scoreText(item.average) }),
			pill: { ref: [HYPE_TITLE, `${item.hype}/5`], score: [t('Tu'), scoreText(item.average)], gap: item.surprise }
		})),
		zones: [t('Sorprese'), t('Delusioni')],
		axis: [t('← Poca voglia'), t('Tanta voglia →')],
		after: `
			${sentence ? `<p class="stats-note">${sentence}</p>` : ''}
			${table(['', t('Attesa (su 5)'), t('Atteso (su 10)'), t('Voto')], [...stats.hype].sort((first, second) => second.surprise - first.surprise).map(item => [movieName(item.movie), String(item.hype), scoreText(item.hype * 2), scoreText(item.average)]))}
		`
	});
}

// Io e IMDb: in orizzontale il voto IMDb (quello della scheda), in verticale il proprio. La diagonale è "come IMDb": sopra i
// titoli piaciuti più che al pubblico, sotto quelli piaciuti meno. Tutti e due gli assi vanno dal voto più basso al più
// alto (i voti IMDb stanno quasi tutti tra 5 e 9), con un margine perché le locandine agli estremi non escano,
// arrotondati al mezzo punto e larghi almeno 2 punti. In verticale si va fino a 11: un titolo votato 10 non resta
// attaccato al bordo (la griglia si ferma al 10).
const dataRange = (values, margin, top = 10) => {
	let low = Math.max(0, Math.floor((Math.min(...values) - margin) * 2) / 2);
	let high = Math.min(top, Math.ceil((Math.max(...values) + margin) * 2) / 2);
	if (high - low < 2) {
		high = Math.min(10, low + 2);
		low = high - 2;
	}
	return [low, high];
};
function imdbCard(stats) {
	const points = stats.imdb;
	const [from, to] = dataRange(points.map(item => item.imdb), 0.2);
	const [low, high] = dataRange(points.map(item => item.average), 0.8, 11);
	const signed = gap => `${gap > 0 ? '+' : gap < 0 ? '−' : ''}${formatAverage(Math.abs(gap))}`;
	const strong = movie => `<strong>${escapeHtml(movieName(movie))}</strong>`;
	const { imdbLoved: loved, imdbPanned: panned, imdbGap: gap } = stats;
	const size = formatAverage(Math.abs(gap));
	// "1,0" (o "1.0" in inglese) vuole il singolare.
	const gapSentence = (value, text) => {
		const one = Math.round(Math.abs(value) * 10) === 10;
		if (value > 0) return t(one ? 'In media dai {size} punto in più di IMDb.' : 'In media dai {size} punti in più di IMDb.', { size: text });
		return t(one ? 'In media dai {size} punto in meno di IMDb.' : 'In media dai {size} punti in meno di IMDb.', { size: text });
	};
	const sentence = [
		loved ? t('Quello che hai amato più di IMDb è {title}: tu {score}, IMDb {imdb}.', { title: strong(loved.movie), score: escapeHtml(scoreText(loved.average)), imdb: escapeHtml(formatAverage(loved.imdb)) }) : '',
		panned ? t('Quello che hai stroncato è {title}: tu {score}, IMDb {imdb}.', { title: strong(panned.movie), score: escapeHtml(scoreText(panned.average)), imdb: escapeHtml(formatAverage(panned.imdb)) }) : '',
		Math.abs(gap) < 0.05 ? t('In media la pensi proprio come IMDb.') : gapSentence(gap, escapeHtml(size))
	].filter(Boolean).join(' ');
	return posterScatter({
		id: 'stats-imdb',
		title: t('Io e IMDb'),
		subtitle: t('Il tuo voto contro quello di IMDb, tra i titoli votati di cui si conosce il voto IMDb (dalla scheda completa o dal file di IMDb): per ora sono {count}. È il voto IMDb di quando la scheda è stata scaricata o il file esportato.', { count: points.length }),
		kind: 'imdb',
		from,
		to,
		low,
		high,
		points: points.map(item => ({
			movie: item.movie,
			x: item.imdb,
			y: item.average,
			describe: t('{title}: IMDb {imdb}, tu {score}', { title: movieName(item.movie), imdb: formatAverage(item.imdb), score: scoreText(item.average) }),
			pill: { ref: ['IMDb', formatAverage(item.imdb)], score: [t('Tu'), scoreText(item.average)], gap: item.gap }
		})),
		zones: [t('Meglio per te'), t('Meglio per IMDb')],
		axis: ['', t('Voto IMDb →')],
		after: `
			<p class="stats-note">${sentence}</p>
			${table(['', 'IMDb', t('Tu'), t('Scarto')], [...points].sort((first, second) => second.gap - first.gap).map(item => [movieName(item.movie), formatAverage(item.imdb), scoreText(item.average), signed(item.gap)]))}
		`
	});
}

// Sui tablet le card stanno due per riga; quelle `wide` prendono tutta la riga. Le altre vanno in coppia dentro
// il loro gruppo (`group`, per argomento): se in un gruppo i conti sono dispari (perché per una card mancano i
// dati), l'ultima si allarga, così non resta un buco accanto. Le card vuote ('') non contano.
function arrangeCards(cards) {
	const present = cards.filter(item => item.html).map(item => ({ ...item }));
	let run = [];
	const closeRun = () => {
		if (run.length % 2) run.at(-1).wide = true;
		run = [];
	};
	for (const item of present) {
		if (item.wide || item.group !== run[0]?.group) closeRun();
		if (!item.wide) run.push(item);
	}
	closeRun();
	// La classe `wide` va accanto a stats-card, anche se la card ne ha altre (stats-scatter-card).
	return present.map(item => (item.wide ? item.html.replace(/<section class="stats-card(?=[" ])/, '<section class="stats-card wide') : item.html)).join('');
}

// Elenco dei titoli di una barra o colonna (chiave 'grafico:indice', vedi detailKey): locandina, titolo, regista e data; a
// destra il voto. Visti e titoli in watchlist, quando ci sono entrambi, sono due schede con lo switch in alto
// (bindDetailDialog). Le informazioni già dette dal titolo del foglio (il regista, la data) non si ripetono.
const MONTH_NAMES = [t('Gennaio'), t('Febbraio'), t('Marzo'), t('Aprile'), t('Maggio'), t('Giugno'), t('Luglio'), t('Agosto'), t('Settembre'), t('Ottobre'), t('Novembre'), t('Dicembre')];
// "2026-11-04" → "Mercoledì 4 novembre" ("Wednesday 4 November" in inglese).
const longDay = value => {
	const date = new Date(`${value}T12:00:00`);
	if (Number.isNaN(date.getTime())) return shortDate(value);
	const text = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(date).replace(',', '');
	return text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1);
};
const realValue = value => (value && value !== 'N/A' ? value : '');
// Una visione come voce dell'elenco: il suo voto, e per le serie gli episodi o la stagione votata.
const viewingItem = viewing => ({ movie: viewing.movie, date: viewing.date, times: 1, label: viewing.label || '', count: viewing.rating ? 1 : 0, average: viewing.rating ? Number(viewing.rating) : null });

function detailFilm(item, { director = true, date = true, runtime = false } = {}, sameDay = false) {
	const { movie } = item;
	const seen = 'date' in item;
	const votes = watchlistVotes(movie);
	const lines = [
		director ? realValue(movie.director) : '',
		!seen && runtime ? realValue(movie.runtime) : '',
		item.label || '',
		seen && date ? seenLine(item) : ''
	].filter(Boolean);
	return `
		<li class="stats-detail-film${seen ? ' seen' : ''}${sameDay ? ' same-meeting' : ''}" data-movie-row="${escapeHtml(movie.id)}">
			<span class="stats-detail-poster-wrap">
				<button class="movie-poster-trigger stats-detail-poster" type="button" data-movie-id="${escapeHtml(movie.id)}" aria-label="${t('Apri i dettagli di {title}', { title: escapeHtml(movieName(movie)) })}">
					${poster(movie, 'stats-detail-cover')}
				</button>
			</span>
			<span class="stats-detail-copy">
				<span class="stats-detail-title">${escapeHtml(movieName(movie))}</span>
				${lines.map(line => `<span class="stats-detail-meta">${escapeHtml(line)}</span>`).join('')}
				${!seen && votes.mine !== null ? `<span class="stats-detail-hype"><span class="vote-marker" title="${escapeHtml(formatHype(votes.mine))}"><span aria-hidden="true">${escapeHtml(hypeLevel(votes.mine).emoji)}</span><span class="visually-hidden">${escapeHtml(formatHype(votes.mine))}</span></span></span>` : ''}
			</span>
			${seen ? `<span class="stats-detail-score">${item.count ? scoreContent(item, 'stats-detail-average') : `<span class="stats-detail-votes">${t('senza voto')}</span>`}</span>` : ''}
		</li>
	`;
}

const detailList = (items, options) => `<ul class="stats-detail-list">${items.map((item, index) => detailFilm(item, options, index > 0 && 'date' in item && item.date === items[index - 1].date)).join('')}</ul>`;
// Visti e in watchlist: con entrambi due schede (`tabs`), altrimenti l'elenco che c'è.
function seenAndPending(item, options) {
	const tabs = [
		{ label: t('Visti'), count: item.seen.length, body: detailList(item.seen, options) },
		{ label: t('In watchlist'), count: item.pending.length, body: detailList(item.pending, options) }
	].filter(tab => tab.count);
	return tabs.length > 1 ? { tabs } : { body: tabs[0]?.body || '' };
}
const seenSummary = item => [
	item.seen.length || !item.pending.length ? tn(item.seen.length, '{count} visto', '{count} visti') : '',
	item.pending.length ? t('{count} in watchlist', { count: item.pending.length }) : ''
].filter(Boolean).join(', ');

// Contenuto del foglio: { title, summary, body } oppure { title, summary, tabs: [{ label, count, body }] }.
export function detailContent(stats, key) {
	const [chart, position] = String(key || '').split(':');
	const index = Number(position);
	if (chart === 'genres' || chart === 'directors') {
		const item = stats[chart][index];
		if (!item) return null;
		const directors = chart === 'directors';
		return { title: item.name, summary: `${seenSummary(item)}${item.average !== null ? t(' · media {rating}', { rating: spipe(item.average) }) : ''}`, ...seenAndPending(item, { director: !directors, runtime: directors }) };
	}
	if (chart === 'decades') {
		const item = stats.decades[index];
		return item ? { title: item.tableLabel, summary: seenSummary(item), ...seenAndPending(item) } : null;
	}
	if (chart === 'ratings') {
		const item = stats.ratingBuckets[index];
		return item?.count ? { title: t('Voto: {rating}', { rating: item.tableLabel }), summary: t('{ratings}, dal più recente', { ratings: voti(item.count) }), body: detailList(item.viewings.map(viewingItem)) } : null;
	}
	if (chart === 'months') {
		const item = stats.perMonth[index];
		if (!item?.count) return null;
		const days = [...new Set(item.viewings.map(viewing => viewing.date))];
		return {
			title: `${MONTH_NAMES[Number(item.key.slice(5)) - 1]} ${item.year}`,
			summary: stats.kind === 'series' ? tn(item.count, '{count} episodio', '{count} episodi') : visioni(item.count),
			body: days.map(day => `
				<section class="stats-detail-section">
					<h3 class="stats-detail-heading">${escapeHtml(longDay(day))}</h3>
					${detailList(item.viewings.filter(viewing => viewing.date === day).map(viewingItem), { date: false })}
				</section>
			`).join('')
		};
	}
	return null;
}

// Intestazione ferma (titolo, riassunto, switch delle schede e X) e corpo che scorre sotto, senza barra.
const DETAIL_DIALOG = `
	<dialog id="stats-detail-dialog" class="action-dialog movie-info-dialog stats-detail-dialog" aria-labelledby="stats-detail-title" aria-describedby="stats-detail-summary">
		<div class="stats-detail-head">
			<h2 id="stats-detail-title" class="section-title"></h2>
			<p id="stats-detail-summary" class="stats-detail-summary"></p>
			<div id="stats-detail-tabs"></div>
			<button id="stats-detail-close" class="icon-button movie-info-close" type="button" aria-label="${t('Chiudi')}" title="${t('Chiudi')}">
				${icon('close')}
			</button>
		</div>
		<div id="stats-detail-body" class="stats-detail-body dialog-scroll"></div>
	</dialog>
`;

// Grafico a locandine (Hype e realtà, Io e IMDb) a tutto schermo: titolo, zoom e X in una barra
// opaca in alto (le locandine ci passano sotto), sotto una copia del grafico che riempie lo schermo.
const HYPE_DIALOG = `
	<dialog id="stats-hype-dialog" class="stats-hype-dialog" aria-labelledby="stats-hype-dialog-title">
		<div class="stats-hype-dialog-bar">
			<div class="stats-hype-dialog-head">
				<h2 id="stats-hype-dialog-title" class="stats-card-title"></h2>
				<div id="stats-hype-dialog-zoom"></div>
				<button id="stats-hype-dialog-close" class="icon-button" type="button" aria-label="${t('Chiudi')}" title="${t('Chiudi')}">
					${icon('close')}
				</button>
			</div>
		</div>
		<div id="stats-hype-dialog-body" class="stats-hype-dialog-body"></div>
	</dialog>
`;

// Switch delle schede (Visti / In watchlist) con il numero di film di ognuna.
const detailTabs = (tabs, active) => `
	<div class="pill-switch stats-detail-switch" role="group" aria-label="${t('Quali film mostrare')}">
		${tabs.map((tab, index) => `<button class="pill-switch-option${index === active ? ' active' : ''}" type="button" data-stats-detail-tab="${index}" aria-pressed="${index === active}">${escapeHtml(tab.label)} <span class="stats-detail-count">${tab.count}</span></button>`).join('')}
	</div>
`;

// Interruttore Film | Serie TV, come quello delle schede nel benvenuto.
const kindSwitch = kind => `
	<div class="stats-kind" role="radiogroup" aria-label="${t('Statistiche di')}">
		${[['movies', t('Film')], ['series', t('Serie TV')]].map(([value, label]) => `<button class="stats-kind-option${kind === value ? ' active' : ''}" type="button" role="radio" aria-checked="${kind === value}" data-stats-kind="${value}">${label}</button>`).join('')}
	</div>
`;

// Il contenuto della pagina. year: '' per tutto il diario, oppure '2026'; kind: 'movies' | 'series'.
export function renderStats(data, { year = '', today, kind = 'movies' }) {
	const stats = computeStats(data, { year, today, kind });
	const series = kind === 'series';
	const years = statsYears(ofKind(data?.viewings, kind));
	const unit = count => (series ? tn(count, '{count} episodio', '{count} episodi') : visioni(count));
	const units = series ? t('Episodi') : t('Visioni');
	const titleCount = count => (series ? tn(count, '{count} serie', '{count} serie') : filmCount(count));
	const period = year ? t('nel {year}', { year }) : t('in tutto');
	const filter = `
		<div class="stats-controls">
			${kindSwitch(kind)}
			${years.length > 1 ? `
				<div class="stats-filter">
					<label for="stats-year">${t('Periodo')}</label>
					<select id="stats-year" data-stats-year>
						<option value="">${t('Tutto il diario')}</option>
						${years.map(value => `<option value="${value}"${value === year ? ' selected' : ''}>${value}</option>`).join('')}
					</select>
				</div>
			` : ''}
		</div>
	`;
	if (!stats.watches && !stats.rated) {
		const empty = year
			? t(series ? 'Nel {year} non ci sono episodi di serie nel diario.' : 'Nel {year} non ci sono film nel diario.', { year: escapeHtml(year) })
			: t(series ? 'Nel diario non ci sono ancora episodi di serie: le statistiche arrivano con le prime visioni.' : 'Nel diario non ci sono ancora film: le statistiche arrivano con le prime visioni.');
		return `${filter}<div class="empty-state"><p>${empty}</p></div>`;
	}
	const needsDetails = stats.detailsShare < 1;
	const detailsNote = needsDetails ? t(series ? ' Solo dalle serie con la scheda completa o importate da IMDb.' : ' Solo dai film con la scheda completa o importati da IMDb.') : '';
	return `
		${filter}
		<div class="stat-tiles">
			${series
				? `${tile(stats.episodes, tn(stats.episodes, 'episodio {period}', 'episodi {period}', { period }), stats.votedOnly ? tn(stats.votedOnly, '{count} serie solo votata, senza episodi', '{count} serie solo votate, senza episodi') : '')}${tile(stats.series, tn(stats.series, 'serie', 'serie diverse'), stats.completed ? tn(stats.completed, '{count} completata', '{count} completate') : '')}`
				: `${tile(stats.watches, tn(stats.watches, 'visione {period}', 'visioni {period}', { period }), stats.rewatches ? tn(stats.rewatches, '{count} film rivisto', '{count} film rivisti') : '')}${tile(stats.films, tn(stats.films, 'film diverso', 'film diversi'))}`}
			${stats.hours ? tile(`${stats.hours} h`, t('davanti allo schermo'), stats.timedUnits < stats.units ? t(series ? 'contati {count} episodi su {total}, quelli con la durata' : 'contate {count} visioni su {total}, quelle con la durata', { count: stats.timedUnits, total: stats.units }) : '') : ''}
			${stats.pending ? tile(stats.pending, t('in watchlist'), stats.pendingHours ? t('ti aspettano altre {count} ore', { count: stats.pendingHours }) : '') : ''}
			${stats.rated ? tile(stats.rated, tn(stats.rated, 'voto dato', 'voti dati')) : ''}
			${stats.average !== null ? tile(formatAverage(stats.average), t('voto medio, in spipe')) : ''}
		</div>
		${arrangeCards([
			// Le colonne per mese e per anno solo se c'è qualcosa: con le sole serie votate (dai voti di IMDb, senza
			// episodi) o i soli visti senza data sarebbero tutte vuote.
			{ wide: true, html: stats.perMonth.some(item => item.count) ? columns({
				id: 'stats-months',
				title: `${t('{units} per mese', { units })}${year ? `, ${year}` : ''}`,
				subtitle: year ? '' : t('Dalla prima visione, al massimo gli ultimi 12 mesi.'),
				items: stats.perMonth.map(item => ({ ...item, tableLabel: `${MONTHS[Number(item.key.slice(5)) - 1]} ${item.year}` })),
				describe: item => `${item.tableLabel}: ${unit(item.count)}`,
				head: ['', units],
				detail: 'months'
			}) : '' },
			{ wide: true, html: stats.rated ? columns({
				id: 'stats-ratings',
				title: t('I tuoi voti'),
				subtitle: t('Quante volte hai dato ogni voto, da ½ a 10 spipe. Le colonne più tenui sono le mezze spipe.'),
				items: stats.ratingBuckets,
				describe: item => `${item.tableLabel}: ${voti(item.count)}`,
				head: ['', t('Voti')],
				detail: 'ratings'
			}) : '' },
			{ group: 'loved', html: stats.best.length ? filmList('stats-best', series ? t('Le più amate') : t('I più amati'), t('I tuoi voti più alti.'), stats.best, BEST_MARKS, 'best') : '' },
			{ group: 'loved', html: stats.worst.length ? filmList('stats-worst', series ? t('Le meno amate') : t('I meno amati'), t('I tuoi voti più bassi.'), stats.worst, WORST_MARKS, 'worst') : '' },
			{ wide: true, html: stats.hype.length >= SCATTER_MINIMUM ? hypeCard(stats) : '' },
			{ wide: true, html: stats.imdb.length >= SCATTER_MINIMUM ? imdbCard(stats) : '' },
			{ group: 'films', html: rankingBars('stats-genres', t('Generi più visti'), stats.genres, t('Servono le schede complete (con la chiave OMDb) per sapere i generi.'), stats.genres.length ? `${t('Un titolo può avere più generi.')}${stats.pending ? t(' Sbiaditi quelli ancora in watchlist.') : ''}${detailsNote}` : '', 'genres', titleCount) },
			{ group: 'films', html: series ? '' : rankingBars('stats-directors', t('Registi più visti'), stats.directors, stats.detailsShare ? t('Ancora nessun regista con almeno due film.') : t('Servono le schede complete (con la chiave OMDb) per sapere i registi.'), stats.directors.length ? `${stats.pending ? t('Chi hai visto almeno una volta e ha almeno due film tra visti e watchlist.') : t('Solo chi hai visto almeno due volte.')}${detailsNote}` : '', 'directors') },
			{ group: 'films', html: !year && stats.perYear.length > 1 && stats.perYear.some(item => item.count) ? columns({
				id: 'stats-years',
				title: t('{units} per anno', { units }),
				items: stats.perYear,
				describe: item => `${item.label}: ${unit(item.count)}`,
				head: ['', units]
			}) : '' },
			{ group: 'films', html: stats.decades.length ? columns({
				id: 'stats-decades',
				title: series ? t('Di che anni sono le serie') : t('Di che anni sono i film'),
				subtitle: stats.pending ? t('Per decennio di uscita: pieni quelli visti, sbiaditi quelli ancora in watchlist.') : t('Per decennio di uscita.'),
				items: stats.decades,
				describe: item => `${item.tableLabel}: ${tn(item.count, '{count} titolo visto', '{count} titoli visti')}${item.total > item.count ? t(', {count} in watchlist', { count: item.total - item.count }) : ''}`,
				head: stats.pending ? ['', t('Visti'), t('In watchlist')] : ['', t('Titoli')],
				row: item => (stats.pending ? [item.tableLabel, item.count, item.total - item.count] : [item.tableLabel, item.count]),
				detail: 'decades'
			}) : '' }
		])}
	`;
}

export function createStatsPage({ getData, getToday }) {
	// Anno scelto ('' = tutto il diario) e cosa si conta: film o serie (interruttore in alto).
	let year = '';
	let kind = 'movies';
	// Zoom dei grafici a locandine nelle card (bindHypeZoom), per id della card: la vista passa al grafico a tutto
	// schermo e ritorno.
	const scatterZooms = new Map();

	const options = () => ({ year, kind, today: getToday() });

	function renderView() {
		// L'anno scelto può non esserci più (visioni eliminate).
		if (year && !statsYears(ofKind(getData()?.viewings, kind)).includes(year)) year = '';
		return `
			${pageHeader(t('Statistiche'), t('Il tuo diario in numeri.'), `<a class="icon-button" href="#diario" aria-label="${t('Torna al diario')}" title="${t('Diario')}">${icon('archive')}</a>`)}
			<div id="stats-content" class="stats-page">${renderStats(getData(), options())}</div>
			${DETAIL_DIALOG}
			${HYPE_DIALOG}
		`;
	}

	function updateContent(focus) {
		const container = document.getElementById('stats-content');
		if (!container) return;
		container.innerHTML = renderStats(getData(), options());
		bindContent();
		if (focus) document.querySelector(focus)?.focus({ preventScroll: true });
	}

	function bindContent() {
		scatterZooms.clear();
		for (const id of ['stats-hype', 'stats-imdb']) {
			const zoom = bindHypeZoom(document.getElementById(`${id}-title`)?.closest('.stats-card'));
			if (zoom) scatterZooms.set(id, zoom);
		}
		document.querySelector('[data-stats-year]')?.addEventListener('change', event => {
			year = event.target.value;
			updateContent();
		});
		document.querySelectorAll('[data-stats-kind]').forEach(button => button.addEventListener('click', () => {
			if (kind === button.dataset.statsKind) return;
			kind = button.dataset.statsKind;
			// L'anno scelto può non avere visioni dell'altro tipo: si riparte da tutto il diario.
			year = '';
			updateContent(`[data-stats-kind="${kind}"]`);
		}));
	}

	// Foglio con i titoli di una barra: si chiude con la X, con Indietro, trascinandolo o toccando fuori, e la pagina torna
	// dov'era. Le locandine aprono la scheda sopra il foglio.
	function bindDetailDialog(container) {
		const dialog = document.getElementById('stats-detail-dialog');
		if (!dialog) return;
		const body = document.getElementById('stats-detail-body');
		const tabsContainer = document.getElementById('stats-detail-tabs');
		let scrollPosition = null;
		let tabs = [];
		const showTab = active => {
			tabsContainer.innerHTML = tabs.length ? detailTabs(tabs, active) : '';
			if (tabs.length) body.innerHTML = tabs[active].body;
			body.scrollTop = 0;
		};
		container.addEventListener('click', event => {
			const trigger = event.target.closest('[data-stats-detail]');
			const content = trigger && detailContent(computeStats(getData(), options()), trigger.dataset.statsDetail);
			if (!content) return;
			document.getElementById('stats-detail-title').textContent = content.title;
			document.getElementById('stats-detail-summary').textContent = content.summary;
			tabs = content.tabs || [];
			if (!tabs.length) body.innerHTML = content.body;
			scrollPosition = { left: window.scrollX, top: window.scrollY };
			dialog.showModal();
			showTab(0);
			// Il focus va sulla X, non sulla prima locandina (che mostrerebbe il contorno).
			document.getElementById('stats-detail-close')?.focus();
		});
		document.getElementById('stats-detail-close')?.addEventListener('click', () => dialog.close());
		dialog.addEventListener('click', event => {
			if (event.target === dialog) return void dialog.close();
			const tab = event.target.closest('[data-stats-detail-tab]');
			if (!tab || tab.classList.contains('active')) return;
			morphDialog(dialog, () => showTab(Number(tab.dataset.statsDetailTab)));
			tabsContainer.querySelector(`[data-stats-detail-tab="${tab.dataset.statsDetailTab}"]`)?.focus();
		});
		dialog.addEventListener('close', () => {
			if (scrollPosition && dialog.isConnected) window.scrollTo({ ...scrollPosition, behavior: 'instant' });
			scrollPosition = null;
		});
	}

	// Grafico a locandine a tutto schermo: la finestra riceve una copia del grafico con la vista della card, e alla
	// chiusura la card prende la vista della finestra. Le locandine aprono la scheda sopra.
	function bindHypeDialog(container) {
		const dialog = document.getElementById('stats-hype-dialog');
		if (!dialog) return;
		const body = document.getElementById('stats-hype-dialog-body');
		let fullZoom = null;
		let cardZoom = null;
		let scrollPosition = null;
		let opener = null;
		container.addEventListener('click', event => {
			const trigger = event.target.closest('[data-hype-fullscreen]');
			const chart = trigger?.closest('.stats-card');
			const scatter = chart?.querySelector('.hype-scatter');
			if (!scatter) return;
			const title = chart.querySelector('.stats-card-title');
			opener = trigger;
			cardZoom = scatterZooms.get(title.id.replace(/-title$/, '')) || null;
			scrollPosition = { left: window.scrollX, top: window.scrollY };
			dialog.showModal();
			document.getElementById('stats-hype-dialog-title').textContent = title.textContent;
			document.getElementById('stats-hype-dialog-zoom').innerHTML = hypeZoomControls(false);
			body.innerHTML = `${scatter.outerHTML}${chart.querySelector('.hype-zoom-hint')?.outerHTML || ''}<p class="visually-hidden hype-zoom-status" role="status"></p>`;
			fullZoom = bindHypeZoom(dialog, cardZoom?.getView());
			dialog.querySelector('[data-hype-plot]')?.focus({ preventScroll: true });
		});
		document.getElementById('stats-hype-dialog-close')?.addEventListener('click', () => dialog.close());
		dialog.addEventListener('close', () => {
			if (fullZoom) cardZoom?.setView(fullZoom.getView());
			fullZoom = null;
			cardZoom = null;
			body.innerHTML = '';
			if (scrollPosition && dialog.isConnected) window.scrollTo({ ...scrollPosition, behavior: 'instant' });
			scrollPosition = null;
			if (opener?.isConnected) opener.focus({ preventScroll: true });
			opener = null;
		});
	}

	function bind() {
		const container = document.getElementById('stats-content');
		if (!container) return;
		bindDetailDialog(container);
		bindHypeDialog(container);
		bindContent();
	}

	return { renderView, bind };
}
