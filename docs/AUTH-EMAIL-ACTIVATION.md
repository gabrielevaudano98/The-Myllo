# Attivazione email di accesso (#10) — guida, non ancora eseguita

Stato: codice in PR (endpoint `api/auth-email.js`), webhook Neon Auth **disabilitato**. Nessuna di queste operazioni è stata eseguita; ciascuna richiede l'ok esplicito del proprietario.
Oggi Neon invia le email di accesso via SMTP Resend (`accesso@mail.tyave.com`); l'attivazione le sposta sull'endpoint firmato.

## Prerequisiti (Vercel, progetto the-myllo)
1. `RESEND_AUTH_API_KEY`: chiave Resend **dedicata**, diversa da `RESEND_API_KEY` (l'endpoint rifiuta chiavi uguali). Solo invio, limitata al dominio `mail.tyave.com`.
2. `VITE_NEON_AUTH_URL` e `VITE_NEON_AUTH_JWKS_URL` già presenti; devono avere stessa origine e JWKS = `<auth>/.well-known/jwks.json` (verificato: JWKS risponde 200, chiave Ed25519 con `kid`).
3. In Resend, per `mail.tyave.com`: dominio verificato (SPF/DKIM) e **click e open tracking disattivati** (non sono impostabili nel payload).

## Prova simulata (nessun invio reale)
- Test locali con dati sintetici: `node --test tests/auth-email.test.mjs` (9 casi: firma, scadenza, chiave ruotata, payload malformati, errore provider).
- Consegna: da un'anteprima/staging con la chiave dedicata, inviare un evento firmato a un indirizzo di test Resend (`delivered@resend.dev`, poi `bounced@resend.dev`) e controllare in Resend lo stato `delivered`/`bounced`. Niente indirizzi reali.
- Idempotenza: rinviare lo stesso evento due volte, deve risultare una sola email (chiave `auth/<eventId>`).

## Attivazione (solo dopo ok)
1. Deploy della PR in produzione e controllo `GET /api/auth-email` → 405.
2. Neon Auth (progetto the-myllo, branch main): abilitare il webhook sugli eventi di email di accesso con URL `https://myllo.tyave.com/api/auth-email` (tool `update_auth_webhooks`, timeout 5 s).
3. Provare un accesso con un account di test autorizzato; verificare la mail e i log Vercel (nessun segreto nei log).

## Avviso "password modificata" (#7)
Neon Auth non ha un evento di cambio password. Per i soli link `forget-password` il cui `callbackURL` ha origine esatta `https://myllo.tyave.com`, `api/auth-email.js` aggiunge al `callbackURL` il parametro `notice`: email, id evento e scadenza (scadenza del link + 10 min) cifrati con AES-256-GCM, chiave derivata (HKDF) da `RESEND_AUTH_API_KEY`. In ogni caso inatteso il link originale resta invariato. Dopo un reset riuscito il browser invia il valore a `POST /api/auth-notice`, che spedisce l'email "La password di Myllo è stata modificata" (senza link) con `Idempotency-Key: auth-notice/<eventId>`: ripetere la chiamata non produce una seconda email.

- Funziona solo con il webhook attivo (senza, Neon invia il link originale) e con la stessa chiave: ruotare `RESEND_AUTH_API_KEY` invalida gli avvisi in sospeso.
- Limite: l'avviso parte dal browser. Se la pagina viene chiusa, o chi possiede il link cambia la password chiamando Neon Auth direttamente, l'email non parte. Non è un controllo di sicurezza.
- Verifica dopo l'attivazione (account di test autorizzato): il link di recupero torna a Myllo con `notice`, e dopo il reset arriva una sola email di avviso.

## Rollback
Disabilitare il webhook in Neon Auth: Neon torna a inviare via SMTP Resend come oggi. Nessuna migrazione di dati.

## Nota
Le anteprime Vercel per branch non sono nei domini fidati di Neon Auth: lì il login fallisce; la prova di consegna va fatta con eventi firmati sintetici o in produzione.
