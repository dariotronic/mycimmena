// Lingua dell'app (PIANO.md, §19): ogni testo scritto in t() o tn() nel codice ha la sua traduzione inglese in lang/en.js,
// e i segnaposto ({count}, {title}…) sono gli stessi nelle due lingue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EN } from '../www/assets/js/lang/en.js';
import { startingLanguage, t, tn, setLanguage, getLanguage } from '../www/assets/js/i18n.js';

const ROOT = new URL('../www/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const sources = () => [join(ROOT, 'script.js'), ...readdirSync(join(ROOT, 'assets/js')).filter(name => name.endsWith('.js')).map(name => join(ROOT, 'assets/js', name))];

// Legge una stringa JS che parte in `at` (apice, virgolette o backtick); null se è un template con ${}.
function readLiteral(source, at) {
	const quote = source[at];
	if (!['\'', '"', '`'].includes(quote)) return { text: null, end: at };
	let text = '';
	let index = at + 1;
	while (index < source.length && source[index] !== quote) {
		if (source[index] === '\\') {
			const next = source[index + 1];
			text += next === 'n' ? '\n' : next;
			index += 2;
			continue;
		}
		if (quote === '`' && source[index] === '$' && source[index + 1] === '{') return { text: null, end: index };
		text += source[index];
		index += 1;
	}
	return { text, end: index + 1 };
}

const skipSpaces = (source, index) => {
	while (/\s/.test(source[index])) index += 1;
	return index;
};

// Fine del primo argomento di tn(...): la virgola allo stesso livello di parentesi.
function skipArgument(source, index) {
	let depth = 0;
	for (; index < source.length; index += 1) {
		const char = source[index];
		if ('([{'.includes(char)) depth += 1;
		else if (')]}'.includes(char)) depth -= 1;
		else if (char === ',' && depth === 0) return index + 1;
		else if (char === '\'' || char === '"' || char === '`') index = readLiteral(source, index).end - 1;
	}
	return index;
}

// Dove finisce un argomento: alla virgola allo stesso livello o alla parentesi che chiude la chiamata.
function argumentEnd(source, index) {
	let depth = 0;
	for (; index < source.length; index += 1) {
		const char = source[index];
		if ('([{'.includes(char)) depth += 1;
		else if (')]}'.includes(char)) {
			if (depth === 0) return index;
			depth -= 1;
		} else if (char === ',' && depth === 0) return index;
		else if (char === '\'' || char === '"') index = readLiteral(source, index).end - 1;
		else if (char === '`') return index;
	}
	return index;
}

function usedKeys() {
	const keys = new Map();
	for (const file of sources()) {
		const source = readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '');
		for (const match of source.matchAll(/(?<![\w.$])(t|tn)\(/g)) {
			let index = match.index + match[0].length;
			const literals = [];
			if (match[1] === 'tn') index = skipArgument(source, index);
			for (let count = match[1] === 'tn' ? 2 : 1; count > 0; count -= 1) {
				index = skipSpaces(source, index);
				const { text, end } = readLiteral(source, index);
				if (text !== null) {
					literals.push(text);
					index = skipSpaces(source, end);
					if (source[index] === ',') index += 1;
					continue;
				}
				// t(piena ? 'Testo A' : 'Testo B', …): i testi dopo ? e :, fino alla virgola o alla parentesi che chiude.
				const after = argumentEnd(source, index);
				const argument = source.slice(index, after);
				for (const branch of argument.matchAll(/[?:]\s*(?=['"`])/g)) {
					const literal = readLiteral(argument, branch.index + branch[0].length);
					if (literal.text !== null) literals.push(literal.text);
				}
				index = after + (source[after] === ',' ? 1 : 0);
			}
			for (const text of literals) if (!keys.has(text)) keys.set(text, file.split(/[\\/]/).pop());
		}
	}
	return keys;
}

const placeholders = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

test('every text in t() and tn() has an English translation', () => {
	const missing = [...usedKeys()].filter(([key]) => !Object.hasOwn(EN, key)).map(([key, file]) => `${file}: ${key}`);
	assert.deepEqual(missing, []);
});

// I testi fissi di index.html (barra in basso e finestre) li traduce translateStatic all'avvio: testi e attributi.
// La schermata "Serve un aggiornamento" sta fuori (la traduce boot.js), e il nome dell'app resta com'è.
test('every static text of index.html has an English translation', () => {
	const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
	const shell = html.slice(html.indexOf('<div class="site-shell">'), html.indexOf('<script type="module"'))
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<svg[\s\S]*?<\/svg>/g, '');
	const texts = [
		...[...shell.matchAll(/>([^<>]+)</g)].map(match => match[1].trim().replace(/\s+/g, ' ')),
		...[...shell.matchAll(/\s(?:aria-label|title|placeholder|alt)="([^"]*)"/g)].map(match => match[1])
	].filter(text => /\p{L}/u.test(text) && text !== 'myCimmena');
	assert.ok(texts.length > 30);
	assert.deepEqual([...new Set(texts)].filter(text => !Object.hasOwn(EN, text)), []);
});

test('a context after @ picks one of two translations and stays hidden in Italian', () => {
	assert.equal(t('Film@tipo'), 'Film');
	setLanguage('en');
	try {
		assert.equal(t('Film@tipo'), 'Movie');
		assert.equal(t('Film'), 'Movies');
	} finally {
		setLanguage('it');
	}
});

test('English texts keep the same placeholders as the Italian ones', () => {
	const different = Object.entries(EN).filter(([key, value]) => placeholders(key).join() !== placeholders(value).join()).map(([key]) => key);
	assert.deepEqual(different, []);
});

test('the starting language follows the saved choice, then the phone', () => {
	assert.equal(startingLanguage('en', 'it-IT'), 'en');
	assert.equal(startingLanguage('it', 'en-US'), 'it');
	assert.equal(startingLanguage(null, 'it-IT'), 'it');
	assert.equal(startingLanguage(null, 'de-DE'), 'en');
	assert.equal(startingLanguage('fr', 'en-GB'), 'en');
});

test('t and tn translate, fill values and pick the plural', () => {
	assert.equal(getLanguage(), 'it');
	assert.equal(t('{count} titoli', { count: 3 }), '3 titoli');
	assert.equal(tn(1, '{count} titolo', '{count} titoli'), '1 titolo');
	setLanguage('en');
	try {
		const [key, value] = Object.entries(EN).find(([text]) => !placeholders(text).length);
		assert.equal(t(key), value);
		assert.equal(t('Testo senza traduzione'), 'Testo senza traduzione');
	} finally {
		setLanguage('it');
	}
});
