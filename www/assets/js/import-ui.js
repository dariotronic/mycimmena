// Finestra dell'importazione (PIANO.md, §9 e Fase 5), per la watchlist (kind 'watchlist') o per diario e voti
// (kind 'diary', history-import.js): come scaricare il file da Letterboxd o IMDb, scelta del file, abbinamento con
// l'indicatore "Abbinamento 34/120 · ancora circa 2 minuti", riepilogo con i titoli da controllare, salvataggio.
// I file di IMDb non hanno abbinamento (hanno già tutto, watchlist-import.js): si passa subito al riepilogo.
// Dalle Impostazioni si parte come nel benvenuto: prima da dove (`source`), con i passaggi solo per quel servizio, poi
// tutti i file insieme; dopo la watchlist, diario e voti (gli stessi file, o per IMDb come scaricare i voti).
// Si può chiudere a metà: il lavoro resta salvato (con il suo kind) e alla riapertura si riprende.
import { escapeHtml, formatDate, movieName } from './domain.js';
import { searchImdb } from './imdb.js';
import { hydrateIcons, icon } from './icons.js';
import { showErrorToast, showToast } from './toasts.js';
import { createJob, IMPORT_SOURCES, jobSummary, moviesToImport, readWatchlistFiles, resolveDoubt, runMatching, sortImportFiles } from './watchlist-import.js';
import { createBackgroundTask } from './background-task.js';
import { BUSY_DAY, busyDays, markedCount, readHistoryFiles, undatedCount, viewingCount, viewingsToImport } from './history-import.js';
import { t, tn } from './i18n.js';

// Passaggi per scaricare diario e voti.
export const historyHowTo = () => `
	<div class="onboarding-import">
		<section>
			<h2>Letterboxd</h2>
			<ol>
				<li>${t('Apri letterboxd.com dal browser (nell’app di Letterboxd l’esportazione non c’è).')}</li>
				<li>${t('Impostazioni → scheda <strong>Data</strong> → <strong>Export your data</strong>.')}</li>
				<li>${t('Dai lo <code>.zip</code> a myCimmena così com’è: prende diario, recensioni, voti e film visti.')}</li>
			</ol>
		</section>
		${IMDB_RATINGS_HOW_TO}
	</div>
	<p class="help-text">${t('Ogni visione entra nel diario con il suo voto (le stelle di Letterboxd raddoppiate: 3½ stelle = 7 spipe). Le date di IMDb sono quelle dei voti, non per forza delle visioni: prima di importare scegli quali tenere. Le visioni già nel diario si saltano.')}</p>
`;

// I voti di IMDb, a parte (IMDb esporta ogni pagina per conto suo): qui e nel benvenuto dopo la watchlist.
export const IMDB_RATINGS_HOW_TO = `
		<section>
			<h2>IMDb</h2>
			<ol>
				<li>${t('Apri imdb.com e la pagina <strong>Your Ratings</strong> (i tuoi voti).')}</li>
				<li>${t('Menu <strong>⋯</strong> → <strong>Export</strong>.')}</li>
				<li>${t('Dalla pagina <strong>Your exports</strong> scarica il file <code>.csv</code> quando è pronto.')}</li>
				<li>${t('Hai anche una lista dei film che hai visto? Esportala allo stesso modo (apri la lista → <strong>⋯</strong> → <strong>Export</strong>) e scegli i file insieme.')}</li>
			</ol>
		</section>
`;

// Passaggi per scaricare il file, uguali nell'onboarding e qui. `source` ('letterboxd' o 'imdb'): solo quel servizio
// (l'onboarding chiede prima da dove, e il nome è già nel titolo della pagina).
const WATCHLIST_HOW_TO = {
	letterboxd: heading => `
		<section>
			<h2>${heading || 'Letterboxd'}</h2>
			<ol>
				<li>${t('Apri letterboxd.com dal browser (nell’app di Letterboxd l’esportazione non c’è).')}</li>
				<li>${t('Impostazioni → scheda <strong>Data</strong> → <strong>Export your data</strong>.')}</li>
				<li>${t('Si scarica un file <code>.zip</code>: myCimmena lo legge così com’è.')}</li>
			</ol>
		</section>
	`,
	imdb: heading => `
		<section>
			<h2>${heading || 'IMDb'}</h2>
			<ol>
				<li>${t('Apri imdb.com e la tua <strong>Watchlist</strong>.')}</li>
				<li>${t('Menu <strong>⋯</strong> → <strong>Export</strong>.')}</li>
				<li>${t('Dalla pagina <strong>Your exports</strong> scarica il file <code>.csv</code> quando è pronto.')}</li>
				<li>${t('Vuoi anche i voti? Dalla pagina <strong>Your Ratings</strong>, sempre <strong>⋯</strong> → <strong>Export</strong>. Puoi scegliere i file tutti insieme: myCimmena capisce da sola qual è la watchlist e quali sono i voti.')}</li>
			</ol>
		</section>
	`
};
export const importHowTo = (source = '') => `
	<div class="onboarding-import">${WATCHLIST_HOW_TO[source] ? WATCHLIST_HOW_TO[source](t('Come scaricare il file')) : `${WATCHLIST_HOW_TO.letterboxd()}${WATCHLIST_HOW_TO.imdb()}`}</div>
`;

export const FILE_ACCEPT ='.csv,.zip,text/csv,text/comma-separated-values,application/zip,application/x-zip-compressed,application/octet-stream';

// Per più file insieme (IMDb ne fa uno per lista): il selettore li accetta tutti.
export const fileInput = (attribute, label) => `<label class="button file-button">${label}<input type="file" accept="${FILE_ACCEPT}" multiple ${attribute}></label>`;

// Cosa succede con le scelte fatte: sotto le date, e di nuovo a ogni spunta.
// Quante visioni hanno la data e quante no, con le scelte di adesso (per la barra sotto i giorni).
export function datesCounts(job) {
	const undated = undatedCount(job);
	return { dated: viewingCount(job) - undated, undated };
}

export function datesStatus(job) {
	const { dated, undated } = datesCounts(job);
	if (!undated) return t('Così tutte le visioni hanno la loro data.');
	if (!dated) return t('Così tutte le visioni restano senza data: stanno in fondo al diario e contano solo nelle statistiche di sempre.');
	return t('Così {dated} e {undated} senza: quelle stanno in fondo al diario e contano solo nelle statistiche di sempre.', {
		dated: tn(dated, '{count} visione ha la data', '{count} visioni hanno la data'),
		undated: tn(undated, '{count} resta', '{count} restano')
	});
}

const MONTHS_SHORT = [t('gen'), t('feb'), t('mar'), t('apr'), t('mag'), t('giu'), t('lug'), t('ago'), t('set'), t('ott'), t('nov'), t('dic')];
// Il giorno come un foglietto del calendario: numero, mese e anno.
function dayTile(date) {
	const [year, month, day] = String(date).split('-');
	return `<span class="import-day-tile" aria-hidden="true"><b>${Number(day)}</b><small>${escapeHtml(MONTHS_SHORT[Number(month) - 1] || '')}</small><small>${escapeHtml(year)}</small></span>`;
}
// I primi titoli di un giorno, e quanti altri.
const PREVIEW_TITLES = 3;
const titlesPreview = titles => `${titles.slice(0, PREVIEW_TITLES).join(', ')}${titles.length === PREVIEW_TITLES + 1 ? t(' e un altro') : titles.length > PREVIEW_TITLES ? t(' e altri {count}', { count: titles.length - PREVIEW_TITLES }) : ''}`;
// La barra sotto i giorni: quante visioni con la data (colore pieno) e quante senza.
export function datesMeter(job) {
	const { dated, undated } = datesCounts(job);
	const share = dated + undated ? Math.round((dated / (dated + undated)) * 1000) / 10 : 0;
	return `
		<div class="import-dates-meter">
			<div class="import-dates-bar" aria-hidden="true"><span data-import-dates-bar style="width: ${share}%"></span></div>
			<div class="import-dates-legend" aria-hidden="true">
				<span class="import-dates-dated"><i></i>${t('{count} con la data', { count: `<b data-import-dated>${dated}</b>` })}</span>
				<span class="import-dates-undated"><i></i>${t('{count} senza', { count: `<b data-import-undated>${undated}</b>` })}</span>
			</div>
			<p class="import-dates-status" role="status" data-import-dates-status>${escapeHtml(datesStatus(job))}</p>
		</div>
	`;
}

// Le date segnate (del voto, o di quando un film è stato segnato come visto): quali tenere, prima di salvare.
// I giorni con almeno BUSY_DAY titoli uno per uno, con i loro titoli, di partenza senza data; gli altri giorni insieme,
// di partenza con la data (keepsDate in history-import.js). Ogni giorno ha un interruttore: acceso, i titoli di quel
// giorno tengono la data. Le caselle restano checkbox (il codice legge `checked`), disegnate come gli interruttori
// delle Impostazioni.
export function renderDateChoices(job) {
	const marked = markedCount(job);
	if (!marked) return '';
	const busy = busyDays(job);
	const imdb = job.source === 'imdb';
	const lead = imdb
		? t('IMDb dà il giorno del voto, non quello della visione.')
		: tn(marked, 'Per {count} film Letterboxd dà il giorno in cui l’hai segnato come visti, non quello della visione.', 'Per {count} film Letterboxd dà il giorno in cui li hai segnati come visti, non quello della visione.');
	const others = marked - busy.reduce((sum, day) => sum + day.count, 0);
	const state = `<small class="import-day-state" aria-hidden="true"><span class="import-day-on">${t('Tengono la data')}</span><span class="import-day-off">${t('Senza data')}</span></small>`;
	const row = ({ attribute, checked, tile, title, help = '', label, more = '' }) => `
		<li class="import-day">
			<label class="import-day-head">
				${tile}
				<span class="import-day-copy"><strong>${escapeHtml(title)}</strong>${help ? `<small>${escapeHtml(help)}</small>` : ''}${state}</span>
				<input class="import-switch" type="checkbox" role="switch" aria-label="${escapeHtml(label)}" ${attribute}${checked ? ' checked' : ''}>
			</label>
			${more}
		</li>
	`;
	const days = busy.map(day => row({
		attribute: `data-import-keep-day="${escapeHtml(day.date)}"`,
		checked: job.keepDays?.[day.date] === true,
		tile: dayTile(day.date),
		title: tn(day.count, '{count} titolo', '{count} titoli'),
		label: t('{date}, {titles}: li ho visti quel giorno', { date: formatDate(day.date), titles: tn(day.count, '{count} titolo', '{count} titoli') }),
		more: `
			<details class="import-day-titles">
				<summary><span class="import-day-preview">${escapeHtml(titlesPreview(day.titles))}</span><span class="import-day-hide">${t('Nascondi i titoli')}</span>${icon('expand_more')}</summary>
				<p>${escapeHtml(day.titles.join(', '))}</p>
			</details>
		`
	}));
	const rest = others > 0 ? row({
		attribute: 'data-import-keep-other',
		checked: job.keepOtherDays !== false,
		tile: `<span class="import-day-tile import-day-tile-icon" aria-hidden="true">${icon('event')}</span>`,
		title: busy.length ? t('Gli altri giorni') : t('Tieni le date'),
		help: busy.length
			? t('{titles}, al massimo {max} per giorno: probabilmente visti quel giorno', { titles: tn(others, '{count} titolo', '{count} titoli'), max: BUSY_DAY - 1 })
			: t('{titles}: spegni se non sono i giorni in cui li hai visti', { titles: tn(others, '{count} titolo', '{count} titoli') }),
		label: busy.length ? t('Gli altri giorni: tieni le date') : t('Tieni le date')
	}) : '';
	return `
		<fieldset class="import-dates">
			<legend>${t('Le date')}</legend>
			<div class="import-callout">
				${icon('info')}
				<div>
					<p><strong>${busy.length ? t('Accendi solo i giorni in cui li hai visti davvero') : t('Tieni le date solo se sono quelle delle visioni')}</strong>: ${busy.length ? t('gli altri titoli restano senza data.') : t('spente, i titoli restano senza data.')}</p>
					<p class="help-text">${escapeHtml(lead)}${busy.length ? t(imdb ? ' In {days} hai votato {count} o più titoli insieme: li avrai recuperati.' : ' In {days} hai segnato {count} o più titoli insieme: li avrai recuperati.', { days: tn(busy.length, '{count} giorno', '{count} giorni'), count: BUSY_DAY }) : ''}</p>
				</div>
			</div>
			${busy.length ? `
				<div class="import-days-head">
					<h3>${tn(busy.length, 'Il giorno affollato', '{count} giorni affollati')}</h3>
					${busy.length > 1 ? `
						<div class="import-days-all">
							<button class="import-chip" type="button" data-import-days="all">${t('Tutti con la data')}</button>
							<button class="import-chip" type="button" data-import-days="none">${t('Tutti senza')}</button>
						</div>
					` : ''}
				</div>
				<ul class="import-days">${days.join('')}</ul>
			` : ''}
			${rest ? `<ul class="import-days">${rest}</ul>` : ''}
			${datesMeter(job)}
		</fieldset>
	`;
}

// Come scaricare i voti di IMDb, dopo la watchlist (qui e nel benvenuto).
export const imdbRatingsHowTo = () => `<div class="onboarding-import">${IMDB_RATINGS_HOW_TO.replace('<h2>IMDb</h2>', `<h2>${t('Come scaricare i voti')}</h2>`)}</div>`;

// Dopo un'importazione, quello che c'era negli stessi file per l'altra: diario e voti dopo la watchlist (lo zip di
// Letterboxd, o il file dei voti di IMDb scelto insieme), oppure la watchlist dopo il diario. Senza file (la watchlist
// di IMDb scelta da sola): come scaricare i voti, e il pulsante per sceglierli.
function renderOffer(offer) {
	const diary = offer.kind === 'diary';
	if (!offer.files.length) {
		return `
			<p class="import-summary"><strong>${escapeHtml(offer.done)}</strong></p>
			<p>${t('Hai dato dei voti su IMDb? Esportali anche quelli e li porto nel diario.')}</p>
			${imdbRatingsHowTo()}
			<p class="help-text">${t('Ogni voto entra nel diario. IMDb però dà il giorno del voto, non della visione: prima di importare scegli tu quali date tenere.')}</p>
			<div class="button-row">
				${fileInput('data-import-file', t('Scegli i file dei voti .csv'))}
				<button class="text-button" type="button" data-import-close>${t('No, grazie')}</button>
			</div>
		`;
	}
	return `
		<p class="import-summary"><strong>${escapeHtml(offer.done)}</strong></p>
		<p>${diary ? t('Nei file che hai scelto ci sono anche il diario e i voti: li porto nel diario?') : t('Tra i file che hai scelto c’è anche una watchlist: la porto in myCimmena?')}</p>
		<div class="button-row">
			<button class="button" type="button" data-import-rest>${diary ? t('Importa diario e voti') : t('Importa la watchlist')}</button>
			<button class="text-button" type="button" data-import-close>${t('No, grazie')}</button>
		</div>
	`;
}

// Quanto manca all'abbinamento, in parole; vuoto finché non si sa (servono qualche titolo per misurare il passo).
export function timeLeft(seconds) {
	if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '';
	if (seconds < 60) return t('ancora meno di un minuto');
	return tn(Math.round(seconds / 60), 'ancora circa {count} minuto', 'ancora circa {count} minuti');
}
export const progressLabel = ({ done, total, secondsLeft = null }) => [t('Abbinamento {done}/{total}', { done, total }), timeLeft(secondsLeft)].filter(Boolean).join(' · ');

const candidateButton = (item, candidate) => `
	<button class="import-candidate" type="button" data-import-pick="${escapeHtml(item.key)}" data-movie-id="${escapeHtml(candidate.id)}">
		${candidate.poster ? `<img src="${escapeHtml(candidate.poster.replace(/\._V1_.*\.jpg$/, '._V1_SX120.jpg'))}" alt="" loading="lazy">` : '<span class="import-candidate-empty" aria-hidden="true"></span>'}
		<span><strong>${escapeHtml(movieName(candidate))}</strong>${candidate.stars ? `<small>${escapeHtml(candidate.stars)}</small>` : ''}</span>
	</button>
`;

// Dai voti di IMDb una serie arriva solo con il voto: quali episodi hai visto, il file non lo dice.
function seriesNote(job, matched) {
	if (job.kind !== 'diary' || job.source !== 'imdb') return '';
	const series = matched.filter(item => (item.movie?.type || item.type) === 'series').length;
	if (!series) return '';
	return `<div class="import-callout">${icon('info')}<p><strong>${tn(series, 'Di una serie entra solo il voto', 'Di {count} serie entra solo il voto')}</strong>: ${t('IMDb non dice quali episodi hai visto. Nel diario c’è il voto alla serie; gli episodi li segni dalla sua scheda.')}</p></div>`;
}

// `source`: il servizio scelto nelle Impostazioni (i passaggi solo per quello). `skipToDiary`: tra i file scelti ci sono
// anche diario e voti, e dal riepilogo della watchlist si può saltare a quelli.
export function renderImportBody({ job, phase, progress = null, error = '', kind = 'watchlist', offer = null, source = '', skipToDiary = false }) {
	if (!job && offer) return renderOffer(offer);
	if (!job && IMPORT_SOURCES[source]) {
		return `
			<p>${t('Scarica il file così, poi sceglilo qui sotto.')}</p>
			${importHowTo(source)}
			${fileInput('data-import-file', source === 'letterboxd' ? t('Scegli il file .zip') : t('Scegli i file .csv'))}
			${error ? `<p class="status-message error" role="alert">${escapeHtml(error)}</p>` : ''}
		`;
	}
	if (!job && kind === 'diary') {
		return `
			<p>${t('Porta in myCimmena il diario e i voti di Letterboxd o IMDb. Prima scarica il file dal sito:')}</p>
			${historyHowTo()}
			${fileInput('data-import-file', t('Scegli i file (.zip o .csv)'))}
			${error ? `<p class="status-message error" role="alert">${escapeHtml(error)}</p>` : ''}
		`;
	}
	if (!job) {
		return `
			<p>${t('Porta in myCimmena i film da vedere salvati su Letterboxd o IMDb. Prima scarica il file dal sito:')}</p>
			${importHowTo()}
			${fileInput('data-import-file', t('Scegli i file (.zip o .csv)'))}
			${error ? `<p class="status-message error" role="alert">${escapeHtml(error)}</p>` : ''}
		`;
	}
	const summary = jobSummary(job);
	const sourceName = IMPORT_SOURCES[job.source] || job.source;
	if (phase === 'matching' || summary.pending) {
		const done = progress?.done ?? summary.total - summary.pending;
		return `
			<p>${t(job.kind === 'diary' ? 'Diario di {source}{file}: cerco ogni titolo su IMDb.' : 'Watchlist di {source}{file}: cerco ogni titolo su IMDb.', { source: escapeHtml(sourceName), file: job.fileName ? ` (${escapeHtml(job.fileName)})` : '' })}</p>
			<div class="import-progress">
				<progress max="${summary.total}" value="${done}"></progress>
				<p role="status">${escapeHtml(progressLabel({ done, total: summary.total, secondsLeft: phase === 'matching' ? progress?.secondsLeft ?? null : null }))}</p>
			</div>
			${error ? `<p class="status-message error" role="alert">${escapeHtml(error)}</p>` : ''}
			<div class="button-row">
				${phase === 'matching'
					? `<button class="button secondary" type="button" data-import-stop>${t('Interrompi')}</button><p class="help-text">${t('Tieni lo schermo acceso finché non ha finito: con lo schermo spento il telefono mette in pausa l’abbinamento. Finché resti qui lo schermo non si spegne da solo; puoi anche usare altre app, e a che punto è lo dice la notifica. Se lo interrompi, quello già abbinato resta e riprendi quando vuoi.')}</p>`
					: `<button class="button" type="button" data-import-resume>${t('Riprendi l’abbinamento')}</button><button class="text-button" type="button" data-import-discard>${t('Annulla l’importazione')}</button>`}
			</div>
		`;
	}
	const doubts = job.items.filter(item => item.status === 'doubt');
	const matched = job.items.filter(item => item.status === 'matched');
	// Dai file di IMDb i titoli non si cercano: sono quelli del file.
	const fromFile = matched.length > 0 && matched.every(item => item.movie?.fileTitle);
	const parts = [fromFile ? tn(summary.matched, '{count} titolo', '{count} titoli') : tn(summary.matched, '{count} trovato', '{count} trovati')];
	if (summary.doubts) parts.push(t('{count} da controllare', { count: summary.doubts }));
	if (summary.duplicates) parts.push(t('{count} già nella tua watchlist', { count: summary.duplicates }));
	if (summary.seen) parts.push(tn(summary.seen, '{count} già visto, lasciato fuori', '{count} già visti, lasciati fuori'));
	const diary = job.kind === 'diary';
	const count = diary ? viewingCount(job) : matched.length;
	if (summary.skipped) parts.push(tn(summary.skipped, '{count} saltato', '{count} saltati'));
	return `
		<p class="import-summary"><strong>${escapeHtml(parts.join(', '))}.</strong></p>
		${fromFile ? `<p class="help-text">${t('Entrano subito, con i titoli del file. Locandine e attori arrivano dopo, in sottofondo: li cerco su IMDb mentre usi l’app.')}</p>` : ''}
		${doubts.length ? `
			<section class="import-doubts" aria-labelledby="import-doubts-title">
				<h3 id="import-doubts-title">${t('Da controllare')}</h3>
				<p class="help-text">${t('Scegli il titolo giusto, oppure salta.')}</p>
				<ul>
					${doubts.map(item => `
						<li class="import-doubt">
							<p><strong>${escapeHtml(item.title)}</strong>${item.year ? ` (${escapeHtml(item.year)})` : ''}</p>
							${item.candidates.length ? `<div class="import-candidates">${item.candidates.map(candidate => candidateButton(item, candidate)).join('')}</div>` : `<p class="help-text">${t('Nessun risultato su IMDb: potrai cercarlo a mano.')}</p>`}
							<button class="text-button" type="button" data-import-pick="${escapeHtml(item.key)}" data-movie-id="">${t('Salta')}</button>
						</li>
					`).join('')}
				</ul>
			</section>
		` : ''}
		${diary && matched.length ? renderDateChoices(job) : ''}
		${seriesNote(job, matched)}
		${matched.length ? `
			<details class="import-found">
				<summary><span>${fromFile ? t('I titoli') : t('Titoli trovati')} (${matched.length})</span>${icon('expand_more')}</summary>
				<ul>${matched.map(item => `<li>${escapeHtml(movieName(item.movie))}</li>`).join('')}</ul>
			</details>
		` : ''}
		<div class="button-row">
			${matched.length ? `<button class="button" type="button" data-import-commit>${diary ? tn(count, 'Importa {count} visione', 'Importa {count} visioni') : tn(count, 'Importa {count} titolo', 'Importa {count} titoli')}</button>` : ''}
			${skipToDiary && !diary ? `<button class="${matched.length ? 'text-button' : 'button'}" type="button" data-import-skip>${t('Salta la watchlist, passa a diario e voti')}</button>` : ''}
			<button class="text-button" type="button" data-import-discard>${t('Annulla l’importazione')}</button>
		</div>
		${doubts.length && matched.length ? `<p class="help-text">${t('I titoli da controllare che non scegli restano fuori.')}</p>` : ''}
	`;
}

export function createImportUi({ store, getData, refresh, askConfirmation, onImported = () => {}, search = query => searchImdb(query), wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
	const dialog = document.getElementById('import-dialog');
	const body = document.getElementById('import-body');
	let job = null;
	let phase = 'idle';
	let progress = null;
	let error = '';
	let stopRequested = false;
	let onDone = () => {};
	let kind = 'watchlist';
	// File scelti insieme che servono all'altra importazione (sortImportFiles), e la proposta dopo il salvataggio.
	let aside = [];
	let offerRest = true;
	let offer = null;
	// Il servizio scelto nelle Impostazioni ('letterboxd' o 'imdb'), per i passaggi e il titolo della finestra.
	let source = '';

	// Per il diario i titoli già nella watchlist non sono doppioni: contano le visioni.
	const watchlistIds = () => (kind === 'diary' ? new Set() : new Set((getData().movies || []).map(movie => movie.id)));
	const title = document.getElementById('import-title');

	function draw() {
		const choosing = !job && !offer && IMPORT_SOURCES[source];
		title.textContent = choosing ? t('Importa da {source}', { source: IMPORT_SOURCES[source] }) : kind === 'diary' ? t('Importa diario e voti') : t('Importa watchlist');
		const skipToDiary = offerRest && kind === 'watchlist' && aside.length > 0;
		body.innerHTML = renderImportBody({ job, phase, progress, error, kind, offer, source, skipToDiary });
		hydrateIcons(body);
	}

	// afterImport: per l'onboarding, che passa al passaggio successivo quando l'importazione è finita; riceve quanto è
	// arrivato: { kind: 'watchlist', count } oppure { kind: 'diary', added, skipped }. Si aspetta prima di chiudere la
	// finestra, così sotto c'è già il passaggio nuovo (senza, per un attimo si rivedeva quello vecchio).
	// Un'importazione lasciata a metà si riprende, qualunque sia il suo tipo. Con `files` (già scelti, dall'onboarding)
	// si parte subito con quelli; `offerRest: false` se dei file per l'altra importazione si occupa chi chiama.
	// `source` (dalle Impostazioni): si parte dai passaggi per quel servizio, e i file scelti vanno prima nella watchlist.
	async function open({ afterImport = () => {}, kind: wanted = 'watchlist', file = null, files = file ? [file] : [], offerRest: rest = true, source: from = '' } = {}) {
		onDone = afterImport;
		offerRest = rest;
		error = '';
		offer = null;
		source = from;
		// File già scelti: si leggono prima di aprire la finestra, che si apre già sull'abbinamento (o sul riepilogo).
		// Prima mostrava per un attimo la scelta del file, con le istruzioni di Letterboxd e IMDb.
		if (files.length && phase !== 'matching') {
			kind = wanted;
			// Da IMDb non c'è niente da abbinare: la finestra si apre sul riepilogo.
			const toMatch = await prepare(files) && jobSummary(job).pending > 0;
			if (toMatch) phase = 'matching';
			draw();
			if (!dialog.open) dialog.showModal();
			if (toMatch) await match();
			return;
		}
		if (phase !== 'matching') job = await store.getImportJob();
		kind = job?.kind || wanted;
		draw();
		if (!dialog.open) dialog.showModal();
	}

	async function match() {
		phase = 'matching';
		stopRequested = false;
		error = '';
		draw();
		// Il passo si misura da quando si (ri)parte: dal primo titolo abbinato, il tempo medio per titolo.
		let pace = null;
		// Nell'app un servizio Android tiene sveglia la pagina con il telefono bloccato, con la notifica dell'avanzamento.
		const task = createBackgroundTask({ title: kind === 'diary' ? t('Importo diario e voti') : t('Importo la watchlist') });
		const before = jobSummary(job);
		await task.start(progressLabel({ done: before.total - before.pending, total: before.total }), before.total - before.pending, before.total);
		try {
			await runMatching(job, {
				search,
				wait,
				watchlistIds: watchlistIds(),
				shouldStop: () => stopRequested,
				onProgress: value => {
					const now = Date.now();
					if (!pace) pace = { at: now, done: value.done };
					const counted = value.done - pace.done;
					progress = { ...value, secondsLeft: counted >= 3 ? ((now - pace.at) / counted) * (value.total - value.done) / 1000 : null };
					task.update(progressLabel(progress), value.done, value.total);
					if (dialog.open) {
						const bar = body.querySelector('.import-progress progress');
						if (bar) bar.value = value.done;
						const label = body.querySelector('.import-progress p');
						if (label) label.textContent = progressLabel(progress);
					}
				},
				save: value => store.saveImportJob(value)
			});
		} catch (problem) {
			error = `${problem.message} ${t('Quello già abbinato resta: riprendi quando vuoi.')}`;
		} finally {
			phase = 'idle';
			progress = null;
			// Finito mentre l'app non era sullo schermo: resta una notifica che lo dice.
			const after = jobSummary(job);
			const away = globalThis.document?.visibilityState === 'hidden';
			await task.stop(!away ? '' : error
				? t('L’abbinamento si è interrotto: apri myCimmena per riprenderlo.')
				: t('Abbinamento finito: {found}{doubts}. Apri myCimmena per salvare.', { found: tn(after.matched, '{count} trovato', '{count} trovati'), doubts: after.doubts ? t(', {count} da controllare', { count: after.doubts }) : '' }));
		}
		await refresh();
		if (dialog.open) draw();
		else if (!jobSummary(job).pending) showToast('importMatched');
	}

	// I titoli già visti nei file del diario scelti insieme alla watchlist: nella watchlist non vanno.
	async function seenIdsOf(files) {
		try {
			return new Set((await readHistoryFiles(files)).entries.map(entry => entry.imdbId).filter(Boolean));
		} catch {
			return new Set();
		}
	}

	// I file scelti si smistano: quelli per l'importazione aperta si importano, gli altri si propongono alla fine. Se
	// sono tutti per l'altra (il file dei voti scelto da "Importa watchlist"), si importano per quella.
	async function chooseFiles(files) {
		if (await prepare(files) && jobSummary(job).pending) await match();
		else draw();
	}

	// Il lavoro nuovo dai file, salvato; false (con l'errore da mostrare) se i file non vanno.
	async function prepare(files) {
		error = '';
		offer = null;
		try {
			const sorted = await sortImportFiles(files);
			const other = kind === 'diary' ? 'watchlist' : 'diary';
			if (!sorted[kind].length && sorted[other].length) kind = other;
			const chosen = sorted[kind].length ? sorted[kind] : files;
			aside = kind === 'watchlist' ? sorted.diary : sorted.watchlist.filter(file => !sorted.diary.includes(file));
			const parsed = kind === 'diary' ? await readHistoryFiles(chosen) : await readWatchlistFiles(chosen);
			const seenIds = kind === 'watchlist' && sorted.diary.length ? await seenIdsOf(sorted.diary) : new Set();
			// I nomi a caso delle esportazioni di IMDb ("1a2b3c4d-5e6f….csv") non dicono niente: non si mostrano.
			const fileName = chosen.map(file => file.name || '').filter(name => name && !/^[0-9a-f]{8}-[0-9a-f-]{8,}\.csv$/i.test(name)).join(', ');
			job = { ...createJob(parsed, { fileName, watchlistIds: watchlistIds(), seenIds }), kind };
			await store.saveImportJob(job);
		} catch (problem) {
			job = null;
			error = problem.message;
			return false;
		}
		return true;
	}

	// Dopo il salvataggio la finestra si chiude, a meno che nei file non ci sia altro da proporre (renderOffer). Dopo la
	// watchlist di IMDb scelta da sola (`from` 'imdb'): come scaricare i voti, come nel benvenuto.
	function finish(done, from = '') {
		const rest = offerRest && aside.length ? aside : [];
		aside = [];
		const askRatings = offerRest && kind === 'watchlist' && from === 'imdb';
		if (!rest.length && !askRatings) return void dialog.close();
		offer = { kind: kind === 'diary' ? 'watchlist' : 'diary', files: rest, done };
		draw();
	}

	// Titoli uniformati nelle Impostazioni: anche quelli appena arrivati da un file prendono il nome internazionale,
	// se si conosce già (gli altri lo prendono con la locandina, title-lookups.js).
	const keepTitlesUniform = async () => {
		if (getData().settings?.importedTitles === 'imdb') await store.setImportedTitles('imdb');
	};

	async function commit() {
		if (job.kind === 'diary') {
			const result = await store.importViewings(viewingsToImport(job));
			await keepTitlesUniform();
			const ids = job.items.filter(item => item.status === 'matched').map(item => item.movie.id);
			await store.clearImportJob();
			job = null;
			await refresh();
			showToast('diaryImported', result);
			onImported(ids);
			await Promise.resolve(onDone({ kind: 'diary', ...result })).catch(showErrorToast);
			finish(t('Diario importato: {viewings}.', { viewings: tn(result.added, '{count} visione', '{count} visioni') }));
			return;
		}
		const movies = moviesToImport(job);
		const from = job.source;
		const added = await store.addToWatchlist(movies);
		await keepTitlesUniform();
		await store.clearImportJob();
		job = null;
		await refresh();
		showToast('watchlistImported', { count: added.length });
		onImported(added);
		await Promise.resolve(onDone({ kind: 'watchlist', count: added.length })).catch(showErrorToast);
		finish(t('Watchlist importata: {titles}.', { titles: tn(added.length, '{count} titolo', '{count} titoli') }), from);
	}

	// Dopo una scelta cambiano solo la barra e la riga che dice cosa succede (i titoli aperti restano aperti).
	function showDatesStatus() {
		const status = body.querySelector('[data-import-dates-status]');
		if (status) status.textContent = datesStatus(job);
		const { dated, undated } = datesCounts(job);
		const bar = body.querySelector('[data-import-dates-bar]');
		if (bar) bar.style.width = `${dated + undated ? Math.round((dated / (dated + undated)) * 1000) / 10 : 0}%`;
		const datedText = body.querySelector('[data-import-dated]');
		if (datedText) datedText.textContent = String(dated);
		const undatedText = body.querySelector('[data-import-undated]');
		if (undatedText) undatedText.textContent = String(undated);
	}

	async function discard() {
		if (!(await askConfirmation(t('L’importazione verrà annullata e i titoli abbinati finora andranno persi. Continuare?')))) return;
		await store.clearImportJob();
		job = null;
		await refresh();
		draw();
	}

	body.addEventListener('click', async event => {
		try {
			if (event.target.closest('[data-import-stop]')) {
				stopRequested = true;
				return;
			}
			if (phase === 'matching') return;
			if (event.target.closest('[data-import-close]')) return void dialog.close();
			if (event.target.closest('[data-import-rest]') && offer) {
				const { kind: next, files } = offer;
				offer = null;
				kind = next;
				return void await chooseFiles(files);
			}
			// Dal riepilogo della watchlist, dritti a diario e voti degli stessi file (la watchlist non entra).
			if (event.target.closest('[data-import-skip]') && aside.length) {
				const files = aside;
				aside = [];
				await store.clearImportJob();
				job = null;
				kind = 'diary';
				await refresh();
				return void await chooseFiles(files);
			}
			const days = event.target.closest('[data-import-days]');
			if (days && job) {
				const keep = days.dataset.importDays === 'all';
				job.keepDays = Object.fromEntries(busyDays(job).map(day => [day.date, keep]));
				job.keepOtherDays = keep;
				body.querySelectorAll('[data-import-keep-day], [data-import-keep-other]').forEach(input => { input.checked = keep; });
				await store.saveImportJob(job);
				return void showDatesStatus();
			}
			if (event.target.closest('[data-import-resume]')) return void await match();
			if (event.target.closest('[data-import-discard]')) return void await discard();
			if (event.target.closest('[data-import-commit]')) return void await commit();
			const pick = event.target.closest('[data-import-pick]');
			if (pick) {
				resolveDoubt(job, pick.dataset.importPick, pick.dataset.movieId || null, { watchlistIds: watchlistIds() });
				await store.saveImportJob(job);
				draw();
			}
		} catch (problem) {
			showErrorToast(problem);
		}
	});
	body.addEventListener('change', async event => {
		// Le spunte delle date: si salvano e cambia solo la riga che dice cosa succede (i titoli aperti restano aperti).
		const day = event.target.closest('[data-import-keep-day]');
		const other = event.target.closest('[data-import-keep-other]');
		if ((day || other) && job) {
			if (day) job.keepDays = { ...job.keepDays, [day.dataset.importKeepDay]: day.checked };
			else job.keepOtherDays = other.checked;
			await store.saveImportJob(job);
			showDatesStatus();
			return;
		}
		const input = event.target.closest('[data-import-file]');
		if (!input?.files?.length) return;
		// Dalla proposta dei voti di IMDb (dopo la watchlist): i file vanno nel diario.
		if (offer) {
			kind = offer.kind;
			offer = null;
		}
		chooseFiles([...input.files]);
	});
	document.getElementById('import-close').addEventListener('click', () => dialog.close());

	return { open, chooseFiles, chooseFile: file => chooseFiles([file]) };
}
