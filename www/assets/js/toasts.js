// Toast: unico canale di feedback dell'app, sia per le conferme sia per gli errori.
// Per spegnerli tutti metti TOASTS_ENABLED = false; per spegnerne uno metti `enabled: false` alla sua voce.
// `message` può essere un testo o una funzione che riceve i dettagli dell'azione.
// Facoltativi: `variant: 'error'` per lo stile di errore e `duration` (ms) per una durata diversa da quella standard.
// showToast accetta anche un'azione ({ label, onClick, duration }), per esempio "Annulla" dopo una rimozione.
import { t, tn } from './i18n.js';

export const TOASTS_ENABLED = true;
export const TOAST_DURATION_MS = 2200;

export const TOASTS = {
	// Errori di qualsiasi azione. Attenzione: spegnendolo, chi incontra un errore non riceve alcun avviso.
	error: { enabled: true, variant: 'error', duration: 5000, message: ({ message }) => message || t('Si è verificato un errore.') },

	// Home
	// Mentre si prepara l'immagine (qualche secondo): resta finché non si apre il menu Condividi.
	sharePreparing: { enabled: true, duration: 15000, message: t('Preparo l’immagine…') },
	shareDone: { enabled: true, message: t('Immagine condivisa') },
	shareDownloaded: { enabled: true, message: t('Immagine scaricata') },
	calendarDownloaded: { enabled: true, message: t('Evento scaricato: aprilo per aggiungerlo al calendario') },

	// Serata in programma
	meetingSaved: { enabled: true, message: ({ past }) => past ? t('Serata salvata: la data è passata, in Home trovi «Com’è andata?»') : t('Serata salvata') },
	// Con le serie: solo episodi segnati (i voti vanno a stagioni e serie, nella scheda), o niente nel diario.
	meetingCompleted: { enabled: true, message: ({ count, films = count, episodes = 0 }) => {
		if (!count) return t('Serata chiusa: niente di nuovo nel diario');
		if (!films) return tn(episodes, 'Serata nel diario: {count} episodio segnato', 'Serata nel diario: {count} episodi segnati');
		return films === 1 ? t('Serata nel diario: ora puoi dare il voto') : t('Serata nel diario: ora puoi dare i voti');
	} },
	meetingCleared: { enabled: true, message: t('Serata rimossa') },
	movieScheduled: { enabled: true, message: t('Aggiunto alla serata') },
	movieUnscheduled: { enabled: true, message: t('Tolto dalla serata') },

	// Randomizer
	// Il film estratto non ha un toast (lo annuncia agli screen reader randomizer.js); lo scarto sì.
	movieExcluded: { enabled: true, message: ({ title }) => (title ? t('Scartato: {title}', { title }) : t('Film scartato')) },

	// Watchlist
	movieQueued: { enabled: true, message: t('Messo in coda') },
	movieUnqueued: { enabled: true, message: t('Tolto dalla coda') },
	queueCleared: { enabled: true, message: t('Coda svuotata') },
	moviesAdded: { enabled: true, message: ({ count }) => tn(count, 'Film aggiunto alla watchlist', '{count} film aggiunti alla watchlist') },
	movieRemoved: { enabled: true, message: t('Rimosso dalla watchlist') },

	// Diario
	viewingSaved: { enabled: true, message: ({ removed }) => removed ? t('Segnato come visto e tolto dalla watchlist') : t('Segnato come visto') },
	viewingUpdated: { enabled: true, message: t('Visione aggiornata') },
	viewingDeleted: { enabled: true, message: t('Visione eliminata') },

	// Serie TV
	episodesMarked: { enabled: true, message: ({ label }) => (label ? t('Visto: {label}', { label }) : t('Episodi segnati')) },
	seriesStructureSaved: { enabled: true, message: t('Stagioni salvate') },
	seriesNoteSaved: { enabled: true, message: t('Nota salvata') },
	seriesRated: { enabled: true, message: t('Voto salvato') },
	seriesVoteRemoved: { enabled: true, message: t('Voto tolto') },
	episodesUnmarked: { enabled: true, message: ({ label }) => t('Non più visto: {label}', { label }) },

	// Backup e importazione
	backupSaved: { enabled: true, duration: 4000, message: ({ where, path }) => ({ documents: t('Backup salvato in Documenti/myCimmena'), shared: t('Backup pronto da condividere'), download: t('Backup scaricato') })[where] || t('Backup salvato') },
	backupRestored: { enabled: true, message: ({ mode }) => mode === 'replace' ? t('Backup ripristinato') : t('Backup unito ai tuoi dati') },
	backupReminderChanged: { enabled: true, message: ({ on }) => on ? t('Promemoria del backup attivo') : t('Promemoria del backup spento') },
	backupReminder: { enabled: true, message: t('È da un po’ che non fai un backup: i dati stanno solo su questo telefono.') },
	importMatched: { enabled: true, message: t('Abbinamento finito: apri Impostazioni → Importa da Letterboxd o IMDb per il riepilogo') },
	diaryImported: { enabled: true, duration: 4000, message: ({ added, skipped }) => (skipped ? tn(added, '{count} visione aggiunta al diario ({skipped} già c’erano)', '{count} visioni aggiunte al diario ({skipped} già c’erano)', { skipped }) : tn(added, '{count} visione aggiunta al diario', '{count} visioni aggiunte al diario')) },
	watchlistImported: { enabled: true, message: ({ count }) => tn(count, '{count} titolo importato nella watchlist', '{count} titoli importati nella watchlist') },
	letterboxdImported: {
		enabled: true,
		duration: 4000,
		message: ({ watchlist, diary }) => t('Da Letterboxd: {items}', {
			items: [
				watchlist ? tn(watchlist, '{count} titolo nella watchlist', '{count} titoli nella watchlist') : '',
				diary ? tn(diary, '{count} visione nel diario', '{count} visioni nel diario') : ''
			].filter(Boolean).join(t(' e ')) || t('niente di nuovo, c’era già tutto')
		})
	},
	importedTitlesChanged: { enabled: true, message: ({ on, count }) => `${on ? t('Titoli internazionali') : t('Titoli come nel file')}${count ? ` (${tn(count, '{count} cambiato', '{count} cambiati')})` : ''}` },

	// Segnalazioni e notifiche
	feedbackSent: { enabled: true, duration: 4000, message: t('Segnalazione inviata, grazie!') },
	notificationsChanged: { enabled: true, message: ({ on }) => on ? t('Notifica attiva') : t('Notifica spenta') },

	// Aggiornamenti
	updateNone: { enabled: true, message: ({ message }) => message || t('Hai già l’ultima versione') },
	updateDownloading: { enabled: true, duration: 5000, message: t('Download avviato: al termine apri il file per installare l’aggiornamento') },
	// Versione web, Indietro dalla Home (back-button.js): un secondo Indietro entro pochi secondi esce.
	exitHint: { enabled: true, duration: 2500, message: t('Tocca di nuovo Indietro per uscire') },

	// Impostazioni
	profileSaved: { enabled: true, message: t('Profilo salvato') },
	keySaved: { enabled: true, message: t('Chiave OMDb attiva: le schede si completano da sole') },
	modeChanged: { enabled: true, message: ({ mode }) => ({ light: t('Schede light'), full: t('Schede complete'), waiting: t('Schede complete in attesa della chiave') })[mode] || t('Modalità cambiata') },
	themeChanged: { enabled: true, message: ({ mode }) => mode === 'night' ? t('Modalità notte') : t('Modalità giorno') },
	posterThemeChanged: { enabled: true, message: ({ on }) => (on ? t('Colori dal film del cuore') : t('Colori di myCimmena')) }
};

let toastElement = null;
let hideTimer = null;

// Un solo elemento riusato: un nuovo toast sostituisce quello visibile.
// Come popover sta nel top layer, quindi resta visibile anche sopra i dialog aperti.
function getToastElement() {
	if (toastElement?.isConnected) return toastElement;
	toastElement = document.createElement('div');
	toastElement.className = 'toast';
	toastElement.setAttribute('role', 'status');
	toastElement.setAttribute('aria-live', 'polite');
	if ('popover' in toastElement) toastElement.popover = 'manual';
	document.body.append(toastElement);
	return toastElement;
}

const isPopoverOpen = element => Boolean(element.popover) && element.matches(':popover-open');

export function toastMessage(key, details = {}) {
	const config = TOASTS[key];
	if (!TOASTS_ENABLED || !config?.enabled) return '';
	return typeof config.message === 'function' ? config.message(details) : config.message;
}

export function showToast(key, details = {}, action = null) {
	const message = toastMessage(key, details);
	if (!message || typeof document === 'undefined') return false;
	const config = TOASTS[key];
	const isError = config.variant === 'error';
	const element = getToastElement();
	window.clearTimeout(hideTimer);
	element.classList.remove('visible');
	element.classList.toggle('error', isError);
	element.classList.toggle('has-action', Boolean(action));
	// Gli errori interrompono subito la lettura dello screen reader, le conferme no.
	element.setAttribute('role', isError ? 'alert' : 'status');
	element.setAttribute('aria-live', isError ? 'assertive' : 'polite');
	element.textContent = message;
	if (action) {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'toast-action';
		button.textContent = action.label;
		button.addEventListener('click', () => {
			hideToast();
			action.onClick();
		});
		element.append(' ', button);
	}
	// Sopra gli elementi in fondo da non coprire (la coda dei titoli da aggiungere): letta qui perché la coda può stare
	// incollata in fondo o più in alto, a fine pagina.
	const avoid = [...document.querySelectorAll('[data-toast-avoid]:not([hidden])')]
		.map(item => item.getBoundingClientRect().top)
		.filter(top => top > 0 && top < window.innerHeight);
	// Nel benvenuto i pulsanti per andare avanti stanno in fondo: lì il toast compare in alto.
	const onTop = document.getElementById('onboarding')?.hidden === false;
	element.classList.toggle('toast-top', onTop);
	element.style.bottom = avoid.length && !onTop ? `${Math.round(window.innerHeight - Math.min(...avoid) + 12)}px` : '';
	// Riaperto ogni volta per finire sopra un eventuale dialog aperto nel frattempo.
	if (isPopoverOpen(element)) element.hidePopover();
	if (element.popover) element.showPopover();
	void element.offsetWidth;
	element.classList.add('visible');
	hideTimer = window.setTimeout(() => {
		element.classList.remove('visible');
		hideTimer = window.setTimeout(() => {
			if (isPopoverOpen(element)) element.hidePopover();
		}, 250);
	}, action?.duration || config.duration || TOAST_DURATION_MS);
	return true;
}

export function hideToast() {
	if (!toastElement) return;
	const element = toastElement;
	window.clearTimeout(hideTimer);
	element.classList.remove('visible');
	hideTimer = window.setTimeout(() => {
		if (isPopoverOpen(element)) element.hidePopover();
	}, 250);
}

// Scorciatoia per gli errori: mostra il messaggio dell'eccezione o il testo passato.
export function showErrorToast(errorOrMessage) {
	const message = typeof errorOrMessage === 'string' ? errorOrMessage : errorOrMessage?.message;
	return showToast('error', { message });
}
