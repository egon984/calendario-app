# Calendario

App calendario in una sola pagina, senza dipendenze: vista mese, più calendari colorati, ripetizioni avanzate, avvisi, importazione ed esportazione `.ics`, `.csv` e `.zip`.

Indirizzo: https://egon984.github.io/calendario-app/

I dati restano sul dispositivo (IndexedDB) e, se lo si collega, in un repository GitHub **privato** scelto dall'utente. In questo repository non ci sono dati né credenziali.

## Notifiche
`servizio/` è il piccolo servizio per Cloudflare Workers che invia le notifiche con l’app chiusa. Non vede il contenuto: ogni messaggio è già cifrato dall’app per il dispositivo che lo mostrerà. La configurazione è in `wrangler.jsonc`, nella cartella principale. Non ha chiavi da configurare. Il suo indirizzo va in `PUSH_URL` (`sviluppo/src/seal.js`).

## Sviluppo
- Il codice si modifica in `sviluppo/src/`; `python3 sviluppo/build.py` ricrea `index.html` e `sw.js`.
- A ogni rilascio va aumentato il numero di `calendario-vN` in `sviluppo/src/sw.js`.
- Prove: `TZ=Europe/Rome node sviluppo/test/engine.test.mjs` e `ui.py`, `dropbox.py`, `copia_blocco.py`, `notifiche.py` nella stessa cartella (`ui.py` dopo la prima).
