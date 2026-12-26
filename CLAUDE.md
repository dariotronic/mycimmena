# myCimmena

App Android personale (una persona sola, nessun account) per film e serie visti e da vedere. Capacitor 8, `www/` in JavaScript senza bundler, dati in IndexedDB. È nata dal sito del Club del Cimmena, che sta in un'altra repo.

**Prima di continuare un lavoro leggi [RESOCONTO.md](RESOCONTO.md):** dice a che punto siamo, cosa è stato provato e cosa aspetta una decisione. Aggiornalo quando lo stato cambia.

Altri documenti: [PIANO.md](PIANO.md) (funzioni e decisioni), [ORIGINE.md](ORIGINE.md) (rapporto col sito e correzioni riportate), [README.md](README.md) (comandi, firma, release).

## Come si lavora qui

- Rispondi in italiano. Anche commenti nel codice, documenti e messaggi di commit sono in italiano; i nomi dei test sono in inglese.
- Questa repo è **pubblica**: niente chiavi, indirizzi mail, seriali di telefoni o dati personali in file e commit.
- Unire a `main` e creare un tag `vX.Y.Z` solo se l'utente lo chiede: il tag pubblica la release, e chi ha l'app riceve l'avviso di aggiornamento.
- Nella repo del sito un push su `main` va online da solo: anche lì, solo se richiesto.
- Se correggi qualcosa che esiste anche nel sito (o viceversa), guarda se vale per entrambi e annotalo in ORIGINE.md.

## Comandi

- `npm ci`, poi `npm test` (`node --test`). Il test di `server/feedback.php` si salta se non c'è PHP.
- `npm run serve`: l'app nel browser su `http://localhost:8080`, senza funzioni native (la porta si cambia con la variabile `PORT`).
- `npm run web`: la versione web (iPhone e telefoni dove l'APK non si installa) come su GitHub Pages, con la copia offline (`sw.js`). Pubblicata da `web.yml` a ogni Release o a mano; come funziona in PIANO.md, §20.
- APK di prova: ogni push lo compila (tranne quelli di soli `.md`, `release-notes/` o `server/`) su GitHub Actions ("APK di prova"). Per installarlo: RESOCONTO.md, "Provare sul telefono".
- `test.yml` parte solo su `main` e nelle pull request: sulle altre branch i test vanno lanciati in locale.
