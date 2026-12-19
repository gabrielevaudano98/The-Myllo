# Programma di consegna 0.0.2 e 0.0.3 — coordinamento multi-sessione

[Hub operativa #134](https://github.com/gabrielevaudano98/The-Myllo/issues/134) · [Registro prenotazioni (branch non produttivo)](https://github.com/gabrielevaudano98/The-Myllo/blob/coordination/claims/claims/registry.json) · [Istruzioni agenti](../AGENTS.md)

## Punto di partenza, 19 dicembre 2026

Rilevazione sulle issue GitHub: **17 aperte nella 0.0.2 e 84 nella 0.0.3**, 101 complessive. Baseline di codice pubblicata: `60856ceacbf2fc5a39d6cae2833610145773da47`, PR #133. Incrementi precedenti: [fundamentals](RELEASE-003-FOUNDATIONS.md), [workspace](RELEASE-003-WORKSPACE.md), [PDF/performance](RELEASE-003-PDF-PERFORMANCE.md), [matrice auth](AUTH-RELEASE-002.md). Il triage parallelo ha trovato correzioni sostanziali ma nessuna chiusura da attestare senza tutte le prove richieste. Questi sono numeri iniziali, **non** uno stato live. Non stimare il completamento dal numero di commit.

## Stato e prenotazione

La issue GitHub è la fonte per stato finale e criteri; le PR documentano la realizzazione, i commenti il checkpoint. Consultare lo stato corrente della milestone (aperte/chiuse), i commenti e le PR prima di ogni attività. Registro CAS su branch `coordination/claims`: contiene soltanto prenotazioni attive o sospese; nessun dato cliente/credenziale. Non va mai unito a main. Non è un sistema che avvia automaticamente gli agenti.

Le istanze usano ruoli logici Luna (fix/test), Terra (UX), Sol (backend/architettura), Astra (review/coordinamento). Non assumere che un ruolo corrisponda sempre a un particolare modello disponibile. Prenotare un lotto atomico, massimo 1–3 issue contigue e i file condivisi; aggiornare e rilasciare il registro secondo AGENTS.md. Una sessione non può sottrarre automaticamente una prenotazione scaduta: il coordinatore deve verificare PR/diff/evidenze e autorizzare il passaggio.

### Checkpoint obbligatorio per ogni issue lavorata

Commento GitHub:
```text
[MYLLO CHECKPOINT] data UTC | sessione alias | ruolo
Stato: prenotata / in sviluppo / in review / in verifica / bloccata / completata
Base SHA | branch | PR | commit testato
Criteri soddisfatti: ... (riferimenti ai test)
Criteri residui: ... (motivo e prossimo passo)
Controlli: typecheck / test Node / build / browser / staging / produzione
File riservati: ... | Dipendenze: ...
```
Alla fine del lotto: aggiornare issue coinvolte e un solo riepilogo su #134; lasciare i criteri originari intatti. Non usare `Closes #N` se un criterio manca; usare `Refs #N`. Chiudere `completed` solo dopo review, verifiche richieste e rilascio quando applicabile. Una rinuncia o duplicazione richiede la motivazione e approvazione del proprietario, **mai conteggiarla come implementata**. #13 Entra rinviato dall'utente, non chiuderlo come completato; #12 Apple e #15 MFA richiedono provider/prove e decisioni dove necessario. Login reale e prove invio solo account/caselle sintetiche autorizzate, mai clienti reali.

## Coda e dipendenze

| Gruppo | Area | Issue (assegnazione unica) | Ordine suggerito |
|---|---|---|---|
| AUTH-CORE | Sessione e accesso | #3, #4, #5, #7, #8, #9, #17 | Login, timeout/stale responses, reset, recupero, diagnosi. Prima #3 + #9 e prove #19. |
| AUTH-PROVIDERS | Verifica, magic link, Google | #6, #10, #11, #14, #18 | Provider Neon, OTP, invio auth, account linking; solo prove isolate. Google beta già autorizzata, non dichiarare collaudo finale. |
| AUTH-ACCOUNT | Sicurezza account | #12, #13, #15, #16 | Sessioni/dispositivi, MFA dopo verifica server, Apple/Entra. #13 sospeso per richiesta utente; #12 e #15 da verificare. |
| AUTH-GATE | Collaudo 0.0.2 | #19 | Matrice auth completa, due account, device reali, rollback. |
| DATA | Sicurezza dati, storage e architettura | #27, #29, #30, #31, #32, #37, #47, #50, #71, #74, #101, #102, #103, #104, #105, #106, #107, #108, #109, #110, #122, #123 | Prima #31/#32 e contratti dati, poi sync/revisioni/paginazione e bozza; proteggere dati storici. Le affidabilità locali sono parzialmente implementate. |
| PRICE | Prezzi e misure | #28, #77, #78, #79, #85, #86, #90, #127 | #28/#85/#127, poi #79/#78/#90, collaudo #77/#86. Oracolo indipendente e PDF storici. |
| CUSTOMERS | Clienti, archivio, ricerca | #38, #39, #40, #91, #92, #94, #95, #96, #124 | Quick wins #91/#94, poi #92/#95/#96/#124 e percorsi #38-40. |
| EDITOR | Editor, moduli, funzioni impostazioni | #43, #44, #45, #72, #84, #87, #88, #89, #97, #98, #99, #100 | Moduli/template e riordino #87-89/#100, bozze settings, undo, rich text, schermate strette. |
| DESIGN | Design system e navigazione | #36, #41, #42, #51, #125, #126 | Onboarding e percorsi, route/back/refresh, Work Sans locale, temi e contrasto. Hallmark/Impeccable come riferimenti, non copie. |
| PDF | Documento e allegati | #33, #46, #80, #81, #82, #83, #93, #111, #112, #113, #114, #115, #116, #117, #118, #119, #120, #121, #128 | Prove Work Sans, apre/stampa, lingua, importi (#111/#114/#115/#33/#112); poi note/foto/QR, preflight, traduzione e golden 1/5/20. |
| EMAIL | Consegna preventivo | #34, #73, #130 | Idempotenza, versione/autorizzazione, staging senza invii, receipt ed errori. |
| QUALITY | CI, osservabilità e gate 0.0.3 | #35, #48, #49, #75, #129 | Prima test e preview isolata, poi a11y/visual, scansioni, release QA ICP e monitoraggio. |

- Priorità iniziale: AUTH-CORE (#3 ritardi e successo/errore, #9 eccezioni) e blocchi di integrità DATA/PRICE, in parallelo solo se percorsi disgiunti. Piccoli lotti CUSTOMERS #91/#94 e PDF evidenze #111/#114/#115 sono indipendenti se prenotati.
- Prima della chiusura globale: verifica delle issue P0, test auth due account e multi-tab, Neon staging separato, PDF 1/5/20, invii sintetici, dispositivi reali, review UI, CI e runtime. #19 e #48/#75 dipendono dagli altri gruppi.
- Non sviluppare 0.0.4 in questo programma; le funzionalità non richieste restano backlog.
- Nessun deploy di codice non revisionato, niente force-push, nessun accesso a Neon/Resend reali da test sintetici. Integrare una PR alla volta su main aggiornato e controllare Vercel sul commit risultante. Se occorre migrare DB o attivare provider reali, validare su branch/staging e concordare blast radius, backup/rollback e conferme.

## Inventario dei 101 ticket

Questa lista è il perimetro iniziale. Il conteggio live si ricava da GitHub; se uno è chiuso, rispettare la chiusura e verificarne la motivazione.

### AUTH-CORE — Sessione e accesso
Percorsi orientativi (non prenotazione): src/components/Login*, src/contexts/auth*, auth test; verificare i percorsi effettivi.

- [#3](https://github.com/gabrielevaudano98/The-Myllo/issues/3) [P0] Accedi termina il caricamento ma resta sul login senza messaggio
- [#4](https://github.com/gabrielevaudano98/The-Myllo/issues/4) [P0] Gestire sessione, scadenza e rientro senza perdere il lavoro
- [#5](https://github.com/gabrielevaudano98/The-Myllo/issues/5) [P1] Semplificare registrazione e login via email
- [#7](https://github.com/gabrielevaudano98/The-Myllo/issues/7) [P1] Completare il recupero password e revocare le sessioni precedenti
- [#8](https://github.com/gabrielevaudano98/The-Myllo/issues/8) [P1] Restyling accessibile dei flussi di accesso e testi italiani
- [#9](https://github.com/gabrielevaudano98/The-Myllo/issues/9) [P1] Tradurre le eccezioni in azioni di recupero
- [#17](https://github.com/gabrielevaudano98/The-Myllo/issues/17) [P1] Limitare abusi e rendere diagnosticabili gli errori di autenticazione

### AUTH-PROVIDERS — Verifica, magic link, Google
Percorsi orientativi (non prenotazione): src/integrations/neon/**, auth UI; coordinare con AUTH-CORE.

- [#6](https://github.com/gabrielevaudano98/The-Myllo/issues/6) [P1] Verificare l’email con codice monouso e reinvio
- [#10](https://github.com/gabrielevaudano98/The-Myllo/issues/10) [P1] Personalizzare le email di autenticazione Myllo con Resend
- [#11](https://github.com/gabrielevaudano98/The-Myllo/issues/11) [P1] Accedere e registrarsi con Google tramite Neon
- [#14](https://github.com/gabrielevaudano98/The-Myllo/issues/14) [P0] Proteggere il collegamento tra account email e social
- [#18](https://github.com/gabrielevaudano98/The-Myllo/issues/18) [P2] Accesso senza password con link monouso e valutazione passkey

### AUTH-ACCOUNT — Sicurezza account
Percorsi orientativi (non prenotazione): Security settings, auth integration. Nessuna modifica provider senza verifica/permesso.

- [#12](https://github.com/gabrielevaudano98/The-Myllo/issues/12) [P1] Accedere e registrarsi con Apple
- [#13](https://github.com/gabrielevaudano98/The-Myllo/issues/13) [P1] Accedere con Microsoft personale e aziendale
- [#15](https://github.com/gabrielevaudano98/The-Myllo/issues/15) [P1] Attivare il secondo fattore facoltativo con app e codici di recupero
- [#16](https://github.com/gabrielevaudano98/The-Myllo/issues/16) [P1] Gestire dispositivi, sessioni e notifiche di sicurezza

### AUTH-GATE — Collaudo 0.0.2
Percorsi orientativi (non prenotazione): docs/AUTH-RELEASE-002.md, browser tests.

- [#19](https://github.com/gabrielevaudano98/The-Myllo/issues/19) [P1] Collaudare e monitorare la release 0.0.2

### DATA — Sicurezza dati, storage e architettura
Percorsi orientativi (non prenotazione): database/**, api/** (escluso invio), src/services/offline.ts, db.ts, useClientData, RoomForm; riservare file esatti.

- [#27](https://github.com/gabrielevaudano98/The-Myllo/issues/27) [P0] Architettura target e piano di migrazione incrementale
- [#29](https://github.com/gabrielevaudano98/The-Myllo/issues/29) [P0] Sync offline atomica e resiliente per ogni entità
- [#30](https://github.com/gabrielevaudano98/The-Myllo/issues/30) [P0] Concorrenza, revisioni e isolamento locale multi-tab
- [#31](https://github.com/gabrielevaudano98/The-Myllo/issues/31) [P0] Sicurezza e convalida dei confini API
- [#32](https://github.com/gabrielevaudano98/The-Myllo/issues/32) [P0] Migrations Neon versionate, RLS e integrità referenziale
- [#37](https://github.com/gabrielevaudano98/The-Myllo/issues/37) [P1] Riorganizzare feature, adapter dati e tipi condivisi
- [#47](https://github.com/gabrielevaudano98/The-Myllo/issues/47) [P1] Stati di salvataggio e gestione centralizzata errori
- [#50](https://github.com/gabrielevaudano98/The-Myllo/issues/50) [P1] Cancellazione sicura e archivio recuperabile
- [#71](https://github.com/gabrielevaudano98/The-Myllo/issues/71) [P0] Correggere race di salvataggio stanza e stato editor preventivo
- [#74](https://github.com/gabrielevaudano98/The-Myllo/issues/74) [P1] Numero preventivo e identificativo coerenti dopo creazione e replay
- [#101](https://github.com/gabrielevaudano98/The-Myllo/issues/101) [P0] Conservare le operazioni offline sconosciute durante aggiornamenti e rollback
- [#102](https://github.com/gabrielevaudano98/The-Myllo/issues/102) [P1] Riprovare l’apertura di IndexedDB dopo un errore temporaneo
- [#103](https://github.com/gabrielevaudano98/The-Myllo/issues/103) [P1] Gestire l’aggiornamento del database locale bloccato da una vecchia scheda
- [#104](https://github.com/gabrielevaudano98/The-Myllo/issues/104) [P1] Distinguere coda non leggibile da sincronizzazione completata
- [#105](https://github.com/gabrielevaudano98/The-Myllo/issues/105) [P1] Riprendere la sincronizzazione al rientro nell’app dopo sospensione
- [#106](https://github.com/gabrielevaudano98/The-Myllo/issues/106) [P1] Recuperare una bozza di stanza interrotta prima del pulsante Salva
- [#107](https://github.com/gabrielevaudano98/The-Myllo/issues/107) [P1] Mostrare e liberare spazio locale senza cancellare lavoro non sincronizzato
- [#108](https://github.com/gabrielevaudano98/The-Myllo/issues/108) [P1] Consentire l’avvio quando lo storage delle preferenze è disabilitato
- [#109](https://github.com/gabrielevaudano98/The-Myllo/issues/109) [P1] Aprire l’archivio anche con un singolo preventivo storico non leggibile
- [#110](https://github.com/gabrielevaudano98/The-Myllo/issues/110) [P1] Evitare di sostituire la cache completa con una risposta remota parziale
- [#122](https://github.com/gabrielevaudano98/The-Myllo/issues/122) [P1] Recuperare una scheda aperta prima di un nuovo deploy
- [#123](https://github.com/gabrielevaudano98/The-Myllo/issues/123) [P1] Evitare scritture complete delle immagini a ogni carattere digitato

### PRICE — Prezzi e misure
Percorsi orientativi (non prenotazione): src/domain/**, RoomForm logic, quote tests; coordinare EDITOR/PDF.

- [#28](https://github.com/gabrielevaudano98/The-Myllo/issues/28) [P0] Calcolo prezzi e validazione monetaria in un dominio unico
- [#77](https://github.com/gabrielevaudano98/The-Myllo/issues/77) [P0] Impedire che una superficie personalizzata vuota addebiti tutta la stanza
- [#78](https://github.com/gabrielevaudano98/The-Myllo/issues/78) [P0] Allineare tinteggiatura a corpo, oraria e a superficie tra stanza e PDF
- [#79](https://github.com/gabrielevaudano98/The-Myllo/issues/79) [P1] Separare il tipo di lavorazione dal nome mostrato
- [#85](https://github.com/gabrielevaudano98/The-Myllo/issues/85) [P0] Sconti negativi o superiori al subtotale producono documenti incoerenti
- [#86](https://github.com/gabrielevaudano98/The-Myllo/issues/86) [P0] Validare le misure della superficie attiva prima di salvare la stanza
- [#90](https://github.com/gabrielevaudano98/The-Myllo/issues/90) [P1] Conservare tariffa e finitura del soffitto alla riapertura di una stanza
- [#127](https://github.com/gabrielevaudano98/The-Myllo/issues/127) [P1] Creare test generativi per calcoli, arrotondamenti e sconti

### CUSTOMERS — Clienti, archivio, ricerca
Percorsi orientativi (non prenotazione): ClientForm, Dashboard, ClientDetails, archive components + test.

- [#38](https://github.com/gabrielevaudano98/The-Myllo/issues/38) [P1] Archivio clienti e ricerca: scheda, filtri, ordinamento
- [#39](https://github.com/gabrielevaudano98/The-Myllo/issues/39) [P1] Archivio preventivi dedicato e creazione diretta
- [#40](https://github.com/gabrielevaudano98/The-Myllo/issues/40) [P1] Form cliente rapido e accessibile, validazione inline
- [#91](https://github.com/gabrielevaudano98/The-Myllo/issues/91) [P1] Accettare nomi brevi ed escludere clienti composti da soli spazi
- [#92](https://github.com/gabrielevaudano98/The-Myllo/issues/92) [P1] Evitare clienti duplicati con doppio tocco o rete lenta
- [#94](https://github.com/gabrielevaudano98/The-Myllo/issues/94) [P1] Rendere la ricerca telefonica indipendente da spazi e separatori
- [#95](https://github.com/gabrielevaudano98/The-Myllo/issues/95) [P1] Distinguere clienti omonimi durante scelta e conferma
- [#96](https://github.com/gabrielevaudano98/The-Myllo/issues/96) [P1] Usare lo stesso numero visibile nella conferma di eliminazione
- [#124](https://github.com/gabrielevaudano98/The-Myllo/issues/124) [P1] Rendere deterministico l’ordine dei preventivi creati nello stesso giorno

### EDITOR — Editor, moduli, funzioni impostazioni
Percorsi orientativi (non prenotazione): QuoteEditor, wizard step, SettingsPage, form styles/tests; coordinare PRICE/DATA/PDF.

- [#43](https://github.com/gabrielevaudano98/The-Myllo/issues/43) [P1] Misurazioni e voci lavoro intuitive (interni/esterni/generico)
- [#44](https://github.com/gabrielevaudano98/The-Myllo/issues/44) [P1] Redesign editor preventivo: percorso modulare e riepilogo live
- [#45](https://github.com/gabrielevaudano98/The-Myllo/issues/45) [P1] Impostazioni modulari e salvataggio affidabile
- [#72](https://github.com/gabrielevaudano98/The-Myllo/issues/72) [P1] Salvataggio impostazioni e moduli: evitare successo silenzioso e duplicazioni
- [#84](https://github.com/gabrielevaudano98/The-Myllo/issues/84) [P1] Rendere modificabili le righe preventivo su schermi stretti
- [#87](https://github.com/gabrielevaudano98/The-Myllo/issues/87) [P1] Rispettare la destinazione dei moduli personalizzati in tutti i preventivi
- [#88](https://github.com/gabrielevaudano98/The-Myllo/issues/88) [P1] Annullare un nuovo modulo deve lasciare il preventivo invariato
- [#89](https://github.com/gabrielevaudano98/The-Myllo/issues/89) [P1] Identificare le clausole per origine e istanza senza confrontare il testo
- [#97](https://github.com/gabrielevaudano98/The-Myllo/issues/97) [P1] Recuperare i dati aziendali lasciati a metà quando si aprono i moduli
- [#98](https://github.com/gabrielevaudano98/The-Myllo/issues/98) [P1] Distinguere i campi di testo avanzato e lo stato della formattazione
- [#99](https://github.com/gabrielevaudano98/The-Myllo/issues/99) [P1] Rendere annullabili le modifiche alle lavorazioni prima della finalizzazione
- [#100](https://github.com/gabrielevaudano98/The-Myllo/issues/100) [P2] Riorganizzare le clausole del preventivo anche senza trascinamento

### DESIGN — Design system e navigazione
Percorsi orientativi (non prenotazione): AppLayout, Header, nav, token styles, theme; verificare dipendenze condivise.

- [#36](https://github.com/gabrielevaudano98/The-Myllo/issues/36) [P0] Redesign integrale Myllo: Hallmark + Impeccable, design system e brand
- [#41](https://github.com/gabrielevaudano98/The-Myllo/issues/41) [P1] Navigazione e information architecture mobile-first
- [#42](https://github.com/gabrielevaudano98/The-Myllo/issues/42) [P1] Home operativa, onboarding e primo preventivo
- [#51](https://github.com/gabrielevaudano98/The-Myllo/issues/51) [P1] Accessibilità WCAG 2.2 AA e responsive cross-device
- [#125](https://github.com/gabrielevaudano98/The-Myllo/issues/125) [P1] Servire Work Sans localmente con fallback verificato su rete instabile
- [#126](https://github.com/gabrielevaudano98/The-Myllo/issues/126) [P2] Allineare la barra di sistema del telefono al tema Myllo

### PDF — Documento e allegati
Percorsi orientativi (non prenotazione): src/services/pdfService.ts, helpers, pdfLoader, PdfViewerModal, LanguageSelectModal, images; coordinare EMAIL.

- [#33](https://github.com/gabrielevaudano98/The-Myllo/issues/33) [P1] Correggere persistenza lingua PDF del cliente
- [#46](https://github.com/gabrielevaudano98/The-Myllo/issues/46) [P1] Restyling PDF, anteprima e coerenza con preventivo
- [#80](https://github.com/gabrielevaudano98/The-Myllo/issues/80) [P1] Distinguere note interne e note per il cliente in ogni stanza
- [#81](https://github.com/gabrielevaudano98/The-Myllo/issues/81) [P1] Anteprima allegati con conteggio e recupero foto mancanti
- [#82](https://github.com/gabrielevaudano98/The-Myllo/issues/82) [P1] Gestire traduzioni parziali e generazione PDF interrompibile
- [#83](https://github.com/gabrielevaudano98/The-Myllo/issues/83) [P1] Controllare l’impaginazione A4 con dati lunghi e didascalie
- [#93](https://github.com/gabrielevaudano98/The-Myllo/issues/93) [P1] Aggiungere l’email mancante senza uscire dall’anteprima PDF
- [#111](https://github.com/gabrielevaudano98/The-Myllo/issues/111) [P1] Incorporare Work Sans nei PDF e verificare la resa dei caratteri
- [#112](https://github.com/gabrielevaudano98/The-Myllo/issues/112) [P1] Uniformare la lettura di importi e unità fra schermo e PDF
- [#113](https://github.com/gabrielevaudano98/The-Myllo/issues/113) [P1] Riepilogo prima della consegna con correzione dei dati mancanti
- [#114](https://github.com/gabrielevaudano98/The-Myllo/issues/114) [P1] Offrire un’alternativa se il browser non visualizza il PDF incorporato
- [#115](https://github.com/gabrielevaudano98/The-Myllo/issues/115) [P2] Rendere esplicita la differenza tra aprire e stampare il PDF
- [#116](https://github.com/gabrielevaudano98/The-Myllo/issues/116) [P1] Preparare una copia leggera per email preservando l’originale
- [#117](https://github.com/gabrielevaudano98/The-Myllo/issues/117) [P1] Normalizzare il formato delle foto prima di inserirle nel PDF
- [#118](https://github.com/gabrielevaudano98/The-Myllo/issues/118) [P1] Scegliere quali immagini condividere e in quale ordine
- [#119](https://github.com/gabrielevaudano98/The-Myllo/issues/119) [P2] Mostrare dove porta il QR prima di esportare il preventivo
- [#120](https://github.com/gabrielevaudano98/The-Myllo/issues/120) [P1] Gestire intestazione e piè di pagina quando mancano dati aziendali
- [#121](https://github.com/gabrielevaudano98/The-Myllo/issues/121) [P1] Caricare il generatore PDF solo quando serve e misurare il primo accesso
- [#128](https://github.com/gabrielevaudano98/The-Myllo/issues/128) [P1] Verificare automaticamente il contenuto dei PDF oltre alla resa grafica

### EMAIL — Consegna preventivo
Percorsi orientativi (non prenotazione): api/send-quote.ts, useQuoteEmail, test; contratti DATA.

- [#34](https://github.com/gabrielevaudano98/The-Myllo/issues/34) [P0] Invio preventivo affidabile, idempotente e verificato
- [#73](https://github.com/gabrielevaudano98/The-Myllo/issues/73) [P1] Correggere messaggi di invio con destinatario e versione effettivi
- [#130](https://github.com/gabrielevaudano98/The-Myllo/issues/130) [P1] Isolare gli invii email di staging con destinatari sintetici e blocco predefinito

### QUALITY — CI, osservabilità e gate 0.0.3
Percorsi orientativi (non prenotazione): .github/workflows, scripts, docs, browser tests; coordinare merge e test paths.

- [#35](https://github.com/gabrielevaudano98/The-Myllo/issues/35) [P0] Pipeline CI/CD obbligatoria e regressioni automatiche
- [#48](https://github.com/gabrielevaudano98/The-Myllo/issues/48) [P1] Gate release 0.0.3 e valutazione usability con ICP
- [#49](https://github.com/gabrielevaudano98/The-Myllo/issues/49) [P1] Osservabilità, prestazioni e privacy by design
- [#75](https://github.com/gabrielevaudano98/The-Myllo/issues/75) [P0] Master plan 0.0.3 — redesign integrale, affidabilità e release
- [#129](https://github.com/gabrielevaudano98/The-Myllo/issues/129) [P1] Aggiungere regressioni visuali automatiche per componenti e pagine

## Prompt di ripresa per una nuova istanza

> Lavora sul repository pubblico `gabrielevaudano98/The-Myllo`, programma #134, milestone 0.0.2/0.0.3. Leggi AGENTS.md, docs/DELIVERY-002-003.md, issue e commenti aggiornati, PR e claims/registry.json sul branch coordination/claims. Consulta main effettivo. Prenota con CAS un piccolo lotto libero e i percorsi necessari; non sovrapporre altri agenti. Seleziona un agente per implementazione e un altro per review; applica il gate. Non chiudere issue con criteri residui, non attivare Entra o Nupact. Lascia checkpoint con commit/PR/evidenze e prossimo passo; rilascia il lease. Se autorizzato al rilascio, verifica GitHub Actions e preview/produzione Vercel, pubblica solo su myllo.tyave.com. Se bloccato, scrivi esattamente cosa manca, non inventare successi.

## Report live

Eseguire `node scripts/release-status.mjs` (API GitHub, token opzionale già disponibile in `GITHUB_TOKEN`, mai stampare il token) oppure consultare GitHub Actions → Release progress → Run workflow. Il report esamina tutte le pagine delle milestone e distingue closures `completed` da `not_planned`, `duplicate` o non classificabili. Il registro delle attività è letto separatamente; un errore di accesso non equivale a zero prenotazioni.
