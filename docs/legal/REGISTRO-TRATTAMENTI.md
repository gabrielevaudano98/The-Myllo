# Registro dei trattamenti (GDPR art. 30), bozza

Aggiornato: 22 dicembre 2026. Dettaglio tecnico in [PRIVACY-INVENTARIO](../PRIVACY-INVENTARIO.md), durate in
[RETENTION](../RETENTION.md). Le basi giuridiche sono da confermare con un avvocato.

Gestore di Myllo: **da completare** (nome o società, indirizzo, P. IVA, email). Responsabile della protezione
dei dati: non nominato; da verificare se serve.

## A. Trattamenti come titolare (art. 30, par. 1)

| Trattamento | Persone | Dati | Finalità | Base ipotizzata | Destinatari | Durata |
| --- | --- | --- | --- | --- | --- | --- |
| Account e accesso | utenti dell'app | nome, email, credenziali, sessioni | far usare il software | contratto (6.1.b) | Neon, Resend, Vercel; Google se scelto per l'accesso | finché esiste l'account |
| Accordi accettati | Titolari | identificativo utente, impresa, versione, data e ora | provare l'accordo dell'art. 28 | obbligo legale (6.1.c), legittimo interesse (6.1.f) | Neon | finché esiste l'impresa; durata successiva da decidere |
| Sicurezza e log | utenti e visitatori | log tecnici senza contenuti, impronta dell'IP | prevenire abusi, diagnosi | legittimo interesse (6.1.f) | Vercel, Neon | log secondo il piano Vercel; contatori circa 2 giorni |
| Assistenza | utenti che scrivono | email e contenuto della richiesta | rispondere | contratto (6.1.b) | casella di posta usata | da decidere |

## B. Trattamenti come responsabile, per conto delle imprese (art. 30, par. 2)

| Voce | Contenuto |
| --- | --- |
| Titolari | le imprese con un accordo in `workspace_agreements` |
| Persone | clienti delle imprese, persone che aprono il link, collaboratori |
| Categorie di trattamento | conservazione, sincronizzazione, PDF, invio email, pagina del preventivo, traduzione su richiesta, cancellazione |
| Dati | anagrafica e contatti, codice fiscale o P. IVA, note, preventivi, foto, indirizzo del cantiere, impronta dell'IP |
| Sub-responsabili | Neon (Francoforte), Vercel (funzioni a Francoforte, società USA), Resend (USA), Google (traduzione su richiesta) |
| Trasferimenti extra UE | clausole contrattuali tipo o decisione di adeguatezza UE-USA, secondo il fornitore: **documenti da archiviare** |
| Sicurezza | RLS per impresa, ruoli, HTTPS, archivio file privato, token solo in forma di hash, IP solo in forma HMAC, log senza dati personali |

## C. Quando aggiornarlo

A ogni nuovo fornitore, nuovo dato raccolto o nuova finalità, nella stessa pull request che li introduce.
