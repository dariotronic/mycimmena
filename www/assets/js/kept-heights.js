// Le righe della Watchlist e i giorni del Diario fuori dallo schermo non si disegnano finché non ci si arriva
// (content-visibility in style.css): fino ad allora la loro altezza è una stima. Quando un elenco si riscrive con la
// pagina già scorsa, qui le righe riprendono l'altezza che avevano, così quello che si sta guardando non si sposta.
const ROWS = '.movie-list[data-view="list"] > .movie-row, .archive-entry[data-archive-entry]';
const keyOf = row => row.dataset.movieId || row.dataset.archiveEntry;
// L'altezza stimata è quella del contenuto, senza padding e bordi.
const contentHeight = row => {
	const style = getComputedStyle(row);
	return ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth']
		.reduce((height, side) => height - parseFloat(style[side]), row.getBoundingClientRect().height);
};

export function redrawKeepingHeights(redraw) {
	const heights = new Map([...document.querySelectorAll(ROWS)].map(row => [keyOf(row), contentHeight(row)]));
	redraw();
	if (!heights.size) return;
	for (const row of document.querySelectorAll(ROWS)) {
		const height = heights.get(keyOf(row));
		if (height > 0) row.style.containIntrinsicBlockSize = `auto ${height}px`;
	}
}
