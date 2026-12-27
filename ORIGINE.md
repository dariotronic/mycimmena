# Origine del codice

Il frontend di myCimmena (`www/`) è partito da una copia del sito del Club del Cimmena:

- **Repo:** `dariotronic/clubdelcimmena`
- **Commit:** `48eb2c4` ("Randomizer: niente toast per il film estratto, toast quando lo si scarta")
- **Data della copia:** 22 novembre 2026

Da allora le due repo vanno ognuna per conto suo. Quando si corregge qualcosa in una delle due, si guarda se vale anche per l'altra e la si riporta a mano; ogni correzione riportata si annota in fondo.

## Cosa è stato copiato

| Sito | App |
|---|---|
| `index.php` | `www/index.html`, statico: niente PHP, nonce e import map; CSP in un `<meta>` |
| `script.js` | `www/script.js`, senza login, push, link per la password, copia offline dei dati e aggiornamento periodico dal server |
| `style.css` | `www/style.css`, con i temi "my" e senza gli stili delle parti tolte |
| `assets/js/*.js` | `www/assets/js/`, meno i moduli tolti (sotto) |
| `assets/fonts/` | uguali (dalla 2.0 Inter e Bricolage Grotesque) |
| `assets/logo.svg`, `assets/logo-scuro.svg` | uguali dalla 2.0: il rapace a colori del sito, di giorno e di notte |
| `assets/favicon/` | solo `favicon.svg` e l'immagine da 512 px, come base per l'icona |
| `tests/frontend.test.js` | `tests/frontend.test.js`, senza i test delle parti tolte e con i percorsi in `www/` |

## Cosa è stato tolto

- **Moduli:** `profile.js` (login e profilo), `push.js`, `password-link.js`, `user-admin.js`, `reactions.js`, `review-reactions.js`, `review-replies.js`.
- **Nel resto del codice:** token del dispositivo e controlli `hasDeviceAuthorization()`, "Aggiunto da" (scheda, filtri della watchlist e del randomizer), autori, avatar e titoli del club nelle recensioni, 💫 "hanno recensito tutti", service worker.
- **Non copiati:** `api/`, `db/`, `tools/`, `sw.js`, `manifest.webmanifest`, avatar e locandine salvate sul server, documenti del sito.

## Cosa è cambiato

- Niente server: i dati stanno in IndexedDB (`store.js`), `app-data.js` li prepara per le viste, la ricerca chiama IMDb direttamente (`imdb.js`) e le locandine si salvano sul telefono (`posters.js`).
- Archivio e recensioni sono diventati il **Diario** (`diary.js`): `archive.js` e `reviews.js` non ci sono più; l'editor e lo slider dei gatti (`review-editor.js`) sono gli stessi del sito. Le note passano da `sanitize.js`, al posto del filtro PHP del sito.
- L'Hypometro è personale: niente totali dei membri.
- Il "Calendario" si chiama "Serata" (dalla 2.0 si modifica in Home; `#calendario` ci porta comunque), il "Profilo" diventa "Impostazioni" (`#impostazioni`; `#profilo` ci porta comunque).
- Chiavi di `localStorage` da `clubdelcimmena-*` a `mycimmena-*`.
- Modalità colore "giorno" e "notte" al posto di "colonizzatore" e "colonizzato".
- Testi del cineforum ("Il prossimo cineforum", "Quando ci vediamo?", "Solo horror e sci-fi, pls.") resi neutri.
- Nuovi: `boot.js` (tema salvato e controllo della WebView), `app-info.js` (versione e credit), `back-button.js`, `store.js`, `app-data.js`, `imdb.js`, `posters.js`, `diary.js`, `sanitize.js`, `omdb.js`, `details.js`, `series.js`, `series-ui.js`, `onboarding.js`, `settings.js`, `key-setup.js`, `movie-picker.js`, `profile.js`, `backup.js`, `backup-ui.js`, `zip.js`, `watchlist-import.js`, `import-ui.js`, `updates.js`, `update-ui.js`, `feedback.js`, `feedback-ui.js`, `notifications.js`, `stats.js`, `stats-ui.js`, `history-import.js`, `server/feedback.php`, `UpdaterPlugin.java` (Android), i test in `tests/` oltre a `frontend.test.js`, `tools/serve.js`, `tools/version.js`, `tools/release.js`, `tools/copy-server.js`.

## Correzioni riportate

| Data | Da → a | Commit di origine | Cosa |
|---|---|---|---|
| 23 dicembre 2026 | sito → app | `d987c70` | Allineamento alla versione mobile del sito (sotto) |
| 24 dicembre 2026 | app → sito | `0e33fa1` | Watchlist: il tocco fuori dal menu ⋮ lo chiude e basta (sul sito `994601c`, dove da un ⋮ si passa ancora direttamente a un altro) |
| 24 dicembre 2026 | sito → app | `994601c` | Watchlist: dal menu ⋮ aperto, il ⋮ di un altro titolo passa direttamente al suo menu |
| 26 dicembre 2026 | sito e app insieme | `7868241` | Immagine da condividere: il fondo del riquadro della serata in Home (palco scuro, locandina del primo film sfocata, sfumatura; senza locandina l'alone), card di vetro, sempre il logo scuro. Sfocatura sui pixel (`blurPixels`, `saturatePixels`), perché Safari non ha `context.filter`. Ora nemmeno il sito ha cerchi e onde. Differenze: nell'app alone e accento seguono il film del cuore e sopra la locandina le etichette sono avorio, come nel riquadro; sfumatura da .45 nell'app e da .35 sul sito, come nei rispettivi riquadri |
| 26 dicembre 2026 | sito → app | `30db0c0` | Statistiche: il `:hover` delle barre solo con un mouse (`hover: hover`), così sul telefono il tocco non lascia aperta l'etichetta sopra il modale; l'etichetta va a capo invece di allargare la pagina |
| 27 dicembre 2026 | sito e app insieme | `65eb00c` | Watchlist: il menu ⋮ resta allineato ai tre puntini ma dentro lo schermo (`rowMenuPosition`); con tre card per riga, nella prima usciva a sinistra |

## Allineamento del 23 dicembre 2026 (2.0)

Il punto di partenza per i confronti futuri è il commit `d987c70` del sito.

- **Uguali o quasi al sito:** `style.css` (tolte le parti di gruppo e da computer, accento blu), `modals.js`, `sheet-gestures.js`, `kept-heights.js`, `date-picker.js`, `hype-zoom.js`, `draw.js`, `watchlist.js`, `search.js`, `randomizer.js`, `movie-info.js`, `share.js`.
- **Riscritti sul modello del sito per una persona sola:** `views.js` (Home con la serata da modificare sul posto), `diary-view.js` (il Diario come l'Archivio), `settings-view.js` (le Impostazioni come il Profilo), `stats.js` e `stats-ui.js`, `review-drafts.js`.
- **Non portati:** membri, avatar, inviti, admin, proponente, reazioni, risposte, spoiler, recensioni degli altri, push web, service worker, dati compatti, build del deploy, pannelli fissi e layout da computer.
- **Solo nell'app:** le serie TV insieme ai film anche nella serata (`episode-picker.js`, PIANO.md §7 "Serie e serate"), `keyboard.js` (la barra in basso sparisce mentre è aperta la tastiera), `canvas-blob.js` (immagini senza `canvas.toBlob`, che in una WebView appena aperta può aspettare anche dieci secondi), "Stai guardando" che segue la ricerca della Watchlist.
- **Differenze volute:** ogni livello dell'Hypometro raddoppia la probabilità nel Randomizer (sul sito ogni 3 punti, perché lì i voti si sommano); con un minimo o un massimo nell'Hypometro restano solo i titoli votati; l'immagine da condividere non ha cerchi e onde.
