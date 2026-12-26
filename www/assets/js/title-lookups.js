// Locandine, attori e titolo internazionale dei titoli arrivati dai file di IMDb (PIANO.md, §9): i file hanno tutto il
// resto, ma non questi. Si cercano in sottofondo sulla ricerca di IMDb, per id, LOOKUP_PARALLEL alla volta con una
// pausa tra l'una e l'altra, e si salvano man mano (store.saveLookup); le locandine poi le scarica posters.js.
// Non serve aspettare: i titoli sono già nell'app, e le locandine compaiono mentre arrivano. Senza rete ci si ferma e
// si riprende all'apertura dell'app o quando la rete torna (start). Qui non si tocca il DOM.
import { searchImdb } from './imdb.js';

export const LOOKUP_PARALLEL = 2;
export const LOOKUP_PAUSE_MS = 300;
// Ogni quanti titoli salvati si rileggono i dati per mostrarli (attori, titoli): non a ogni titolo.
export const LOOKUP_REFRESH_EVERY = 10;

// `onSaved(movie)`: un titolo aggiornato (per scaricarne la locandina). `onBatch()`: qualche titolo aggiornato, da
// mostrare. `onProgress({ done, total })`, null quando finisce.
export function createTitleLookups({
	store,
	getState,
	search = query => searchImdb(query),
	onSaved = () => {},
	onBatch = async () => {},
	onProgress = () => {},
	wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
	online = () => typeof navigator === 'undefined' || navigator.onLine !== false
}) {
	let running = false;
	let again = false;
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
		const queue = waiting();
		if (!queue.length || !online()) return Promise.resolve();
		running = true;
		return (async () => {
			const total = queue.length;
			let done = 0;
			let unshown = 0;
			let stopped = false;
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
			if (again && !stopped) {
				again = false;
				await start();
			}
			again = false;
		})();
	}

	return { start, isRunning: () => running };
}
