// Dialog condivisi: conferma delle operazioni e locandina ingrandita.
import { createLightboxZoom } from './lightbox-zoom.js';
import { t } from './i18n.js';

export function createDialogs() {
	const actionDialog = document.getElementById('action-dialog');
	const actionDialogForm = document.getElementById('action-dialog-form');
	const actionDialogTitle = document.getElementById('action-dialog-title');
	const actionDialogMessage = document.getElementById('action-dialog-message');
	const actionDialogSubmit = document.getElementById('action-dialog-submit');
	const posterLightbox = document.getElementById('poster-lightbox');
	const posterLightboxClose = document.getElementById('poster-lightbox-close');
	const posterLightboxImage = document.getElementById('poster-lightbox-image');
	const posterLightboxLoader = document.getElementById('poster-lightbox-loader');
	const posterLightboxDownload = document.getElementById('poster-lightbox-download');
	let actionDialogResolver = null;

	function finishActionDialog(value) {
		const resolve = actionDialogResolver;
		actionDialogResolver = null;
		if (actionDialog.open) actionDialog.close();
		resolve?.(value);
	}

	// danger: il pulsante di conferma è del colore dell'errore (per azioni che tolgono qualcosa).
	function showActionDialog({ title, message, submitText, cancelText = t('Annulla'), danger = false }) {
		return new Promise(resolve => {
			actionDialogTitle.textContent = title;
			actionDialogMessage.textContent = message;
			actionDialogSubmit.textContent = submitText;
			document.getElementById('action-dialog-cancel').textContent = cancelText;
			actionDialogSubmit.classList.toggle('danger', danger);
			actionDialogResolver = resolve;
			actionDialog.showModal();
			document.getElementById('action-dialog-cancel').focus();
		});
	}

	// Senza opzioni il titolo e il pulsante sono generici; `title` e `submitText` dicono cosa succede ("Archivia").
	function askConfirmation(message, { title = t('Conferma operazione'), submitText = t('Conferma'), danger = false } = {}) {
		return showActionDialog({ title, message, submitText, danger });
	}

	// Domanda con titolo e pulsanti propri, per esempio "Hai finito la stagione 2!" / "Dai un voto".
	function ask({ title, message, submitText = t('Sì'), cancelText = t('Annulla') }) {
		return showActionDialog({ title, message, submitText, cancelText });
	}

	actionDialogForm.addEventListener('submit', event => {
		event.preventDefault();
		finishActionDialog(true);
	});
	document.getElementById('action-dialog-cancel').addEventListener('click', () => finishActionDialog(null));
	actionDialog.addEventListener('cancel', event => {
		event.preventDefault();
		finishActionDialog(null);
	});
	// Il modale si apre con il loader; l'immagine compare solo quando è scaricata del tutto: la versione grande
	// (data-full) se c'è, altrimenti la miniatura. Se la grande non arriva si mostra la miniatura.
	// Il loader appare dopo un attimo, così le immagini già in cache non lo fanno lampeggiare.
	let lightboxSequence = 0;
	let lightboxLoaderTimer = null;
	const lightboxZoom = createLightboxZoom(posterLightboxImage, posterLightbox);
	function showLightboxImage(src) {
		window.clearTimeout(lightboxLoaderTimer);
		lightboxZoom.reset();
		posterLightboxLoader.hidden = true;
		posterLightboxImage.src = src;
		posterLightboxImage.hidden = false;
	}
	// downloadUrl (facoltativo, solo per le locandine): mostra il pulsante per scaricare l'immagine.
	function openImageLightbox(img, downloadUrl = '') {
		const sequence = ++lightboxSequence;
		posterLightboxDownload.hidden = !downloadUrl;
		if (downloadUrl) posterLightboxDownload.href = downloadUrl;
		else posterLightboxDownload.removeAttribute('href');
		const thumbnail = img.currentSrc || img.src;
		const large = img.dataset.full;
		posterLightboxImage.hidden = true;
		posterLightboxImage.removeAttribute('src');
		posterLightboxImage.alt = img.alt;
		posterLightboxLoader.hidden = true;
		// Lo skeleton ha le proporzioni della miniatura e sta nello schermo.
		const ratio = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 2 / 3;
		posterLightboxLoader.style.setProperty('--ratio', String(ratio));
		posterLightboxLoader.style.width = `${Math.round(Math.min(window.innerWidth * 0.8, 460, window.innerHeight * 0.8 * ratio))}px`;
		window.clearTimeout(lightboxLoaderTimer);
		lightboxLoaderTimer = window.setTimeout(() => {
			if (sequence === lightboxSequence && posterLightbox.open) posterLightboxLoader.hidden = false;
		}, 120);
		posterLightbox.showModal();
		const loader = new Image();
		loader.onload = () => {
			if (sequence === lightboxSequence) showLightboxImage(loader.src);
		};
		loader.onerror = () => {
			if (sequence === lightboxSequence) showLightboxImage(thumbnail);
		};
		loader.src = large || thumbnail;
	}
	posterLightbox.addEventListener('close', () => {
		lightboxSequence += 1;
		window.clearTimeout(lightboxLoaderTimer);
		posterLightboxLoader.hidden = true;
		lightboxZoom.reset();
	});
	posterLightboxClose.addEventListener('click', () => posterLightbox.close());
	posterLightbox.addEventListener('click', event => {
		if (event.target === posterLightbox) posterLightbox.close();
	});
	return { ask, askConfirmation, openImageLightbox };
}
