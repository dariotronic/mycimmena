# myCimmena: piano

App Android personale per tenere traccia dei film e delle serie visti e da vedere. È un progetto separato dal sito del Club del Cimmena (repo `CLUBDELCIMMENA`): parte dal suo frontend, ma ha una propria repo e può cambiarne l'architettura. Le correzioni utili a entrambi si fanno a mano su tutte e due.

L'app si distribuisce come APK fuori dal Play Store. I dati dell'utente restano sul telefono: non c'è nessun account e nessun server con i dati personali.

---

## 1. Decisioni prese

| Tema | Decisione |
|---|---|
| Nome | **myCimmena**: cartella, repo e nome dell'app |
| Repo | `github.com/dariotronic/mycimmena`, pubblica, separata da `CLUBDELCIMMENA` |
| `appId` | `it.mycimmena.app` (non si cambia più dopo la prima release) |
| Distribuzione | APK firmato, scaricato dalle Release della repo GitHub |
| Contenitore | Capacitor (HTML/CSS/JS dentro una WebView Android) |
| Android minimo | **Android 7.0** (API 24), con WebView aggiornata (§2) |
| Dati | Solo sul telefono, con backup ed esportazione/importazione in JSON |
| Ricerca film | Endpoint pubblico di suggerimenti di IMDb, senza chiave |
| Dettagli film | OMDb con la **chiave personale** dell'utente (gratuita, 1000 richieste al giorno) |
| Proxy sul server | **No**: l'app non passa dal server per cercare o caricare film |
| Senza chiave | Modalità **light**: scelta dell'utente, oppure temporanea in attesa della chiave |
| Voto | **Per visione**; la scheda mostra tutte le visioni nella sezione "I miei voti" (§6) |
| Serie TV | Avanzamento per episodio, struttura delle stagioni da OMDb o personalizzata (§7) |
| Aggiornamenti | Controllo dell'ultima Release GitHub a ogni apertura e ogni ora, più "Controlla ora" (§10) |
| Importazione | Watchlist da Letterboxd e IMDb (CSV), spiegata nell'onboarding (§9) |
| Tema | Variante "my" dei temi giorno e notte del Club (§13) |
| Segnalazioni | Modulo nell'app → `feedback.php` sul server IONOS → mail a Dario |
| Informazioni | Pagina con fonti dei dati, licenze e privacy; credit in fondo alle Impostazioni (§14) |
| Social | Tolti: account, reaction, risposte, notifiche push, "aggiunto da" |

---

## 2. Architettura

### Contenitore
- **Capacitor** con progetto Android in `android/`. Il codice web sta in `www/` e resta JavaScript vanilla senza bundler: `npx cap sync` lo copia nell'APK.
- `index.php` del sito diventa `www/index.html` statico (sprite SVG e dialog). Niente nonce né CSP generata da PHP: la CSP va in un `<meta>`. Niente import map: sul sito serviva solo a dare una versione ai file per la cache, nell'APK i file sono locali.
- Plugin previsti:
  - `@capacitor/filesystem`: backup in Documenti (e in v2 l'APK scaricato); le locandine stanno in IndexedDB
  - `@capacitor/share`: esportazione del backup con il menu Condividi
  - `@capacitor/local-notifications`: compleanno e serata in programma (senza sveglie esatte: niente permesso "Sveglie e promemoria")
  - `@capacitor/device`: versione di Android, modello e WebView nelle informazioni tecniche delle segnalazioni
  - `@capacitor/browser`: pagina di registrazione OMDb, link esterni (Instagram, GitHub)
  - `@capacitor/app`: tasto Indietro (già dalla Fase 0), versione dell'app e ritorno in primo piano
  - `@capacitor/clipboard`: rilevamento della chiave copiata
  - `CapacitorHttp` (incluso nel core): **non serve** per IMDb, OMDb, le locandine e GitHub, che rispondono con CORS anche all'origine dell'app (`https://localhost`), verificato in Fase 1: basta `fetch`. Resta un'opzione per `feedback.php` se il server non manda le intestazioni CORS
  - Nessun plugin per scegliere i file: `<input type="file">` apre il selettore di Android (Capacitor lo gestisce già), per il backup e per i file di Letterboxd e IMDb
  - In v2 (Fase 5), un plugin per aprire l'APK con l'installer (per esempio `@capacitor-community/file-opener`, da verificare)

### Versione minima di Android
- **Android 7.0 (API 24)**: è il `minSdkVersion` di Capacitor 8, la versione attuale. Se in Fase 0 la versione di Capacitor in uso ne richiede una diversa, si aggiorna questa riga.
- Il vero requisito è la **WebView**, non Android. Su Android 7+ "Android System WebView" (o Chrome) si aggiorna dal Play Store, ma su telefoni senza Play Store o mai aggiornati può essere vecchia. Lo stile dell'app usa `:has()`, le container query, le unità `dvh` e, dalla 2.0, `color-mix()`: serve **Chromium 111 o successivo** (marzo 2023).
- `www/assets/js/boot.js`, uno script classico in `<head>`, controlla queste funzioni con `CSS.supports` (e la presenza di `<dialog>`). Se mancano mostra "Serve un aggiornamento" con l'invito ad aggiornare Android System WebView dal Play Store, invece di una pagina rotta.
- `targetSdkVersion` quello richiesto dalla versione di Capacitor (oggi 36). Non conta per gli APK fuori dal Play Store, ma Android avvisa all'installazione se è troppo vecchio.

### Dati sul telefono
- **IndexedDB** nella WebView, attraverso un unico modulo `www/assets/js/store.js`. Le viste non toccano mai IndexedDB direttamente.
- Al posto di `apiRequest('api/...')` i moduli chiamano funzioni del negozio dati: `store.addToWatchlist(movie)`, `store.saveViewing(...)` e così via. Non si imitano gli indirizzi PHP: essendo una repo separata conviene un'interfaccia pulita.
- All'avvio si chiede `navigator.storage.persist()`, così il sistema non cancella i dati per liberare spazio. Nella WebView di Android risponde `false` (provato sul telefono), ma lì i dati stanno nella cartella privata dell'app e non vengono sfoltiti come nella cache di un browser: si perdono solo disinstallando o con "Cancella dati".
- **Attenzione:** IndexedDB, come i file interni dell'app, si cancella con la disinstallazione o con "Cancella dati". Il backup (§8) è l'unica protezione e l'app deve ricordarlo.
- Lo schema ha un numero di versione e migrazioni in `onupgradeneeded`, come le migrazioni SQL del sito.

### Servizi esterni
| Servizio | Uso | Chiave |
|---|---|---|
| `v2.sg.media-imdb.com/suggestion/...` | Ricerca: titolo, anno, tipo, locandina, attori principali | No |
| `www.omdbapi.com/?i=tt...&apikey=...` | Dettagli: trama, regista, attori, durata, genere, premi, voto IMDb, incassi, `totalSeasons` | Sì, personale |
| `www.omdbapi.com/?i=tt...&Season=N&apikey=...` | Episodi di una stagione (§7) | Sì, personale |
| `api.github.com/repos/dariotronic/mycimmena/releases/latest` | Controllo aggiornamenti | No |
| `feedback.php` su IONOS | Invio segnalazioni | No (limite per dispositivo) |

- OMDb si chiama **solo quando serve**: aggiunta di un film o apertura di una scheda senza dettagli. **Non** a ogni risultato di ricerca, come fa oggi `api/search.php` sul sito (che arricchisce fino a 8 risultati per ricerca). I dettagli scaricati restano sul telefono: ogni film costa una richiesta sola.
- L'endpoint IMDb non è ufficiale: se cambia o non risponde, la ricerca mostra un errore chiaro e l'app resta usabile.
- Locandine: la miniatura `._V1_SX400` si scarica dopo l'aggiunta e si salva in IndexedDB come Blob (store `posters`), così si vede anche offline. Niente plugin Filesystem: funziona uguale anche nel browser. Si mostra con un URL `blob:`; se manca, la versione remota.

---

## 3. Modello dati

Store IndexedDB (schema versione 2, in `www/assets/js/store.js`). `profile`, `settings`, `onboarding`, `planned`, `meta` e `import` (l'importazione della watchlist in corso) sono record singoli nello store `kv`, per chiave; `posters` tiene le locandine. `profile`, `settings`, `onboarding` e `planned` hanno `updatedAt`, che serve all'unione dei backup.

- **`profile`** (record unico): `name`, `birthday` (facoltativa), risposte di flavour dell'onboarding (§4), `createdAt`.
- **`settings`** (record unico):
  - `detailMode`: `'light' | 'full'`, la scelta fatta dall'utente
  - `omdbKey`: chiave OMDb, o vuoto
  - `omdbKeyStatus`: `'missing' | 'valid' | 'invalid'`
  - `bannerSnoozedUntil`
  - `theme`
  - `importedTitles`: `'file' | 'imdb'`, i nomi dei titoli arrivati dai file di IMDb ("Uniforma i titoli", §9); senza, come nel file
  - preferenze di watchlist e randomizer
- **`movies`**: catalogo dei titoli conosciuti, per id IMDb: `id`, `title`, `year`, `type` (`movie`/`series`), `posterUrl`, `posterLocal`, `stars` (da IMDb), `details` (oggetto OMDb o `null`), `detailsFetchedAt`.
  - Solo per le serie, **`seasons`**: la struttura delle stagioni (§7), o `null` se non è ancora nota.
  - Solo per i titoli arrivati dai file di IMDb (2.0, §9): `fileTitle` (il titolo del file), `imdbTitle` (il nome internazionale, quando si conosce), `facts` (`genre`, `director`, `runtime`, `imdbRating`, `originalTitle` dal file) e `lookup: true` finché locandina, attori e nome internazionale non sono stati cercati.
- **`watchlist`**: `movieId`, `addedAt`, `hype` (0–5, oppure `null` se non votato), `note`, `source` (`'app' | 'letterboxd' | 'imdb'`), `updatedAt`.
- **`viewings`** (il diario, sostituisce archivio e recensioni):
  - `id`, `movieId`, `date` (`AAAA-MM-GG`, oppure `null` per un film visto chissà quando: dalla 2.0, vedi §9 "Diario e voti". Gli episodi hanno sempre la data)
  - `place` e `withWhom`, facoltativi (dalla 2.0 non si chiedono né si mostrano più: restano solo nelle visioni vecchie)
  - `rating`: da 0,5 a 10 a passi di 0,5 (mezze spipe), come sul sito; facoltativo (`null`)
  - `notes`: HTML filtrato dall'editor delle recensioni
  - Solo per le serie: `episodes` (elenco di `{ s, e }` visti in quella sessione) e `scope` (`'episodes' | 'season' | 'series'`, cioè a cosa si riferisce il voto; §7)
  - `createdAt`, `updatedAt`
  - Un film può avere più visioni (rivisto).
- **`series`**: avanzamento delle serie, per `movieId`: `status` (`'watching' | 'paused' | 'finished' | 'dropped'`), `notes` (la nota sulla serie), `startedAt`, `updatedAt`. Gli episodi visti si ricavano dalle `viewings`, così non ci sono due copie da tenere allineate. (Fino alla 1.0 c'era anche `round`, il giro: dalla 1.1 non si usa più.)
- **`planned`** (record unico, facoltativo): la prossima serata in programma, con `date` e `movieIds` ordinati (il luogo, `place`, c'era fino alla 1.1). È l'erede dell'"appuntamento".
- **`meta`** (solo di questo telefono, non va nel backup): `lastBackupAt`, `backupReminderAt`, `feedbackSentAt[]`, `updateCheck` (§10: `lastAt`, `etag`, `latest`, `remaining`, `resetAt`, `dismissedVersion`, `dismissedUntil`).

---

## 4. Onboarding (primo avvio)

Ogni passaggio ha "Indietro". Alla fine niente è definitivo: tutto si cambia dalle Impostazioni. Nella 2.0 i passaggi sono scesi da 8 a 5 (6 con la versione completa): la conferma della versione è passata nella scelta delle schede e "I tuoi dati stanno qui" nel saluto finale. Chi si era fermato su un passaggio tolto riparte dal più vicino. La barra in alto ha un trattino per passaggio; la chiave sta sul trattino delle schede, così la barra non si allunga scegliendo la versione completa.

1. **Benvenuto:** logo, "Ti do il benvenuto in myCimmena" (neutro: l'app non sa ancora chi sei), una riga su cos'è e tre righe su cosa fa, con le icone della barra in basso (watchlist e Hypometro, serate e Randomizer, diario). Pulsanti "Iniziamo" e "Ho un backup: ripristinalo". In alto a destra lo switch della lingua, **IT | EN** (§19). Il tasto Indietro di Android qui manda l'app in sottofondo, come dalla Home. Nel benvenuto i toast compaiono in alto, lontano dai pulsanti in fondo.
2. **Chi sei:** nome (con cui l'app ti saluta), compleanno facoltativo ("per farti gli auguri") e film del cuore facoltativo. Scelto il film, compare "Colora l'app con la sua locandina", già acceso (§18), con sotto la stessa anteprima delle Impostazioni: le pastiglie dei colori adatti e "Rimescola colori" (§13). Si aggiorna sul posto, senza ridisegnare il modulo. Il ✓ della tastiera chiude la tastiera, che altrimenti copre "Avanti".
3. ~~Due chiacchiere~~: tolto nella 2.0 (vedi §18). Il film del cuore è passato in "Chi sei"; chi si era fermato qui riparte da lì.
4. **Quanto dettagliate vuoi le schede?** L'interruttore Light / Completa e sotto la scheda d'esempio dello **stesso film vero** nella versione scelta, con i suoi pro e contro:
   - **Light:** locandina, titolo, anno, tipo, attori principali. Funziona subito, senza registrazione; niente trama, regista, durata e genere, e gli episodi delle serie li indichi tu.
   - **Completa:** in più trama, regista, cast, durata, genere, voto IMDb, premi, stagioni ed episodi caricati da soli. Serve una chiave gratuita di OMDb (solo la mail, 2–3 minuti), fino a 1000 schede al giorno.
   - Il pulsante è "Scelgo Light" oppure "Scelgo Completa": la conferma, che prima era un passaggio a sé, è questa.
5. **Solo se ha scelto Completa: attivazione della chiave.**
   1. Spiegazione breve: cos'è OMDb, che la chiave è gratuita e personale e che arriva per email (con Hotmail/Outlook può tardare fino a un'ora).
   2. "Apri la pagina di registrazione": apre `https://www.omdbapi.com/apikey.aspx` nel browser interno. L'utente sceglie FREE, scrive la mail e preme "Generate API Key". L'app **non** compila il modulo al suo posto.
   3. "Controlla la tua mail": la chiave arriva per email, insieme a un eventuale link di attivazione da cliccare.
   4. "Incolla la chiave": quando l'app torna in primo piano, se negli appunti c'è un testo che sembra una chiave (8 caratteri esadecimali, da verificare) propone "Usare questa?". C'è anche il campo per incollarla a mano.
   5. **Verifica immediata** con una richiesta di prova a OMDb:
      - ok → "Funziona ✓"
      - chiave rifiutata → "Chiave non valida o non ancora attivata: hai cliccato il link nella mail?"
      - rete assente → riprova
   6. "La inserisco più tardi" è sempre disponibile e porta alla modalità completa **in attesa** (§5).
6. **Hai già una watchlist altrove?** Prima la domanda, con tre risposte: "Sì, su Letterboxd", "Sì, su IMDb", "No, parto da zero". Poi i passaggi per scaricare il file solo per il servizio scelto (dettagli in §9), con "Scegli il file", "Non ho il file adesso" e "Indietro" (che torna alla domanda, anche col tasto di Android). Il ripristino di un backup resta come link sotto la domanda.
   - **Letterboxd:** dal sito (non dall'app), Impostazioni → Data → "Export your data". Si scarica un file `.zip`: myCimmena lo legge così com'è e porta tutto insieme (watchlist, diario, voti, cuori) con il percorso a passi del §9; finito, si va dritti al saluto. Fino alla 2.0 di prova prima entrava la watchlist, poi l'app proponeva diario e voti dallo stesso `.zip`.
   - **IMDb:** dal sito, apri la tua Watchlist → menu "⋯" → "Export". Il file si prepara nella pagina "Your exports", da cui si scarica il `.csv`. I voti sono un altro file (pagina "Your Ratings", stesso menu), come ogni lista: si scelgono tutti insieme e l'app riconosce quale è quale (§9). Un riquadro sopra il pulsante "Scegli tutti i file .csv" lo dice prima di scegliere ("Scegli tutti i file insieme: la watchlist, i voti e le liste…"). Con i voti tra i file scelti, finita la watchlist la finestra passa da sola ai voti (passo 2 di 2) e la pagina sotto resta come riserva, se la finestra si chiude prima; senza, la pagina dà i passaggi per scaricarli e "Scegli i file dei voti".
7. **Fine:** "Ciao, {nome}!" con quello che è arrivato ("ho portato 42 titoli nella watchlist e 310 visioni nel diario"), oppure l'invito a cercare il primo film. Sotto, il promemoria del backup: i dati stanno solo sul telefono, si esportano da Impostazioni → Backup, e dopo 30 giorni senza l'app lo ricorda. Si entra nella Watchlist.

Se l'app viene chiusa a metà, al riavvio riparte dal passaggio raggiunto.

---

## 5. Modalità light, completa e in attesa

| Stato | Condizione | Comportamento |
|---|---|---|
| **Light** | `detailMode = 'light'` | Schede con i dati di IMDb. Nessun banner. Nelle Impostazioni c'è "Passa alla versione completa". |
| **Completa** | `detailMode = 'full'` e chiave valida | Dettagli OMDb all'aggiunta e all'apertura delle schede. |
| **In attesa** | `detailMode = 'full'` e chiave mancante o non valida | Funziona come Light, più un **banner** sottile sempre visibile: "Versione completa in attesa: tocca per inserire la chiave". Il tocco apre il passaggio 6.4 dell'onboarding. Con "Più tardi" il banner sparisce per 24 ore. |

- **Completamento dei film già salvati:** quando una chiave diventa valida, l'app scarica in sottofondo i dettagli dei film che non li hanno ancora, pochi alla volta (per esempio uno ogni secondo, al massimo 100 per sessione), con un indicatore discreto "Completamento schede: 12/40". Vale anche dopo un'importazione (§9).
- **Limite giornaliero:** OMDb concede 1000 richieste al giorno per chiave. L'app le conta (`meta.omdbUsage`, per giorno del telefono, `details.js`): il completamento in sottofondo si ferma a 800 e le ultime 200 restano per le schede aperte a mano. Con un'importazione grande (centinaia di titoli) il completamento va avanti nei giorni seguenti.
- **Chiave che smette di funzionare** (revocata, limite superato): con il limite giornaliero superato si mostra un toast e si riprova il giorno dopo; con la chiave rifiutata si torna "in attesa" con il banner.
- Il voto IMDb e gli altri dettagli si mostrano solo se presenti: la scheda non mostra mai campi vuoti.

---

## 6. Funzionalità rispetto al sito

### Si tengono (adattate)
- **Watchlist:** ricerca, aggiunta, rimozione con Annulla, ordinamento, filtri (tipo), vista a lista o a cards.
- **Elenchi lunghi** (2.0, `progressive.js`): watchlist e diario disegnano 50 righe alla volta e aggiungono le altre mentre si scorre (un segnaposto invisibile, osservato con 1600 px di anticipo). Filtri, ricerca, ordinamenti e conteggi lavorano su tutti i titoli: a pezzi va solo il disegno. Cambiando filtro o ricerca si riparte dalle prime 50; tornando sulla stessa vista restano quelle già mostrate. Con 469 visioni il diario passava da quasi due secondi di attesa a 65 millisecondi.
- **Hypometro:** diventa personale ("quanta voglia ho di vederlo", 😶→🔥). Si può ordinare per hype e il randomizer lo usa come peso. Senza totali 🍿·👥.
- **Home, il carosello della watchlist** (2.0): con voti nell'Hypometro "I più attesi", dal voto più alto; senza, "Da vedere" con 8 titoli **a caso**, scelti di nuovo ogni volta che si torna sulla Home (come i 3 di "Da votare"). Finché si resta sulla pagina la scelta non cambia; un titolo che esce dalla watchlist lascia il posto a un altro. Prima erano gli ultimi aggiunti, sempre gli stessi.
- **Randomizer:** estrazione pesata, filtri, rullo di locandine, suoni.
- **Scheda film:** locandina ingrandibile, dati light o completi, più la sezione **"I miei voti"** (sotto).
- **Tema** giorno/notte (nella variante "my", §13), toast (piccoli, in basso; nel benvenuto in alto), sagoma di caricamento, accessibilità.
- **Condivisione** dell'immagine della serata in programma e file `.ics`.
- **Editor** di testo delle recensioni, riusato per le note del diario.
- **Voto in spipe**, con i gatti calico.

### "I miei voti" nella scheda
- Compare solo se il titolo ha almeno una visione nel diario.
- In cima, se le visioni con voto sono più di una, la media e il numero di visioni: "Media 7 spipe e ½ · 3 visioni".
- Sotto, ogni visione, dalla più recente: data ("sabato 14 marzo 2026"), voto in gatti e in parole ("7 spipe su 10", oppure "senza voto"), e l'inizio delle note con "Leggi tutto".
- Toccando una visione si apre il diario su quella voce per modificarla o eliminarla.
- Alla fine della sezione c'è "Segna come visto di nuovo".
- Per le serie la sezione è raggruppata per stagione (§7).

### Si trasformano
- **Archivio + Recensioni → Diario:** "Segna come visto" dalla watchlist o dalla scheda (data, voto e note facoltativi). La lista è per data, con ricerca per titolo. Un film rivisto ha più voci.
- **Appuntamento / Calendario → Serata in programma:** facoltativa, con data e film. Quando passa, l'app propone "Com'è andata?" per registrare le visioni nel diario.
- **Home:** la serata in programma se c'è, altrimenti un riepilogo (serie in corso con il prossimo episodio, ultimi visti, prossimo dalla watchlist, eventuale compleanno 🎂).
- **Profilo → Impostazioni:**
  - nome e altri dati dell'onboarding
  - modalità light o completa e chiave OMDb
  - tema
  - backup ed esportazione/importazione
  - importazione della watchlist da Letterboxd o IMDb
  - notifiche
  - segnalazioni
  - versione dell'app, "Controlla aggiornamenti"
  - Informazioni (§14)
  - in fondo, il credit (§14)

### Si tolgono
- Login, account, gestione utenti, inviti, link per la password
- Reaction e risposte alle recensioni
- Notifiche push (VAPID, `sw.js` per le push)
- "Aggiunto da", filtro per membro, 💫 "hanno recensito tutti", medie tra membri
- Service worker per l'offline: nell'APK i file sono già locali e le locandine stanno in IndexedDB

### Si aggiungono
- Onboarding (§4) e modalità di dettaglio (§5)
- Serie TV (§7)
- Backup (§8) e importazione della watchlist (§9)
- Aggiornamenti (§10)
- Segnalazioni (§11)
- Notifiche locali (§12)
- Pagina Informazioni e credit (§14)
- *Fase 5:* statistiche personali (`#statistiche`, dal Diario: visioni per mese e anno, voti, ore, generi e registi più visti, il regista del cuore contro quelli visti davvero) e importazione di diario e voti da Letterboxd (diary, reviews, ratings, watched) o IMDb (ratings)

---

## 7. Serie TV

Le serie si guardano in più giorni: l'app tiene il segno dell'episodio a cui si è arrivati e permette di registrare le visioni un po' alla volta.

### Struttura delle stagioni
Per sapere quanti episodi mancano serve la struttura: quante stagioni e quanti episodi in ognuna. Si salva in `movies.seasons`:

```
seasons: {
  source: 'omdb' | 'custom' | 'mixed',
  list: [ { n: 1, episodes: 10, titles: ['Pilot', …] | null, source: 'omdb' }, … ],
  updatedAt
}
```

- **Modalità completa:** quando l'utente apre la sezione "Episodi" di una serie (o la segna come iniziata), l'app legge `totalSeasons` dai dettagli già scaricati e chiede a OMDb le stagioni una alla volta (`&Season=N`), **solo quando servono**: prima la stagione 1 e quella in corso, poi tutte le altre in sottofondo (dalla 2.0: con stagioni ancora sconosciute il totale era sbagliato e la serie risultava finita troppo presto). Una stagione che OMDb annuncia ma non trova resta "In arrivo" e si ricontrolla una volta alla settimana. Ogni stagione costa una richiesta e poi resta sul telefono.
- **Modalità light:** la struttura si inserisce a mano (sotto). I titoli degli episodi non ci sono, si vedono solo i numeri.
- **Struttura personalizzata:** a volte OMDb conosce solo una parte della serie (per esempio una sola stagione, quando le stagioni sono quasi dieci). Nella sezione "Episodi" c'è sempre **"La struttura non è giusta?"**, che apre un piccolo editor:
  - "Numero di stagioni": un campo numerico.
  - "Episodi per stagione": un valore unico per tutte, già compilato con quello della stagione nota se c'è.
  - Sotto, l'elenco delle stagioni con il numero di episodi di ognuna, modificabile una per una (per le stagioni più corte o più lunghe).
  - Le stagioni trovate su OMDb restano con i loro titoli degli episodi; quelle aggiunte a mano sono segnate "inserita da te" e hanno solo i numeri. In questo caso `source` diventa `'mixed'`.
  - "Ripristina da OMDb" riporta la struttura a quella del servizio.
- Se una struttura personalizzata ha **meno** episodi di quelli già segnati come visti, l'app avvisa prima di salvare ("3 episodi visti non esisterebbero più: li togliamo dal diario?").
- Le stagioni nuove (serie ancora in corso) si aggiungono dall'editor; in modalità completa l'app riprova OMDb al massimo una volta alla settimana, quando si apre la scheda (dalla 2.0 anche per le serie finite: se è uscita una stagione nuova tornano "In corso"), e ricontrolla anche l'ultima stagione, che può essere ancora in onda. Gli episodi segnaposto di IMDb ("Episode #1.10" senza data né voto, in coda alla stagione) non si contano.

### Avanzamento
> Dalla 1.1 le serie sono più semplici: niente giri, niente voti e note sui singoli episodi (stanno su stagioni e serie), una data sola in cima alla sezione per tutto quello che si segna, niente finestre a fine stagione. Quello che segue è il piano originale; dove non torna, vale il codice (series-ui.js).

- Nella scheda di una serie c'è la sezione **"Episodi"**: stagioni a fisarmonica, ognuna con la barra "6/10" e la griglia degli episodi (numero e titolo, se c'è). Gli episodi visti sono pieni.
- **Pulsante principale "Visto S2·E4"**: segna il prossimo episodio con la data di oggi. Toccandolo più volte nello stesso giorno gli episodi si aggiungono alla **stessa** sessione del diario ("Oggi: S2·E4–E6").
- Toccando un episodio della griglia lo si segna o si toglie il segno. Una pressione lunga su un episodio segna anche tutti i precedenti ("Segna fino a qui").
- "Segna la stagione come vista" per recuperare in fretta una stagione vista in passato, con la data da scegliere.
- Il primo episodio segnato porta la serie nello stato **In corso** e la toglie dalla watchlist (con Annulla). Si può mettere **In pausa** o **Abbandonata** a mano.
- Quando si segna l'ultimo episodio dell'ultima stagione nota: "Hai finito {serie}! Vuoi darle un voto?" → visione con `scope: 'series'`. Lo stato diventa **Finita**.
- **Riguardarla:** "Ricomincia da capo" apre un nuovo giro (`round` + 1); il giro precedente resta nel diario.
- In Home e in testa alla Watchlist, una fila **"Stai guardando"** con le serie in corso, la locandina, "S2·E4 · 18 episodi rimasti" e il pulsante per segnare il prossimo.

### Niente "dove" e "con chi" (2.0)
Erano domande di contorno che complicavano moduli e righe: dalla 2.0 non si chiedono più, né nel diario né nella serata (il luogo) né nel benvenuto e nel profilo. I valori salvati dalle versioni prima restano nei dati e nei backup, ma non si mostrano.

### Serie e serate (2.0)
Film e serie stanno nella stessa app ma si guardano in modo diverso: un film si vede una volta e si vota, una serie si vede a puntate e si vota a stagioni. Le regole per tenerle insieme:
- **Nella serata** può andare un titolo della watchlist o una **serie in corso o in pausa** (che dopo il primo episodio non è più in watchlist): si aggiunge dalla scheda. In Home la serata dice da quale episodio si riprende o si comincia. Segnare episodi dalla scheda non toglie la serie dalla serata.
- **A fine serata** ("Com'è andata?" → "Segna come vista") i film vanno nel diario come sempre; per ogni serie l'app chiede **quanti episodi** avete visto, partendo dal primo non visto e proseguendo in ordine anche nella stagione dopo (episode-picker.js). Gli episodi entrano con la data della serata e la serie passa "In corso" (o "Completata", con l'ultimo). Con **zero** episodi la serie resta dov'era, watchlist o "Stai guardando". Se quel giorno c'erano già episodi segnati, l'app lo dice e propone zero. Episodi sparsi o fuori ordine si segnano dalla scheda.
- **Una serie non diventa mai una visione "da film"** (senza episodi). Quelle salvate dalle serate fino alla 1.1 si sistemano così: se lo stesso giorno ci sono episodi della serie, all'avvio lasciano il posto a loro; altrimenti il diario le mostra come "Episodi da indicare", con un pulsante che apre lo stesso selettore. In entrambi i casi il voto diventa il voto alla serie (se non ne ha già uno) e la nota va nella nota della serie.

### Voti delle serie
- Ogni sessione nel diario può avere un voto facoltativo, che vale per gli episodi di quella sessione (`scope: 'episodes'`).
- Alla fine di una stagione l'app propone un voto alla stagione (`scope: 'season'`); alla fine della serie un voto complessivo (`scope: 'series'`). Si possono sempre saltare.
- In "I miei voti" le serie mostrano: il voto complessivo se c'è, poi una riga per stagione (voto della stagione o, se manca, la media delle sessioni), poi le sessioni per data.

### Diario
- Una sessione di serie appare nel diario come "Severance · S2·E4–E6" con data, voto e note.
- Sessioni dello stesso giorno sulla stessa serie si uniscono in una sola voce.
- **Serie con il solo voto** (2.0): una serie votata senza episodi segnati (quelle importate dai voti di IMDb, che non dicono quali episodi hai visto) nel diario per giorno compare con la riga "Voto alla serie", nel suo giorno o tra i "Senza data", e la ricerca la trova. Se gli episodi ci sono, il voto resta nella scheda come prima. Nelle statistiche delle serie conta tra le "serie diverse"; il riquadro degli episodi dice quante hanno solo il voto.
- Nella versione light la scheda di una serie senza stagioni dice che con la chiave OMDb stagioni ed episodi arrivano da soli; il passaggio della chiave nel benvenuto lo dice prima.

---

## 8. Backup

- **Esporta:** un file `mycimmena-backup-AAAA-MM-GG.json` con profilo, impostazioni (chiave OMDb compresa, avvisando l'utente), film, struttura delle serie, avanzamento, watchlist, diario, serata in programma e versione dello schema. "Salva in Documenti" lo scrive in `Documenti/myCimmena/` (fino ad Android 10 chiede il permesso della memoria); "Condividi…" apre il menu di Android (Drive, mail, Telegram…).
- **Importa:** sceglie un file e mostra un riepilogo ("120 titoli nella watchlist, 45 visioni nel diario, salvato il …"). L'utente sceglie tra **sostituire** tutto (con conferma) o **unire**: nell'unione vince la voce modificata più di recente; le cancellazioni non si propagano (una voce tolta su un telefono ma presente nel backup torna). Le locandine non sono nel backup e si riscaricano.
- Il file viene da fuori: ogni voce si ricontrolla con le regole del salvataggio normale (note filtrate di nuovo, voti nei limiti, chiave solo alfanumerica) e quelle non valide si saltano, contandole.
- **Promemoria:** all'apertura, se l'ultimo backup (o la fine dell'onboarding) ha più di 30 giorni e ci sono dati nuovi, un toast con "Esporta ora", al massimo una volta al giorno. Si spegne con l'interruttore "Ricordamelo dopo 30 giorni senza backup" nelle Impostazioni (`settings.backupReminder`).
- Il backup è anche il modo per cambiare telefono: il benvenuto dell'onboarding ha "Ho un backup: ripristinalo".

---

## 9. Importazione della watchlist da Letterboxd e IMDb

Si raggiunge dall'onboarding (§4, passaggio 8) e da Impostazioni → "Importa da Letterboxd o IMDb". Fino alla Fase 5 importava **solo la watchlist**; diario e voti sono più sotto.

- **Dalle Impostazioni come nel benvenuto** (2.0): due pulsanti, "Da Letterboxd" e "Da IMDb". La finestra mostra i passaggi solo per quel servizio e chiede tutti i file insieme. Da Letterboxd parte il percorso a passi (più sotto); da IMDb prima la watchlist, poi diario e voti degli stessi file. Da IMDb, se i voti non erano tra i file, dopo la watchlist spiega come scaricarli e li fa scegliere (come il benvenuto). Se tra i file ci sono anche diario e voti, dal riepilogo della watchlist si può saltare dritti a quelli ("Salta la watchlist, passa a diario e voti"), per esempio per riportare solo i voti nuovi da uno zip di Letterboxd. Fino alla 2.0 di prova c'erano "Importa watchlist" e "Importa diario e voti", con le istruzioni dei due servizi insieme.

### Come ottenere il file (testi mostrati nell'app)
- **Letterboxd:**
  1. Apri letterboxd.com dal browser (l'esportazione non c'è nell'app di Letterboxd).
  2. Impostazioni → scheda **Data** → **Export your data**.
  3. Si scarica `letterboxd-<utente>-<data>.zip`. Si dà a myCimmena così com'è: l'app legge watchlist, diario, recensioni, voti, film visti e cuori (sotto, "Letterboxd, a passi").
- **IMDb:**
  1. Apri imdb.com e la tua **Watchlist**.
  2. Menu **⋯** → **Export**.
  3. Apri la pagina **Your exports** (imdb.com/exports) e, quando l'esportazione è pronta, scarica il `.csv` (colonne `Const`, `Title`, `Title Type`, `Year`, `Created`, …).
- Le voci dei menu dei due siti vanno ricontrollate quando si implementa: se cambiano, si aggiornano i testi.

### Come funziona
- Il selettore accetta `.zip` e `.csv`. Lo zip si apre con un lettore minimo scritto nell'app (`zip.js`), che usa `DecompressionStream('deflate-raw')` della WebView: niente librerie esterne.
- L'app riconosce il formato dalle intestazioni delle colonne, non dal nome del file.
- **IMDb:** ogni riga ha già l'id (`tt…`) e quasi tutto il resto: **niente abbinamento** (2.0). I titoli entrano subito, come nel file: titolo (nella lingua del profilo di IMDb, es. «Mi chiamo Sam»), anno, tipo, genere, regista, durata, voto IMDb e titolo originale (`facts`, mostrati nella scheda light e contati nelle statistiche; i generi di IMDb in italiano sono gli stessi nomi delle statistiche). La finestra va dritta al riepilogo ("478 titoli"). Mancano locandina e attori: li cerca in sottofondo `title-lookups.js` sulla ricerca IMDb, per id, due alla volta, mentre si usa l'app ("Locandine e attori 120/700" in una striscia fissa in alto, uguale in ogni pagina, con la barra di avanzamento); senza rete si ferma e riprende all'apertura, al ritorno della rete o tornando all'app; se è IMDb a non rispondere (o la rete cade a metà, per esempio con il telefono in sospensione) riprova da sola dopo 15 secondi, poi 30, 60, 2 minuti e 5 minuti. Fino alla 2.0 di prova un errore la fermava fino alla prossima apertura. Anche le locandine rimaste indietro si riprendono tornando all'app. Prima della 2.0 ogni titolo passava dalla ricerca come quelli di Letterboxd (mezzo secondo l'uno: 6 minuti per 700 titoli) e prendeva il titolo inglese. I dettagli da OMDb arrivano in sottofondo se la chiave c'è (§5). Le intestazioni delle colonne sono in inglese, i valori nella lingua del sito: "Serie TV", "Mini serie TV", "Episodio TV" si riconoscono come "TV Series" e "TV Episode"; giochi e podcast restano fuori.
- **Uniforma i titoli** (2.0, Impostazioni → "Titoli importati", solo se ce ne sono): la ricerca di IMDb (e OMDb) dà il nome internazionale («I Am Sam»), quindi i titoli aggiunti cercando e quelli del file possono essere in lingue diverse. Acceso, i titoli dei file prendono il nome internazionale (quelli ancora da cercare lo prendono quando arriva, e così quelli importati dopo); spento, tornano come nel file. Si può cambiare quando si vuole: l'altro nome resta (`fileTitle`, `imdbTitle`), e le ricerche nelle liste trovano il titolo con tutti e due, e con l'originale. Un titolo del file ritrovato cercando (o scelto come film del cuore) tiene il suo nome.
- **I file di IMDb hanno nomi a caso** (un codice): si riconoscono dal contenuto (`imdbFileKind`). Il file dei voti non ha la colonna `Position`; una lista in cui più di metà dei titoli ha il tuo voto è una lista di **film visti** (come la "watched" che si fanno in tanti) e va nel diario; le altre sono watchlist.
- **Più file insieme** (`sortImportFiles`): il selettore ne accetta tanti, e per IMDb un riquadro prima della scelta chiede di sceglierli tutti insieme. Quelli della watchlist si importano, poi quelli del diario nella stessa finestra, in due passi con la barra e un titolo ciascuno ("Passo 1 di 2", "Watchlist", con "Poi diario e voti, dagli stessi file: non serve sceglierli di nuovo"; "Passo 2 di 2", "Diario e voti"), e il titolo della finestra resta "Importa da IMDb". Nel secondo passo quanto è entrato nella watchlist sta in cima, in un riquadro verde con la spunta, separato dal riepilogo dei voti dal titolo del passo: attaccati, "6 titoli" e "34 titoli" si confondevano. Fino alla 2.0 di prova, finita la watchlist la finestra chiedeva "Nei file che hai scelto ci sono anche il diario e i voti: li porto nel diario?", e l'utente, che i voti li aveva già scelti, pensava di doverli scegliere di nuovo. Se sono tutti dell'altra importazione, la finestra passa a quella. Nella watchlist non entrano i titoli già visti: quelli con il tuo voto, quelli nei voti o nelle liste di film visti scelti insieme e quelli già nel diario, per esempio da un'importazione di Letterboxd fatta prima ("3 già visti, lasciati fuori"). Fino alla 2.0 di prova i titoli già nel diario entravano: all'utente un film visto e votato su Letterboxd è finito anche nella watchlist, perché nella watchlist di IMDb c'era ancora.
- **Letterboxd:** il CSV non ha l'id IMDb (né il regista: c'è solo il link alla pagina del film, `Letterboxd URI`). L'app cerca ogni titolo con l'endpoint di suggerimenti di IMDb (prima "titolo anno", poi solo il titolo) e tiene il risultato con titolo e anno uguali (anno ±1 di tolleranza; titoli confrontati senza accenti, punteggiatura e articolo iniziale). Con più risultati uguali (2.0, `clearChoice`) sceglie da sola l'unico film vero (gli altri sono video, corti, film per la TV: `qid` di IMDb) o quello di gran lunga più popolare (almeno 10 volte più in alto nella classifica `rank` di IMDb: un film molto atteso sta fra i primi cento, un omonimo dello stesso anno oltre il millesimo posto); altrimenti è un dubbio, con i candidati dal più popolare. Fino alla 2.0 di prova ogni doppione era un dubbio, anche un classico con un video omonimo dello stesso anno. Le ricerche vanno piano (una ogni mezzo secondo; da Letterboxd due alla volta) con l'indicatore "Abbinamento 34/120". L'abbinamento non usa OMDb, quindi è uguale in light e in completa. `kind` e `rank` servono solo qui: nel catalogo non si salvano.
- Scelti da soli, il file dei voti di IMDb, una lista di film visti e i file di Letterboxd con voti, diario o film visti si rifiutano con un messaggio che dice dove vanno.
- **Riepilogo prima di salvare:** "118 trovati, 2 da controllare, 5 già nella tua watchlist" (da IMDb "235 titoli", con la nota che locandine e attori arrivano dopo). I titoli dubbi (più risultati o nessuno) si sistemano uno per uno scegliendo tra i candidati, oppure si saltano.
- La data di aggiunta originale diventa `addedAt`; l'hype resta vuoto. I doppioni non si importano due volte.
- L'importazione si può interrompere: quello già abbinato resta e si può riprendere.
- **File già scelti** (benvenuto, "Importa diario e voti" dopo la watchlist): la finestra li legge prima di aprirsi e si apre già sull'abbinamento (da IMDb, sul riepilogo; da Letterboxd sul primo passo). Fino alla 2.0 di prova mostrava per un attimo la scelta del file, con le istruzioni di Letterboxd e IMDb. A importazione salvata il benvenuto passa al passaggio dopo prima che la finestra si chiuda, e non si ridisegna per le locandine che arrivano se non cambia niente.
- **In sottofondo** (2.0): durante l'abbinamento un servizio Android in primo piano (`BackgroundTaskService`, tipo "dataSync") tiene viva l'app anche quando si passa a un'altra, e la sua notifica mostra a che punto è ("Abbinamento 120/478"); a lavoro finito, se l'app non è sullo schermo, resta una notifica "Apri myCimmena per salvare". **Con lo schermo spento la pagina si ferma** comunque (un minuto dopo i suoi timer non scattano più, anche con un wake lock: provato su un Honor con Android 17), e riparte con lo schermo acceso. Per questo, finché l'app è davanti, durante l'abbinamento lo schermo non si spegne da solo, e il testo chiede di tenerlo acceso. Nel browser non c'è niente di tutto questo.

### Letterboxd, a passi (2.0)
Lo zip di Letterboxd si sceglie una volta sola (benvenuto o Impostazioni → "Da Letterboxd") e porta tutto insieme, in una finestra a passi (`letterboxd-import.js` per la logica, `import-ui.js` per i passi). In cima una barra dei passi e "Passo 2 di 5"; sotto "Avanti", "Indietro" e "Annulla l'importazione". Si può chiudere a metà: il lavoro (kind `letterboxd`) ricorda il passo e le scelte, e si riprende da lì.
- **Cosa si legge dello zip:** `watchlist.csv`, `diary.csv`, `reviews.csv`, `ratings.csv`, `watched.csv` e `likes/films.csv` (i cuori), nella cartella principale (o dentro una sola cartella, se lo zip è stato rifatto). Restano fuori `profile.csv` (nome utente, mail), `comments.csv`, le liste, i cuori a liste e recensioni, e le cartelle `deleted/` e `orphaned/` (voci cancellate o di film tolti da Letterboxd). Anche i CSV presi uno per uno vanno: si riconoscono dalle colonne, e `films.csv` dal nome. Lo zip di Letterboxd scrive le dimensioni dei file dopo i dati (data descriptor): `zip.js` le legge dall'indice centrale.
- **Un film una volta sola:** i file si uniscono per titolo e anno (`letterboxdFilms` in `history-import.js`): un film nella watchlist, nel diario e tra i cuori si cerca su IMDb una volta. Il link tenuto è quello del film (dai voti, dai visti, dalla watchlist), non quello della voce del diario.
- **1. Ecco cosa c'è nel file:** tre righe con un interruttore, accese all'inizio (solo quelle che ci sono): Watchlist ("3 film da vedere"), Diario e voti ("8 film visti · 8 voti · 1 con una nota"), Cuori ("2 film con il cuore che non sono tra i visti: scegli tu dove vanno"). Spegnendo una parte i suoi film non si cercano. Sotto: cosa resta fuori, e che i titoli si cercano su IMDb. Il pulsante dice quanti: "Cerca 13 film su IMDb".
- **2. Ricerca su IMDb:** due ricerche alla volta, con l'avanzamento e il tempo che manca; come sempre si interrompe e si riprende. Finita, la finestra passa da sola al passo dopo.
- **3. Da controllare** (solo se ci sono dubbi): per ogni titolo i candidati con locandina e attori, "Salta", e **"Vedi su Letterboxd"**, che apre la pagina del film (lì c'è il regista) nel browser dell'app (Custom Tab). I dubbi risolti restano nel passo, con la scelta fatta e "Cambia". Quelli non scelti restano fuori.
- **4. I cuori** (solo per i film con il cuore che non sono né tra i visti né nella watchlist): una scheda per film, con locandina, titolo e due opzioni, **Watchlist** | **Diario**; toccando di nuovo quella scelta si toglie e il film resta fuori (di partenza nessuna scelta: si decide). Con più film, "Tutti nella watchlist" e "Tutti nel diario". Nella watchlist entrano con la data del cuore; nel diario come visti senza data.
- **5. Le date** (solo se ci sono date segnate, da `watched.csv` e `ratings.csv`): la stessa scelta giorno per giorno del diario (più sotto).
- **6. Riepilogo:** quanti titoli nella watchlist (quanti dai cuori, quanti c'erano già), quante visioni nel diario (quante senza data), quanti film restano fuori (non trovati, saltati, cuori senza scelta), e l'elenco dei titoli che entrano. "Importa" salva watchlist e diario insieme; il toast dice "Da Letterboxd: 3 titoli nella watchlist e 8 visioni nel diario".
- **Le regole:** un film della watchlist già tra i visti, se arriva anche il diario, nella watchlist non entra (Letterboxd di solito lo toglie da sé); senza il diario entra. Non entra neanche un film già nel tuo diario, per esempio dai voti di IMDb importati prima (nel riepilogo "1 già visto, lasciato fuori"); un cuore messo nella watchlist a mano ci va comunque. I tag delle visioni finiscono in fondo alla nota come hashtag, alla maniera di Letterboxd (`#visto-al-cinema #con-anna`), dopo la recensione.

### Diario e voti (Fase 5)
- Da Impostazioni → "Importa da Letterboxd o IMDb" (dopo la watchlist, o scegliendo solo i file dei voti), o dal benvenuto dopo la watchlist. Stesso abbinamento (da IMDb nessuno, come per la watchlist).
- **Letterboxd** (lo zip, o i suoi CSV): `diary.csv` e `reviews.csv` danno visioni con la data vera; `ratings.csv` mette il voto sulla visione più recente senza voto, o crea una visione; `watched.csv` crea una visione per i film senza diario. Le stelle raddoppiano (3½ stelle = 7 spipe).
- **IMDb:** dal file dei voti, una visione per titolo con il voto (per le serie è il voto alla serie); dalle liste di film visti, i titoli che nei voti mancano, con la data in cui sono entrati nella lista. Gli episodi restano fuori.
- **Le date "segnate":** il giorno del voto (IMDb, `ratings.csv` di Letterboxd) o di quando si è segnato il film come visto (`watched.csv`) non è per forza quello della visione. Chi arriva su IMDb vota spesso in un giorno solo centinaia di film visti negli anni. Prima di salvare la finestra fa scegliere **giorno per giorno** (2.0):
  - un **giorno affollato** è uno con 5 o più titoli abbinati (`BUSY_DAY`): in una sera se ne vedono al massimo due o tre, quindi da 5 in su sono quasi sempre voti recuperati. Ognuno ha la sua riga, con il foglietto del calendario (11 GIU 2017), quanti titoli ("267 titoli", "Senza data" o "Tengono la data"), un interruttore **spento** all'inizio e i primi titoli ("Alien, Brazil, Cube e altri 264"), che si aprono tutti; con più giorni affollati ci sono "Tutti con la data" e "Tutti senza";
  - **gli altri giorni** hanno un interruttore solo ("Gli altri giorni", o "Tieni le date" se non ci sono giorni affollati), **acceso** all'inizio;
  - sotto, una barra con quante visioni hanno la data e quante no, e una riga che dice cosa succede: "Così 183 visioni hanno la data e 295 restano senza". Fino alla 2.0 di prova erano caselle da spuntare, con i titoli dietro a "Quali titoli".
- **Visti senza data** (`date: null`): nel diario stanno in fondo, nel gruppo "Senza data", nell'ordine del file importato; la data si aggiunge con la matita (nel calendario della visione "Nessuna data" la toglie). Contano nelle statistiche di sempre (film visti, voti, generi, i più amati) ma non in quelle di un anno né nelle colonne dei mesi e degli anni; la Home non li propone tra "Visti di recente" e "Da votare".
- Le visioni già nel diario non si importano due volte: con la data, stesso titolo e giorno; senza, basta lo stesso titolo.
- **Serie dai voti di IMDb:** il file dice solo il voto, non quali episodi: entrano come "Voto alla serie" (§7, Diario), e il riepilogo prima di salvare lo dice.

---

## 10. Aggiornamenti

- La versione sta in `package.json`, `www/assets/js/app-info.js` e `android/app/build.gradle` (`versionName` 1.2.0, `versionCode` = major·10000 + minor·100 + patch). `npm run set-version -- 1.2.0` (`tools/version.js`) le cambia tutte; `npm test` controlla che siano allineate.
- La versione di debug ha id `it.mycimmena.app.debug` e nome "myCimmena dev": convive con quella delle Release.
- **Pubblicare:**
  1. Compilare l'APK firmato.
  2. Creare su GitHub una Release con tag `v1.2.0`, APK allegato (`mycimmena-1.2.0.apk`) e note in italiano.

### Quando si controlla
- A **ogni apertura** dell'app (avvio a freddo), se c'è connessione.
- **Ogni ora** finché l'app resta aperta, e al ritorno in primo piano se l'ultimo controllo ha più di un'ora.
- **"Controlla aggiornamenti"** nelle Impostazioni, a richiesta dell'utente.

### Restare nei limiti di GitHub
GitHub concede 60 richieste l'ora **per indirizzo IP** senza login, e il conto è condiviso con tutto quello che passa dalla stessa rete. Un controllo all'ora più uno per apertura ne usa pochi, ma l'app si protegge comunque:
- Ogni richiesta manda l'**ETag** dell'ultima risposta (`If-None-Match`). Se non c'è una release nuova GitHub risponde `304` (secondo la documentazione di GitHub il `304` non consuma il limite solo per le richieste autenticate: l'app comunque ne fa poche). GitHub permette `If-None-Match` ed espone `ETag` e `X-RateLimit-*` via CORS (verificato).
- L'app legge `X-RateLimit-Remaining` e `X-RateLimit-Reset` e li salva in `meta.updateCheck`. I controlli automatici si fermano quando ne restano meno di 5 e ripartono dopo l'ora indicata da GitHub.
- Il pulsante manuale funziona sempre, salvo due casi:
  - Se è stato premuto meno di 30 secondi prima, risponde con l'esito dell'ultimo controllo invece di rifare la richiesta.
  - Se GitHub ha esaurito il limite (risposta `403`/`429`), mostra "GitHub ha ricevuto troppe richieste da questa rete: riprova dopo le 15:40", con l'ora presa da `X-RateLimit-Reset`.
- Gli esiti del pulsante manuale si mostrano sempre: "Hai già l'ultima versione (1.2.0)", "Sei offline", l'errore di limite. Quelli dei controlli automatici sono silenziosi.

### Cosa vede l'utente
- Se il tag è più nuovo della versione installata, un avviso "È disponibile myCimmena 1.2.0" con le note della release e i pulsanti **Aggiorna** e **Più tardi**.
- Con **Più tardi**, l'avviso per **quella** versione non riappare per 24 ore anche se i controlli orari la ritrovano. Nel frattempo resta un pallino su Impostazioni e la riga "Aggiornamento disponibile" accanto alla versione.

### Installazione
- **v1:** "Aggiorna" apre il link dell'APK nel browser di sistema, che lo scarica; l'utente lo apre dalla notifica.
- **v2 (Fase 5, dalla 0.5.0):** download dentro l'app e apertura dell'installer, con un plugin nativo dell'app (`UpdaterPlugin.java`, registrato in `MainActivity`) invece di Filesystem (il suo `downloadFile` è deprecato). Il plugin:
  - scarica solo da `https://github.com/dariotronic/mycimmena/releases/download/`, nella cache dell'app, con l'avanzamento;
  - confronta lo SHA-256 con quello che GitHub dichiara per l'allegato (`digest` nella risposta di `releases/latest`);
  - controlla che l'APK sia `it.mycimmena.app`, della versione annunciata, più nuovo di quello installato e firmato con la stessa chiave;
  - apre l'installer con il `FileProvider` già presente. Permesso `REQUEST_INSTALL_PACKAGES`: Android chiede una sola volta di consentire a myCimmena di "installare app sconosciute"; l'avviso porta alla pagina giusta e riprende da solo al ritorno.
- Se il download o i controlli falliscono, l'avviso propone "Scarica dal browser" (la v1).

### Firma
- Tutti gli APK vanno firmati con **la stessa chiave** (`mycimmena-release.jks`, RSA 4096, CN=myCimmena, creata in Fase 3). Se la chiave si perde, gli aggiornamenti non si installano più sopra la versione vecchia: bisogna disinstallare e si perdono i dati senza backup.
- La chiave e le password **non** vanno nella repo: stanno in `%USERPROFILE%\.mycimmena\` (o dove indica `MYCIMMENA_SIGNING`), e `build.gradle` le legge da lì (README, "Firma"). Copie di sicurezza in almeno due posti; se si usa GitHub Actions, la chiave va nei Secrets.
- La repo è **pubblica**, così le Release si scaricano senza login.

---

## 11. Segnalazioni

- **Sezione nelle Impostazioni:** "Segnala un problema o proponi un'idea".
  - Tipo: Bug / Idea / Altro.
  - Testo obbligatorio (massimo 5000 caratteri).
  - Email per la risposta facoltativa.
  - Fino a 3 immagini facoltative: l'app le riduce a 1600 px sul lato lungo, in JPEG, prima dell'invio.
- **Informazioni tecniche** allegate con una casella attiva di default e "Vedi cosa viene inviato": versione dell'app, versione di Android e della WebView, modello del telefono, modalità light o completa. Mai la chiave OMDb né i dati del diario.
- **Invio** con `POST multipart` (campo `images[]` per le immagini) a `https://www.clubdelcimmena.it/mycimmena/feedback.php`, con un `fetch` normale: il server risponde con CORS all'origine dell'app (`https://localhost`), quindi `CapacitorHttp` non serve. La CSP dell'app permette solo connessioni HTTPS.
- **Dove sta il server:** l'originale è `server/feedback.php` (con `server/.htaccess`) in questa repo; `node tools/copy-server.js` lo copia in `CLUBDELCIMMENA/mycimmena/`, e il deploy automatico del sito lo carica su IONOS. Il deploy scrive anche `mycimmena/config.php` dal Secret `MYCIMMENA_FEEDBACK_TO` della repo del sito (e `MYCIMMENA_FEEDBACK_FROM`, facoltativo): l'indirizzo non è in nessuna repo.
- **Server:**
  - **Controlli:** dimensioni (testo, numero e peso delle immagini, solo JPEG/PNG/WebP verificati dal contenuto), campo trappola nascosto contro i bot, limite di 5 invii al giorno per IP (file su disco con hash dell'IP, come `admin_auth_attempts` del sito).
  - **Invio della mail** a Dario con gli allegati, con `mail()` di PHP (deciso in Fase 4: niente password da gestire), mittente `noreply@clubdelcimmena.it`, `Reply-To` l'email dell'utente se c'è. L'indirizzo di destinazione sta in `config.php`, non versionato; `.htaccess` lascia raggiungibile dal web solo `feedback.php`.
  - **Limite:** il contatore per IP sta in `mycimmena/data/` come impronta SHA-256 (con un sale) dell'indirizzo, mai l'IP in chiaro; dietro Cloudflare l'IP è quello di `CF-Connecting-IP`. L'app tiene anche un suo conto (`meta.feedbackSentAt`) per avvisare prima di inviare.
  - Risponde in JSON. **Non** salva copie delle segnalazioni né le immagini dopo l'invio.
- Senza connessione: "Sei offline, riprova quando torna la connessione". Il testo resta nel modulo.

---

## 12. Notifiche locali

- **Compleanno:** se l'utente ha dato la data di nascita, alle 9:00 del giorno arriva una notifica di auguri ("Per festeggiare: {film del cuore}?") e la Home mostra un messaggio speciale. Si programma la prossima data precisa (il 29 febbraio diventa il 28 negli anni non bisestili) e all'apertura successiva dell'app si passa all'anno dopo: la ripetizione annuale del plugin conta i mesi in modo diverso su Android e iOS.
- **Serata in programma:** promemoria alle 9:00 del giorno, solo se la serata ha una data e almeno un film.
- Ogni lettura dei dati ricalcola cosa programmare e, se è cambiato, cancella e riprogramma le due notifiche (id 1001 e 1002).
- Android 13+ chiede il permesso per le notifiche: lo si chiede al primo momento in cui serve (compleanno salvato, serata salvata con una data, interruttore acceso), non all'avvio. Se Android le blocca, le Impostazioni dicono dove riattivarle.
- Orario non esatto (`isExactNotification: false`, permesso `SCHEDULE_EXACT_ALARM` tolto dal manifest): con le sveglie esatte Android 14+ apriva la pagina "Sveglie e promemoria" per chiedere un permesso in più.
- Si attivano e disattivano dalle Impostazioni, una per una.

---

## 13. Temi

Dalla 2.0 l'app ha la grafica della versione mobile del sito: stesso foglio di stile di partenza, stessi neutri caldi, stessi caratteri (**Inter** per i testi, **Bricolage Grotesque** per i titoli), stesso rapace a colori. A distinguere i due ambienti è solo l'**accento**: vermiglio sul sito, **blu** in myCimmena.

| Variabile | A cosa serve | Giorno | Notte |
|---|---|---|---|
| `--paper` | sfondo | `#f4f2ee` | `#0e0d0c` |
| `--ink` | testo | `#16130f` | `#f3f0eb` |
| `--muted` | testo secondario | `#6b645c` | `#a39b92` |
| `--accent` | pulsanti e barre pieni | `#2a4dff` | `#4164ff` |
| `--rust` | testo e icone d'accento | `#1f45ea` | `#8fa8ff` |
| `--apricot` | anelli di focus e dettagli | `#3a5cff` | `#6d8bff` |

- I nomi delle variabili sono quelli del sito, così i due fogli di stile si confrontano e le correzioni si riportano facilmente. I valori veri stanno in cima a `www/style.css`.
- I palchi scuri (la serata in Home, la slot del Randomizer) restano scuri anche di giorno e hanno il loro accento (`--stage-*`).
- **Colori dal film del cuore** (Impostazioni): sostituiscono solo l'accento, con contrasto di almeno 4,5:1; i neutri non cambiano. Spenti finché non li si accende; nel benvenuto, scegliendo il film del cuore, compare l'interruttore già acceso. Si applicano subito: se la locandina del film appena scelto non è ancora sul telefono si scarica per prima. Nelle Impostazioni (e nel benvenuto, sotto il film del cuore) c'è un'anteprima (un palco della serata, un pulsante, un'etichetta, una barra di avanzamento), che a colori spenti mostra come sarebbe l'app, con le pastiglie dei colori della locandina adatti come accento (fino a sei, lontani fra loro almeno 30° sulla ruota) e "Rimescola colori", che passa al successivo. La scelta si ricorda nelle impostazioni come tinta (`posterAccent`), così vale anche dopo un backup. Una locandina in bianco e nero fa l'app in bianco e nero: accento nero di giorno e bianco di notte, con la scritta del colore opposto; sui palchi scuri è bianco anche di giorno. Gli interruttori accesi hanno il pallino del colore della scritta sull'accento, che sul bianco della notte è scuro.
- Barra di stato e schermata di avvio di Android seguono il tema attivo.
- **Icona:** il rapace a colori del sito sul blu `#2a4dff`. `node tools/icons.js` rigenera da `www/assets/logo.svg` icona adattiva, icone classiche e tonde, schermate di avvio e favicon. Di notte il logo usa i colori di `www/assets/logo-scuro.svg`.

---

## 14. Informazioni e credit

### Pagina "Informazioni" (dalle Impostazioni)
- Versione dell'app e link alla repo GitHub e alle note di rilascio.
- **Fonti dei dati:**
  - Ricerca e locandine: IMDb, attraverso un indirizzo pubblico non ufficiale. myCimmena non è collegata a IMDb.
  - Dettagli: OMDb API (omdbapi.com), con la chiave personale dell'utente; i dati OMDb sono sotto licenza CC BY-NC 4.0.
  - Aggiornamenti: GitHub.
- **Privacy:**
  - Tutti i dati restano sul telefono; non ci sono account né server con i dati personali.
  - L'app contatta solo IMDb, OMDb e GitHub, e il server delle segnalazioni quando l'utente ne invia una.
  - Cosa contiene una segnalazione (§11), e che non viene conservata dopo l'invio della mail.
  - Nessuna pubblicità, nessuna statistica d'uso.
- Licenze dei componenti usati (Capacitor e i suoi plugin, caratteri, icone).

### Credit
In fondo alle Impostazioni, piccolo e centrato, sotto tutto il resto:

> made with 🎬 by **@dariotronic**

"@dariotronic" è un link a `https://www.instagram.com/dariotronic/`, aperto con il browser di sistema (o nell'app di Instagram, se Android la propone).

---

## 15. Struttura della repo

```
mycimmena/
├── PIANO.md                 questo file
├── README.md                cos'è, come si compila, come si pubblica una release
├── ORIGINE.md               commit del sito da cui è partita la copia, correzioni riportate
├── package.json             Capacitor e plugin, script (sync, build, test)
├── capacitor.config.json    appId it.mycimmena.app, appName myCimmena, webDir www
├── www/
│   ├── index.html
│   ├── style.css
│   ├── script.js
│   └── assets/              js/ (con vendor/), fonts/, logo, icone
├── android/                 generato da Capacitor e versionato (manifest, icone, firma)
├── server/
│   └── feedback.php         da caricare su IONOS (§11)
├── tests/                   node --test, come nel sito
└── .github/workflows/       (facoltativo) build dell'APK su tag
```

`ORIGINE.md` annota da quale commit di `CLUBDELCIMMENA` è stato copiato il frontend (oggi `48eb2c4`), così quando sul sito si corregge qualcosa si sa se vale anche qui.

Repo remota: `https://github.com/dariotronic/mycimmena`.

---

## 16. Strumenti per compilare (Windows)

- Node.js LTS, Android SDK, **JDK 21** (Capacitor 8), un telefono in modalità sviluppatore o un emulatore.
- Su questo PC: SDK in `%LOCALAPPDATA%AndroidSdk`, JDK Temurin 21 portatile in `%LOCALAPPDATA%Programs	emurin-21` (senza Android Studio). Comandi nel README.
- Comandi tipici: `npm install`, `npm run sync`, `npm run apk:debug`, `npm run open` (Android Studio).
- Prova veloce senza APK: `npm run serve` e `http://localhost:8080` nel browser (le funzioni native hanno sostituti semplici sul web, dove possibile). La barra in basso compare solo sugli schermi touch.
- Per la prova su Android 7 basta un emulatore con API 24 e una WebView aggiornata.

---

## 17. Fasi

**Fase 0: base**
- [x] Creare la repo `dariotronic/mycimmena` su GitHub e collegarla
- [x] Copiare il frontend da `CLUBDELCIMMENA@48eb2c4` in `www/`, scrivere `ORIGINE.md`
- [x] `index.php` → `index.html` statico, con il controllo della WebView
- [x] Togliere login, push, reaction, risposte, gestione utenti
- [x] Inizializzare Capacitor 8 (`it.mycimmena.app`, minSdk 24) e il progetto Android; primo APK di debug compilato
- [x] Provare l'APK su un telefono vero (HONOR 400, Android 16, WebView 157): avvio, viste, tema e barre di sistema, tasto Indietro, link del credit
- [x] Temi "my" giorno e notte
- [x] Impostazioni provvisorie: tema, versione, credit

Alla fine della Fase 0 l'app si apre con dati vuoti: ogni modifica risponde "Non ancora disponibile" finché `store.js` non sostituisce lo strato provvisorio `api.js` (vedi ORIGINE.md).

**Fase 1: dati locali**
- [x] `store.js` con IndexedDB e le migrazioni
- [x] Watchlist, hype (personale, da 😶 a 🔥), randomizer sul negozio locale
- [x] Ricerca IMDb con `fetch` (CORS aperto, niente CapacitorHttp), modalità light
- [x] Diario ("Segna come visto", voto, note), "I miei voti" nella scheda, serata in programma con "Com'è andata?"
- [x] Locandine salvate sul telefono (IndexedDB)
- [x] Home senza serata: "Da vedere" e "Visti di recente"
- [x] Prova completa sul telefono: ricerca, aggiunta, hype, serata, diario, modifica ed eliminazione

**Fase 2: onboarding, OMDb e serie**
- [x] Schermate dell'onboarding (§4) con ripresa dal punto lasciato; il passaggio dell'importazione per ora spiega solo come scaricare i file (l'importazione è in Fase 3)
- [x] Chiave OMDb: browser interno, appunti, verifica
- [x] Stati light, completa e in attesa con il banner; completamento in sottofondo
- [x] Serie TV: struttura da OMDb e personalizzata, avanzamento, "Stai guardando", voti per sessione, stagione e serie (schema IndexedDB versione 2, store `series`)
- [x] Impostazioni, pagina Informazioni e credit
- [x] Auguri in Home il giorno del compleanno, con il film del cuore
- [x] Prova con una chiave OMDb vera sul telefono: verifica, completamento in sottofondo, dettagli, struttura delle stagioni e titoli degli episodi scaricati quando si apre la stagione. Le trame di OMDb sono in inglese.

**Fase 3: backup, importazione e distribuzione**
- [x] Esportazione (Documenti o Condividi) e importazione del backup (sostituisci/unisci), promemoria, ripristino dal benvenuto
- [x] Importazione della watchlist da Letterboxd (zip/csv) e IMDb (csv), con abbinamento, riepilogo, titoli da controllare, interruzione e ripresa
- [x] Chiave di firma (fuori dalla repo), APK di release firmato, script di versione e di release, versione di debug separata
- [x] Prova sul telefono: ripristino dal benvenuto, importazione di uno zip di Letterboxd con le ricerche IMDb vere, salvataggio in Documenti, menu Condividi, interruttore del promemoria, aggiornamenti (con una release simulata), APK di release firmato con ripristino del backup dal selettore di file di Android
- [ ] Prima Release GitHub (v0.3.0)
- [x] Controllo aggiornamenti all'apertura, ogni ora e manuale, con ETag e limiti (v1: apertura nel browser)

**Fase 4: segnalazioni e notifiche**
- [x] `server/feedback.php` (provato con il PHP di XAMPP: controlli, immagini vere e false, campo trappola, limite di 5 al giorno, CORS)
- [x] Deploy su IONOS: copia in `CLUBDELCIMMENA/mycimmena/`, workflow del sito che scrive `config.php` dai Secrets, Secret `MYCIMMENA_FEEDBACK_TO`, prova di una segnalazione vera dal telefono
- [x] Release v0.4.0; la 0.3.0 installata la propone da sola all'apertura e si aggiorna sopra senza perdere i dati
- [x] Modulo nell'app con immagini ridotte (1600 px, JPEG) e informazioni tecniche, provato sul telefono e nel browser con il server di prova
- [x] Notifiche locali: compleanno e serata, interruttori nelle Impostazioni, permesso chiesto dopo un'azione, provate sul telefono

**Fase 5: extra**
- [x] Statistiche: riquadri, colonne per mesi, anni e voti, barre per generi e registi, filtro per anno, suggerimenti al tocco e "Vedi come tabella"; un solo colore (l'accento del tema), validato per contrasto in giorno e notte
- [x] Importazione di diario e voti da Letterboxd (zip o CSV: diario, recensioni come note, voti raddoppiati in spipe, film visti) o IMDb (voti; le serie come voto alla serie), con lo stesso abbinamento della watchlist; le visioni già nel diario (stesso titolo e data) si saltano
- [x] IMDb dalla 2.0: più file insieme riconosciuti dal contenuto (voti, liste di film visti, watchlist; tipi anche in italiano), la scelta delle date dei giorni affollati, i visti senza data, il conto delle richieste OMDb con la riserva di 200; provata nel browser con un'esportazione vera (476 voti, una lista "watched", una watchlist di 235 titoli)
- [x] Dalla 2.0: date scelte giorno per giorno (affollato da 5 titoli), abbinamento in sottofondo con la notifica e lo schermo tenuto acceso, watchlist e diario disegnati 50 righe alla volta; provati sul telefono con l'importazione vera dell'utente
- [x] Aggiornamento dentro l'app (v2) con il plugin Updater
- [x] Build automatica su GitHub Actions: test a ogni push (`test.yml`), release firmata a ogni tag `vX.Y.Z` (`release.yml`) con le note di `release-notes/X.Y.Z.md`; Secrets della chiave caricati e provati (avvio a mano: APK firmato da Actions con la stessa impronta della chiave del PC)
- [x] Release v0.5.0 (dal PC)

---

## 18. Da decidere

### Domande di flavour dell'onboarding
Proposte; ne sceglierei 3 o 4, tutte saltabili, sulla stessa schermata. Le prime due servono anche a qualcosa, le altre solo a dare carattere all'app.

| Domanda | Risposte | A cosa serve |
|---|---|---|
| **Il tuo film del cuore?** | Ricerca IMDb, un titolo | Locandina in Impostazioni accanto al nome; il giorno del compleanno la Home lo propone "da riguardare" |
| **Doppiato o sottotitoli?** | Doppiato · Sottotitoli · Lingua originale pura | Solo flavour: una frase nel saluto ("Ciao Dario, purista della lingua originale") |
| **Popcorn: dolci o salati?** | Dolci · Salati · Misti · Niente popcorn | Solo flavour: l'icona dell'hypometro al massimo cambia di conseguenza (🍿 o 🍬) |
| **Che spettatore sei?** | "Arrivo ai titoli di coda" · "Mi addormento al secondo tempo" · "Commento tutto" · "Guai a chi parla" | Solo flavour: compare sotto il nome in Impostazioni |
| **Il regista che non sbaglia mai?** | Testo libero | Solo flavour; in Fase 5 le statistiche lo confrontano con i registi più visti davvero |

**Decise: tutte**, in una schermata "Due chiacchiere". **Nella 2.0 tolte tutte tranne il film del cuore** (che sta in "Chi sei"), insieme a "Dove guardi" e "Con chi": complicavano il benvenuto e il profilo senza servire. Sparisce anche la carta "Il regista che non sbaglia mai" delle statistiche. Le risposte salvate prima restano nel profilo, ma non si mostrano.

### Altro
- **Icona:** dalla 2.0 è il rapace a colori del sito sul blu di myCimmena (§13). Fino alla 1.1 era la proposta A "Velluto".
- **Dominio di `feedback.php`:** deciso in Fase 4: `https://www.clubdelcimmena.it/mycimmena/feedback.php`, sullo stesso spazio IONOS del sito, caricato dal deploy del sito.

---

## 19. Lingua (italiano e inglese)

- Dalla 2.0 l'app è in italiano o in inglese. La lingua si sceglie con lo switch **IT | EN** in alto a destra nel primo passaggio del benvenuto e nella riga "Lingua" delle Impostazioni, sotto "Aspetto". Senza una scelta segue il telefono: italiano se il telefono è in italiano, inglese con qualsiasi altra lingua.
- La scelta sta sul dispositivo (`localStorage`, chiave `mycimmena-language`), come la modalità colore, e non va nel backup. Cambiandola l'app si riapre sulla stessa pagina, così cambiano lingua anche i testi preparati all'avvio. Riaprendosi la pagina resta vuota fino al primo disegno (`data-booting`, messo da `boot.js` e tolto da `render`): prima si vedevano per un attimo la barra in basso e la Home vuota, anche cambiando lingua nel benvenuto.
- **Come è fatta** (`www/assets/js/i18n.js`):
  - i testi restano scritti in italiano nel codice, dentro `t()`, e `lang/en.js` ha la traduzione inglese di ognuno;
  - i valori vanno tra graffe (`t('{count} titoli', { count })`) e i plurali passano da `tn(numero, singolare, plurale)`;
  - una parola con due traduzioni si distingue con un contesto dopo la `@`: `t('Film@tipo')` è "Movie", `t('Film')` è "Movies";
  - date e numeri usano `Intl` nella lingua scelta (in inglese `en-GB`: "26 December 2026", "8.5");
  - i testi fissi di `index.html` li traduce `translateStatic` all'avvio; le frasi con dentro un grassetto o un link hanno `data-t` e si traducono intere;
  - la schermata "Serve un aggiornamento" la traduce `boot.js`, perché lì i moduli non girano.
- **Parole scelte per l'inglese:**
  - Hypometro → "hype meter";
  - spipe → "cats" ("7½ cats out of 10");
  - serata → "evening";
  - film del cuore → "favourite title";
  - schede light e complete → "light cards" e "full cards";
  - "Uniforma i titoli" → "Use international titles".
  - L'inglese è britannico ("colours", "favourite").
- **Restano come sono:** i titoli (del file o di IMDb), i dati di OMDb nella scheda (trama, generi e premi, in inglese), le informazioni tecniche delle segnalazioni e i messaggi della console.
- **Test** (`tests/i18n.test.js`): ogni testo in `t()` e `tn()`, anche nei due rami di un `?:`, e ogni testo fisso di `index.html` deve avere la traduzione, con gli stessi segnaposto. Gli altri test girano in italiano.

---

## 20. Versione web (iPhone e telefoni dove l'APK non si installa)

- **Perché:** sull'App Store servono un account sviluppatore Apple (99 € l'anno) e la revisione; su alcuni Android l'APK non si installa nemmeno con "Installa comunque". La stessa app, pubblicata come sito su GitHub Pages, si "installa" dal browser e poi si apre dall'icona a tutto schermo, come un'app. Indirizzo: `https://dariotronic.github.io/mycimmena/`.
- **Requisiti:** `boot.js` vuole Chromium 111 o Safari 16.2. Sull'iPhone si dice **iOS 16.4** (iPhone 8 e successivi), per `@property` di `style.css` e perché da lì si installa anche da Chrome e dagli altri browser; su Android un **Chrome** aggiornato, quindi Android 7 o più recente (su Android 6 Chrome si è fermato alla 106). Su un telefono troppo vecchio compare "Serve un aggiornamento" con i passi per il browser invece che per la WebView.
- **Come è fatta:** è `www/` così com'è. Il codice distingue l'APK dal browser con `isNativeApp()` (`web-app.js`, cioè `Capacitor.isNativePlatform()`), come già faceva per `npm run serve`. In più:
  - `www/manifest.webmanifest`, con le icone a tutto quadrato e "maskable" (`node tools/icons.js --web`), più `apple-touch-icon.png` e i meta per l'iPhone in `index.html`;
  - `tools/build-web.js` copia `www/` in `dist/web` e scrive `sw.js` da `tools/web/sw.js`, con la versione, un'impronta di tutti i file e il loro elenco. Il file `sw.js` c'è solo nella versione web: nell'APK e con `npm run serve` non si registra.
- **Pubblicazione:** il workflow `web.yml` (test, build, GitHub Pages). Parte da `release.yml` dopo l'APK di ogni tag `vX.Y.Z`, con i file dello stesso tag, così sito e Release vanno insieme; oppure a mano (Actions → Versione web → Run workflow). Impostazioni della repo, fatte una volta: Pages con sorgente "GitHub Actions", e nell'ambiente `github-pages` possono pubblicare `main` e i tag `v*.*.*`.
- **Ricerca su IMDb:** l'endpoint dei suggerimenti risponde con CORS solo a `localhost` (APK e `npm run serve`) e ai domini di IMDb, quindi da GitHub Pages il browser blocca la risposta. La versione web cerca attraverso `server/imdb.php`, sul server del Club accanto a `feedback.php` (`https://www.clubdelcimmena.it/mycimmena/imdb.php?q=…`, `needsImdbProxy` in `imdb.js`):
  - fa la stessa richiesta a IMDb e gira la risposta così com'è, con un'ora di cache nel browser;
  - risponde solo alle origini dell'app;
  - accetta al massimo 10.000 ricerche al giorno per indirizzo IP, contate su un'impronta dell'IP con un sale;
  - non conserva le ricerche.
  Si pubblica con `node tools/copy-server.js` e il push del sito. Le locandine, OMDb e GitHub rispondono già con CORS a qualsiasi sito.
- **Dimensione del testo:** la WebView dell'APK segue la dimensione del carattere scelta nelle impostazioni del telefono, mentre Chrome e Brave no, a meno che la pagina non lo chieda. `tools/build-web.js` aggiunge quindi `<meta name="text-scale" content="scale">` al solo `index.html` della versione web. Provato sul telefono dell'utente, con il carattere all'85%: il testo di base passa da 16 a 14 px. Safari lo ignora.
- **Senza rete:** `sw.js` scarica tutti i file della sua versione in una cache sua, saltando la cache HTTP (GitHub Pages la tiene 10 minuti), e li serve da lì; ogni pagina apre `index.html` (le viste sono nell'hash). Le richieste ad altri siti (IMDb, OMDb, GitHub, locandine) vanno in rete come prima.
- **Aggiornamenti:** l'avviso è lo stesso dell'APK (§10: Release su GitHub, note, "Aggiorna" e "Più tardi").
  - "Aggiorna" (`update-ui.js` → `webApp.prepareUpdate`) chiede al browser un `sw.js` nuovo e aspetta che in attesa ci sia la versione della Release. La Release può arrivare un attimo prima dei file sul sito: in quel caso riprova ogni 15 secondi per 3 minuti, con "La nuova versione sta arrivando sul sito…". Poi la attiva e la pagina si ricarica.
  - Senza "Aggiorna", la versione nuova si scarica in sottofondo e parte quando l'app si chiude del tutto e si riapre.
  - Non parte da sola appena aperta. Chrome attiva una versione in attesa solo quando quella vecchia è ferma (circa 30 secondi dopo l'ultima richiesta, nelle prove), quindi la pagina si sarebbe ricaricata mentre la si usava.
  - Tornando all'app dopo più di un'ora si cerca un `sw.js` nuovo.
- **Installarla** (`install-ui.js`):
  - Aperta da una scheda del browser, il benvenuto comincia con "Installa myCimmena".
  - **iPhone:** i passi di Condividi → "Aggiungi alla schermata Home", e l'avviso di installarla prima di cominciare.
  - **Android:** il pulsante **Installa** se Chrome lo offre (`beforeinstallprompt`), altrimenti i passi del menu ⋮.
  - **Computer:** un testo che dice di aprirla dal telefono.
  - "Continua nel browser" porta al solito benvenuto e se lo ricorda (`localStorage`, `mycimmena-web-in-browser`).
  - Nelle Impostazioni il gruppo "Installa l'app" sta in cima finché non è installata.
- **I dati sull'iPhone:**
  - L'app aggiunta alla schermata Home ha un archivio **separato** da quello di Safari. Per questo va installata prima di cominciare; se si è già cominciato in Safari, i dati si portano con il backup.
  - Safari cancella i dati dei siti non visitati da 7 giorni, ma non quelli delle app sulla schermata Home. Togliere l'icona cancella i dati.
  - Su Android l'app installata usa lo stesso archivio di Chrome.
- **Cosa cambia rispetto all'APK:**
  - **Indietro** passa dalla cronologia del browser (`initWebBack` in `back-button.js`). Sopra la prima vista c'è una voce in più, così Indietro chiude menu, finestre e passaggi dell'onboarding, poi torna alla vista precedente. Dalla Home dice "Tocca di nuovo Indietro per uscire".
  - **Niente notifiche:** né quella del compleanno né il promemoria della serata. Il gruppo nelle Impostazioni non c'è.
  - **Niente compleanno** (scelta dell'utente, 26 dicembre: serviva alle notifiche): il benvenuto e il profilo chiedono solo nome e film del cuore, e in Home non ci sono gli auguri. Un compleanno arrivato da un backup dell'APK resta nei dati (il profilo si salva unendo i campi) e torna con un backup ripristinato nell'APK.
  - **L'abbinamento di un'importazione** va avanti solo con l'app sullo schermo. Se si ferma, quello già abbinato resta. Lo schermo resta acceso con il Wake Lock del browser (`webScreenLock` in `background-task.js`), dove il browser lo permette.
  - **Calendario:**
    - su Android si apre "nuovo evento" di Google Calendar già compilato, perché Google Calendar non apre i `.ics` scaricati;
    - sull'iPhone e sul computer si scarica il `.ics`.
  - **Backup:** "Condividi" usa il menu Condividi del telefono (sull'iPhone anche "Salva su File") e c'è "Scarica". Il ripristino sceglie il file come nell'APK.
  - **Segnalazioni:**
    - le informazioni tecniche dicono "web, installata" o "web, nel browser", il sistema e il browser;
    - `feedback.php` accetta anche l'origine `https://dariotronic.github.io`.
  - **Le ricerche su IMDb** passano da `imdb.php` (vedi sopra), e la pagina Informazioni lo dice.
  - **La versione** nelle Impostazioni e in Informazioni è "myCimmena versione web 2.0.0" (richiesta dell'utente), nell'APK "myCimmena versione 2.0.0".
  - **Vibrazione:** su Android c'è, sull'iPhone no (Safari non ha `navigator.vibrate`).
- **Provarla:** `npm run web` (build e server su `http://localhost:8080`, la porta si cambia con `PORT`). I test sono in `tests/web.test.js`: manifest, build, `sw.js` in una sandbox, aggiornamenti, installazione, Indietro, calendario, backup e strada delle ricerche su IMDb. `imdb.php` è provato in `tests/server.test.js` con un IMDb finto.
