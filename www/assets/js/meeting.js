// Serata in programma (PIANO.md, §6), modificata dalla Home: bozza di data e luogo, salvataggio, titoli aggiunti o tolti,
// serata conclusa ("Com'è andata?") e cancellazione. Tutto sul telefono con store.js; dopo ogni modifica si rileggono i
// dati (loadData) e si ridisegna.
import { meetingMovies, today } from './domain.js';
import { showErrorToast, showToast } from './toasts.js';
import { bindDatePickers } from './date-picker.js';

// onPlannedSaved: dopo il salvataggio di una serata (per chiedere il permesso delle notifiche, notifications.js).
export function createMeeting({ store, getData, render, loadData, askConfirmation, runUndoable, flushUndoable, clearSelectedMovie, onPlannedSaved = () => {} }) {
	const scheduledMovieIds = () => new Set(meetingMovies(getData().upcoming).map(movie => movie.id));
	const selectableMovies = () => {
		const scheduled = scheduledMovieIds();
		return getData().movies.filter(movie => !scheduled.has(movie.id));
	};
	// Modifica dalla Home: null = solo lettura; altrimenti la bozza di data e luogo ancora da salvare.
	let draft = null;

	function openEditor() {
		if (draft) return;
		const meeting = getData().upcoming;
		draft = { date: meeting?.date || '', place: meeting?.place || '' };
		render();
		window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
	}

	// La Home in lettura è più corta del modulo: si riparte dall'alto, altrimenti la serata resta fuori dallo schermo.
	function renderFromTop() {
		render();
		window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
	}

	// Restituisce true se c'era una modifica aperta (il tasto Indietro la chiude prima di uscire dalla Home).
	function stopEditing() {
		if (!draft) return false;
		draft = null;
		renderFromTop();
		return true;
	}

	async function saveMeeting(event) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const submit = event.currentTarget.querySelector('[type="submit"]');
		// Una rimozione ancora annullabile va salvata prima: partendo dopo, riscriverebbe la lista con i valori vecchi.
		await flushUndoable();
		// Data e luogo sono facoltativi: un campo vuoto viene salvato come "da definire".
		const next = {
			date: String(form.get('date') || '') || null,
			place: String(form.get('place') || '').trim() || null,
			movieIds: form.getAll('movieIds')
		};
		if (submit) submit.disabled = true;
		try {
			await store.savePlanned(next);
			draft = null;
			await loadData();
			renderFromTop();
			showToast('meetingSaved', { past: next.date !== null && next.date < today() });
			onPlannedSaved();
		} catch (error) {
			if (submit) submit.disabled = false;
			showErrorToast(error);
		}
	}

	function removeScheduledMovie(movieId) {
		const meeting = getData().upcoming;
		const index = meetingMovies(meeting).findIndex(movie => movie.id === movieId);
		if (index < 0) return;
		// Data e luogo della bozza, anche se non ancora salvati: la rimozione li salva insieme alla lista.
		const date = (draft ? String(draft.date || '') : meeting.date) || null;
		const place = (draft ? String(draft.place || '').trim() : meeting.place) || null;
		const removed = meeting.movies[index];
		runUndoable({
			toastKey: 'movieUnscheduled',
			apply: () => meeting.movies.splice(index, 1),
			revert: () => meeting.movies.splice(Math.min(index, meeting.movies.length), 0, removed),
			commit: async () => {
				await store.savePlanned({ date, place, movieIds: meeting.movies.map(movie => movie.id) });
				meeting.date = date;
				meeting.place = place;
			}
		});
	}

	// La serata è andata: i titoli entrano nel diario (con data e luogo della serata) ed escono dalla watchlist.
	async function completeMeeting() {
		const count = meetingMovies(getData().upcoming).length;
		const message = `${count === 1 ? 'Il titolo va nel diario ed esce' : `I ${count} titoli vanno nel diario ed escono`} dalla watchlist.${draft ? ' Le modifiche non ancora salvate non vengono incluse.' : ''}`;
		if (!count || !(await askConfirmation(message, { title: 'Serata vista?', submitText: 'Segna come vista' }))) return;
		try {
			await flushUndoable();
			await store.completePlanned(today());
			draft = null;
			await loadData();
			renderFromTop();
			showToast('meetingCompleted', { count });
		} catch (error) {
			showErrorToast(error);
		}
	}

	async function clearMeeting() {
		if (!(await askConfirmation('Data, luogo e titoli in programma spariscono dalla Home. I titoli restano nella watchlist.', { title: 'Eliminare la serata?', submitText: 'Elimina', danger: true }))) return;
		try {
			await flushUndoable();
			await store.clearPlanned();
			draft = null;
			await loadData();
			renderFromTop();
			showToast('meetingCleared');
		} catch (error) {
			showErrorToast(error);
		}
	}

	async function scheduleMovie(movieId) {
		const movie = getData().movies.find(item => item.id === movieId);
		if (!movie || scheduledMovieIds().has(movieId)) return;
		// Come nel salvataggio: altrimenti un titolo tolto e subito rimesso sparirebbe di nuovo, senza notifica.
		await flushUndoable();
		const upcoming = getData().upcoming;
		try {
			await store.savePlanned({
				date: upcoming?.date || null,
				place: upcoming?.place || null,
				movieIds: [...meetingMovies(upcoming).map(item => item.id), movie.id]
			});
			clearSelectedMovie();
			await loadData();
			render();
			showToast('movieScheduled');
		} catch (error) {
			showErrorToast(error);
		}
	}

	function bind() {
		document.querySelectorAll('[data-edit-meeting]').forEach(button => button.addEventListener('click', openEditor));
		document.getElementById('cancel-meeting-edit')?.addEventListener('click', stopEditing);
		const form = document.getElementById('meeting-form');
		form?.addEventListener('submit', saveMeeting);
		// Il calendario della data (date-picker.js): a ogni scelta il campo nascosto manda "input", qui sotto.
		bindDatePickers(form);
		document.getElementById('meeting-date')?.addEventListener('input', event => { if (draft) draft.date = event.target.value; });
		document.getElementById('meeting-place')?.addEventListener('input', event => { if (draft) draft.place = event.target.value; });
		document.getElementById('clear-meeting')?.addEventListener('click', clearMeeting);
		document.getElementById('complete-meeting')?.addEventListener('click', completeMeeting);
		document.querySelectorAll('.remove-scheduled-movie').forEach(button => button.addEventListener('click', () => removeScheduledMovie(button.dataset.movieId)));
	}

	return { selectableMovies, scheduleMovie, bind, getDraft: () => draft, openEditor, stopEditing };
}
