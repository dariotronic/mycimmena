// Elenchi lunghi a pezzi (diario e watchlist): le prime PAGE righe subito, le altre quando ci si avvicina al fondo.
// Con centinaia di titoli importati, disegnarli tutti insieme bloccava il telefono per più di un secondo.
// Filtri, ricerca, ordine e conteggi lavorano sui dati prima di arrivare qui: qui si decide solo quante righe scrivere.
//
// Un elenco è { key, sections: [{ open, close, items, row }] }:
// - `items` i dati delle righe e `row(item)` il loro HTML, scritto solo quando serve;
// - `open` e `close` l'HTML intorno alle righe di una sezione (un giorno del diario: l'intestazione e il contenitore
//   [data-rows] delle righe); vuoti se le righe stanno direttamente nell'elenco. `open` può essere una funzione del
//   numero di righe scritte, e l'elemento con [data-list-section] riceve --films con quel numero (la stima dell'altezza
//   di content-visibility in style.css);
// - `key` dice quale elenco è (filtri, ricerca, ordine): ridisegnando lo stesso elenco (un voto, una locandina
//   arrivata) restano le righe già mostrate, così la pagina non si accorcia sotto il dito; con un'altra chiave si
//   riparte da PAGE.
export const PAGE = 50;
const MORE = '<div class="list-more" data-list-more aria-hidden="true"></div>';
// Quanto prima del fondo arrivano le righe successive: circa due schermate.
const AHEAD = '0px 0px 1600px 0px';
const lists = new Map();

const totalOf = model => model.sections.reduce((sum, section) => sum + section.items.length, 0);
const openOf = (section, count) => (typeof section.open === 'function' ? section.open(count) : section.open || '');

// L'HTML delle prime `count` righe, sezione per sezione (l'ultima anche a metà), con il segnaposto se ne restano.
export function listHtml(model, count = Infinity) {
	let left = count;
	let html = '';
	for (const section of model.sections) {
		if (left <= 0) break;
		const items = section.items.slice(0, left);
		left -= items.length;
		html += openOf(section, items.length) + items.map(section.row).join('') + (section.close || '');
	}
	return html + (count < totalOf(model) ? MORE : '');
}

// Le righe da mostrare dell'elenco `name` e il suo HTML: quelle già mostrate se è lo stesso elenco, almeno PAGE.
export function startList(name, model) {
	const previous = lists.get(name);
	previous?.observer?.disconnect();
	const total = totalOf(model);
	const kept = previous && previous.key === model.key ? previous.shown : 0;
	const shown = Math.min(total, Math.max(PAGE, kept));
	lists.set(name, { key: model.key, model, shown, total, container: null, observer: null, prepare: () => {} });
	return listHtml(model, shown);
}

// Dimentica le righe mostrate: la prossima volta l'elenco riparte dall'inizio (cambio di pagina).
export function forgetLists() {
	for (const list of lists.values()) list.observer?.disconnect();
	lists.clear();
}

export const shownCount = name => lists.get(name)?.shown ?? 0;

function insert(target, html, before, prepare) {
	const template = document.createElement('template');
	template.innerHTML = html;
	prepare(template.content);
	const roots = [...template.content.children];
	target.insertBefore(template.content, before || null);
	return roots;
}

function countSection(root) {
	const section = root?.closest?.('[data-list-section]') || (root?.matches?.('[data-list-section]') ? root : null);
	const rows = section?.querySelector('[data-rows]');
	if (rows) section.style.setProperty('--films', String(rows.children.length));
}

// Le PAGE righe successive, in fondo: nella sezione lasciata a metà, poi nelle sezioni nuove.
function appendMore(list, until = list.shown + PAGE) {
	const { container, model, prepare } = list;
	const sentinel = container.querySelector(':scope > [data-list-more]');
	const end = Math.min(list.total, until);
	let index = 0;
	for (const section of model.sections) {
		const from = Math.max(0, list.shown - index);
		const to = Math.min(section.items.length, end - index);
		index += section.items.length;
		if (to <= from) continue;
		const rows = section.items.slice(from, to).map(section.row).join('');
		if (from > 0 && section.open) {
			const target = [...container.querySelectorAll('[data-rows]')].at(-1);
			insert(target, rows, null, prepare);
			countSection(target);
		} else if (from > 0) {
			insert(container, rows, sentinel, prepare);
		} else {
			const roots = insert(container, openOf(section, to - from) + rows + (section.close || ''), sentinel, prepare);
			roots.forEach(countSection);
		}
	}
	list.shown = end;
	if (end >= list.total) {
		sentinel?.remove();
		list.observer?.disconnect();
	} else if (sentinel && list.observer) {
		// Un nuovo controllo: se il segnaposto è ancora vicino (righe basse, schermo alto) arriva subito il pezzo dopo.
		list.observer.unobserve(sentinel);
		list.observer.observe(sentinel);
	}
}

// Dopo che l'HTML di startList è nella pagina: le righe successive arrivano scorrendo. `prepare(fragment)` sistema le
// righe nuove prima di entrare (icone, ascoltatori).
export function attachList(name, container, prepare = () => {}) {
	const list = lists.get(name);
	if (!list || !container) return;
	list.observer?.disconnect();
	Object.assign(list, { container, prepare, observer: null });
	const sentinel = container.querySelector(':scope > [data-list-more]');
	if (!sentinel || typeof IntersectionObserver !== 'function') return;
	list.observer = new IntersectionObserver(entries => {
		if (entries.some(entry => entry.isIntersecting) && list.container?.isConnected) appendMore(list);
	}, { rootMargin: AHEAD });
	list.observer.observe(sentinel);
}

// Scrive le righe fino a quella che soddisfa `test` (per portarci la pagina); false se l'elenco non ce l'ha.
export function showItem(name, test) {
	const list = lists.get(name);
	if (!list?.container) return false;
	const position = list.model.sections.flatMap(section => section.items).findIndex(test);
	if (position < 0) return false;
	if (position >= list.shown) appendMore(list, position + 1);
	return true;
}
