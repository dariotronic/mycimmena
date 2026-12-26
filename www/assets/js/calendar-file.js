// File .ics del prossimo appuntamento, generato nel browser: su iOS e Android apre direttamente il calendario.
// Evento di un giorno intero (DTSTART;VALUE=DATE), perché l'appuntamento non ha un orario.

import { t } from './i18n.js';
import { deviceKind } from './web-app.js';

const escapeIcsText = value => String(value)
	.replace(/\\/g, '\\\\')
	.replace(/;/g, '\\;')
	.replace(/,/g, '\\,')
	.replace(/\r?\n/g, '\\n');

// Le righe più lunghe di 75 byte vanno spezzate, con uno spazio all'inizio della continuazione (RFC 5545).
function foldIcsLine(line) {
	const encoder = new TextEncoder();
	const parts = [];
	let current = '';
	for (const character of line) {
		if (encoder.encode(current + character).length > (parts.length ? 74 : 75)) {
			parts.push(current);
			current = '';
		}
		current += character;
	}
	parts.push(current);
	return parts.join('\r\n ');
}

const compactDate = isoDate => isoDate.replaceAll('-', '');

function nextDay(isoDate) {
	const date = new Date(`${isoDate}T12:00:00Z`);
	date.setUTCDate(date.getUTCDate() + 1);
	return date.toISOString().slice(0, 10);
}

export function buildMeetingIcs(meeting, movieName, now = new Date()) {
	if (!meeting?.date) return '';
	const titles = (meeting.movies || []).map(movieName);
	const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//myCimmena//Serata//IT',
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		'BEGIN:VEVENT',
		`UID:serata-${compactDate(meeting.date)}@mycimmena.app`,
		`DTSTAMP:${stamp}`,
		`DTSTART;VALUE=DATE:${compactDate(meeting.date)}`,
		`DTEND;VALUE=DATE:${compactDate(nextDay(meeting.date))}`,
		`SUMMARY:${escapeIcsText(t('Serata film · myCimmena'))}`,
		...(titles.length ? [`DESCRIPTION:${escapeIcsText(`${t('In programma:')}\n${titles.join('\n')}`)}`] : []),
		'END:VEVENT',
		'END:VCALENDAR'
	];
	return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

// Versione web su Android: Google Calendar non apre i file .ics scaricati. Si apre invece la sua pagina "nuovo evento"
// già compilata, che sul telefono passa all'app Calendar se c'è.
export function googleCalendarUrl(meeting, movieName) {
	const titles = (meeting.movies || []).map(movieName);
	const params = new URLSearchParams({ action: 'TEMPLATE', text: t('Serata film · myCimmena'), dates: `${compactDate(meeting.date)}/${compactDate(nextDay(meeting.date))}` });
	if (titles.length) params.set('details', `${t('In programma:')}\n${titles.join('\n')}`);
	return `https://calendar.google.com/calendar/render?${params}`;
}

// Nell'app Android apre la schermata "nuovo evento" del calendario, già compilata (CalendarPlugin.java): la WebView
// non scarica file, e un .ics "scaricato" lì non andava da nessuna parte. Nella versione web su Android apre Google
// Calendar; sull'iPhone e sul computer scarica il file .ics, che il Calendario apre da sé.
// Restituisce 'opened', 'downloaded' o false (serata senza data).
export async function addMeetingToCalendar(meeting, movieName) {
	if (!meeting?.date) return false;
	const calendar = globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins?.Calendar : null;
	if (!calendar?.addEvent && deviceKind() === 'android') {
		window.open(googleCalendarUrl(meeting, movieName), '_blank', 'noopener');
		return 'opened';
	}
	if (!calendar?.addEvent) return downloadMeetingIcs(meeting, movieName) ? 'downloaded' : false;
	const titles = (meeting.movies || []).map(movieName);
	await calendar.addEvent({
		date: meeting.date,
		title: t('Serata film · myCimmena'),
		location: '',
		description: titles.length ? `${t('In programma:')}\n${titles.join('\n')}` : ''
	});
	return 'opened';
}

export function downloadMeetingIcs(meeting, movieName) {
	const content = buildMeetingIcs(meeting, movieName);
	if (!content) return false;
	const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
	const link = document.createElement('a');
	link.href = url;
	link.download = `cineforum-${meeting.date}.ics`;
	document.body.append(link);
	link.click();
	link.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
	return true;
}
