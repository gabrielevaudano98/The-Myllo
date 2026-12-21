# Myllo 0.0.3 — Incremento workspace

Incremento della milestone, non chiusura della release completa.

## Principi di design

- Utenti: professionisti di tinteggiatura, decorazione e ristrutturazione; attività sul posto, anche con telefono e connessione intermittente.
- Work Sans per controlli, testi e dati; serif per titoli informativi. Verde petrolio, avorio, ocra per focus e stato selezionato. Tema scuro con gli stessi token semantici.
- Navigazione primaria compatta tra Clienti, Preventivi e Impostazioni. Durante i flussi di modifica si mantiene il percorso contestuale per non scartare bozze.
- Target interattivi da 44 px, focus evidente, nessuna animazione decorativa nei nuovi componenti, form con label e stati espliciti.
- Riferimenti studiati: [Hallmark](https://github.com/Nutlope/hallmark) (commit `04977e15f3dfd6ee4b74c887dac3eb52665d6c92`, app screen/redesign), [Impeccable](https://github.com/pbakaus/impeccable) (commit `e27f603ee6259fd7a7bc1429b9006a1bb3f16bca`, operate/polish). Usati come riferimenti, non copiati come tema o aggiunti come dipendenze runtime.

## Struttura

- `src/components/AppLayout.tsx`, `Header.tsx`, `src/styles/workspace.css`: shell, nav e primitive visuali.
- `src/styles/registry.css`, `quote-editor.css`, `settings.css`: stili circoscritti alle feature.
- `src/domain/modules.ts`: origine del modello e identità dell'istanza del preventivo indipendenti; storico senza inferenze ambigue.
- `src/services/offline.ts`: modifiche aziendali e cancellazioni committate insieme alle operazioni di replay; fetch delle impostazioni condizionato all'assenza di modifiche sopravvenute.
- `src/pages/QuoteEditor.tsx`: serializzazione modifiche, feedback errore, retry e guardie per bozze non confermate.
- Impostazioni e moduli: salvataggio esplicito, non invio automatico a ogni modifica, riordino con pulsanti accessibili.

## Verifica

`npm run typecheck`, `npm test`, `npm run build`. I test unitari includono cancellazioni atomiche, settings stale-fetch, identità moduli e annullamento della bozza, oltre alle regressioni esistenti. Il fixture `/tests/visual/` su Vite dev usa solo dati sintetici e non fa parte del bundle di produzione.

Da verificare su browser reale prima della chiusura della milestone: viewport 320, 390, 768 e 1440, focus/tastiera e screen reader, tema scuro, aggiornamento e disconnessione, workflow PDF e autenticazione. Il browser dell'ambiente non era disponibile durante questo incremento. Le issue di accettazione visuale/E2E rimangono aperte. Nessuna modifica alle configurazioni Neon, Resend o OAuth.

## Lingua PDF (#33)

Risoluzione unica in `src/domain/pdfLanguage.ts`: lingua del documento, poi del cliente, poi italiano. Un documento senza preferenza non riceve più `it` dal passo 1 del wizard, quindi eredita la lingua del cliente. Le opzioni PDF si ripristinano a ogni apertura: annullare una scelta temporanea non modifica il documento, e il PDF usa solo la lingua confermata. `pdf_language` è nei payload di creazione/aggiornamento cliente e nelle letture (db, archivio, offline). Test: `tests/pdf-language.test.mjs`, `archive-snapshot`, `offline`.

## Archivio clienti e preventivi (#38, #39)

- **Clienti** (`src/pages/Dashboard.tsx`): ricerca senza accenti/maiuscole su nome, città, telefono, email e numero preventivo; ordinamento «Più recenti / Meno recenti / Nome A–Z / Z–A» stabile e salvato per account (`src/domain/clientSort.ts`). Riga condivisa `ArchiveRow` (iniziale da 600px, nome che va a capo, città · contatto, conteggio e ultimo preventivo) con Menu ⋮: «Nuovo preventivo», «Chiama»/«Scrivi email» solo se il contatto esiste, separatore, «Elimina cliente» (conferma). Archivio vuoto («Nessun cliente ancora») distinto da zero risultati («Nessun cliente corrisponde a “…”» + «Cancella ricerca»).
- **Scheda cliente** (`src/pages/ClientDetails.tsx`): indietro testuale verso l’origine, riquadro «Contatti» (link `tel:`/`mailto:` 44px, indirizzo, dati fiscali, modifica) accanto ai preventivi da 1100px e sopra di essi sotto quella larghezza, preventivi con le stesse righe dell’archivio e totale.
- **Preventivi** (`src/pages/QuotesArchive.tsx`, `src/domain/quoteArchive.ts`): tutti i preventivi di tutti i clienti; ricerca su numero, oggetto e cliente (il termine resta uguale passando tra le schede); filtri tipo (SegmentedControl) e periodo; ordinamento per data reale del documento, cliente o importo, salvato per account. Filtri e scroll restano per la sessione, quindi tornando dall’editor la lista è come l’hai lasciata. Da 980px tabella con `<th>` e `aria-sort`, sotto righe; nomi lunghi limitati a due righe (o una, con ellissi) con nome intero nel `title`.
- **Nuovo preventivo** (`src/components/NewQuoteDialog.tsx`): un solo foglio prima dell’editor — cliente esistente (con ricerca da 6 clienti) o nuovo con solo il nome, tipo di lavoro, oggetto facoltativo. L’id del nuovo cliente è fisso per apertura: un nuovo tentativo dopo un errore non crea doppioni.
- Test: `tests/quoteArchive.test.mjs`, `tests/browser/client-archive.spec.ts`, `tests/browser/quote-archive.spec.ts`; fixture sintetica `tests/visual/client-archive.html`.
