// Pagine Impostazioni e Informazioni (views.js le compone con le altre): il profilo in testa, l'aspetto e i gruppi
// richiudibili. Solo disegno: gli eventi stanno in settings.js e script.js.
import { pageHeader } from './components.js';
import { icon } from './icons.js';
import { APP_VERSION, CREDIT_HANDLE, CREDIT_URL, REPO_URL } from './app-info.js';
import { birthdayFields, birthdayMonthDay } from './profile.js';
import { renderMoviePicker } from './movie-picker.js';
import { IMPORT_SOURCES } from './watchlist-import.js';

// Gruppi aperti in questa visita: sopravvivono ai ridisegni della pagina (salvataggi, aggiornamenti in sottofondo).
const openGroups = new Set();
export const setSettingsGroupOpen = (name, open) => (open ? openGroups.add(name) : openGroups.delete(name));

const MODE_TEXT = {
	light: ['Light', 'Schede con i dati di IMDb: locandina, anno, tipo e attori principali.'],
	full: ['Completa', 'Trama, regista, cast, durata, genere, voto IMDb e premi da OMDb, con la tua chiave.'],
	waiting: ['Completa, in attesa della chiave', 'Finché la chiave OMDb non funziona le schede restano light.']
};

export function createSettingsViews(context) {
	const {
		getData,
		// Esito dell'ultimo ripristino di un backup dalle Impostazioni ({ mode, text }), o null.
		getRestoreNotice = () => null,
		getColorMode = () => 'day',
		// Colori dal film del cuore (poster-theme-ui.js, info()): stato, pastiglie e variabili per l'anteprima.
		getPosterTheme = () => ({ status: 'empty' }),
		escapeHtml,
		formatDate,
		movieName,
		poster,
		today,
		// Gruppo "Versione" con il controllo degli aggiornamenti (update-ui.js).
		renderVersionRow = () => `<div class="settings-block settings-version"><p class="field-label">myCimmena ${escapeHtml(APP_VERSION)}</p></div>`
	} = context;

	// Riga che si apre, con a destra il valore di adesso: lo si legge senza aprirla.
	const group = (name, title, value, content) => `
		<details class="profile-group settings-${name}" data-settings-group="${name}"${openGroups.has(name) ? ' open' : ''}>
			<summary><span>${title}</span>${value ? `<span class="filter-fold-value">${value}</span>` : ''}</summary>
			<div class="profile-group-body settings-group-body">${content}</div>
		</details>
	`;
	const switchRow = ({ id, label, help = '', on, attributes, disabled = false }) => `
		<div class="setting-switch-row">
			<span><span id="${id}-label">${label}</span>${help ? `<span id="${id}-help" class="help-text">${help}</span>` : ''}</span>
			<button class="setting-switch" type="button" role="switch" aria-checked="${on}" aria-labelledby="${id}-label"${help ? ` aria-describedby="${id}-help"` : ''} ${attributes}${disabled ? ' disabled' : ''}><span class="setting-switch-thumb" aria-hidden="true"></span></button>
		</div>
	`;

	// Anteprima dei colori della locandina: un palco della serata e i pezzi d'accento sulla carta (pulsante, etichetta,
	// barra di avanzamento), con le pastiglie dei colori adatti e "Rimescola colori". A colori spenti mostra come
	// sarebbe l'app.
	function posterColorsPanel(favorite, on) {
		const theme = getPosterTheme();
		const name = escapeHtml(movieName(favorite));
		if (theme.status !== 'ready') {
			return `<p class="help-text poster-colors-note" role="status">${theme.status === 'waiting' ? `Scarico la locandina di ${name} per leggerne i colori (serve la connessione)…` : `Leggo i colori della locandina di ${name}…`}</p>`;
		}
		const vars = Object.entries(theme.vars).map(([variable, value]) => `${variable}: ${value}`).join('; ');
		return `
			<div class="poster-preview" data-poster-preview style="${escapeHtml(vars)}" aria-hidden="true">
				<div class="poster-preview-stage">
					<span class="poster-preview-eyebrow">${icon('event')}Prossima serata</span>
					<strong class="poster-preview-title">${name}</strong>
					<span class="poster-preview-cta">Com’è andata?</span>
				</div>
				<div class="poster-preview-paper">
					<span class="poster-preview-button">${icon('add')}Aggiungi</span>
					<span class="poster-preview-chip">Da vedere</span>
					<span class="poster-preview-progress"><span class="poster-preview-track"><span class="poster-preview-bar"></span></span><span class="poster-preview-label">S1 · E6</span></span>
				</div>
			</div>
			<p class="help-text poster-colors-note">${on ? 'L’app adesso è così.' : 'Così sarebbe l’app: accendi l’interruttore per usare questi colori.'}</p>
			${theme.mono ? `<p class="help-text poster-colors-note">La locandina di ${name} è in bianco e nero, e così l’app: nera di giorno, bianca di notte.</p>` : `
			<div class="poster-choices">
				<div class="poster-swatches" role="group" aria-label="Colori della locandina adatti come accento">
					${theme.swatches.map((swatch, index) => `<button class="poster-swatch" type="button" data-poster-choice="${index}" style="--swatch: ${escapeHtml(swatch)}" aria-pressed="${index === theme.pick}" aria-label="Colore ${index + 1} di ${theme.count}${index === 0 ? ', quello proposto' : ''}" title="Colore ${index + 1}"></button>`).join('')}
				</div>
				<button class="button secondary poster-shuffle" type="button" data-poster-shuffle${theme.count < 2 ? ' disabled' : ''}>${icon('shuffle')}Rimescola colori</button>
			</div>
			${theme.count < 2 ? '<p class="help-text poster-colors-note">La locandina ha un solo colore adatto come accento.</p>' : ''}`}
		`;
	}

	function renderSettings() {
		const data = getData();
		const isNight = getColorMode() === 'night';
		const profile = data.profile || {};
		const [modeTitle, modeText] = MODE_TEXT[data.mode] || MODE_TEXT.light;
		const key = data.settings?.omdbKey || '';
		// Della chiave si mostrano solo gli ultimi due caratteri, per riconoscerla senza svelarla.
		const maskedKey = key ? `••••••${key.slice(-2)}` : '';
		const lastBackup = data.meta?.lastBackupAt ? formatDate(today(new Date(data.meta.lastBackupAt))) : '';
		const reminderOn = data.settings?.backupReminder !== false;
		const hasBirthday = Boolean(birthdayMonthDay(profile.birthday));
		const birthdayOn = hasBirthday && data.settings?.notifyBirthday !== false;
		const eveningOn = data.settings?.notifyEvening !== false;
		const posterThemeOn = data.settings?.posterTheme === true;
		const notice = getRestoreNotice();
		return `
			${pageHeader(profile.name ? `Ciao, ${profile.name}` : 'Impostazioni', 'Profilo, schede, backup e notifiche.')}
			${notice ? `
				<div class="restore-notice" role="status">
					<div>
						<p><strong>${notice.mode === 'replace' ? 'Backup ripristinato ✓' : 'Backup unito ai tuoi dati ✓'}</strong></p>
						${notice.text ? `<p>${escapeHtml(notice.text)}</p>` : ''}
					</div>
					<button class="icon-button small" type="button" data-restore-notice-close aria-label="Chiudi l’avviso" title="Chiudi">${icon('close')}</button>
				</div>
			` : ''}
			<section class="settings-panel">
				<div class="settings-head">
					${data.favorite ? `<button class="movie-poster-trigger settings-favorite" data-movie-id="${escapeHtml(data.favorite.id)}" type="button" aria-label="Il tuo film del cuore: ${escapeHtml(data.favorite.title)}">${poster(data.favorite, 'movie-poster')}</button>` : ''}
					<div>
						<p class="field-label">Film del cuore</p>
						<p class="settings-name">${escapeHtml(data.favorite ? movieName(data.favorite) : 'Ancora da scegliere')}</p>
						${data.favorite ? '' : '<p class="help-text">Si sceglie qui sotto, in «Il tuo profilo».</p>'}
					</div>
				</div>
				<div class="profile-setting-row">
					<div><p class="field-label">Aspetto</p><span data-theme-label>Modalità ${isNight ? 'notte' : 'giorno'}</span></div>
					<button class="theme-toggle" type="button" role="switch" aria-checked="${isNight}" aria-label="Modalità notte" title="Passa alla modalità ${isNight ? 'giorno' : 'notte'}" data-theme-toggle>
						<span class="theme-toggle-track" aria-hidden="true">
							${icon('light_mode')}${icon('dark_mode')}<span class="theme-toggle-thumb"></span>
						</span>
					</button>
				</div>
				${group('profile', 'Il tuo profilo', '', `
					<form id="profile-form" class="form-grid profile-form profile-settings-form">
						<div class="field"><label for="profile-name">Nome</label><input id="profile-name" name="name" type="text" maxlength="60" value="${escapeHtml(profile.name || '')}" autocomplete="given-name"></div>
						<div class="field"><label for="profile-birthday-day">Compleanno</label>${birthdayFields('profile-birthday', profile.birthday)}</div>
						<div class="field full">
							<span class="field-label">Film del cuore</span>
							${renderMoviePicker(data.favorite)}
						</div>
						<div class="button-row field full"><button class="button" type="submit">Salva il profilo</button></div>
					</form>
				`)}
				${group('colors', 'Colori dal film del cuore', posterThemeOn && data.favorite ? '<span class="poster-dot" aria-hidden="true"></span>Attivi' : 'Spenti', `
					${switchRow({
						id: 'poster-theme',
						label: 'Prendi i colori dalla locandina',
						help: data.favorite
							? `L’accento dell’app viene dalla locandina di ${escapeHtml(movieName(data.favorite))}, di giorno e di notte. Spento, torna il blu di myCimmena.`
							: 'Scegli un film del cuore in «Il tuo profilo»: l’app prenderà l’accento dalla sua locandina.',
						on: posterThemeOn,
						attributes: 'data-poster-theme-switch'
					})}
					${data.favorite ? posterColorsPanel(data.favorite, posterThemeOn) : ''}
				`)}
				${group('mode', 'Schede dei film', escapeHtml(modeTitle.split(',')[0]), `
					<p class="field-label">${escapeHtml(modeTitle)}</p>
					<p class="help-text">${escapeHtml(modeText)}${maskedKey ? ` Chiave: ${escapeHtml(maskedKey)}.` : ''}</p>
					<div class="button-row">
						${data.mode === 'light' ? '<button class="button secondary" type="button" data-settings-mode="full">Passa alla versione completa</button>' : ''}
						${data.mode !== 'light' ? `<button class="button secondary" type="button" data-open-key>${data.mode === 'full' ? 'Cambia la chiave' : 'Inserisci la chiave'}</button>` : ''}
						${data.mode !== 'light' ? '<button class="text-button" type="button" data-settings-mode="light">Torna alla versione light</button>' : ''}
					</div>
				`)}
				${group('backup', 'Backup', lastBackup ? escapeHtml(lastBackup) : 'Mai fatto', `
					<p class="help-text">${lastBackup ? `Ultimo backup: ${escapeHtml(lastBackup)}. ` : 'Non hai ancora fatto un backup. '}I dati stanno solo su questo telefono: esportane uno ogni tanto, e per cambiare telefono.</p>
					<div class="button-row"><button class="button secondary" type="button" data-open-backup>Esporta o ripristina</button></div>
					${switchRow({ id: 'backup-reminder', label: 'Ricordamelo dopo 30 giorni senza backup', on: reminderOn, attributes: 'data-backup-reminder' })}
				`)}
				${group('import', 'Importa da Letterboxd o IMDb', data.importJob ? 'A metà' : '', `
					<p class="help-text">${data.importJob ? `Importazione ${data.importJob.kind === 'diary' ? 'del diario' : 'della watchlist'} da ${escapeHtml(IMPORT_SOURCES[data.importJob.source] || '')} lasciata a metà.` : 'Watchlist, diario e voti dai file che esporti da Letterboxd o IMDb.'}</p>
					<div class="button-row">
						${data.importJob
							? '<button class="button secondary" type="button" data-open-import>Riprendi l’importazione</button>'
							: '<button class="button secondary" type="button" data-open-import="watchlist">Importa watchlist</button><button class="button secondary" type="button" data-open-import="diary">Importa diario e voti</button>'}
					</div>
				`)}
				${group('notifications', 'Notifiche', birthdayOn || eveningOn ? 'Attive' : 'Spente', `
					${switchRow({ id: 'notify-evening', label: 'La serata in programma', help: 'Promemoria alle 9 del giorno stesso.', on: eveningOn, attributes: 'data-notify="notifyEvening"' })}
					${switchRow({ id: 'notify-birthday', label: 'Il tuo compleanno', help: hasBirthday ? 'Gli auguri alle 9 del mattino.' : 'Aggiungi la data in «Il tuo profilo».', on: birthdayOn, attributes: 'data-notify="notifyBirthday"', disabled: !hasBirthday })}
					<p class="help-text" data-notify-status></p>
				`)}
				<div class="settings-block settings-feedback">
					<p class="field-label">Segnalazioni</p>
					<p class="help-text">Un problema, un’idea, un saluto: arriva a chi ha fatto l’app.</p>
					<div class="button-row"><button class="button secondary" type="button" data-open-feedback>Scrivi una segnalazione</button></div>
				</div>
				${renderVersionRow()}
				<a class="profile-setting-row settings-link" href="#informazioni">
					<div><span>Informazioni</span><p class="help-text">Fonti dei dati, privacy e licenze</p></div>
					${icon('chevron_right')}
				</a>
			</section>
			<p class="app-credit">made with 🎬 by <a href="${escapeHtml(CREDIT_URL)}" target="_blank" rel="noopener noreferrer">${escapeHtml(CREDIT_HANDLE)}</a></p>
		`;
	}

	// Pagina "Informazioni" (PIANO.md, §14): fonti dei dati, privacy e licenze.
	function renderInfo() {
		return `
			${pageHeader('Informazioni', `myCimmena ${APP_VERSION}`)}
			<article class="info-page settings-panel">
				<section>
					<h2 class="section-title">Da dove vengono i dati</h2>
					<ul>
						<li><strong>Ricerca e locandine:</strong> IMDb, attraverso un indirizzo pubblico non ufficiale. myCimmena non è collegata a IMDb.</li>
						<li><strong>Dettagli</strong> (trama, regista, cast, episodi…): <a href="https://www.omdbapi.com/" target="_blank" rel="noopener noreferrer">OMDb API</a>, con la tua chiave personale. I dati di OMDb sono sotto licenza <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC 4.0</a>.</li>
						<li><strong>Aggiornamenti dell'app:</strong> GitHub.</li>
					</ul>
				</section>
				<section>
					<h2 class="section-title">Privacy</h2>
					<ul>
						<li>Tutti i tuoi dati (watchlist, diario, profilo, chiave OMDb) restano su questo telefono. Non ci sono account né server con i tuoi dati.</li>
						<li>L'app contatta solo IMDb, OMDb e GitHub, e il server delle segnalazioni quando ne invii una.</li>
						<li>Una segnalazione contiene il testo, il tipo, la tua email se la scrivi, le immagini che alleghi e, se lasci la casella attiva, versione dell'app, di Android e della WebView, modello del telefono e tipo di schede. Mai la chiave OMDb né watchlist, diario o voti. Il server la inoltra per mail e non ne conserva copia; per il limite di 5 al giorno tiene solo un'impronta anonima dell'indirizzo IP, per un giorno.</li>
						<li>Le notifiche (compleanno e serata) le programma il telefono: non passano da nessun server.</li>
						<li>Nessuna pubblicità, nessuna statistica d'uso.</li>
						<li>Disinstallando l'app o cancellandone i dati si perde tutto: per cambiare telefono o non rischiare, esporta un backup dalle Impostazioni. Il file del backup contiene anche la tua chiave OMDb.</li>
					</ul>
				</section>
				<section>
					<h2 class="section-title">Licenze</h2>
					<ul>
						<li><a href="https://capacitorjs.com/" target="_blank" rel="noopener noreferrer">Capacitor</a> (MIT), per far girare l'app su Android.</li>
						<li>Caratteri Inter e Bricolage Grotesque (SIL Open Font License); icone Material (Apache 2.0).</li>
						<li>Codice dell'app: <a href="${escapeHtml(REPO_URL)}" target="_blank" rel="noopener noreferrer">github.com/dariotronic/mycimmena</a>.</li>
					</ul>
				</section>
			</article>
		`;
	}

	return { renderInfo, renderSettings };
}
