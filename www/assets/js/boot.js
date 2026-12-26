// Primo script della pagina, classico e non a modulo, così gira anche su una WebView troppo vecchia per il resto.
// 1. Applica il tema salvato prima del primo disegno (niente lampo chiaro aprendo l'app di notte), con i colori dal
//    film del cuore se ci sono (poster-theme-ui.js li calcola e li salva; qui si applicano soltanto).
// 2. Controlla che la WebView regga l'app: le regole di style.css usano :has(), le container query, le unità dvh e
//    color-mix() (Chromium 111, marzo 2023). Se mancano mostra la schermata "Serve un aggiornamento" al posto di una pagina rotta.
// 3. Se la regge, tiene nascosta la pagina fino al primo disegno (data-booting, tolto da script.js).
(function () {
	'use strict';
	try {
		if (localStorage.getItem('mycimmena-color-mode') === 'night') {
			document.documentElement.dataset.theme = 'night';
		}
	} catch (error) {
		console.error('Impossibile leggere la modalità colore salvata.', error);
	}
	try {
		var posterTheme = JSON.parse(localStorage.getItem('mycimmena-poster-theme') || 'null');
		// v: il numero di poster-theme-ui.js (POSTER_THEME_VERSION); le palette di versioni vecchie non si applicano.
		var vars = posterTheme && posterTheme.v === 4 && posterTheme[document.documentElement.dataset.theme === 'night' ? 'night' : 'day'];
		if (vars) {
			for (var name in vars) {
				if (Object.prototype.hasOwnProperty.call(vars, name)) document.documentElement.style.setProperty(name, vars[name]);
			}
			document.documentElement.dataset.posterThemeMovie = posterTheme.movieId;
		}
	} catch (error) {
		console.error('Impossibile leggere i colori del film del cuore.', error);
	}

	var supported = typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
		&& CSS.supports('selector(:has(a))')
		&& CSS.supports('container-type: inline-size')
		&& CSS.supports('height: 1dvh')
		&& CSS.supports('color', 'color-mix(in srgb, red, blue)')
		&& typeof HTMLDialogElement === 'function';
	if (supported) {
		// Riaprendo l'app (per esempio dopo il cambio di lingua) si vedevano la barra in basso e la Home vuota, anche
		// prima del benvenuto. Se lo script non arriva, dopo qualche secondo si mostra comunque quello che c'è.
		document.documentElement.setAttribute('data-booting', 'true');
		setTimeout(function () {
			document.documentElement.removeAttribute('data-booting');
		}, 8000);
		return;
	}
	document.documentElement.dataset.webviewTooOld = 'true';
	document.addEventListener('DOMContentLoaded', function () {
		var notice = document.getElementById('webview-too-old');
		if (!notice) return;
		// In inglese se è la lingua scelta (i18n.js) o, senza scelta, se il telefono non è in italiano.
		var language = null;
		try {
			language = localStorage.getItem('mycimmena-language');
		} catch (error) {
			language = null;
		}
		if (language !== 'it' && language !== 'en') language = /^it/i.test(navigator.language || 'it') ? 'it' : 'en';
		if (language === 'en') {
			var texts = notice.querySelectorAll('h1, p');
			document.documentElement.lang = 'en';
			texts[0].textContent = 'An update is needed';
			texts[1].innerHTML = 'myCimmena needs a newer version of <strong>Android System WebView</strong>, the part of Android that shows web pages inside apps.';
			texts[2].textContent = 'Update it from the Play Store (search for "Android System WebView", or update Chrome) and reopen the app.';
		}
		notice.hidden = false;
	});
}());
