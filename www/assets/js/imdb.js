// Ricerca dei titoli con l'endpoint pubblico dei suggerimenti di IMDb (PIANO.md, §2 "Servizi esterni").
// Non è un'API ufficiale: niente chiave, ma può cambiare. Risponde con CORS anche all'origine dell'app
// (https://localhost nell'APK, http://localhost con `npm run serve`), quindi lì basta un fetch normale.
// Agli altri siti no: la versione web su GitHub Pages (PIANO.md, §20) passa da imdb.php sul server del Club, che fa
// la stessa richiesta e gira la risposta.
import { contentType } from './domain.js';
import { t } from './i18n.js';

export const IMDB_SUGGESTION_URL = 'https://v2.sg.media-imdb.com/suggestion';
export const IMDB_PROXY_URL = 'https://www.clubdelcimmena.it/mycimmena/imdb.php';
const MAX_RESULTS = 10;

// IMDb risponde direttamente all'APK e a localhost; da ogni altra origine serve imdb.php.
export function needsImdbProxy(origin = globalThis.location?.origin) {
	if (globalThis.Capacitor?.isNativePlatform?.() || !origin) return false;
	return !/^https?:\/\/localhost(:\d+)?$/.test(origin);
}

export function imdbSearchUrl(query, { proxy = false } = {}) {
	const cleaned = String(query || '').trim().toLocaleLowerCase('it').replace(/\s+/g, ' ');
	if (proxy) return `${IMDB_PROXY_URL}?q=${encodeURIComponent(cleaned)}`;
	const first = /^[a-z0-9]/.test(cleaned) ? cleaned[0] : 'x';
	return `${IMDB_SUGGESTION_URL}/${first}/${encodeURIComponent(cleaned)}.json`;
}

// Un risultato IMDb ({ id, l, y, qid, s, rank, i: { imageUrl } }) nel formato dei titoli dell'app.
// Restano fuori persone, franchise e pagine (id che non iniziano con "tt"). `kind`: il tipo come lo scrive IMDb
// ('movie' è un film vero; 'video', 'short', 'tvMovie'…), `rank`: la posizione nella classifica di popolarità di IMDb
// (1 = il più cercato; null se IMDb non la dà). Servono a scegliere tra titoli uguali (watchlist-import.js, matchEntry);
// nel catalogo non si salvano (store.js, normalizeMovie).
export function parseImdbResults(payload) {
	return (Array.isArray(payload?.d) ? payload.d : [])
		.filter(item => /^tt[0-9]{1,20}$/.test(item?.id || '') && item.l)
		.slice(0, MAX_RESULTS)
		.map(item => ({
			id: item.id,
			title: String(item.l),
			year: item.y ? String(item.y) : '',
			type: contentType(item),
			poster: /^https:\/\//.test(item.i?.imageUrl || '') ? item.i.imageUrl : '',
			stars: item.s ? String(item.s) : '',
			kind: item.qid ? String(item.qid) : '',
			rank: Number.isFinite(Number(item.rank)) && Number(item.rank) > 0 ? Number(item.rank) : null
		}));
}

export async function searchImdb(query, { fetchImpl = globalThis.fetch, signal } = {}) {
	if (!String(query || '').trim()) return [];
	let response;
	try {
		response = await fetchImpl(imdbSearchUrl(query, { proxy: needsImdbProxy() }), { signal, headers: { Accept: 'application/json' } });
	} catch (error) {
		if (error?.name === 'AbortError') throw error;
		const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
		throw new Error(offline ? t('Sei offline: per cercare un titolo serve la connessione.') : t('IMDb non risponde. Controlla la connessione e riprova.'));
	}
	if (!response.ok) throw new Error(t('La ricerca di IMDb non è disponibile in questo momento (HTTP {status}).', { status: response.status }));
	try {
		return parseImdbResults(await response.json());
	} catch {
		throw new Error(t('IMDb ha risposto in un formato inatteso: la ricerca potrebbe essere cambiata.'));
	}
}
