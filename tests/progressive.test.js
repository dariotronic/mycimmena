// Elenchi lunghi a pezzi: diario e watchlist scrivono le prime righe, le altre arrivano scorrendo (progressive.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { forgetLists, listHtml, PAGE, shownCount, startList } from '../www/assets/js/progressive.js';
import { contentType, escapeHtml, meetingMovies, movieName } from '../www/assets/js/domain.js';
import { createViews } from '../www/assets/js/views.js';

const count = (html, pattern) => (html.match(pattern) || []).length;

test('writes the first rows of a long list, section by section, and a placeholder for the rest', () => {
	assert.equal(PAGE, 50);
	const section = (name, size) => ({
		open: shown => `<article data-list-section style="--films: ${shown}"><h2>${name}</h2><div data-rows>`,
		close: '</div></article>',
		items: Array.from({ length: size }, (_, index) => `${name}${index}`),
		row: item => `<p>${item}</p>`
	});
	const model = { key: 'a', sections: [section('uno', 30), section('due', 40)] };
	const html = listHtml(model, 50);
	assert.equal(count(html, /<p>/g), 50);
	assert.match(html, /<h2>uno<\/h2>[\s\S]*<h2>due<\/h2>/);
	assert.match(html, /style="--films: 30"[\s\S]*style="--films: 20"/, 'la sezione a metà dice quante righe ha davvero');
	assert.match(html, /<div class="list-more" data-list-more aria-hidden="true"><\/div>$/);
	assert.doesNotMatch(listHtml(model), /data-list-more/, 'tutto scritto: niente segnaposto');

	forgetLists();
	assert.equal(count(startList('prova', model), /<p>/g), 50);
	assert.equal(shownCount('prova'), 50);
	assert.equal(count(startList('prova', { ...model, key: 'b', sections: [section('tre', 7)] }), /<p>/g), 7);
	assert.equal(shownCount('prova'), 7);
});

const makeViews = (data, extra = {}) => createViews({ ...makeViewsContext(data), ...extra });

test('shows 50 diary rows at first, days and undated films included, with the counts of the whole diary', () => {
	forgetLists();
	const films = Array.from({ length: 130 }, (_, index) => ({ id: `tt${1000 + index}`, title: `Film ${index}`, year: '2000' }));
	const viewings = films.map((movie, index) => ({
		id: `v${index}`, movieId: movie.id, movie, notes: '', rating: index % 10 ? 7 : null,
		// 40 visti in dieci giorni, 90 senza data.
		date: index < 40 ? `2026-11-${String(10 + Math.floor(index / 4)).padStart(2, '0')}` : null,
		createdAt: `2026-12-25T10:00:00.${String(index).padStart(3, '0')}Z`
	}));
	const views = makeViews({ movies: [], viewings });
	const html = views.renderDiaryRows();
	assert.equal(count(html, /class="archive-film-row diary-row"/g), PAGE);
	assert.equal(count(html, /class="archive-entry" data-archive-entry=/g), 10);
	assert.match(html, /class="archive-entry archive-undated" data-archive-entry="senza-data-90" style="--films: 10" data-list-section/);
	assert.match(html, /data-list-more/);
	// La ricerca lavora su tutto il diario, non solo sulle righe scritte: un titolo in fondo si trova.
	assert.match(makeViews({ movies: [], viewings }, { getDiaryQuery: () => 'Film 129' }).renderDiaryRows(), /Film 129/);
	// In classifica il titoletto dei senza voto è una riga, al suo posto.
	const ranking = makeViews({ movies: [], viewings: viewings.slice(0, 12) }, { getDiaryFilters: () => ({ sort: 'rating', order: 'desc' }) }).renderDiaryRows();
	assert.match(ranking, /<div class="archive-films" data-rows>[\s\S]*<h3 class="archive-ranking-rest">[\s\S]*<\/div><\/article>/);
	assert.doesNotMatch(ranking, /data-list-more/);
});

function makeViewsContext(data) {
	return {
		getData: () => data,
		getMovieSearchMode: () => 'watchlist', getMovieSort: () => 'title-asc', getOmdbQuery: () => '', getSelectedMovieId: () => null,
		getWatchlistQuery: () => '', getWatchlistType: () => '',
		contentType, escapeHtml, meetingMovies, movieName,
		emptyState: message => `<div class="empty-state">${message}</div>`,
		formatDate: value => `il ${value}`, infoButton: movie => `<button class="movie-info-trigger" data-movie-id="${movie.id}"></button>`,
		movieDetails: () => '', poster: () => '<img>', selectableMovies: () => data.movies, titleWithInfo: (_movie, title) => title,
		today: () => '2026-12-25'
	};
}

test('shows 50 watchlist rows at first, and wires the rows that arrive later and the jump to a title', () => {
	forgetLists();
	const movies = Array.from({ length: 70 }, (_, index) => ({ id: `tt${2000 + index}`, title: `Titolo ${String(index).padStart(2, '0')}`, year: '2001', type: 'movie', votes: { total: 0, count: 0 } }));
	const html = makeViews({ movies, viewings: [], upcoming: null }).renderMovieRows();
	assert.equal(count(html, /<article class="movie-row" data-movie-id=/g), PAGE);
	assert.match(html, /data-movie-id="tt2049"[\s\S]*data-list-more/);
	assert.doesNotMatch(html, /data-movie-id="tt2050"/);
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	const watchlist = read('../www/assets/js/watchlist.js');
	assert.match(watchlist, /function prepareRows\(fragment\) \{\s+hydrateIcons\(fragment\);\s+bindMovieActionEvents\(fragment\);/);
	assert.match(watchlist, /showItem\('watchlist', movie => movie\.id === id\)/, 'portare a un titolo lo scrive, se non c’è ancora');
	assert.match(read('../www/assets/js/diary.js'), /attachList\('diary', list, hydrateIcons\)/);
	// Cambiando pagina si riparte dalle prime righe; ridisegnando la stessa restano quelle già viste.
	assert.match(read('../www/script.js'), /if \(route\(\) !== renderedRoute\) forgetLists\(\);/);
	assert.match(read('../www/style.css'), /\.list-more \{ grid-column: 1 \/ -1; height: 1px; margin-top: -14px; \}/);
});
