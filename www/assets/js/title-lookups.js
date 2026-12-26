// Locandine, attori e titolo internazionale dei titoli arrivati dai file di IMDb (PIANO.md, §9): i file hanno tutto il
// resto, ma non questi. Si cercano in sottofondo sulla ricerca di IMDb, per id, LOOKUP_PARALLEL alla volta con una
// pausa tra l'una e l'altra, e si salvano man mano (store.saveLookup); le locandine poi le scarica posters.js.
// Non serve aspettare: i titoli sono già nell'app, e le locandine compaiono mentre arrivano. Senza rete ci si ferma e
// si riprende all'apertura dell'app, quando la rete torna o tornando all'app (start). Se è IMDb a non rispondere (o la
// rete cade a metà, per esempio con il telefono in sospensione) si riprova da soli, con attese sempre più lunghe.
// Qui non si tocca il DOM.
import { searchImdb } from './imdb.js';

export const LOOKUP_PARALLEL = 2;
export const LOOKUP_PAUSE_MS = 300;
// Ogni quanti titoli salvati si rileggono i dati per mostrarli (attori, titoli): non a ogni titolo.
export const LOOKUP_REFRESH_EVERY = 10;
// Dopo un errore, fra quanto si riprova: la prima volta, la seconda di fila, e così via (l'ultima attesa si ripete).
export const LOOKUP_RETRY_MS = [15_000, 30_000, 60_000, 120_000, 300_000];

// `onSaved(movie)`: un titolo aggiornato (per scaricarne la locandina). `onBatch()`: qualche titolo aggiornato, da
// mostrare. `onProgress({ done, total })`, null quando finisce. `later(fn, ms)` e `cancel(timer)`: il prossimo
// tentativo dopo un errore.
export function createTitleLookups({
	store,
	getState,
	search = query => searchImdb(query),
	onSaved = () => {},
	onBatch = async () => {},
	onProgress = () => {},
	wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
	online = () => typeof navigator === 'undefined' || navigator.onLine !== false,
	later = (fn, ms) => setTimeout(fn, ms),
	cancel = timer => clearTimeout(timer)
}) {
	let running = false;
	let again = false;
	let retry = null;
	let failures = 0;
	const waiting = () => [...(getState()?.movies?.values() || [])].filter(movie => movie.lookup).map(movie => movie.id);

	async function lookUp(id) {
		const found = (await search(id)).find(result => result.id === id);
		const useImdbTitle = getState()?.settings?.importedTitles === 'imdb';
		return store.saveLookup(id, found ? { posterUrl: found.poster, stars: found.stars, imdbTitle: found.title, type: found.type, useImdbTitle } : { useImdbTitle });
	}

	// Parte con i titoli ancora da cercare; se sta già lavorando, finito il giro riparte con quelli arrivati nel frattempo.
	// La promessa finisce con il giro (per i test).
	function start() {
		if (running) {
			again = true;
			return Promise.resolve();
		}
		// Partendo adesso (apertura, rete tornata, ritorno all'app) il tentativo in programma non serve più.
		if (retry !== null) {
			cancel(retry);
			retry = null;
		}
		const queue = waiting();
		if (!queue.length || !online()) return Promise.resolve();
		running = true;
		return (async () => {
			const total = queue.length;
			let done = 0;
			let unshown = 0;
			let stopped = false;
			let failed = false;
			onProgress({ done, total });
			const worker = async () => {
				while (queue.length && !stopped) {
					if (!online()) {
						stopped = true;
						break;
					}
					const id = queue.shift();
					try {
						const movie = await lookUp(id);
						if (movie) onSaved(movie);
						done += 1;
						unshown += 1;
						onProgress({ done, total });
						if (unshown >= LOOKUP_REFRESH_EVERY) {
							unshown = 0;
							await onBatch();
						}
					} catch (error) {
						// IMDb o la rete non rispondono: si riprova più tardi, il titolo resta da cercare.
						console.warn(`Locandina e attori di ${id} non trovati: ${error.message}`);
						stopped = true;
						failed = true;
					}
					if (queue.length && !stopped) await wait(LOOKUP_PAUSE_MS);
				}
			};
			try {
				await Promise.all(Array.from({ length: LOOKUP_PARALLEL }, worker));
				if (unshown) await onBatch();
			} finally {
				onProgress(null);
				running = false;
			}
			// Dopo un errore si riprova da soli (senza rete no: si riparte quando torna). Un giro che ha salvato
			// qualcosa riporta l'attesa alla più breve.
			failures = failed ? (done ? 1 : failures + 1) : 0;
			if (failed && online()) retry = later(() => {
				retry = null;
				return start();
			}, LOOKUP_RETRY_MS[Math.min(failures, LOOKUP_RETRY_MS.length) - 1]);
			if (again && !stopped) {
				again = false;
				await start();
			}
			again = false;
		})();
	}

	return { start, isRunning: () => running };
}
