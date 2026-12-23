// Navigazione: vista corrente, vetro dell'intestazione quando la pagina scorre e ritorno in cima dalla barra in basso.

export const route = () => (location.hash.replace(/^#\/?/, '') || 'home');

// L'intestazione della pagina resta in alto: appena il contenuto ci scorre sotto prende lo sfondo (style.css).
export function updateScrolled() {
	document.documentElement.classList.toggle('is-scrolled', window.scrollY > 4);
}

export function initNavigation() {
	window.addEventListener('scroll', updateScrolled, { passive: true });
	// Toccare la voce già attiva della barra in basso riporta in cima alla pagina (l'hash non cambia, quindi la pagina
	// non si ridisegna).
	document.querySelector('.touch-nav').addEventListener('click', event => {
		const link = event.target.closest('a[aria-current="page"]');
		if (!link || (link.getAttribute('href') !== location.hash && !(route() === 'home' && !location.hash))) return;
		event.preventDefault();
		window.scrollTo({ top: 0, behavior: 'smooth' });
	});
}
