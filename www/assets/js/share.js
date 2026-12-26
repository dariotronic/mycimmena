import { canvasBlob } from './canvas-blob.js';
import { POSTER_CARD_WIDTH, sizedPosterUrl } from './movie-info.js';
import { t, tn } from './i18n.js';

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

// Palette del palco scuro della Home (style.css, .home-hero): l'immagine ha il fondo del riquadro della prossima
// serata, di giorno e di notte. Dal tema si prendono il colore del palco (--hero-bg) e l'accento chiaro dei palchi
// (--stage-rust, --stage-glow), che seguono anche i colori del film del cuore.
function sharePalette() {
	const styles = getComputedStyle(document.documentElement);
	const value = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
	return {
		stage: value('--hero-bg', '#16130f'),
		glow: value('--stage-glow', 'rgba(65, 100, 255, .38)'),
		ink: '#f6f3ee',
		muted: 'rgba(246, 243, 238, .72)',
		rust: value('--stage-rust', '#9ab0ff'),
		// Come nel riquadro: sopra la locandina etichette e filetti avorio, perché l'accento chiaro non si leggeva.
		ivory: 'rgba(246, 243, 238, .92)',
		surface: 'rgba(255, 255, 255, .09)',
		line: 'rgba(255, 255, 255, .14)',
		icon: '#f6f3ee',
		clay: 'rgba(246, 243, 238, .55)',
		clayWash: 'rgba(255, 255, 255, .08)'
	};
}

// Il logo SVG non dichiara width/height: senza dimensioni alcuni browser non lo disegnano su canvas.
// Sempre la versione per i fondi scuri: il palco dell'immagine, come quello della Home, è scuro anche di giorno.
async function loadShareLogo() {
	try {
		const response = await fetch('assets/logo-scuro.svg');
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

// Sfocatura e saturazione della locandina sullo sfondo, fatte sui pixel: il filtro del canvas (context.filter) Safari
// non lo ha. Tre passate di media su una finestra di 2·radius+1 pixel, prima in orizzontale poi in verticale, fanno
// quasi una sfocatura gaussiana; ai bordi si ripete l'ultimo pixel.
function blurLine(source, target, start, step, count, radius) {
	const at = (index, channel) => source[start + Math.min(count - 1, Math.max(0, index)) * step + channel];
	for (let channel = 0; channel < 4; channel++) {
		let sum = 0;
		for (let index = -radius; index <= radius; index++) sum += at(index, channel);
		for (let index = 0; index < count; index++) {
			target[start + index * step + channel] = sum / (radius * 2 + 1);
			sum += at(index + radius + 1, channel) - at(index - radius, channel);
		}
	}
}

export function blurPixels(data, width, height, radius, passes = 3) {
	if (radius < 1) return data;
	const copy = new Uint8ClampedArray(data.length);
	for (let pass = 0; pass < passes; pass++) {
		for (let y = 0; y < height; y++) blurLine(data, copy, y * width * 4, 4, width, radius);
		for (let x = 0; x < width; x++) blurLine(copy, data, x * 4, width * 4, height, radius);
	}
	return data;
}

// Come saturate() dei CSS (la matrice della specifica Filter Effects).
export function saturatePixels(data, amount) {
	const s = amount;
	const m = [.213 + .787 * s, .715 - .715 * s, .072 - .072 * s, .213 - .213 * s, .715 + .285 * s, .072 - .072 * s, .213 - .213 * s, .715 - .715 * s, .072 + .928 * s];
	for (let index = 0; index < data.length; index += 4) {
		const red = data[index];
		const green = data[index + 1];
		const blue = data[index + 2];
		data[index] = m[0] * red + m[1] * green + m[2] * blue;
		data[index + 1] = m[3] * red + m[4] * green + m[5] * blue;
		data[index + 2] = m[6] * red + m[7] * green + m[8] * blue;
	}
	return data;
}

// La locandina sfocata su un canvas grande un decimo dell'immagine, che poi si ingrandisce. Come nel riquadro della
// Home (.home-hero-backdrop-img): coperta e ingrandita 1,4 volte dal centro, sfocata (34px, che l'ingrandimento porta
// a circa un ottavo della larghezza) e saturata 1,4. null se la locandina non si può leggere.
function blurredPoster(image, width, height) {
	const small = document.createElement('canvas');
	small.width = Math.max(1, Math.round(width / 10));
	small.height = Math.max(1, Math.round(height / 10));
	const context = small.getContext('2d', { willReadFrequently: true });
	if (!context || !image.naturalWidth || !image.naturalHeight) return null;
	const scale = Math.max(small.width / image.naturalWidth, small.height / image.naturalHeight) * 1.4;
	const drawWidth = image.naturalWidth * scale;
	const drawHeight = image.naturalHeight * scale;
	context.drawImage(image, (small.width - drawWidth) / 2, (small.height - drawHeight) / 2, drawWidth, drawHeight);
	try {
		const pixels = context.getImageData(0, 0, small.width, small.height);
		blurPixels(pixels.data, small.width, small.height, Math.round(small.width / 8));
		saturatePixels(pixels.data, 1.4);
		context.putImageData(pixels, 0, 0);
		return small;
	} catch {
		return null;
	}
}

// Fondo come il riquadro della prossima serata in Home (style.css, .home-hero): il palco scuro, la locandina del
// primo film sfocata all'80% e sopra una sfumatura scura verso il basso. Senza locandina il palco ha l'alone in alto a
// destra, come .home-hero-empty. Restituisce true se c'è la locandina.
function drawShareBackground(context, palette, poster, width, height) {
	context.fillStyle = palette.stage;
	context.fillRect(0, 0, width, height);
	const backdrop = poster ? blurredPoster(poster, width, height) : null;
	context.save();
	if (backdrop) {
		context.globalAlpha = .8;
		context.imageSmoothingEnabled = true;
		context.imageSmoothingQuality = 'high';
		context.drawImage(backdrop, 0, 0, width, height);
	} else {
		// radial-gradient(ellipse 80% 70% at 100% 0%, alone, transparent 65%)
		const radiusX = width * .8;
		const radiusY = height * .7;
		context.translate(width, 0);
		context.scale(1, radiusY / radiusX);
		const glow = context.createRadialGradient(0, 0, 0, 0, 0, radiusX);
		glow.addColorStop(0, palette.glow);
		glow.addColorStop(.65, 'transparent');
		context.fillStyle = glow;
		context.fillRect(-width, 0, width, radiusX);
	}
	context.restore();
	const shade = context.createLinearGradient(0, 0, 0, height);
	shade.addColorStop(0, 'rgba(14, 11, 8, .45)');
	shade.addColorStop(.75, 'rgba(14, 11, 8, .86)');
	shade.addColorStop(1, 'rgba(14, 11, 8, .86)');
	context.fillStyle = shade;
	context.fillRect(0, 0, width, height);
	return Boolean(backdrop);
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

// Card di vetro, come i riquadri sul palco della Home: bianco trasparente con un filetto.
function drawShareCard(context, palette, x, y, width, height, radius) {
	context.fillStyle = palette.surface;
	drawShareRoundedRect(context, x, y, width, height, radius);
	context.fill();
	context.strokeStyle = palette.line;
	context.lineWidth = 2;
	drawShareRoundedRect(context, x, y, width, height, radius);
	context.stroke();
}

async function createHomeShareImage(meeting, formatDate, meetingMovies) {
	if (!meeting) throw new Error(t('Non c’è una serata in programma da condividere.'));
	await Promise.all([
		document.fonts?.ready,
		document.fonts?.load('700 96px "Bricolage Grotesque"'),
		document.fonts?.load('600 32px Inter'),
		document.fonts?.load('700 22px Inter')
	]);
	const palette = sharePalette();
	const listedMovies = meetingMovies(meeting);
	const movies = listedMovies.length ? listedMovies : [{ title: t('Film da definire'), year: '', director: '' }];
	const [posters, logo] = await Promise.all([Promise.all(movies.map(loadSharePoster)), loadShareLogo()]);
	const icons = { event: shareIconPaths('event') };
	const canvas = document.createElement('canvas');
	const context = canvas.getContext('2d');
	if (!context) throw new Error(t('Il browser non supporta la creazione dell’immagine.'));

	const width = 1080;
	const margin = 72;
	const contentWidth = width - margin * 2;
	const posterWidth = 168;
	const posterHeight = 240;
	const cardPadding = 12;
	const textX = margin + cardPadding + posterWidth + 36;
	const textWidth = width - margin - 36 - textX;

	// Misure: intestazione, barra della data e card dei film, per calcolare l'altezza dell'immagine.
	context.textBaseline = 'top';
	const headerTop = 64;
	const titleTop = headerTop + 150;
	const dividerY = titleTop + 112;
	const metaTop = dividerY + 48;
	const iconSpace = icons.event ? 52 : 0;
	const columnWidth = contentWidth - 64 - iconSpace;
	setShareFont(context, '600 32px Inter, sans-serif');
	const dateLines = wrapShareText(context, formatDate(meeting.date) || t('Data da definire'), columnWidth);
	const metaHeight = 56 + dateLines.length * 42;
	const sectionTop = metaTop + metaHeight + 56;
	const rowsTop = sectionTop + 48;
	const rows = movies.map(movie => {
		setShareFont(context, '700 54px "Bricolage Grotesque", sans-serif');
		const titleText = `${movie.title || t('Film da definire')}${movie.year ? ` (${movie.year})` : ''}`;
		const titleLines = wrapShareText(context, titleText, textWidth);
		setShareFont(context, '500 30px Inter, sans-serif');
		const directorLines = wrapShareText(context, movie.director || t('Regista non indicato'), textWidth);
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

	const backdrop = drawShareBackground(context, palette, posters[0], canvas.width, canvas.height);
	const accent = backdrop ? palette.ivory : palette.rust;

	// Intestazione: logo, sopratitolo e titolo come in cima alle pagine del sito.
	if (logo) context.drawImage(logo, margin, headerTop, 84, 84);
	const eyebrowY = headerTop + 112;
	context.fillStyle = accent;
	context.fillRect(margin, eyebrowY + 9, 34, 3);
	setShareFont(context, '700 20px Inter, sans-serif', 3);
	context.fillText('MYCIMMENA', margin + 48, eyebrowY);
	context.fillStyle = palette.ink;
	setShareFont(context, '700 88px "Bricolage Grotesque", sans-serif');
	context.fillText(t('La prossima serata'), margin - 4, titleTop);
	context.fillStyle = palette.line;
	context.fillRect(margin, dividerY, contentWidth, 2);

	// Barra della data, con la stessa icona della Home.
	drawShareCard(context, palette, margin, metaTop, contentWidth, metaHeight, 22);
	const columns = [['event', dateLines, margin + 32]];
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
	context.fillStyle = accent;
	setShareFont(context, '700 20px Inter, sans-serif', 3);
	context.fillText(tn(movies.length, 'IL FILM DELLA SERATA · {count}', 'I FILM DELLA SERATA · {count}'), margin, sectionTop);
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
	if (!blob) throw new Error(t('Impossibile creare la locandina.'));
	return blob;
}

// Restituisce l'esito ('shared', 'downloaded', 'cancelled') per i toast; in caso di errore rilancia l'eccezione.
// Il PNG in base64 (senza il prefisso "data:"), come lo vuole Filesystem.writeFile per i file binari.
function blobToBase64(blob) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
		reader.onerror = () => reject(reader.error || new Error(t('Non è stato possibile preparare l’immagine.')));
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
			throw new Error(error.message || t('Non è stato possibile preparare l’immagine da condividere.'));
		}
		const fileName = 'prossima-serata.png';
		// Nell'app Android: l'immagine va nella cache dell'app e si apre il menu Condividi di Android. La WebView non
		// condivide file e non scarica: prima finiva nel "download" e spariva.
		const plugins = globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins : null;
		if (plugins?.Filesystem && plugins?.Share) {
			const { uri } = await plugins.Filesystem.writeFile({ path: fileName, data: await blobToBase64(blob), directory: 'CACHE' });
			onReady();
			try {
				await plugins.Share.share({ title: t('La prossima serata'), files: [uri], dialogTitle: t('Condividi la prossima serata') });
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
					await navigator.share({ title: t('La prossima serata'), files: [file] });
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
