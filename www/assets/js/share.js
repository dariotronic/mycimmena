import { canvasBlob } from './canvas-blob.js';
import { POSTER_CARD_WIDTH, sizedPosterUrl } from './movie-info.js';

function loadSharePoster(movie) {
	const sources = [];
	if (movie.poster_local) sources.push(movie.poster_local);
	const remote = sizedPosterUrl(movie.poster, POSTER_CARD_WIDTH);
	if (remote && !sources.includes(remote)) sources.push(remote);
	return new Promise(resolve => {
		let settled = false;
		const finish = image => {
			if (settled) return;
			settled = true;
			window.clearTimeout(timeout);
			resolve(image);
		};
		const trySource = index => {
			if (settled) return;
			if (index >= sources.length) {
				finish(null);
				return;
			}
			const image = new Image();
			image.crossOrigin = 'anonymous';
			image.onload = () => finish(image);
			image.onerror = () => trySource(index + 1);
			image.src = sources[index];
		};
		const timeout = window.setTimeout(() => finish(null), 10000);
		trySource(0);
	});
}

function wrapShareText(context, text, maxWidth) {
	const lines = [];
	let line = '';
	for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
		let candidate = line ? `${line} ${word}` : word;
		if (context.measureText(candidate).width <= maxWidth) {
			line = candidate;
			continue;
		}
		if (line) lines.push(line);
		line = '';
		for (const character of word) {
			candidate = line + character;
			if (line && context.measureText(candidate).width > maxWidth) {
				lines.push(line);
				line = character;
			} else {
				line = candidate;
			}
		}
	}
	if (line) lines.push(line);
	return lines;
}

// Palette letta dalle variabili CSS del tema attivo: l'immagine segue modalità chiara o scura e la palette del sito.
function sharePalette() {
	const styles = getComputedStyle(document.documentElement);
	const value = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
	const night = document.documentElement.dataset.theme === 'night';
	return {
		night,
		paper: value('--paper', '#f4f2ee'),
		ink: value('--ink', '#16130f'),
		muted: value('--muted', '#6b645c'),
		rust: value('--rust', '#1f45ea'),
		apricot: value('--apricot', '#3a5cff'),
		clay: value('--clay', '#9a938b'),
		surface: value('--surface', '#ffffff'),
		line: value('--line', 'rgba(22, 19, 15, .1)'),
		icon: value('--icon-color', '#2b2621'),
		clayWash: value('--clay-wash', 'rgba(22, 19, 15, .06)'),
		shadow: night ? 'rgba(0, 0, 0, .55)' : 'rgba(22, 19, 15, .12)'
	};
}

// Il logo SVG non dichiara width/height: senza dimensioni alcuni browser non lo disegnano su canvas.
// Di notte la versione scura, come nella barra dell'app.
async function loadShareLogo(night) {
	try {
		const response = await fetch(night ? 'assets/logo-scuro.svg' : 'assets/logo.svg');
		if (!response.ok) return null;
		const svg = (await response.text()).replace('<svg ', '<svg width="336" height="336" ');
		const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
		const image = new Image();
		await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
		URL.revokeObjectURL(url);
		return image;
	} catch {
		return null;
	}
}

// Le icone si prendono dallo sprite SVG di index.html (viewBox 24 × 24); se un simbolo manca si omette.
function shareIconPaths(glyph) {
	const paths = [...(document.getElementById(`i-${glyph}`)?.querySelectorAll('path') || [])];
	if (!paths.length || typeof Path2D !== 'function') return null;
	return paths.map(path => new Path2D(path.getAttribute('d')));
}

function drawShareIcon(context, paths, x, y, size) {
	context.save();
	context.translate(x, y);
	context.scale(size / 24, size / 24);
	for (const path of paths) context.fill(path);
	context.restore();
}

function setShareFont(context, font, spacing = 0) {
	context.font = font;
	if ('letterSpacing' in context) context.letterSpacing = `${spacing}px`;
}

function drawShareText(context, lines, x, y, lineHeight) {
	lines.forEach((line, index) => context.fillText(line, x, y + index * lineHeight));
}

function drawShareRoundedRect(context, x, y, width, height, radius) {
	context.beginPath();
	context.roundRect(x, y, width, height, radius);
}

// Fondo come quello dell'app: tinta unita, con un alone dell'accento in alto a destra come nel riquadro della Home.
function drawShareBackground(context, palette, width, height) {
	context.fillStyle = palette.paper;
	context.fillRect(0, 0, width, height);
	const glow = context.createRadialGradient(width, 0, 0, width, 0, 620);
	glow.addColorStop(0, palette.apricot);
	glow.addColorStop(1, 'transparent');
	context.save();
	context.globalAlpha = palette.night ? .24 : .14;
	context.fillStyle = glow;
	context.fillRect(width - 620, 0, 620, 620);
	context.restore();
}

function drawSharePoster(context, palette, image, x, y, width, height) {
	context.save();
	drawShareRoundedRect(context, x, y, width, height, 16);
	context.clip();
	context.fillStyle = palette.clayWash;
	context.fillRect(x, y, width, height);
	if (image) {
		const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
		const drawWidth = image.naturalWidth * scale;
		const drawHeight = image.naturalHeight * scale;
		context.drawImage(image, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
	} else {
		context.fillStyle = palette.clay;
		setShareFont(context, '700 72px "Bricolage Grotesque", sans-serif');
		context.textAlign = 'center';
		context.textBaseline = 'middle';
		context.fillText('C', x + width / 2, y + height / 2);
	}
	context.restore();
}

function drawShareCard(context, palette, x, y, width, height, radius, border = false) {
	context.save();
	context.shadowColor = palette.shadow;
	context.shadowBlur = 36;
	context.shadowOffsetY = 14;
	context.fillStyle = palette.surface;
	drawShareRoundedRect(context, x, y, width, height, radius);
	context.fill();
	context.restore();
	if (border) {
		context.strokeStyle = palette.line;
		context.lineWidth = 2;
		drawShareRoundedRect(context, x, y, width, height, radius);
		context.stroke();
	}
}

async function createHomeShareImage(meeting, formatDate, meetingMovies) {
	if (!meeting) throw new Error('Non c’è una serata in programma da condividere.');
	await Promise.all([
		document.fonts?.ready,
		document.fonts?.load('700 96px "Bricolage Grotesque"'),
		document.fonts?.load('600 32px Inter'),
		document.fonts?.load('700 22px Inter')
	]);
	const palette = sharePalette();
	const listedMovies = meetingMovies(meeting);
	const movies = listedMovies.length ? listedMovies : [{ title: 'Film da definire', year: '', director: '' }];
	const [posters, logo] = await Promise.all([Promise.all(movies.map(loadSharePoster)), loadShareLogo(palette.night)]);
	const icons = { event: shareIconPaths('event'), place: shareIconPaths('place') };
	const canvas = document.createElement('canvas');
	const context = canvas.getContext('2d');
	if (!context) throw new Error('Il browser non supporta la creazione dell’immagine.');

	const width = 1080;
	const margin = 72;
	const contentWidth = width - margin * 2;
	const posterWidth = 168;
	const posterHeight = 240;
	const cardPadding = 12;
	const textX = margin + cardPadding + posterWidth + 36;
	const textWidth = width - margin - 36 - textX;

	// Misure: intestazione, barra data/luogo e card dei film, per calcolare l'altezza dell'immagine.
	context.textBaseline = 'top';
	const headerTop = 64;
	const titleTop = headerTop + 150;
	const dividerY = titleTop + 112;
	const metaTop = dividerY + 48;
	const iconSpace = icons.event && icons.place ? 52 : 0;
	const columnWidth = (contentWidth - 64 - 40) / 2 - iconSpace;
	setShareFont(context, '600 32px Inter, sans-serif');
	const dateLines = wrapShareText(context, formatDate(meeting.date) || 'Data da definire', columnWidth);
	const placeLines = wrapShareText(context, meeting.place || 'Luogo da definire', columnWidth);
	const metaHeight = 56 + Math.max(dateLines.length, placeLines.length) * 42;
	const sectionTop = metaTop + metaHeight + 56;
	const rowsTop = sectionTop + 48;
	const rows = movies.map(movie => {
		setShareFont(context, '700 54px "Bricolage Grotesque", sans-serif');
		const titleText = `${movie.title || 'Film da definire'}${movie.year ? ` (${movie.year})` : ''}`;
		const titleLines = wrapShareText(context, titleText, textWidth);
		setShareFont(context, '500 30px Inter, sans-serif');
		const directorLines = wrapShareText(context, movie.director || 'Regista non indicato', textWidth);
		const textHeight = titleLines.length * 62 + 14 + directorLines.length * 40;
		return { titleLines, directorLines, textHeight, height: Math.max(posterHeight + cardPadding * 2, textHeight + 56) };
	});
	const rowGap = 24;
	const rowsHeight = rows.reduce((total, row) => total + row.height, 0) + rowGap * (rows.length - 1);
	const footerHeight = 120;
	// Almeno 4:5, il formato verticale più comodo da condividere; il piè di pagina resta in fondo.
	canvas.width = width;
	canvas.height = Math.max(1350, rowsTop + rowsHeight + 64 + footerHeight);
	context.textBaseline = 'top';

	drawShareBackground(context, palette, canvas.width, canvas.height);

	// Intestazione: logo, sopratitolo e titolo come in cima alle pagine del sito.
	if (logo) context.drawImage(logo, margin, headerTop, 84, 84);
	const eyebrowY = headerTop + 112;
	context.fillStyle = palette.apricot;
	context.fillRect(margin, eyebrowY + 9, 34, 3);
	context.fillStyle = palette.rust;
	setShareFont(context, '700 20px Inter, sans-serif', 3);
	context.fillText('MYCIMMENA', margin + 48, eyebrowY);
	context.fillStyle = palette.ink;
	setShareFont(context, '700 88px "Bricolage Grotesque", sans-serif');
	context.fillText('La prossima serata', margin - 4, titleTop);
	context.fillStyle = palette.line;
	context.fillRect(margin, dividerY, contentWidth, 2);

	// Barra data e luogo, con le stesse icone della Home.
	drawShareCard(context, palette, margin, metaTop, contentWidth, metaHeight, 22, true);
	const columns = [['event', dateLines, margin + 32], ['place', placeLines, margin + 32 + (contentWidth - 64) / 2 + 20]];
	for (const [glyph, lines, x] of columns) {
		if (iconSpace) {
			context.fillStyle = palette.icon;
			drawShareIcon(context, icons[glyph], x, metaTop + 24, 40);
		}
		context.fillStyle = palette.ink;
		setShareFont(context, '600 32px Inter, sans-serif');
		drawShareText(context, lines, x + iconSpace, metaTop + 28, 42);
	}

	// Elenco dei film: card con locandina, titolo e anno in Bricolage Grotesque, regista sotto.
	context.fillStyle = palette.rust;
	setShareFont(context, '700 20px Inter, sans-serif', 3);
	context.fillText(`${movies.length === 1 ? 'IL FILM' : 'I FILM'} DELLA SERATA · ${movies.length}`, margin, sectionTop);
	let rowTop = rowsTop;
	rows.forEach((row, index) => {
		drawShareCard(context, palette, margin, rowTop, contentWidth, row.height, 26);
		drawSharePoster(context, palette, posters[index], margin + cardPadding, rowTop + (row.height - posterHeight) / 2, posterWidth, posterHeight);
		const textTop = rowTop + (row.height - row.textHeight) / 2;
		context.textAlign = 'left';
		context.textBaseline = 'top';
		context.fillStyle = palette.ink;
		setShareFont(context, '700 54px "Bricolage Grotesque", sans-serif');
		drawShareText(context, row.titleLines, textX, textTop, 62);
		context.fillStyle = palette.muted;
		setShareFont(context, '500 30px Inter, sans-serif');
		drawShareText(context, row.directorLines, textX, textTop + row.titleLines.length * 62 + 14, 40);
		rowTop += row.height + rowGap;
	});

	// Piè di pagina: filetto e il nome dell'app in maiuscoletto, con l'anno della serata.
	const footerY = canvas.height - footerHeight + 40;
	context.fillStyle = palette.line;
	context.fillRect(margin, footerY, contentWidth, 2);
	context.fillStyle = palette.muted;
	setShareFont(context, '700 18px Inter, sans-serif', 3);
	context.fillText('MYCIMMENA', margin, footerY + 30);
	const year = String(meeting.date || '').slice(0, 4) || String(new Date().getFullYear());
	context.textAlign = 'right';
	context.fillText(year, width - margin, footerY + 30);
	context.textAlign = 'left';
	const blob = canvasBlob(canvas);
	if (!blob) throw new Error('Impossibile creare la locandina.');
	return blob;
}

// Restituisce l'esito ('shared', 'downloaded', 'cancelled') per i toast; in caso di errore rilancia l'eccezione.
// Il PNG in base64 (senza il prefisso "data:"), come lo vuole Filesystem.writeFile per i file binari.
function blobToBase64(blob) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
		reader.onerror = () => reject(reader.error || new Error('Non è stato possibile preparare l’immagine.'));
		reader.readAsDataURL(blob);
	});
}

// `onReady`: l'immagine è pronta e sta per aprirsi il menu Condividi (per togliere "Preparo l'immagine…").
export async function shareHome(meeting, formatDate, meetingMovies, { onReady = () => {} } = {}) {
	const button = document.getElementById('share-home');
	if (!button || !meeting || button.disabled) return null;
	button.disabled = true;
	try {
		let blob;
		try {
			blob = await createHomeShareImage(meeting, formatDate, meetingMovies);
		} catch (error) {
			throw new Error(error.message || 'Non è stato possibile preparare l’immagine da condividere.');
		}
		const fileName = 'prossima-serata.png';
		// Nell'app Android: l'immagine va nella cache dell'app e si apre il menu Condividi di Android. La WebView non
		// condivide file e non scarica: prima finiva nel "download" e spariva.
		const plugins = globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins : null;
		if (plugins?.Filesystem && plugins?.Share) {
			const { uri } = await plugins.Filesystem.writeFile({ path: fileName, data: await blobToBase64(blob), directory: 'CACHE' });
			onReady();
			try {
				await plugins.Share.share({ title: 'La prossima serata', files: [uri], dialogTitle: 'Condividi la prossima serata' });
			} catch (error) {
				if (/cancel/i.test(String(error?.message || error))) return 'cancelled';
				throw error;
			}
			return 'shared';
		}
		onReady();
		const file = typeof File === 'function' ? new File([blob], fileName, { type: 'image/png' }) : null;
		if (file && navigator.canShare && navigator.share) {
			try {
				if (navigator.canShare({ files: [file] })) {
					await navigator.share({ title: 'La prossima serata', files: [file] });
					return 'shared';
				}
			} catch (error) {
				if (error.name === 'AbortError') return 'cancelled';
			}
		}
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = fileName;
		link.hidden = true;
		document.body.append(link);
		link.click();
		link.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
		return 'downloaded';
	} finally {
		button.disabled = false;
	}
}
