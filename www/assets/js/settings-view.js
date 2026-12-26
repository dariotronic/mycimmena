// Pagine Impostazioni e Informazioni (views.js le compone con le altre): il profilo in testa, l'aspetto e i gruppi
// richiudibili. Solo disegno: gli eventi stanno in settings.js e script.js.
import { languageSwitch, pageHeader } from './components.js';
import { icon } from './icons.js';
import { APP_VERSION, CREDIT_HANDLE, CREDIT_URL, REPO_URL } from './app-info.js';
import { birthdayFields, birthdayMonthDay } from './profile.js';
import { renderMoviePicker } from './movie-picker.js';
import { IMPORT_SOURCES } from './watchlist-import.js';
import { posterColorsPanel } from './poster-theme-ui.js';
import { getLanguage, LANGUAGE_NAMES, t, tn } from './i18n.js';
import { isNativeApp } from './web-app.js';
import { renderInstallSettings } from './install-ui.js';

// Gruppi aperti in questa visita: sopravvivono ai ridisegni della pagina (salvataggi, aggiornamenti in sottofondo).
const openGroups = new Set();
export const setSettingsGroupOpen = (name, open) => (open ? openGroups.add(name) : openGroups.delete(name));

const MODE_TEXT = {
	light: [t('Light'), t('Schede con i dati di IMDb: locandina, anno, tipo e attori principali.')],
	full: [t('Completa'), t('Trama, regista, cast, durata, genere, voto IMDb e premi da OMDb, con la tua chiave.')],
	waiting: [t('Completa, in attesa della chiave'), t('Finché la chiave OMDb non funziona le schede restano light.')]
};

// Lingua: due pulsanti, IT ed EN (nel benvenuto e nelle Impostazioni); toccarne uno salva e riapre l'app (script.js).
// I nomi delle lingue restano nella loro lingua.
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
		renderVersionRow = () => `<div class="settings-block settings-version"><p class="field-label">myCimmena ${escapeHtml(APP_VERSION)}</p></div>`,
		// Versione web aperta nel browser: come installarla (script.js, webInstall); null nell'APK o se è installata.
		getWebInstall = () => null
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
		const titles = data.importedTitles || { count: 0 };
		const titlesUniform = data.settings?.importedTitles === 'imdb';
		const notice = getRestoreNotice();
		// Le notifiche le programma il telefono solo nell'APK: la versione web non le ha (PIANO.md, §20).
		const native = isNativeApp();
		const install = getWebInstall();
		return `
			${pageHeader(profile.name ? t('Ciao, {name}', { name: profile.name }) : t('Impostazioni'), native ? t('Profilo, schede, backup e notifiche.') : t('Profilo, schede e backup.'))}
			${notice ? `
				<div class="restore-notice" role="status">
					<div>
						<p><strong>${notice.mode === 'replace' ? t('Backup ripristinato ✓') : t('Backup unito ai tuoi dati ✓')}</strong></p>
						${notice.text ? `<p>${escapeHtml(notice.text)}</p>` : ''}
					</div>
					<button class="icon-button small" type="button" data-restore-notice-close aria-label="${t('Chiudi l’avviso')}" title="${t('Chiudi')}">${icon('close')}</button>
				</div>
			` : ''}
			<section class="settings-panel">
				<div class="settings-head">
					${data.favorite ? `<button class="movie-poster-trigger settings-favorite" data-movie-id="${escapeHtml(data.favorite.id)}" type="button" aria-label="${t('Il tuo film del cuore: {title}', { title: escapeHtml(data.favorite.title) })}">${poster(data.favorite, 'movie-poster')}</button>` : ''}
					<div>
						<p class="field-label">${t('Film del cuore')}</p>
						<p class="settings-name">${escapeHtml(data.favorite ? movieName(data.favorite) : t('Ancora da scegliere'))}</p>
						${data.favorite ? '' : `<p class="help-text">${t('Si sceglie qui sotto, in «Il tuo profilo».')}</p>`}
					</div>
				</div>
				<div class="profile-setting-row">
					<div><p class="field-label">${t('Aspetto')}</p><span data-theme-label>${isNight ? t('Modalità notte') : t('Modalità giorno')}</span></div>
					<button class="theme-toggle" type="button" role="switch" aria-checked="${isNight}" aria-label="${t('Modalità notte')}" title="${isNight ? t('Passa alla modalità giorno') : t('Passa alla modalità notte')}" data-theme-toggle>
						<span class="theme-toggle-track" aria-hidden="true">
							${icon('light_mode')}${icon('dark_mode')}<span class="theme-toggle-thumb"></span>
						</span>
					</button>
				</div>
				<div class="profile-setting-row">
					<div><p class="field-label" id="settings-language-label">${t('Lingua')}</p><span>${LANGUAGE_NAMES[getLanguage()]}</span></div>
					${languageSwitch('settings-language-label')}
				</div>
				${install ? group('install', t('Installa l’app'), install.installed ? t('Fatto') : '', renderInstallSettings(install)) : ''}
				${group('profile', t('Il tuo profilo'), '', `
					<form id="profile-form" class="form-grid profile-form profile-settings-form">
						<div class="field"><label for="profile-name">${t('Nome')}</label><input id="profile-name" name="name" type="text" maxlength="60" value="${escapeHtml(profile.name || '')}" autocomplete="given-name"></div>
						${native ? `<div class="field"><label for="profile-birthday-day">${t('Compleanno')}</label>${birthdayFields('profile-birthday', profile.birthday)}</div>` : ''}
						<div class="field full">
							<span class="field-label">${t('Film del cuore')}</span>
							${renderMoviePicker(data.favorite)}
						</div>
						<div class="button-row field full"><button class="button" type="submit">${t('Salva il profilo')}</button></div>
					</form>
				`)}
				${group('colors', t('Colori dal film del cuore'), posterThemeOn && data.favorite ? `<span class="poster-dot" aria-hidden="true"></span>${t('Attivi')}` : t('Spenti'), `
					${switchRow({
						id: 'poster-theme',
						label: t('Prendi i colori dalla locandina'),
						help: data.favorite
							? t('L’accento dell’app viene dalla locandina di {title}, di giorno e di notte. Spento, torna il blu di myCimmena.', { title: escapeHtml(movieName(data.favorite)) })
							: t('Scegli un film del cuore in «Il tuo profilo»: l’app prenderà l’accento dalla sua locandina.'),
						on: posterThemeOn,
						attributes: 'data-poster-theme-switch'
					})}
					${data.favorite ? posterColorsPanel(data.favorite, posterThemeOn, getPosterTheme()) : ''}
				`)}
				${group('mode', t('Schede dei film'), escapeHtml(modeTitle.split(',')[0]), `
					<p class="field-label">${escapeHtml(modeTitle)}</p>
					<p class="help-text">${escapeHtml(modeText)}${maskedKey ? ` ${t('Chiave: {key}.', { key: escapeHtml(maskedKey) })}` : ''}</p>
					<div class="button-row">
						${data.mode === 'light' ? `<button class="button secondary" type="button" data-settings-mode="full">${t('Passa alla versione completa')}</button>` : ''}
						${data.mode !== 'light' ? `<button class="button secondary" type="button" data-open-key>${data.mode === 'full' ? t('Cambia la chiave') : t('Inserisci la chiave')}</button>` : ''}
						${data.mode !== 'light' ? `<button class="text-button" type="button" data-settings-mode="light">${t('Torna alla versione light')}</button>` : ''}
					</div>
				`)}
				${group('backup', t('Backup'), lastBackup ? escapeHtml(lastBackup) : t('Mai fatto'), `
					<p class="help-text">${lastBackup ? t('Ultimo backup: {date}.', { date: escapeHtml(lastBackup) }) : t('Non hai ancora fatto un backup.')} ${t('I dati stanno solo su questo telefono: esportane uno ogni tanto, e per cambiare telefono.')}</p>
					<div class="button-row"><button class="button secondary" type="button" data-open-backup>${t('Esporta o ripristina')}</button></div>
					${switchRow({ id: 'backup-reminder', label: t('Ricordamelo dopo 30 giorni senza backup'), on: reminderOn, attributes: 'data-backup-reminder' })}
				`)}
				${group('import', t('Importa da Letterboxd o IMDb'), data.importJob ? t('A metà') : '', `
					<p class="help-text">${data.importJob ? t(data.importJob.kind === 'letterboxd' ? 'Importazione da {source} lasciata a metà.' : data.importJob.kind === 'diary' ? 'Importazione del diario da {source} lasciata a metà.' : 'Importazione della watchlist da {source} lasciata a metà.', { source: escapeHtml(IMPORT_SOURCES[data.importJob.source] || '') }) : t('Watchlist, diario e voti dai file che esporti da Letterboxd o IMDb.')}</p>
					<div class="button-row">
						${data.importJob
							? `<button class="button secondary" type="button" data-open-import>${t('Riprendi l’importazione')}</button>`
							: `<button class="button secondary" type="button" data-open-import-source="letterboxd">${t('Da Letterboxd')}</button><button class="button secondary" type="button" data-open-import-source="imdb">${t('Da IMDb')}</button>`}
					</div>
				`)}
				${titles.count ? group('titles', t('Titoli importati'), titlesUniform ? t('Internazionali') : t('Come nel file'), `
					${switchRow({
						id: 'imported-titles',
						label: t('Uniforma i titoli'),
						help: tn(titles.count, 'Il titolo arrivato dai file di IMDb ha il nome del file, nella lingua del tuo profilo di IMDb; quelli che aggiungi cercando hanno il nome internazionale. Acceso, anche i titoli importati hanno il nome internazionale ({example}); spento, tornano come nel file. Nelle liste li trovi con tutti e due i nomi.', 'I {count} titoli arrivati dai file di IMDb hanno il nome del file, nella lingua del tuo profilo di IMDb; quelli che aggiungi cercando hanno il nome internazionale. Acceso, anche i titoli importati hanno il nome internazionale ({example}); spento, tornano come nel file. Nelle liste li trovi con tutti e due i nomi.', { example: t('«{file}» diventa «{imdb}»', titles.example ? { file: escapeHtml(titles.example.file), imdb: escapeHtml(titles.example.imdb) } : { file: 'Mi chiamo Sam', imdb: 'I Am Sam' }) }),
						on: titlesUniform,
						attributes: 'data-imported-titles'
					})}
					${titles.pending
						? `<p class="help-text">${tn(titles.pending, 'Un titolo non ha ancora il nome internazionale: arriva con locandina e attori, in sottofondo.', '{count} titoli non hanno ancora il nome internazionale: arriva con locandina e attori, in sottofondo.')}</p>`
						: (titles.differ ? '' : `<p class="help-text">${t('Per ora i nomi del file e quelli internazionali coincidono.')}</p>`)}
				`) : ''}
				${native ? group('notifications', t('Notifiche'), birthdayOn || eveningOn ? t('Attive') : t('Spente'), `
					${switchRow({ id: 'notify-evening', label: t('La serata in programma'), help: t('Promemoria alle 9 del giorno stesso.'), on: eveningOn, attributes: 'data-notify="notifyEvening"' })}
					${switchRow({ id: 'notify-birthday', label: t('Il tuo compleanno'), help: hasBirthday ? t('Gli auguri alle 9 del mattino.') : t('Aggiungi la data in «Il tuo profilo».'), on: birthdayOn, attributes: 'data-notify="notifyBirthday"', disabled: !hasBirthday })}
					<p class="help-text" data-notify-status></p>
				`) : ''}
				<div class="settings-block settings-feedback">
					<p class="field-label">${t('Segnalazioni')}</p>
					<p class="help-text">${t('Un problema, un’idea, un saluto: arriva a chi ha fatto l’app.')}</p>
					<div class="button-row"><button class="button secondary" type="button" data-open-feedback>${t('Scrivi una segnalazione')}</button></div>
				</div>
				${renderVersionRow()}
				<a class="profile-setting-row settings-link" href="#informazioni">
					<div><span>${t('Informazioni')}</span><p class="help-text">${t('Fonti dei dati, privacy e licenze')}</p></div>
					${icon('chevron_right')}
				</a>
			</section>
			<p class="app-credit">made with 🎬 by <a href="${escapeHtml(CREDIT_URL)}" target="_blank" rel="noopener noreferrer">${escapeHtml(CREDIT_HANDLE)}</a></p>
		`;
	}

	// Pagina "Informazioni" (PIANO.md, §14): fonti dei dati, privacy e licenze.
	function renderInfo() {
		return `
			${pageHeader(t('Informazioni'), isNativeApp() ? `myCimmena ${APP_VERSION}` : t('myCimmena versione web {version}', { version: APP_VERSION }))}
			<article class="info-page settings-panel">
				<section>
					<h2 class="section-title">${t('Da dove vengono i dati')}</h2>
					<ul>
						<li>${t('<strong>Ricerca e locandine:</strong> IMDb, attraverso un indirizzo pubblico non ufficiale. myCimmena non è collegata a IMDb.')}</li>
						<li>${t('<strong>Dettagli</strong> (trama, regista, cast, episodi…): {omdb}, con la tua chiave personale. I dati di OMDb sono sotto licenza {license}.', { omdb: '<a href="https://www.omdbapi.com/" target="_blank" rel="noopener noreferrer">OMDb API</a>', license: '<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC 4.0</a>' })}</li>
						<li>${t('<strong>Aggiornamenti dell’app:</strong> GitHub.')}</li>
					</ul>
				</section>
				<section>
					<h2 class="section-title">${t('Privacy')}</h2>
					<ul>
						<li>${t('Tutti i tuoi dati (watchlist, diario, profilo, chiave OMDb) restano su questo telefono. Non ci sono account né server con i tuoi dati.')}</li>
						<li>${t('L’app contatta solo IMDb, OMDb e GitHub, e il server delle segnalazioni quando ne invii una.')}</li>
						<li>${t('Una segnalazione contiene il testo, il tipo, la tua email se la scrivi, le immagini che alleghi e, se lasci la casella attiva, versione dell’app, di Android e della WebView, modello del telefono e tipo di schede. Mai la chiave OMDb né watchlist, diario o voti. Il server la inoltra per mail e non ne conserva copia; per il limite di 5 al giorno tiene solo un’impronta anonima dell’indirizzo IP, per un giorno.')}</li>
						${isNativeApp() ? `<li>${t('Le notifiche (compleanno e serata) le programma il telefono: non passano da nessun server.')}</li>` : `<li>${t('La versione web arriva da GitHub Pages: da lì vengono i file dell’app, mai i tuoi dati.')}</li><li>${t('Le ricerche su IMDb passano dal server del Club del Cimmena, perché IMDb non risponde direttamente a un sito: il server le gira a IMDb e non le conserva.')}</li>`}
						<li>${t('Nessuna pubblicità, nessuna statistica d’uso.')}</li>
						<li>${t('Disinstallando l’app o cancellandone i dati si perde tutto: per cambiare telefono o non rischiare, esporta un backup dalle Impostazioni. Il file del backup contiene anche la tua chiave OMDb.')}</li>
					</ul>
				</section>
				<section>
					<h2 class="section-title">${t('Licenze')}</h2>
					<ul>
						<li><a href="https://capacitorjs.com/" target="_blank" rel="noopener noreferrer">Capacitor</a> ${t('(MIT), per far girare l’app su Android.')}</li>
						<li>${t('Caratteri Inter e Bricolage Grotesque (SIL Open Font License); icone Material (Apache 2.0).')}</li>
						<li>${t('Codice dell’app:')} <a href="${escapeHtml(REPO_URL)}" target="_blank" rel="noopener noreferrer">github.com/dariotronic/mycimmena</a>.</li>
					</ul>
				</section>
			</article>
		`;
	}

	return { renderInfo, renderSettings };
}
