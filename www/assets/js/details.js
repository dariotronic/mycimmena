// Quando e come si chiede a OMDb (PIANO.md, §5): modalità light, completa o in attesa, dettagli all'aggiunta e
// all'apertura della scheda, completamento in sottofondo dei titoli già salvati e stagioni delle serie.
// OMDb si chiama solo quando serve: ogni titolo costa una richiesta, poi i dettagli restano sul telefono.
import { fetchOmdbDetails, fetchOmdbSeason, OmdbError, verifyOmdbKey } from './omdb.js';
import { fillOmdbSeasons, isPlaceholderTitle, missingOmdbSeasons, progress, seasonsToRefresh, structureFromOmdb, watchedEpisodes } from './series.js';

export const COMPLETION_INTERVAL_MS = 1000;
export const COMPLETION_MAX_PER_SESSION = 100;
// Una chiave gratuita di OMDb fa 1000 richieste al giorno. Il completamento in sottofondo se ne prende al massimo 800:
// le altre restano per quello che si apre a mano (schede, stagioni), anche dopo aver importato centinaia di titoli.
export const OMDB_DAILY_LIMIT = 1000;
export const OMDB_RESERVE = 200;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// 'light' per scelta, 'full' con una chiave valida, 'waiting' se si è scelta la completa ma la chiave manca o non va.
export function detailModeOf(settings) {
	if (settings?.detailMode !== 'full') return 'light';
	return settings.omdbKey && settings.omdbKeyStatus === 'valid' ? 'full' : 'waiting';
}

// Il giorno di oggi sul telefono, per contare le richieste: AAAA-MM-GG.
const localDay = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

const tomorrow = (now = new Date()) => {
	const next = new Date(now);
	next.setHours(24, 0, 0, 0);
	return next.toISOString();
};

export function createDetails({ store, getState, onChange = () => {}, onProgress = () => {}, notify = () => {}, fetchImpl, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = () => new Date() }) {
	const settings = () => getState()?.settings || {};
	const mode = () => detailModeOf(settings());
	const paused = () => Boolean(settings().omdbPausedUntil && settings().omdbPausedUntil > new Date().toISOString());
	const options = () => ({ key: settings().omdbKey, fetchImpl });
	const inFlight = new Map();
	const queue = [];
	let running = false;
	let completedThisSession = 0;
	// Richieste a OMDb di oggi: { day, count }, salvate in meta (solo sul telefono, non nel backup).
	let usage = null;
	const usedToday = () => {
		const day = localDay(now());
		if (!usage) usage = getState()?.meta?.omdbUsage || { day, count: 0 };
		if (usage.day !== day) usage = { day, count: 0 };
		return usage.count;
	};
	async function countRequest() {
		usedToday();
		usage = { ...usage, count: usage.count + 1 };
		await store.updateKv('meta', { omdbUsage: usage });
	}
	const backgroundBudgetLeft = () => usedToday() < OMDB_DAILY_LIMIT - OMDB_RESERVE;

	// Cosa fare quando OMDb dice di no. Restituisce true se conviene fermarsi.
	async function handleError(error) {
		if (!(error instanceof OmdbError)) throw error;
		if (error.kind === 'invalid') {
			await store.updateKv('settings', { omdbKeyStatus: 'invalid' });
			await onChange();
			notify(error.message);
			return true;
		}
		if (error.kind === 'limit') {
			if (!paused()) notify(error.message);
			await store.updateKv('settings', { omdbPausedUntil: tomorrow() });
			await onChange();
			return true;
		}
		// Rete assente: si riprova la prossima volta, senza avvisi. Titolo sconosciuto: si segna per non richiederlo.
		return error.kind === 'network';
	}

	async function fetchAndSave(movieId) {
		await countRequest();
		const details = await fetchOmdbDetails(movieId, options());
		await store.saveDetails(movieId, details);
		return details;
	}

	// Dettagli di un titolo, se servono e si possono chiedere. Due chiamate per lo stesso titolo condividono la richiesta.
	function ensure(movieId) {
		const movie = getState()?.movies?.get(movieId);
		if (!movie || movie.details || mode() !== 'full' || paused()) return Promise.resolve(false);
		if (!inFlight.has(movieId)) {
			inFlight.set(movieId, (async () => {
				try {
					await fetchAndSave(movieId);
					await onChange();
					return true;
				} catch (error) {
					if (error instanceof OmdbError && error.kind === 'not-found') await store.saveDetails(movieId, { notFound: true });
					else await handleError(error);
					return false;
				} finally {
					inFlight.delete(movieId);
				}
			})());
		}
		return inFlight.get(movieId);
	}

	// Completamento in sottofondo: uno al secondo, al massimo COMPLETION_MAX_PER_SESSION per sessione e finché restano
	// le richieste della riserva (OMDB_RESERVE), con l'indicatore "Completamento schede: 12/40" (onProgress; null quando finisce).
	function complete(movieIds = null) {
		if (mode() !== 'full' || paused()) return;
		const ids = movieIds || [...(getState()?.movies?.values() || [])].filter(movie => !movie.details).map(movie => movie.id);
		for (const id of ids) if (!queue.includes(id)) queue.push(id);
		if (running || !queue.length) return;
		running = true;
		(async () => {
			let done = 0;
			let total = queue.length;
			let stopped = false;
			try {
				while (queue.length && completedThisSession < COMPLETION_MAX_PER_SESSION && mode() === 'full' && !paused() && backgroundBudgetLeft()) {
					total = Math.max(total, done + queue.length);
					onProgress({ done, total });
					const id = queue.shift();
					if (!getState()?.movies?.get(id)?.details) {
						try {
							await fetchAndSave(id);
							completedThisSession += 1;
						} catch (error) {
							if (error instanceof OmdbError && error.kind === 'not-found') await store.saveDetails(id, { notFound: true });
							else if (await handleError(error)) {
								stopped = true;
								break;
							}
						}
						done += 1;
						if (queue.length) await wait(COMPLETION_INTERVAL_MS);
					}
				}
			} finally {
				onProgress(null);
				// "In corso" finisce solo dopo aver riletto i dati: prima chi aspettava la fine trovava ancora i dati vecchi
				// (e il test sul completamento falliva una volta ogni tanto). I titoli arrivati nel frattempo ripartono, a meno
				// che il giro non si sia fermato per un errore (rete, chiave, limite): quelli aspettano il prossimo avvio.
				try {
					if (done) await onChange();
				} finally {
					running = false;
					if (!stopped && queue.length && completedThisSession < COMPLETION_MAX_PER_SESSION && backgroundBudgetLeft()) complete([]);
				}
			}
		})();
	}

	// Stagioni di una serie: con OMDb si costruisce la struttura da totalSeasons e si scaricano le stagioni richieste
	// (prima quelle che si vedono subito, poi con 'all' tutte le altre: senza, il totale degli episodi e "Completata"
	// tenevano conto solo di quelle già aperte). Una volta alla settimana si ricontrolla se OMDb conosce stagioni nuove, o
	// episodi nuovi nell'ultima. Le richieste per la stessa serie si mettono in fila, così nessuna stagione si chiede due volte.
	const seasonQueue = new Map();
	function ensureSeasons(movieId, wanted = [1]) {
		const job = (seasonQueue.get(movieId) || Promise.resolve()).then(() => loadSeasons(movieId, wanted));
		const settled = job.catch(() => {});
		seasonQueue.set(movieId, settled);
		settled.then(() => { if (seasonQueue.get(movieId) === settled) seasonQueue.delete(movieId); });
		return job;
	}

	// Una serie "Completata" con tutti gli episodi visti torna "In corso" se ne arrivano altri: è uscita una stagione nuova,
	// oppure era stata completata con le sole stagioni scaricate (succedeva fino alla 1.1).
	function hasNewEpisodes(state, movieId, before, after, watched) {
		if (state?.series?.get(movieId)?.status !== 'finished') return false;
		const known = progress(before, watched);
		return known.total > 0 && known.remaining === 0 && progress(after, watched).remaining > 0;
	}

	async function loadSeasons(movieId, wanted) {
		if (mode() !== 'full' || paused()) return false;
		const state = getState();
		let movie = state?.movies?.get(movieId);
		if (!movie) return false;
		try {
			const stale = movie.seasons?.checkedAt && Date.now() - Date.parse(movie.seasons.checkedAt) > WEEK_MS;
			if (!movie.details || stale) movie = { ...movie, details: await fetchAndSave(movieId) };
			const total = movie.details?.totalSeasons;
			let seasons = movie.seasons;
			let refresh = [];
			if (!seasons && total) seasons = structureFromOmdb(total);
			else if (seasons && total && stale) {
				const known = new Set(seasons.list.map(season => season.n));
				const added = Array.from({ length: total }, (_, index) => index + 1).filter(n => !known.has(n))
					.map(n => ({ n, episodes: 0, titles: null, source: 'omdb' }));
				// Le stagioni annunciate e trovate vuote si richiedono: intanto possono essere uscite.
				const list = seasons.list.map(season => (season.source === 'omdb' && season.titles && !season.titles.length ? { ...season, titles: null } : season));
				refresh = seasonsToRefresh(seasons);
				seasons = { ...seasons, list: [...list, ...added], omdbTotal: total, checkedAt: new Date().toISOString() };
			}
			if (!seasons) return false;
			const missing = missingOmdbSeasons(seasons).filter(n => wanted === 'all' || wanted.includes(n));
			const fetched = {};
			let problem = null;
			// Una stagione di soli segnaposto è annunciata e basta, se delle altre OMDb conosce i titoli.
			const named = () => [...seasons.list.map(season => season.titles), ...Object.values(fetched)].some(titles => titles?.some(title => title && !isPlaceholderTitle(title)));
			for (const n of [...new Set([...missing, ...refresh])].sort((first, second) => first - second)) {
				try {
					await countRequest();
					const { titles, announced } = await fetchOmdbSeason(movieId, n, options());
					fetched[n] = announced && named() ? [] : titles;
				} catch (error) {
					// Annunciata ma senza episodi (OMDb la conta e poi non la trova): si segna vuota. Per il resto (rete, limite)
					// ci si ferma, ma le stagioni già arrivate si salvano.
					if (error instanceof OmdbError && error.kind === 'not-found') fetched[n] = [];
					else {
						problem = error;
						break;
					}
				}
			}
			// La struttura si rilegge: mentre si scaricava può essere stata cambiata a mano.
			const latest = getState()?.movies?.get(movieId)?.seasons;
			const base = latest && latest !== movie.seasons ? latest : seasons;
			const watched = watchedEpisodes(getState()?.viewings, movieId);
			let next = fillOmdbSeasons(base, fetched, { refresh, watched });
			// Ricontrollo interrotto: si riprova alla prossima apertura, non tra una settimana.
			if (problem && stale) next = { ...next, checkedAt: movie.seasons.checkedAt };
			const changed = next !== latest;
			if (changed) {
				await store.saveSeasons(movieId, next);
				if (hasNewEpisodes(getState(), movieId, base, next, watched)) await store.setSeriesStatus(movieId, 'watching');
				await onChange();
			}
			if (problem) await handleError(problem);
			return changed;
		} catch (error) {
			if (!(error instanceof OmdbError && error.kind === 'not-found')) await handleError(error);
			return false;
		}
	}

	// Chiave nuova: si prova subito. Se va, la modalità diventa completa e parte il completamento dei titoli salvati.
	async function useKey(key) {
		const clean = String(key || '').trim();
		await countRequest();
		await verifyOmdbKey(clean, { fetchImpl });
		await store.updateKv('settings', { detailMode: 'full', omdbKey: clean, omdbKeyStatus: 'valid', omdbPausedUntil: null });
		await onChange();
		complete();
		return true;
	}

	return { mode, ensure, complete, ensureSeasons, useKey, isLoading: movieId => inFlight.has(movieId), isRunning: () => running, usedToday };
}
