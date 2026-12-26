// Finestra dell'importazione (PIANO.md, §9 e Fase 5), per la watchlist (kind 'watchlist') o per diario e voti
// (kind 'diary', history-import.js): come scaricare il file da Letterboxd o IMDb, scelta del file, abbinamento con
// l'indicatore "Abbinamento 34/120 · ancora circa 2 minuti", riepilogo con i titoli da controllare, salvataggio.
// I file di IMDb non hanno abbinamento (hanno già tutto, watchlist-import.js): si passa subito al riepilogo.
// Dalle Impostazioni si parte come nel benvenuto: prima da dove (`source`), con i passaggi solo per quel servizio, poi
// tutti i file insieme; dopo la watchlist, nella stessa finestra, diario e voti degli stessi file (passo 2 di 2), o per
// IMDb, se i voti non c'erano, come scaricarli.
// Si può chiudere a metà: il lavoro resta salvato (con il suo kind) e alla riapertura si riprende.
// Da Letterboxd (kind 'letterboxd', letterboxd-import.js) lo zip intero, a passi: cosa c'è nel file e cosa portare,
// ricerca su IMDb, i dubbi (con "Vedi su Letterboxd"), i film con il cuore, le date, il riepilogo.
import { escapeHtml, formatDate, movieName } from './domain.js';
import { searchImdb } from './imdb.js';
import { hydrateIcons, icon } from './icons.js';
import { showErrorToast, showToast } from './toasts.js';
import { createJob, IMPORT_SOURCES, jobSummary, moviesToImport, readWatchlistFiles, resolveDoubt, runMatching, sortImportFiles } from './watchlist-import.js';
import { createBackgroundTask } from './background-task.js';
import { BUSY_DAY, busyDays, markedCount, readHistoryFiles, undatedCount, viewingCount, viewingsToImport } from './history-import.js';
import { createLetterboxdJob, diaryView, exportCounts, letterboxdPlan, letterboxdSteps, likedItems, likedOnly, nextStep, previousStep, readLetterboxdExport, searchCounts, wanted } from './letterboxd-import.js';
import { openExternal } from './key-setup.js';
import { t, tn } from './i18n.js';
import { isNativeApp } from './web-app.js';

// Sotto "Interrompi" mentre si abbina. Nell'APK il lavoro va avanti anche usando altre app; nella versione web no
// (PIANO.md, §20): il browser ferma l'app in sottofondo.
const keepAwakeHelp = () => (isNativeApp()
	? t('Tieni lo schermo acceso finché non ha finito: con lo schermo spento il telefono mette in pausa l’abbinamento. Finché resti qui lo schermo non si spegne da solo; puoi anche usare altre app, e a che punto è lo dice la notifica. Se lo interrompi, quello già abbinato resta e riprendi quando vuoi.')
	: t('Resta qui con lo schermo acceso finché non ha finito: se passi a un’altra app o lo schermo si spegne, l’abbinamento si ferma. Quello già abbinato resta e riprendi quando vuoi.'));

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
				<li>${t('Vuoi anche i voti? Dalla pagina <strong>Your Ratings</strong>, sempre <strong>⋯</strong> → <strong>Export</strong>. Lo stesso per le liste che vuoi portare (apri la lista → <strong>⋯</strong> → <strong>Export</strong>).')}</li>
			</ol>
		</section>
	`
};
// IMDb esporta un file per pagina: si scelgono tutti insieme, e la finestra li importa uno dopo l'altro (finish). Lo
// dice prima di scegliere, non dopo la watchlist.
const IMDB_ALL_FILES = () => `
	<div class="import-callout">
		${icon('info')}
		<div><p>${t('<strong>Scegli tutti i file insieme</strong>: la watchlist, i voti e le liste. Capisco da sola cos’è ognuno e li importo uno dopo l’altro, senza richiederteli.')}</p></div>
	</div>
`;
export const importHowTo = (source = '') => `
	<div class="onboarding-import">${WATCHLIST_HOW_TO[source] ? WATCHLIST_HOW_TO[source](t('Come scaricare il file')) : `${WATCHLIST_HOW_TO.letterboxd()}${WATCHLIST_HOW_TO.imdb()}`}${source === 'imdb' ? IMDB_ALL_FILES() : ''}</div>
`;
// Il pulsante per scegliere i file, nelle Impostazioni e nel benvenuto.
export const sourceFilesLabel = source => (source === 'letterboxd' ? t('Scegli il file .zip') : t('Scegli tutti i file .csv'));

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

// Dopo la watchlist di IMDb scelta da sola: come scaricare i voti, e il pulsante per sceglierli. (Quello che negli
// stessi file c'era per l'altra importazione viene subito dopo, senza chiedere: chainHeader.)
function renderOffer(offer) {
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

// Watchlist e voti scelti insieme: due passi nella stessa finestra, uno dopo l'altro (finish). Ogni passo ha il suo
// titolo, tra la barra e il riepilogo; nel secondo, quanto è entrato con il primo (`done`) sta in cima, in un riquadro
// a parte con la spunta: attaccato al riepilogo dei voti, i due numeri si confondevano.
function chainHeader(kind, { step, done = '' }) {
	const next = step === 1 ? (kind === 'diary' ? t('Poi la watchlist, dagli stessi file: non serve sceglierli di nuovo.') : t('Poi diario e voti, dagli stessi file: non serve sceglierli di nuovo.')) : '';
	return `
		${step === 2 && done ? `<p class="import-chain-done">${icon('task_alt')}<span>${escapeHtml(done)}</span></p>` : ''}
		<div class="import-steps">
			<ol class="import-steps-bar" aria-hidden="true"><li class="${step === 1 ? 'active' : 'done'}"></li><li${step === 2 ? ' class="active"' : ''}></li></ol>
			<p class="import-step-label">${t('Passo {step} di {steps}', { step, steps: 2 })}</p>
			${next ? `<p class="help-text">${escapeHtml(next)}</p>` : ''}
		</div>
		<h3 class="import-step-title">${kind === 'diary' ? t('Diario e voti') : t('Watchlist')}</h3>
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

// ——— Letterboxd, a passi (letterboxd-import.js) ———

// In cima a ogni passo: la barra dei passi e "Passo 2 di 5".
function stepHeader(job, step) {
	const steps = letterboxdSteps(job);
	const index = Math.max(0, steps.indexOf(step));
	return `
		<div class="import-steps">
			<ol class="import-steps-bar" aria-hidden="true">${steps.map((id, at) => `<li${at < index ? ' class="done"' : at === index ? ' class="active"' : ''}></li>`).join('')}</ol>
			<p class="import-step-label">${t('Passo {step} di {steps}', { step: index + 1, steps: steps.length })}</p>
		</div>
	`;
}

// I pulsanti in fondo: avanti, indietro (non dal primo passo) e annulla.
function stepNav(step, { label = t('Avanti'), attribute = 'data-lb-next', disabled = false } = {}) {
	return `
		<div class="button-row import-nav">
			<button class="button" type="button" ${attribute}${disabled ? ' disabled' : ''}>${escapeHtml(label)}</button>
			${step !== 'found' ? `<button class="button secondary" type="button" data-lb-back>${t('Indietro')}</button>` : ''}
			<button class="text-button" type="button" data-import-discard>${t('Annulla l’importazione')}</button>
		</div>
	`;
}

// Una riga con l'icona nel riquadro, il titolo e i dettagli; con `part`, l'interruttore per portarla o no.
function partRow({ part = '', iconName, title, detail = '', checked = false }) {
	const tag = part ? 'label' : 'div';
	return `
		<li class="import-day">
			<${tag} class="import-day-head${part ? '' : ' is-static'}">
				<span class="import-day-tile import-day-tile-icon" aria-hidden="true">${icon(iconName)}</span>
				<span class="import-day-copy"><strong>${escapeHtml(title)}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</span>
				${part ? `<input class="import-switch" type="checkbox" role="switch" aria-label="${escapeHtml(title)}" data-lb-part="${part}"${checked ? ' checked' : ''}>` : ''}
			</${tag}>
		</li>
	`;
}

// 1. Cosa c'è nel file, con un interruttore per parte.
function letterboxdFound(job, error) {
	const counts = exportCounts(job);
	const { total, pending } = searchCounts(job);
	const diary = [
		tn(counts.films, '{count} film visto', '{count} film visti'),
		counts.viewings > counts.films ? tn(counts.viewings, '{count} visione', '{count} visioni') : '',
		counts.ratings ? tn(counts.ratings, '{count} voto', '{count} voti') : '',
		counts.notes ? tn(counts.notes, '{count} con una nota', '{count} con una nota') : ''
	].filter(Boolean).join(' · ');
	const rows = [
		counts.watchlist ? partRow({ part: 'watchlist', iconName: 'movie', title: t('Watchlist'), detail: tn(counts.watchlist, '{count} film da vedere@uno', '{count} film da vedere'), checked: job.parts.watchlist }) : '',
		counts.films ? partRow({ part: 'diary', iconName: 'inventory_2', title: t('Diario e voti'), detail: diary, checked: job.parts.diary }) : '',
		counts.likes ? partRow({ part: 'likes', iconName: 'favorite', title: t('Cuori'), detail: tn(counts.likes, '{count} film con il cuore che non è tra i visti: scegli tu dove va', '{count} film con il cuore che non sono tra i visti: scegli tu dove vanno'), checked: job.parts.likes }) : ''
	].join('');
	return `
		<h3 class="import-step-title">${t('Ecco cosa c’è nel file')}</h3>
		<p>${t('Scegli cosa portare in myCimmena.')}</p>
		<ul class="import-days">${rows}</ul>
		<p class="help-text">${t('Restano fuori il profilo, i commenti, le liste e quello che hai cancellato su Letterboxd.')}</p>
		<div class="import-callout">
			${icon('info')}
			<p>${t('Nei file di Letterboxd non c’è l’id di IMDb: cerco ogni film su IMDb per titolo e anno. Se un titolo ha più risultati possibili, poi scegli tu.')}</p>
		</div>
		${error ? `<p class="status-message error" role="alert">${escapeHtml(error)}</p>` : ''}
		${stepNav('found', {
			label: !total ? t('Scegli almeno una parte') : pending ? tn(pending, 'Cerca {count} film su IMDb@uno', 'Cerca {count} film su IMDb') : t('Avanti'),
			attribute: 'data-lb-start',
			disabled: !total
		})}
	`;
}

// 2. La ricerca su IMDb, con l'avanzamento; interrotta, si riprende.
function letterboxdSearch(job, { phase, progress, error }) {
	const { total, pending } = searchCounts(job);
	const done = progress?.done ?? total - pending;
	const matching = phase === 'matching';
	return `
		<h3 class="import-step-title">${t('Ricerca su IMDb')}</h3>
		<p>${t('Cerco ogni film su IMDb per titolo e anno, due alla volta.')}</p>
		<div class="import-progress">
			<progress max="${total}" value="${done}"></progress>
			<p role="status">${escapeHtml(progressLabel({ done, total, secondsLeft: matching ? progress?.secondsLeft ?? null : null }))}</p>
		</div>
		${error ? `<p class="status-message error" role="alert">${escapeHtml(error)}</p>` : ''}
		<div class="button-row">
			${matching
				? `<button class="button secondary" type="button" data-import-stop>${t('Interrompi')}</button><p class="help-text">${keepAwakeHelp()}</p>`
				: `<button class="button" type="button" data-import-resume>${t('Riprendi l’abbinamento')}</button><button class="button secondary" type="button" data-lb-back>${t('Indietro')}</button><button class="text-button" type="button" data-import-discard>${t('Annulla l’importazione')}</button>`}
		</div>
	`;
}

const posterThumb = (movie, className) => (movie?.poster
	? `<img class="${className}" src="${escapeHtml(movie.poster.replace(/\._V1_.*\.jpg$/, '._V1_SX120.jpg'))}" alt="" loading="lazy">`
	: `<span class="${className} is-empty" aria-hidden="true"></span>`);

// Un titolo dubbio: i candidati, oppure la scelta fatta con "Cambia". Il link porta alla pagina del film su
// Letterboxd, dove c'è il regista.
function letterboxdDoubt(item) {
	const link = item.url ? `<button class="import-link" type="button" data-lb-open="${escapeHtml(item.url)}">${t('Vedi su Letterboxd')}${icon('open_in_new')}</button>` : '';
	const head = `<div class="import-doubt-head"><p><strong>${escapeHtml(item.title)}</strong>${item.year ? ` (${escapeHtml(item.year)})` : ''}</p>${link}</div>`;
	if (item.status === 'doubt') {
		return `
			<li class="import-doubt">
				${head}
				${item.candidates.length ? `<div class="import-candidates">${item.candidates.map(candidate => candidateButton(item, candidate)).join('')}</div>` : `<p class="help-text">${t('Nessun risultato su IMDb: potrai cercarlo a mano.')}</p>`}
				<button class="text-button" type="button" data-import-pick="${escapeHtml(item.key)}" data-movie-id="">${t('Salta')}</button>
			</li>
		`;
	}
	const chosen = item.status === 'matched'
		? `<span class="import-candidate is-chosen">${posterThumb(item.movie, 'import-candidate-poster')}<span><strong>${escapeHtml(movieName(item.movie))}</strong>${item.movie.stars ? `<small>${escapeHtml(item.movie.stars)}</small>` : ''}</span>${icon('check')}</span>`
		: `<span class="import-doubt-skipped">${t('Saltato: resta fuori')}</span>`;
	return `
		<li class="import-doubt is-resolved">
			${head}
			<div class="import-doubt-choice">${chosen}<button class="text-button" type="button" data-lb-change="${escapeHtml(item.key)}">${t('Cambia')}</button></div>
		</li>
	`;
}

// 3. I dubbi: tutti quelli trovati dalla ricerca, anche quando sono già risolti (si possono cambiare).
function letterboxdDoubts(job) {
	const items = job.items.filter(item => wanted(job, item) && item.wasDoubt);
	const open = items.filter(item => item.status === 'doubt').length;
	return `
		<h3 class="import-step-title">${t('Da controllare')}</h3>
		<p>${tn(items.length, 'Per questo film IMDb ha più risultati possibili, o nessuno: scegli quello giusto. Nel dubbio guardalo su Letterboxd, dove c’è il regista.', 'Per questi film IMDb ha più risultati possibili, o nessuno: scegli quelli giusti. Nel dubbio guardali su Letterboxd, dove c’è il regista.')}</p>
		<ul class="import-doubt-list">${items.map(letterboxdDoubt).join('')}</ul>
		${open ? `<p class="help-text">${tn(open, 'Ne manca {count}: se non scegli, resta fuori.', 'Ne mancano {count}: quelli che non scegli restano fuori.')}</p>` : ''}
		${stepNav('doubts')}
	`;
}

// 4. I film con il cuore che non sono tra i visti: uno per uno, nella watchlist o nel diario.
function letterboxdLike(item) {
	const option = (choice, iconName, label) => `<button class="pill-switch-option${item.choice === choice ? ' active' : ''}" type="button" aria-pressed="${item.choice === choice}" data-lb-like="${escapeHtml(item.key)}" data-choice="${choice}">${icon(iconName)}${escapeHtml(label)}</button>`;
	const state = item.choice === 'watchlist' ? t('Va nella watchlist') : item.choice === 'diary' ? t('Va nel diario, visto senza data') : t('Resta fuori');
	return `
		<li class="import-like${item.choice ? ` is-${item.choice}` : ''}">
			${posterThumb(item.movie, 'import-like-poster')}
			<div class="import-like-copy">
				<strong>${escapeHtml(movieName(item.movie))}</strong>
				<small>${escapeHtml(state)}</small>
			</div>
			<div class="pill-switch import-like-switch" role="group" aria-label="${escapeHtml(t('Dove va {title}', { title: movieName(item.movie) }))}">
				${option('watchlist', 'movie', t('Watchlist'))}${option('diary', 'inventory_2', t('Diario'))}
			</div>
		</li>
	`;
}

function letterboxdLikes(job) {
	const items = likedItems(job);
	return `
		<h3 class="import-step-title">${t('I cuori')}</h3>
		<p>${tn(items.length, 'Questo film ha il cuore su Letterboxd, ma non l’hai segnato come visto: dove lo metto?', 'Questi film hanno il cuore su Letterboxd, ma non li hai segnati come visti: dove li metto?')}</p>
		${items.length > 1 ? `
			<div class="import-days-all">
				<button class="import-chip" type="button" data-lb-likes-all="watchlist">${t('Tutti nella watchlist')}</button>
				<button class="import-chip" type="button" data-lb-likes-all="diary">${t('Tutti nel diario')}</button>
			</div>
		` : ''}
		<ul class="import-likes">${items.map(letterboxdLike).join('')}</ul>
		<p class="help-text">${t('Nel diario entrano come visti senza data. Tocca di nuovo la scelta per lasciare fuori un film.')}</p>
		${stepNav('likes')}
	`;
}

// 6. Il riepilogo: cosa entra, cosa resta fuori, e i titoli trovati con il nome che hanno su Letterboxd.
function letterboxdSummary(job, watchlistIds, seenIds) {
	const plan = letterboxdPlan(job, { watchlistIds, seenIds });
	const rows = [];
	if (job.parts.watchlist || plan.fromLikes) {
		rows.push(partRow({
			iconName: 'movie',
			title: tn(plan.watchlist.length, '{count} titolo nella watchlist', '{count} titoli nella watchlist'),
			detail: [plan.fromLikes ? tn(plan.fromLikes, '{count} dai cuori', '{count} dai cuori') : '', plan.already ? tn(plan.already, '{count} c’era già', '{count} c’erano già') : '', plan.seen ? tn(plan.seen, '{count} già visto, lasciato fuori', '{count} già visti, lasciati fuori') : ''].filter(Boolean).join(' · ')
		}));
	}
	if (job.parts.diary || plan.likedSeen) {
		rows.push(partRow({
			iconName: 'inventory_2',
			title: tn(plan.viewingCount, '{count} visione nel diario', '{count} visioni nel diario'),
			detail: [plan.undated ? tn(plan.undated, '{count} senza data', '{count} senza data') : plan.viewingCount ? t('tutte con la data') : '', plan.likedSeen ? tn(plan.likedSeen, '{count} dai cuori', '{count} dai cuori') : ''].filter(Boolean).join(' · ')
		}));
	}
	if (plan.left) rows.push(partRow({ iconName: 'remove', title: tn(plan.left, '{count} film resta fuori', '{count} film restano fuori'), detail: t('Non trovati su IMDb, saltati o senza una scelta') }));
	// I titoli che entrano: non i cuori lasciati fuori.
	const found = job.items.filter(item => item.status === 'matched' && wanted(job, item) && !(likedOnly(item) && !item.choice));
	const nothing = !plan.watchlist.length && !plan.viewingCount;
	return `
		<h3 class="import-step-title">${t('Riepilogo')}</h3>
		<p>${nothing ? t('Con le scelte fatte non entra niente: torna indietro per cambiarle.') : t('Ecco cosa entra in myCimmena. Le visioni già nel diario si saltano.')}</p>
		<ul class="import-days">${rows.join('')}</ul>
		${found.length ? `
			<details class="import-found">
				<summary><span>${t('Titoli trovati')} (${found.length})</span>${icon('expand_more')}</summary>
				<ul>${found.map(item => `<li>${escapeHtml(movieName(item.movie))}${movieName(item.movie) !== movieName(item) ? ` <small>· ${t('su Letterboxd {title}', { title: escapeHtml(movieName(item)) })}</small>` : ''}</li>`).join('')}</ul>
			</details>
		` : ''}
		${stepNav('summary', { label: t('Importa'), attribute: 'data-import-commit', disabled: nothing })}
	`;
}

// Il passo del lavoro di Letterboxd. `watchlistIds`: i titoli già nella tua watchlist, per il riepilogo.
function renderLetterboxd({ job, phase, progress, error, watchlistIds, seenIds }) {
	const steps = letterboxdSteps(job);
	const step = phase === 'matching' ? 'search' : steps.includes(job.step) ? job.step : 'summary';
	const views = {
		found: () => letterboxdFound(job, error),
		search: () => letterboxdSearch(job, { phase, progress, error }),
		doubts: () => letterboxdDoubts(job),
		likes: () => letterboxdLikes(job),
		dates: () => `${renderDateChoices(diaryView(job))}${stepNav('dates')}`,
		summary: () => letterboxdSummary(job, watchlistIds, seenIds)
	};
	return `${stepHeader(job, step)}${views[step]()}`;
}

// `source`: il servizio scelto nelle Impostazioni (i passaggi solo per quello). `skipToDiary`: tra i file scelti ci sono
// anche diario e voti, e dal riepilogo della watchlist si può saltare a quelli. `chain`: il passo, se i file sono per
// tutte e due le importazioni (chainHeader). `seenIds`: i titoli già nel diario, che nella watchlist non entrano.
export function renderImportBody({ job, phase, progress = null, error = '', kind = 'watchlist', offer = null, source = '', skipToDiary = false, chain = null, watchlistIds = new Set(), seenIds = new Set() }) {
	if (job?.kind === 'letterboxd') return renderLetterboxd({ job, phase, progress, error, watchlistIds, seenIds });
	if (!job && offer) return renderOffer(offer);
	if (!job && IMPORT_SOURCES[source]) {
		return `
			<p>${t('Scarica il file così, poi sceglilo qui sotto.')}</p>
			${importHowTo(source)}
			${fileInput('data-import-file', sourceFilesLabel(source))}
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
	const steps = chain ? chainHeader(job.kind, chain) : '';
	if (phase === 'matching' || summary.pending) {
		const done = progress?.done ?? summary.total - summary.pending;
		return `
			${steps}
			<p>${t(job.kind === 'diary' ? 'Diario di {source}{file}: cerco ogni titolo su IMDb.' : 'Watchlist di {source}{file}: cerco ogni titolo su IMDb.', { source: escapeHtml(sourceName), file: job.fileName ? ` (${escapeHtml(job.fileName)})` : '' })}</p>
			<div class="import-progress">
				<progress max="${summary.total}" value="${done}"></progress>
				<p role="status">${escapeHtml(progressLabel({ done, total: summary.total, secondsLeft: phase === 'matching' ? progress?.secondsLeft ?? null : null }))}</p>
			</div>
			${error ? `<p class="status-message error" role="alert">${escapeHtml(error)}</p>` : ''}
			<div class="button-row">
				${phase === 'matching'
					? `<button class="button secondary" type="button" data-import-stop>${t('Interrompi')}</button><p class="help-text">${keepAwakeHelp()}</p>`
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
		${steps}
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
	// File scelti insieme che servono all'altra importazione (sortImportFiles), e la proposta dei voti di IMDb.
	let aside = [];
	let offerRest = true;
	let offer = null;
	// Il secondo passo con gli stessi file (finish): { done }, cosa è entrato con il primo.
	let chained = null;
	// Il servizio scelto nelle Impostazioni ('letterboxd' o 'imdb'), per i passaggi e il titolo della finestra.
	let source = '';

	// Per il diario i titoli già nella watchlist non sono doppioni: contano le visioni. Da Letterboxd neanche durante la
	// ricerca (un film visto può essere nella tua watchlist): quelli della watchlist si contano nel riepilogo.
	const watchlistMovieIds = () => new Set((getData().movies || []).map(movie => movie.id));
	const watchlistIds = () => (kind === 'watchlist' ? watchlistMovieIds() : new Set());
	// I titoli già nel diario: nella watchlist non entrano, come quelli votati negli stessi file.
	const diaryMovieIds = () => new Set((getData().viewings || []).map(viewing => viewing.movieId));
	const title = document.getElementById('import-title');
	const letterboxd = () => job?.kind === 'letterboxd';
	// Le voci che contano per l'abbinamento: da Letterboxd solo quelle delle parti scelte.
	const scope = () => (letterboxd() ? { ...job, items: job.items.filter(item => wanted(job, item)) } : job);

	function draw() {
		const choosing = !job && !offer && IMPORT_SOURCES[source];
		const chain = !job ? null : chained ? { step: 2, done: chained.done } : offerRest && aside.length ? { step: 1 } : null;
		// I due passi con gli stessi file hanno lo stesso titolo, il servizio: cosa si importa lo dice il passo.
		const from = choosing ? IMPORT_SOURCES[source] : letterboxd() ? 'Letterboxd' : chain ? IMPORT_SOURCES[job.source] : '';
		title.textContent = from ? t('Importa da {source}', { source: from }) : kind === 'diary' ? t('Importa diario e voti') : t('Importa watchlist');
		const skipToDiary = offerRest && kind === 'watchlist' && aside.length > 0;
		body.innerHTML = renderImportBody({ job, phase, progress, error, kind, offer, source, skipToDiary, chain, watchlistIds: watchlistMovieIds(), seenIds: diaryMovieIds() });
		hydrateIcons(body);
	}

	// Da un passo all'altro (Letterboxd): si salva, e la finestra torna in cima.
	async function goToStep(step) {
		job.step = step;
		await store.saveImportJob(job);
		draw();
		const scroller = body.closest('.dialog-scroll');
		if (scroller) scroller.scrollTop = 0;
	}

	// afterImport: per l'onboarding, che passa al passaggio successivo quando l'importazione è finita; riceve quanto è
	// arrivato: { kind: 'watchlist', count }, { kind: 'diary', added, skipped } o { kind: 'letterboxd', watchlist, diary }. Si aspetta prima di chiudere la
	// finestra, così sotto c'è già il passaggio nuovo (senza, per un attimo si rivedeva quello vecchio).
	// Un'importazione lasciata a metà si riprende, qualunque sia il suo tipo. Con `files` (già scelti, dall'onboarding)
	// si parte subito con quelli; `offerRest: false` se dei file per l'altra importazione si occupa chi chiama. Se no,
	// con watchlist e voti negli stessi file, `afterImport` arriva due volte: una per passo.
	// `source` (dalle Impostazioni): si parte dai passaggi per quel servizio, e i file scelti vanno prima nella watchlist.
	async function open({ afterImport = () => {}, kind: wantedKind = 'watchlist', file = null, files = file ? [file] : [], offerRest: rest = true, source: from = '' } = {}) {
		onDone = afterImport;
		offerRest = rest;
		error = '';
		offer = null;
		chained = null;
		source = from;
		// File già scelti: si leggono prima di aprire la finestra, che si apre già sull'abbinamento (o sul riepilogo).
		// Prima mostrava per un attimo la scelta del file, con le istruzioni di Letterboxd e IMDb.
		if (files.length && phase !== 'matching') {
			kind = wantedKind;
			// Da IMDb non c'è niente da abbinare: la finestra si apre sul riepilogo. Da Letterboxd sul primo passo.
			const toMatch = await prepare(files) && !letterboxd() && jobSummary(job).pending > 0;
			if (toMatch) phase = 'matching';
			draw();
			if (!dialog.open) dialog.showModal();
			if (toMatch) await match();
			return;
		}
		if (phase !== 'matching') job = await store.getImportJob();
		kind = job?.kind || wantedKind;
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
		const task = createBackgroundTask({ title: letterboxd() ? t('Importo da Letterboxd') : kind === 'diary' ? t('Importo diario e voti') : t('Importo la watchlist') });
		const before = jobSummary(scope());
		await task.start(progressLabel({ done: before.total - before.pending, total: before.total }), before.total - before.pending, before.total);
		try {
			await runMatching(job, {
				search,
				wait,
				watchlistIds: watchlistIds(),
				shouldStop: () => stopRequested,
				// Da Letterboxd due ricerche alla volta, solo per le parti scelte.
				...(letterboxd() ? { only: item => wanted(job, item), parallel: 2 } : {}),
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
			// Ricerca finita: da Letterboxd si passa da soli al passo dopo.
			if (letterboxd() && !searchCounts(job).pending) {
				job.step = nextStep(job, 'search');
				await store.saveImportJob(job);
			}
		} catch (problem) {
			error = `${problem.message} ${t('Quello già abbinato resta: riprendi quando vuoi.')}`;
		} finally {
			phase = 'idle';
			progress = null;
			// Finito mentre l'app non era sullo schermo: resta una notifica che lo dice.
			const after = jobSummary(scope());
			const away = globalThis.document?.visibilityState === 'hidden';
			await task.stop(!away ? '' : error
				? t('L’abbinamento si è interrotto: apri myCimmena per riprenderlo.')
				: t('Abbinamento finito: {found}{doubts}. Apri myCimmena per salvare.', { found: tn(after.matched, '{count} trovato', '{count} trovati'), doubts: after.doubts ? t(', {count} da controllare', { count: after.doubts }) : '' }));
		}
		await refresh();
		if (dialog.open) {
			draw();
			const scroller = body.closest('.dialog-scroll');
			if (scroller && letterboxd()) scroller.scrollTop = 0;
		} else if (!jobSummary(scope()).pending) showToast('importMatched');
	}

	// I titoli già visti nei file del diario scelti insieme alla watchlist: nella watchlist non vanno.
	async function seenIdsOf(files) {
		try {
			return new Set((await readHistoryFiles(files)).entries.map(entry => entry.imdbId).filter(Boolean));
		} catch {
			return new Set();
		}
	}

	// I file scelti si smistano: quelli per l'importazione aperta si importano, gli altri vengono dopo (finish). Se
	// sono tutti per l'altra (il file dei voti scelto da "Importa watchlist"), si importano per quella.
	async function chooseFiles(files) {
		if (await prepare(files) && !letterboxd() && jobSummary(job).pending) await match();
		else draw();
	}

	// Il lavoro nuovo dai file, salvato; false (con l'errore da mostrare) se i file non vanno.
	async function prepare(files) {
		error = '';
		offer = null;
		try {
			// Lo zip di Letterboxd (o i suoi CSV): un lavoro solo, a passi, con tutto quello che c'è.
			const fromLetterboxd = await readLetterboxdExport(files);
			if (fromLetterboxd) {
				kind = 'letterboxd';
				aside = [];
				job = createLetterboxdJob(fromLetterboxd, { fileName: files.map(file => file.name || '').filter(Boolean).join(', ') });
				await store.saveImportJob(job);
				return true;
			}
			const sorted = await sortImportFiles(files);
			const other = kind === 'diary' ? 'watchlist' : 'diary';
			if (!sorted[kind].length && sorted[other].length) kind = other;
			const chosen = sorted[kind].length ? sorted[kind] : files;
			aside = kind === 'watchlist' ? sorted.diary : sorted.watchlist.filter(file => !sorted.diary.includes(file));
			const parsed = kind === 'diary' ? await readHistoryFiles(chosen) : await readWatchlistFiles(chosen);
			// Nella watchlist non entrano i titoli già visti: quelli nel diario e quelli nei voti scelti insieme.
			const seenIds = kind === 'watchlist' ? new Set([...diaryMovieIds(), ...(sorted.diary.length ? await seenIdsOf(sorted.diary) : [])]) : new Set();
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

	// Dopo il salvataggio: quello che negli stessi file c'è per l'altra importazione (i voti di IMDb scelti con la
	// watchlist) viene subito dopo, nella stessa finestra. Prima si chiedeva "li porto nel diario?", e chi aveva già
	// scelto i voti pensava di doverli scegliere di nuovo. Dopo la watchlist di IMDb scelta da sola (`from` 'imdb'): come
	// scaricare i voti, come nel benvenuto (renderOffer). Se no la finestra si chiude.
	async function finish(done, from = '') {
		const rest = offerRest && aside.length ? aside : [];
		aside = [];
		if (rest.length) {
			chained = { done };
			kind = kind === 'diary' ? 'watchlist' : 'diary';
			await chooseFiles(rest);
			const scroller = body.closest('.dialog-scroll');
			if (scroller) scroller.scrollTop = 0;
			return;
		}
		chained = null;
		if (!(offerRest && kind === 'watchlist' && from === 'imdb')) return void dialog.close();
		offer = { kind: 'diary', done };
		draw();
	}

	// Titoli uniformati nelle Impostazioni: anche quelli appena arrivati da un file prendono il nome internazionale,
	// se si conosce già (gli altri lo prendono con la locandina, title-lookups.js).
	const keepTitlesUniform = async () => {
		if (getData().settings?.importedTitles === 'imdb') await store.setImportedTitles('imdb');
	};

	// Da Letterboxd, tutto insieme: la watchlist, poi le visioni.
	async function commitLetterboxd() {
		const plan = letterboxdPlan(job, { watchlistIds: watchlistMovieIds(), seenIds: diaryMovieIds() });
		const added = plan.watchlist.length ? await store.addToWatchlist(plan.watchlist) : [];
		const result = plan.viewings.length ? await store.importViewings(plan.viewings) : { added: 0, skipped: 0 };
		await keepTitlesUniform();
		const ids = [...new Set([...added, ...plan.viewings.map(item => item.movie.id)])];
		await store.clearImportJob();
		job = null;
		await refresh();
		showToast('letterboxdImported', { watchlist: added.length, diary: result.added });
		onImported(ids);
		await Promise.resolve(onDone({ kind: 'letterboxd', watchlist: added.length, diary: result.added })).catch(showErrorToast);
		dialog.close();
	}

	async function commit() {
		if (letterboxd()) return void await commitLetterboxd();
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
			await finish(t('Diario importato: {viewings}.', { viewings: tn(result.added, '{count} visione', '{count} visioni') }));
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
		await finish(t('Watchlist importata: {titles}.', { titles: tn(added.length, '{count} titolo', '{count} titoli') }), from);
	}

	// Dopo una scelta cambiano solo la barra e la riga che dice cosa succede (i titoli aperti restano aperti).
	const datesJob = () => (letterboxd() ? diaryView(job) : job);
	function showDatesStatus() {
		const status = body.querySelector('[data-import-dates-status]');
		if (status) status.textContent = datesStatus(datesJob());
		const { dated, undated } = datesCounts(datesJob());
		const bar = body.querySelector('[data-import-dates-bar]');
		if (bar) bar.style.width = `${dated + undated ? Math.round((dated / (dated + undated)) * 1000) / 10 : 0}%`;
		const datedText = body.querySelector('[data-import-dated]');
		if (datedText) datedText.textContent = String(dated);
		const undatedText = body.querySelector('[data-import-undated]');
		if (undatedText) undatedText.textContent = String(undated);
	}

	async function discard() {
		if (!(await askConfirmation(t('L’importazione verrà annullata e i titoli abbinati finora andranno persi. Continuare?')))) return;
		// Da Letterboxd si torna alla scelta del file di Letterboxd.
		if (letterboxd()) {
			source = 'letterboxd';
			kind = 'watchlist';
		}
		await store.clearImportJob();
		job = null;
		chained = null;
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
			// Dal riepilogo della watchlist, dritti a diario e voti degli stessi file (la watchlist non entra).
			if (event.target.closest('[data-import-skip]') && aside.length) {
				const files = aside;
				aside = [];
				await store.clearImportJob();
				job = null;
				kind = 'diary';
				chained = { done: '' };
				await refresh();
				return void await chooseFiles(files);
			}
			const days = event.target.closest('[data-import-days]');
			if (days && job) {
				const keep = days.dataset.importDays === 'all';
				job.keepDays = Object.fromEntries(busyDays(datesJob()).map(day => [day.date, keep]));
				job.keepOtherDays = keep;
				body.querySelectorAll('[data-import-keep-day], [data-import-keep-other]').forEach(input => { input.checked = keep; });
				await store.saveImportJob(job);
				return void showDatesStatus();
			}
			if (event.target.closest('[data-import-resume]')) return void await match();
			if (letterboxd() && await letterboxdClick(event)) return;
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
	// I pulsanti dei passi di Letterboxd; true se il tocco era per uno di loro.
	async function letterboxdClick(event) {
		if (event.target.closest('[data-lb-start]')) {
			if (searchCounts(job).pending) {
				job.step = 'search';
				await store.saveImportJob(job);
				await match();
			} else await goToStep(nextStep(job, 'search'));
			return true;
		}
		const move = event.target.closest('[data-lb-next], [data-lb-back]');
		if (move) {
			await goToStep(move.matches('[data-lb-next]') ? nextStep(job) : previousStep(job));
			return true;
		}
		const link = event.target.closest('[data-lb-open]');
		if (link) {
			if (/^https:\/\/(boxd\.it|letterboxd\.com)\//.test(link.dataset.lbOpen)) await openExternal(link.dataset.lbOpen);
			return true;
		}
		const change = event.target.closest('[data-lb-change]');
		const like = event.target.closest('[data-lb-like]');
		const all = event.target.closest('[data-lb-likes-all]');
		if (!change && !like && !all) return false;
		if (change) {
			const item = job.items.find(entry => entry.key === change.dataset.lbChange);
			if (item) item.status = 'doubt';
		}
		// Toccare di nuovo la scelta fatta la toglie: il film resta fuori.
		if (like) {
			const item = job.items.find(entry => entry.key === like.dataset.lbLike);
			if (item) item.choice = item.choice === like.dataset.choice ? null : like.dataset.choice;
		}
		if (all) for (const item of likedItems(job)) item.choice = all.dataset.lbLikesAll;
		await store.saveImportJob(job);
		draw();
		// Il fuoco resta sul pulsante toccato (ridisegnato).
		const again = like ? `[data-lb-like="${like.dataset.lbLike}"][data-choice="${like.dataset.choice}"]` : change ? `[data-lb-change="${change.dataset.lbChange}"], [data-import-pick="${change.dataset.lbChange}"]` : '';
		if (again) body.querySelector(again)?.focus({ preventScroll: true });
		return true;
	}

	body.addEventListener('change', async event => {
		// Le parti da portare (Letterboxd, primo passo): cambia quanti film cercare.
		const part = event.target.closest('[data-lb-part]');
		if (part && letterboxd()) {
			job.parts = { ...job.parts, [part.dataset.lbPart]: part.checked };
			await store.saveImportJob(job);
			draw();
			body.querySelector(`[data-lb-part="${part.dataset.lbPart}"]`)?.focus({ preventScroll: true });
			return;
		}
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
			kind = 'diary';
			offer = null;
		}
		chooseFiles([...input.files]);
	});
	document.getElementById('import-close').addEventListener('click', () => dialog.close());

	return { open, chooseFiles, chooseFile: file => chooseFiles([file]) };
}
