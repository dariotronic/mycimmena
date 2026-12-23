// Bozze non salvate delle visioni e delle note, in localStorage: chiudendo un modulo senza salvare quello che si è
// scritto resta, e riaprendolo torna al suo posto. Ogni modulo ha la sua chiave (data-draft-key: la visione, "new:" e il
// titolo per una nuova, "day:" per un giorno di episodi, "series:" per la nota di una serie).
// Si salvano mentre si scrive (con un breve ritardo) e alla chiusura; si cancellano quando si salva davvero, quando si
// elimina o con "Scarta bozza". Il testo ripassa da sanitize.js prima di tornare nell'editor (diary-view.js).
export const DRAFTS_KEY = 'mycimmena-drafts';
const MAX_DRAFTS = 40;
const SAVE_DELAY = 400;

const pending = new Map();
// Com'era ogni modulo all'apertura, senza la bozza: se torna così non c'è niente da ricordare.
const openedAs = new WeakMap();

function readAll() {
	try {
		const parsed = JSON.parse(localStorage.getItem(DRAFTS_KEY) || '{}');
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
	} catch {
		return {};
	}
}

function writeAll(all) {
	try {
		if (Object.keys(all).length) localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
		else localStorage.removeItem(DRAFTS_KEY);
	} catch {
		// Spazio esaurito o storage non disponibile: la bozza resta solo nel modulo aperto.
	}
}

// { fields: { nome: valore }, content } oppure null.
export function getDraft(key) {
	const draft = key ? readAll()[key] : null;
	if (!draft || typeof draft !== 'object') return null;
	const fields = Object.fromEntries(Object.entries(draft.fields && typeof draft.fields === 'object' ? draft.fields : {}).map(([name, value]) => [name, String(value ?? '')]));
	const rating = Number(fields.rating) || 0;
	if ('rating' in fields) fields.rating = rating >= 0.5 && rating <= 10 ? String(rating) : '';
	return { fields, content: typeof draft.content === 'string' ? draft.content : undefined };
}

export const hasDraft = key => Boolean(getDraft(key));

export function clearDraft(key) {
	clearTimeout(pending.get(key)?.timer);
	pending.delete(key);
	const all = readAll();
	if (!(key in all)) return;
	delete all[key];
	writeAll(all);
}

// I campi del modulo e il testo dell'editor. L'interruttore "Togli dalla watchlist" non è una cosa scritta: non conta.
function formState(form) {
	const fields = Object.fromEntries([...new FormData(form).entries()].filter(([name]) => name !== 'removeFromWatchlist').map(([name, value]) => [name, String(value)]));
	const editor = form.querySelector('[data-review-editor]');
	return { fields, ...(editor ? { content: editor.innerHTML } : {}) };
}

// Da chiamare sul modulo appena disegnato con i dati salvati (senza bozza).
export function rememberForm(form) {
	openedAs.set(form, JSON.stringify(formState(form)));
}
// Il modulo ridisegnato con la bozza: il punto di partenza resta quello di `source`.
export function inheritForm(form, source) {
	if (openedAs.has(source)) openedAs.set(form, openedAs.get(source));
}

function saveNow(form) {
	const key = form.dataset.draftKey;
	const base = openedAs.get(form);
	if (!key || base === undefined) return;
	const state = formState(form);
	if (JSON.stringify(state) === base) {
		clearDraft(key);
		return;
	}
	const all = { ...readAll(), [key]: { ...state, savedAt: Date.now() } };
	// Oltre il limite si perdono le bozze più vecchie.
	Object.keys(all).sort((first, second) => (all[second].savedAt || 0) - (all[first].savedAt || 0)).slice(MAX_DRAFTS).forEach(old => delete all[old]);
	writeAll(all);
}

export function queueDraft(form) {
	const key = form?.dataset?.draftKey;
	if (!key) return;
	clearTimeout(pending.get(key)?.timer);
	pending.set(key, { form, timer: setTimeout(() => flushDrafts(), SAVE_DELAY) });
}

// Scrive subito le bozze in attesa.
export function flushDrafts() {
	for (const [key, { form, timer }] of [...pending]) {
		clearTimeout(timer);
		pending.delete(key);
		saveNow(form);
	}
}
