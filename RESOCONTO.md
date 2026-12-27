# Resoconto dei lavori

Stato al 27 dicembre 2026. Serve a riprendere il lavoro da un altro computer senza la conversazione precedente.

## A che punto siamo

- La **2.0.1** è pubblicata (27 dicembre 2026, tag `v2.0.1`, con l'ok dell'utente): immagine da condividere col fondo della Home, menu ⋮ della Watchlist dentro lo schermo, etichetta delle statistiche (punti 23, 24 e 26). Le note (`release-notes/2.0.1.md`) le ha volute con la sola immagine da condividere, più un riassunto della 2.0 per chi arriva dalla 1.x: l'avviso mostra solo le note dell'ultima Release.
- La **2.0.0** è pubblicata (26 dicembre 2026, tag `v2.0.0`): `allinea-sito` è unita a `main`. Le note sono in `release-notes/2.0.0.md`.
- I 241 test automatici passano.
- **Versione web pubblicata** (26 dicembre, commit `474929e` e `690f128`, provata dall'utente sul suo Android, da provare su un iPhone vero): la stessa app su GitHub Pages, `https://dariotronic.github.io/mycimmena/`, che si "installa" dal browser. Serve per l'iPhone (senza App Store) e per i telefoni Android dove l'APK non si installa, come quello dell'amico dell'utente (Galaxy S8, Android 9). Vedi il punto 21.
- Il collaudo sul telefono è finito e i difetti trovati sono corretti; l'utente ha provato di persona l'app di prova, dal benvenuto, con le sue importazioni vere da Letterboxd e IMDb.
- **Aggiornamento dall'app provato dal vero** (26 dicembre): l'utente ha aggiornato l'app pubblicata sul suo telefono dalla 1.1.0 alla 2.0.0 dall'avviso "È disponibile myCimmena 2.0.0". L'APK della release ha lo stesso certificato della 1.1.0 e l'impronta calcolata da GitHub; dopo l'aggiornamento la versione è 2.0.0 (versionCode 20000), nessun crash, e profilo, impostazioni (versione completa con la chiave OMDb), watchlist con locandine e Hypometro e diario ci sono tutti (controllati dalle schermate: la build di release non si ispeziona).

## Cosa cambia nella 2.0

L'app è stata allineata alla versione mobile del sito (commit `d987c70` del sito), nella grafica e nella logica, togliendo quello che serve solo a un gruppo.

Decisioni dell'utente:
- L'accento è **blu** (la tonalità, `#2a4dff`, l'ha lasciata scegliere a Claude), il logo è lo stesso rapace a colori del sito: è il colore di accento a distinguere app e sito.
- L'Hypometro di un titolo si conserva anche dopo averlo visto.
- Niente segnalazione degli spoiler nelle note.

Novità rispetto alla 1.1.0, utili anche per le note di release:
- Grafica nuova, fogli dal basso che si chiudono col dito, icona e schermata di avvio nuove.
- Home con la serata da modificare sul posto, i più attesi e i titoli da votare.
- Watchlist a tutta larghezza con menu ⋮ e filtri a pillole; Randomizer a tutto schermo.
- Diario con ordini, filtri e bozze automatiche; statistiche più ricche; Impostazioni in gruppi.
- Serie: si scaricano tutte le stagioni, "Completata" arriva solo quando lo è davvero, le stagioni solo annunciate sono "In arrivo", gli episodi nuovi si cercano ogni settimana.

Il dettaglio è nei messaggi dei commit: `git log main..allinea-sito`.

## Cosa resta da fare

1. Raccogliere le impressioni dell'utente sulla 2.0.1 pubblicata e correggere quello che trova (le prossime versioni partono da `main`).
2. ~~Pubblicare la 2.0.0~~: fatto il 26 dicembre, con l'ok dell'utente (`npm run set-version -- 2.0.0`, note, unione in `main`, tag `v2.0.0`: `release.yml` compila, firma e pubblica).
3. **Serie e serate** (24 dicembre, da provare sul telefono): a fine serata l'app chiede quanti episodi di ogni serie avete visto; le serie in corso possono andare in una serata dalla loro scheda; le vecchie visioni "da film" di una serie si sistemano all'avvio o col pulsante "Quali episodi?" del diario. Le regole sono in PIANO.md, §7 "Serie e serate". Nelle note della 2.0 va detto.
4. **Via "dove" e "con chi"** (24 dicembre, da provare sul telefono): tolti da diario, serata (luogo, anche nell'immagine da condividere, nel calendario e nella notifica), benvenuto e profilo. I valori vecchi restano nei dati, nascosti. Le stagioni nella scheda di una serie si aprono una alla volta.
5. **Profilo essenziale** (24 dicembre, da provare sul telefono): benvenuto e profilo chiedono solo nome, compleanno e film del cuore. "Due chiacchiere" non c'è più (il film del cuore è in "Chi sei?"), e nelle statistiche non c'è più la carta del regista. Le risposte vecchie restano nel profilo, nascoste.
6. ~~Menu ⋮ della Watchlist~~: fatto il 24 dicembre (`www/assets/js/watchlist.js`, come il commit `994601c` del sito): dal menu aperto, il ⋮ di un altro titolo passa direttamente al suo menu. Da provare sul telefono.
7. **Colori dal film del cuore** (25 dicembre, provati sul telefono): si applicano subito, sia accendendo l'interruttore sia scegliendo il film nel benvenuto (dove compare l'interruttore, già acceso). Prima la locandina del film appena scelto si scaricava solo al riavvio, per questo serviva chiudere e riaprire l'app. Nelle Impostazioni ci sono un'anteprima, le pastiglie dei colori della locandina e "Rimescola colori". Una locandina in bianco e nero fa l'app in bianco e nero (nera di giorno, bianca di notte).
8. **Benvenuto più corto** (25 dicembre, da provare sul telefono): 5 passaggi invece di 8 (6 con la versione completa). La conferma della versione sta con la scelta delle schede; il backup è una riga del saluto finale, che dice anche cosa è stato importato. L'importazione chiede prima da dove e mostra solo i passaggi di quel servizio; da Letterboxd, dopo la watchlist, propone diario e voti dallo stesso `.zip`. La prima schermata dice cosa fa l'app; il ✓ della tastiera chiude la tastiera in "Chi sei?"; Indietro dal primo passaggio manda l'app in sottofondo. Dettagli in PIANO.md, §4.
9. **Importazione da IMDb rifatta** (25 dicembre, provata nel browser con i file veri dell'utente, da provare sul telefono): i file di IMDb (voti, liste di film visti, watchlist) si scelgono tutti insieme e l'app capisce quale è quale; dopo la watchlist propone i voti. IMDb dà il giorno del voto, non della visione: la finestra mostra i giorni in cui hai votato tanti titoli e fa scegliere quali date tenere. I film senza data stanno in fondo al diario ("Senza data") e contano solo nelle statistiche di sempre. Il completamento delle schede da OMDb si ferma a 800 richieste al giorno, lasciando 200 per le schede aperte a mano. Dettagli in PIANO.md, §9 "Diario e voti" e §5. I file veri dell'utente non vanno nel repository: i test usano dati inventati.
10. **Importazioni grandi** (26 dicembre, provate sul telefono con l'importazione vera dell'utente): le date dei voti si scelgono giorno per giorno (un giorno con 5 o più titoli è "affollato" e parte senza data; gli altri tengono la data). L'abbinamento va avanti anche usando altre app, con l'avanzamento nella notifica; con lo schermo spento si ferma, quindi l'app tiene acceso lo schermo e lo chiede nel testo (l'utente ha detto che basta così). Watchlist e diario si disegnano 50 righe alla volta, senza effetti su filtri e ricerca. Dettagli in PIANO.md, §6 e §9.
11. **Dopo l'importazione vera dell'utente** (26 dicembre, provati nel browser con i suoi file, da provare sul telefono): nel benvenuto, sotto il film del cuore, l'anteprima dei colori con le pastiglie e "Rimescola colori". La finestra dell'importazione con i file già scelti si apre già sull'abbinamento (prima lampeggiava la scelta del file, due volte: watchlist e diario). Le serie arrivate dai voti di IMDb (solo il voto, senza episodi) contano tra le serie nelle statistiche e compaiono nel diario e nella ricerca; il passaggio della chiave e la scheda light di una serie dicono che con OMDb stagioni ed episodi arrivano da soli. Dettagli in PIANO.md, §4, §7 e §9.
12. **IMDb senza abbinamento** (26 dicembre, da provare sul telefono): i file di IMDb hanno già l'id, quindi i titoli entrano subito, con il titolo del file (in italiano per l'utente), genere, regista, durata e voto IMDb dal file; locandine e attori arrivano dopo, in sottofondo. Prima ogni titolo passava dalla ricerca (circa 6 minuti per 700 titoli) e prendeva il titolo inglese. Nelle Impostazioni, "Titoli importati" → "Uniforma i titoli" passa ai nomi internazionali (quelli delle ricerche e di OMDb) e torna indietro quando si vuole; le ricerche nelle liste trovano i titoli con tutti e due i nomi. I dati sul telefono dell'utente vengono dall'importazione di prima (titoli inglesi, senza titoli del file): per vedere la novità va rifatta l'importazione. Dettagli in PIANO.md, §3 e §9.
13. **Dopo la seconda importazione dell'utente** (26 dicembre, la prima parte provata sul telefono con i suoi dati): titoli in italiano, locandine e attori arrivati per tutti; i registi del file, attaccati dalla virgola, si mostrano con lo spazio. La scelta delle date è rifatta nella grafica (foglietti del calendario, interruttori, barra delle visioni con la data); nella Home "Da vedere" mostra 8 titoli a caso a ogni visita (con voti nell'Hypometro restano "I più attesi"). Dettagli in PIANO.md, §6 e §9.
14. **Benvenuto, avanzamento e toast** (26 dicembre, provati sul telefono): il primo passaggio del benvenuto spiega cosa fa l'app, sotto un «Sì, hai letto bene» per il nome. Scelto il film del cuore, la pagina scorre fino all'anteprima dei colori. Nella scelta delle date le istruzioni stanno in un riquadro evidenziato. I lavori in sottofondo (schede, locandine e attori) sono una striscia fissa in alto, uguale in ogni pagina, con la barra di avanzamento. I loro ridisegni non riportano più all'inizio il carosello della Home. I toast sono più piccoli e nel benvenuto compaiono in alto, lontano dai pulsanti.
15. **Italiano e inglese** (26 dicembre, provata nel browser in tutte le pagine con dati inventati e sul telefono dalle Impostazioni; lo switch del benvenuto è da provare sul telefono): switch IT | EN nel primo passaggio del benvenuto e nelle Impostazioni; senza una scelta l'app segue la lingua del telefono. Tutti i testi dell'app sono tradotti, compresi notifiche, immagine da condividere, file del calendario e testi fissi della pagina. Le parole scelte per l'inglese e come aggiungere un testo nuovo sono in PIANO.md, §19.
16. **Dopo le prove dell'utente sul benvenuto** (26 dicembre, provati nel browser e in parte sul telefono): sotto il titolo del benvenuto solo «Sì, hai letto bene.». Cambiando lingua la pagina resta vuota finché non è pronta (prima si vedevano la barra in basso e la Home, anche nel benvenuto). Le ricerche di locandine e attori dopo un errore di IMDb riprovano da sole (15 s, 30 s, 1, 2, 5 minuti) e ripartono tornando all'app; prima si fermavano fino alla prossima apertura. Il cambio di lingua da solo non le fermava: provato sul telefono e nel browser. L'import nelle Impostazioni è come nel benvenuto: "Da Letterboxd" o "Da IMDb", i passaggi solo per quel servizio, tutti i file insieme, dopo la watchlist i voti (da IMDb, se mancavano, come scaricarli).
17. **Letterboxd a passi** (26 dicembre, provato nel browser con uno zip inventato, sul telefono con lo zip vero dell'utente e le ricerche IMDb vere, e dall'utente dal benvenuto): lo zip di Letterboxd si sceglie una volta e porta tutto insieme in una finestra a passi: cosa c'è nel file (watchlist, diario e voti, cuori, ognuno con un interruttore), una ricerca su IMDb per tutti i film (due alla volta), i dubbi con "Vedi su Letterboxd" (la pagina del film, dove c'è il regista), i film con il cuore che non sono tra i visti (uno per uno: watchlist o diario, visti senza data), le date, il riepilogo. I tag del diario diventano hashtag in fondo alla nota. Tra titoli uguali l'app sceglie da sola l'unico film vero o quello di gran lunga più popolare su IMDb: sullo zip dell'utente nessun dubbio su 13 film (prima 2). Restano fuori profilo, commenti, liste e voci cancellate. Nel riepilogo, con l'elenco dei titoli aperto, il foglio non scorreva più fino a "Importa": corretto (vedi i difetti istruttivi). Dettagli in PIANO.md, §4 e §9.
18. **IMDb: tutti i file insieme, detto prima** (26 dicembre, provato nel browser dalle Impostazioni e dal benvenuto, in italiano e in inglese): dalle Impostazioni l'utente aveva scelto watchlist e voti insieme, ma finita la watchlist la finestra chiedeva "li porto nel diario?" e lui li ha scelti di nuovo (sul telefono risultano entrati una volta sola: 233 titoli e 477 visioni). Ora, prima di scegliere, un riquadro dice di scegliere tutti i file insieme (watchlist, voti e liste) e il pulsante è "Scegli tutti i file .csv"; dopo la watchlist la finestra passa da sola ai voti degli stessi file, con "Passo 1 di 2" e "Passo 2 di 2", senza domande. Lo stesso nel benvenuto. Ogni passo ha il suo titolo ("Watchlist", "Diario e voti"), e nel secondo quanto è entrato nella watchlist sta in cima in un riquadro verde, lontano dal numero dei voti (l'utente li trovava attaccati e ambigui). Dettagli in PIANO.md, §4 e §9.
19. **Scheda di un film con "I miei voti"** (26 dicembre, segnalato dall'utente, provato nel browser): la scheda di un film visto scorreva di lato, perché la matita accanto a ogni voto usciva di 18 punti a destra. Corretto: la riga del voto si stringe accanto alla matita (vedi i difetti istruttivi).
20. **Titoli già visti fuori dalla watchlist importata** (26 dicembre, trovato controllando i dati dell'utente): un film visto e votato su Letterboxd, importato per primo, era finito anche nella watchlist importata subito dopo da IMDb, dove c'era ancora. Ora una watchlist importata (da IMDb o da Letterboxd) lascia fuori anche i titoli già nel diario, e il riepilogo li conta tra i "già visti, lasciati fuori". Sull'app di prova dell'utente quel film resta nella watchlist: la correzione vale per le importazioni nuove.

21. **Versione web** (26 dicembre, provata in Chromium senza finestra con un iPhone e un Android simulati; da provare su un iPhone vero e sul telefono dell'amico): `www/` pubblicata su GitHub Pages da `web.yml`, dopo ogni Release o a mano. Si installa dal browser e funziona senza rete (`sw.js`, generato da `tools/build-web.js`). Il benvenuto aperto in una scheda comincia con come installarla (iPhone: Condividi → Aggiungi alla schermata Home; Android: il pulsante "Installa" di Chrome o il menu ⋮). Gli aggiornamenti arrivano con lo stesso avviso dell'APK: "Aggiorna" prende i file nuovi dal sito; senza, la versione nuova parte alla prossima apertura dopo una chiusura vera. Indietro passa dalla cronologia del browser. Mancano le notifiche; l'importazione va avanti solo con l'app sullo schermo; su Android il calendario apre Google Calendar. Pubblicata con `web.yml` lanciato a mano su `main` (Pages attivato con sorgente "GitHub Actions"; nell'ambiente `github-pages` possono pubblicare `main` e i tag `v*.*.*`). Il sito pubblicato è stato provato in Chromium senza finestra: passi per l'iPhone, pulsante "Installa" su Android, manifest senza errori, installabile, 98 file nella copia offline, apertura senza rete. `server/feedback.php` accetta l'origine di GitHub Pages ed è copiato nella repo del sito (commit `eae345d` lì). **Manca il push del sito**, da fare solo con l'ok dell'utente: fino ad allora le segnalazioni dalla versione web non partono. Dettagli in PIANO.md, §20.
22. **Prima prova dell'utente sulla versione web** (26 dicembre, sul suo telefono, installata da Brave): "IMDb non risponde" cercando il film del cuore e importando da Letterboxd, e testo un po' più grande che nell'APK.
    - IMDb risponde con CORS solo a `localhost` e ai suoi domini, quindi da GitHub Pages il browser blocca la risposta. Ora la versione web cerca attraverso `server/imdb.php` sul server del Club, provato in locale con l'IMDb vero e nei test con uno finto. Con l'ok dell'utente il sito è pubblicato (commit `261656e` del sito): `imdb.php` risponde all'app e rifiuta le altre origini, `data/` e `config.php` restano chiusi, `feedback.php` accetta l'origine di GitHub Pages.
    - Sul telefono dell'utente l'app web è stata aggiornata (sw.js nuovo attivato in 20 ms, poi ricaricata). Le ricerche vere dal suo telefono passano da `imdb.php` e trovano titoli e locandine. Il benvenuto è ripartito dal passaggio "Da Letterboxd"; l'importazione è da rifare dall'utente.
    - Poi l'utente ha detto che sulla versione web funziona tutto. Ha chiesto che nelle Impostazioni si leggesse "versione web 2.0.0": fatto, anche in Informazioni (l'APK resta com'era).
    - Il telefono ha il carattere all'85%: l'APK lo segue, Brave no. La versione web ora chiede di seguirlo (`<meta name="text-scale">`, solo nella build web). Provato sulla pagina del telefono: il testo di base passa da 16 a 14 px.
23. **Immagine da condividere col fondo della Home** (26 dicembre, ramo `condivisione-sfondo-locandina`, provata nel browser con locandine inventate e una vera, con e senza locandina, di giorno e di notte; da provare sul telefono): richiesta dell'utente, insieme al sito (commit `7868241` lì, non ancora pubblicato). L'immagine ha il fondo del riquadro della serata in Home anche col tema chiaro: palco scuro, locandina del primo film sfocata e saturata come `.home-hero-backdrop-img`, la sfumatura di `.home-hero::before`; senza locandina l'alone di `.home-hero-empty`. Card di vetro, testi chiari, etichette avorio sopra la locandina, sempre il logo scuro. Safari non ha `context.filter`: la sfocatura si calcola sui pixel di un canvas grande un decimo (`blurPixels`, `saturatePixels` in `share.js`, con i test). Con l'ok dell'utente unita a `main` e pubblicata: sito (commit `7868241`) e versione web. Nell'APK arriverà con la prossima release.
24. **Etichetta delle barre delle statistiche** (26 dicembre, segnalata dall'utente sul sito da telefono, provata in Chromium con il tocco simulato su sito e app): toccando una barra che apre il modale dei film si apriva anche l'etichetta, su una riga sola, e la pagina si allargava. Il tocco lascia la barra in `:hover`: ora il `:hover` conta solo con `(hover: hover)`, come diceva già il commento del CSS, e l'etichetta va a capo (al massimo 26rem, o la larghezza dello schermo meno 40px). Corretto anche nell'app, che aveva lo stesso CSS.
25. **Versione web senza compleanno** (26 dicembre, richiesta dell'utente: serviva alle notifiche, che lì non ci sono; provata nel browser): benvenuto e profilo chiedono solo nome e film del cuore, niente auguri in Home. Un compleanno già salvato resta nei dati. PIANO.md, §20.
26. **Menu ⋮ della Watchlist fuori dallo schermo** (27 dicembre, segnalato dall'utente su sito, APK e versione web; provato nella versione web in Chromium a 390 px con tre card per riga e dati inventati): il menu si allineava al bordo destro dei tre puntini, e nella prima card partiva a −95 px. Ora `rowMenuPosition` in `watchlist.js` lo tiene dentro lo schermo con 8 px di margine (prima card: da 8 a 238 px); nelle altre resta allineato ai puntini. Stessa correzione sul sito (commit `65eb00c` lì).

## Cosa è stato provato

Sul telefono dell'utente, l'aggiornamento dall'app pubblicata dalla 1.1.0 alla 2.0.0 con i suoi dati (26 dicembre; prima provato nel browser con la 1.1.0 vera e dati tipici, poi la 2.0 sulla stessa origine).

Sul telefono, con la build di prova: benvenuto completo, ricerca e aggiunta, watchlist, Hypometro, serata, promemoria, Randomizer, visioni e diario, serie, statistiche, tema giorno e notte, impostazioni, backup e ripristino, importazione da Letterboxd, uso senza rete, chiusura forzata, tasto Indietro.

**Non provato dal vero:**
- l'invio di una segnalazione (compilata ma non spedita);
- l'orizzontale sul telefono (visto solo nel browser, a 781×361);
- altri modelli di telefono;
- la versione web su un iPhone vero e su un Android vero (provata in Chromium con i loro user agent: installazione, uso senza rete, aggiornamento, Indietro).

## Difetti istruttivi

- **`canvas.toBlob`** in una WebView appena aperta può aspettare più di dieci secondi. Si usa `canvas-blob.js`.
- **OMDb conta episodi che non esistono:** in coda a una stagione può mettere "Episode #1.10", senza data né voto. Li scarta `fetchOmdbSeason` in `omdb.js`. Una stagione fatta solo di quelli è annunciata, non uscita. Per serie poco note, di cui OMDb sa solo i numeri, si tengono.
- **Serie "Completata" troppo presto:** fino alla 1.1.0 bastava finire le stagioni già scaricate. Ora `completedBy` in `series.js` aspetta di conoscerle tutte, e `details.js` riporta "In corso" quelle segnate per errore.
- **Barra di stato:** l'app disegna sotto l'orologio, il browser no. Il CSS preso dal sito va controllato con i margini di sicurezza. In Playwright: `Emulation.setSafeAreaInsetsOverride`, 40 sopra e 24 sotto.
- **Tastiera:** in Android rimpicciolisce la pagina, e la barra in basso ci saliva sopra. Se ne occupa `keyboard.js`.
- **Versione web e CORS di IMDb:** nell'APK l'origine è `https://localhost`, a cui IMDb risponde; da qualsiasi altro sito no (provato: solo `localhost` e `*.imdb.com`). Le prove nel browser fingevano IMDb e non se ne sono accorte: per un servizio esterno, provare anche una richiesta vera dall'origine vera.
- **Versione web, `sw.js` in attesa:** con la pagina aperta, `skipWaiting()` non attiva subito la versione nuova. Chrome aspetta che il `sw.js` vecchio sia fermo, circa 30 secondi dopo l'ultima richiesta, quindi un passaggio automatico all'apertura avrebbe ricaricato la pagina mentre la si usava. Ora la versione nuova parte con "Aggiorna" o alla riapertura dopo una chiusura vera. Nelle prove con CDP, fermare il `sw.js` vecchio (`ServiceWorker.stopWorker`) attiva subito quello nuovo. Sul telefono vero, con la pagina ferma da un po', l'attivazione è stata immediata (20 ms): l'attesa di mezzo minuto vale subito dopo l'apertura, e forse solo sotto CDP.
- **App in sottofondo:** senza un servizio in primo piano Android congela la pagina pochi secondi dopo che l'app esce dallo schermo. Con il servizio va avanti, ma con lo schermo spento si ferma lo stesso dopo un minuto, anche con un wake lock (Honor, Android 17: pagina "hidden", timer fermi). Per provarlo: un ciclo di `fetch` nella pagina che si segna l'ora, poi `adb shell input keyevent 26`.
- **Diario lento con tante visioni:** ogni riga disegna anche il voto in dieci gatti (nascosto finché non si apre), circa 4 KB di HTML e una ventina di SVG. Con 469 visioni erano 34 mila nodi e quasi due secondi di attesa: ora le righe arrivano 50 alla volta (`progressive.js`).
- **Elenco dentro un foglio che non scorre più:** un elenco con `overflow-y: auto` e `overscroll-behavior: contain` dentro il foglio blocca lo scorrimento al tocco anche quando è troppo corto per scorrere: il gesto che parte da lì non passa al foglio. Nel riepilogo di Letterboxd, aperto "Titoli trovati", "Importa" restava sotto e irraggiungibile. Ora gli elenchi della finestra dell'importazione scorrono con il foglio. In Chromium senza finestra `Input.synthesizeScrollGesture` non scorre niente, nemmeno la pagina: per provarlo servono `touchStart`, `touchMove` e `touchEnd` a mano.
- **Una regola rimasta da un vecchio disegno** (scheda del film): `.my-viewing-item .viewing-read { flex: none; }` serviva quando "Leggi" era un piccolo occhio accanto alla matita. Poi è diventata tutta la riga del voto (larga il 100%), e con `flex: none` non si stringeva più: la matita finiva fuori e la scheda scorreva di lato. Un selettore per classe di comportamento (`viewing-read`) usato per l'impaginazione sopravvive al cambio di disegno; meglio la classe dell'elemento (`my-viewing`). Trovato misurando, nella pagina, gli elementi che uscivano dal bordo della finestra.

## Provare sul telefono

Servono `gh` (con `gh auth login`), le platform-tools di Android per `adb` e il debug USB attivo, da autorizzare di nuovo per ogni computer. JDK e Android SDK non servono: l'APK lo compila Actions.

```sh
gh run list --branch allinea-sito --workflow debug-apk.yml --limit 3
gh run download <id> --name mycimmena-dev --dir dist/dev
adb install -r dist/dev/app-debug.apk
```

- La cartella `dist/dev` deve essere vuota prima di scaricare. L'APK resta su Actions 14 giorni; poi si rifà a mano con `gh workflow run debug-apk.yml --ref allinea-sito`.
- L'app di prova si chiama "myCimmena dev" (`it.mycimmena.app.debug`) ed è separata da quella pubblicata (`it.mycimmena.app`), che non va toccata.
- `adb shell pm clear it.mycimmena.app.debug` la riporta alla prima installazione e **cancella tutti i suoi dati**: solo se l'utente lo chiede.

Per comandare la pagina dal computer si usa il protocollo di Chrome:

```sh
adb forward tcp:9333 localabstract:webview_devtools_remote_$(adb shell pidof it.mycimmena.app.debug)
```

```js
// Node 22 o più recente. Esegue una funzione dentro l'app e ne restituisce il risultato.
const pages = await (await fetch('http://127.0.0.1:9333/json')).json();
const ws = new WebSocket(pages.find(page => page.url.startsWith('https://localhost')).webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve));
let id = 0;
const send = (method, params = {}) => new Promise(resolve => {
	const call = ++id;
	const listen = event => {
		const message = JSON.parse(event.data);
		if (message.id !== call) return;
		ws.removeEventListener('message', listen);
		resolve(message.result);
	};
	ws.addEventListener('message', listen);
	ws.send(JSON.stringify({ id: call, method, params }));
});
const run = async fn => (await send('Runtime.evaluate', { expression: `(${fn})()`, awaitPromise: true, returnByValue: true })).result.value;

console.log(await run(async () => {
	const { store } = await import('/assets/js/store.js');
	return (await store.loadAll()).watchlist.length;
}));
ws.close();
```

- I tocchi si mandano con `Input.dispatchTouchEvent`, il testo con `Input.insertText`; le schermate si prendono con `adb exec-out screencap -p`.
- Prima di toccare lo schermo controlla che davanti ci sia l'app di prova (`adb shell dumpsys window | grep mCurrentFocus`): l'utente potrebbe usare il telefono.
- Le modifiche ai dati fatte da `store` si vedono dopo un ricaricamento (`Page.reload`).
- Per rivedere il benvenuto senza cancellare i dati: `store.updateKv('onboarding', { done: false, step: 'welcome' })`, ricarica, poi rimetti `done: true`.
- Per forzare il ricontrollo settimanale di una serie: `store.saveSeasons` con un `checkedAt` vecchio.
- Le rimozioni diventano definitive allo scadere di "Annulla", dopo 5 secondi.
- Alla fine: `adb forward --remove tcp:9333`.
