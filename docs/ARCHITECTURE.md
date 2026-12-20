# Myllo · Architettura e revisione

## Percorso di un preventivo
SessionProvider → Workspace per identità → useClientData → IndexedDB e Neon Data API con RLS. Il browser usa la sessione Neon. Il server Vercel controlla la visibilità di cliente e preventivo con lo stesso token e ricava il destinatario dal cliente. La chiave Resend è solo server.

- App gestisce navigazione e conferme. Il cambio di utente ricrea il workspace. La cache aziendale condivisa è stata rimossa.

## Navigazione e home (#41, #42)
- Route hash senza dipendenze (`src/navigation/routes.ts`, puro e testato in `tests/navigation.test.mjs`; `useWorkspaceRouter.ts` per la cronologia): `#/`, `#/clienti`, `#/clienti/<id>`, `#/clienti/<id>/modifica`, `#/clienti/nuovo`, `#/preventivi`, `#/preventivi/<id>`, `#/preventivi/<id>/stanze/<id|nuova>`, `#/impostazioni`, `#/impostazioni/moduli`. L’URL contiene solo ID opachi, mai nomi o contatti.
- `history.state` conserva il contesto: schermata d’origine (nome del link indietro, «‹ Home», «‹ Maria Rossi»), scheda attiva, scroll e controllo con il focus. Indietro torna con la cronologia; senza pagina precedente (link diretto) va al genitore dell’archivio. Filtri e ordinamento dell’archivio vivono in App e sopravvivono all’apertura di un documento.
- Guardia bozze: una schermata con modifiche non salvate registra già `beforeunload`; il router invia un evento sintetico equivalente prima di ogni navigazione interna (anche Indietro del browser) e chiede «Uscire senza salvare?».
- ID inesistente, documento illeggibile o percorso sconosciuto → pagina recuperabile (`src/pages/NotFound.tsx`), mai pagina bianca. `document.title` segue la schermata.
- Navigazione principale (`src/components/AppNav.tsx`): quattro link fissi; sotto 600px barra inferiore 64px + safe area. `--app-bottom-nav-height` (0 su desktop e con tastiera aperta) serve alle barre sticky delle schermate per stare sopra la barra.
- Home (`src/pages/Home.tsx`, selettori puri in `src/domain/home.ts`): riprendi l’ultimo preventivo aperto su questo dispositivo, preventivi e clienti recenti, azioni rapide, checklist leggera e nascondibile per i nuovi account, «Nuovo preventivo» in un passo (`NewQuoteDialog`: cliente esistente o solo nome, tipo, oggetto facoltativo). In localStorage solo ID e flag per account. Fixture senza autenticazione: `tests/visual/home.html?state=returning|empty|partial&theme=dark&dialog&dirty`.
- src/domain/quote.ts definisce importi e ricerca. Interni somma i costi per stanza, gli altri tipi moltiplicano prezzo per quantità. Ogni riga viene arrotondata ai centesimi prima dello sconto. Quantità assente vale uno, zero resta zero. Verificare anche la convenzione nei singoli editor di riga.
- Il PDF usa l'identità in Impostazioni. I nuovi account partono con anagrafica vuota e cinque modelli modificabili per il cantiere. Verificare e correggere manualmente eventuali dati ereditati negli account già inizializzati. Nessuna riscrittura dello storico.
- Per chi lavora da telefono, accesso diretto ai documenti per oggetto, numero o cliente. Le azioni distruttive sono separate dall'apertura. Riferimenti di progetto su GitHub: Nutlope/hallmark, midday-ai/midday, invoiceninja/web.

## Struttura del codice (#37, ADR 0001/0005)
Un solo albero per livello, nessun alias di re-export, nessun modulo senza importatori (garantito da `tests/architecture.test.mjs`).

| Percorso | Contenuto |
|---|---|
| `index.html` → `index.tsx` | unico entrypoint (provider, tema, toaster) → `src/App.tsx` |
| `src/pages/` | schermate (Home, archivi, editor, impostazioni, login) |
| `src/components/` (+ `room-form/`) | componenti di funzionalità: form cliente, stanza, editor esterni/generici, PDF, impostazioni, sicurezza account |
| `components/ui/` | primitivi del design system (ADR 0003), barrel `components/ui/index.ts`; resta alla radice in questa tranche per non spezzare #36 e i rami aperti, poi confluisce in `src/components/ui` |
| `src/hooks/`, `src/contexts/`, `src/navigation/` | stato React e routing |
| `src/services/` | adapter con effetti: `db.ts` (Neon Data API), `offline.ts` (IndexedDB e outbox), `auth.ts` (Neon Auth), `archiveSnapshot.ts`, `translation.ts`, PDF, log |
| `src/integrations/neon/client.ts` | client concreti `neonAuth` e `dataApi` (ex `supabase`: nome legacy rimosso); importato **solo** da `src/services` (errore ESLint per la UI) |
| `src/domain/` | funzioni pure (importi, validazioni, selettori) |
| `src/constants/` | `defaults.ts` (impostazioni) e `rooms.ts` (preset stanze e pitture, ex `constants.ts` alla radice) |
| `types.ts` (radice) | contratto dati unico (Quote, Client, CompanySettings…); l'alias `src/types.ts` e le dichiarazioni ambient `*.d.ts` duplicate sono stati rimossi. Resta alla radice perché lo importano ~80 file e i test Node (`../types.ts`): spostarlo è un codemod a parte quando i rami aperti sono integrati |

## Rischi e prossime modifiche
1. Sincronizzazione. Al caricamento e al ritorno online si tenta prima di svuotare la coda. Se restano operazioni, la copia locale viene conservata. Una prima operazione bloccata richiede diagnosi prima che le successive possano proseguire. Le modifiche concorrenti allo stesso preventivo (due schede o due dispositivi) diventano un conflitto esplicito tramite revisione di contenuto (#30, [CONCURRENCY.md](CONCURRENCY.md)). Resta da introdurre una revisione applicata dal DB (migrazione con #32) per chiudere la finestra fra lettura e scrittura, ed estendere il controllo a clienti e impostazioni.
2. Scalabilità. getClientsWithQuotes carica anche i dettagli. Separare indice paginato (cliente, numero, oggetto, totale, data) e dettaglio, poi spostare foto in storage privato con URL temporanei. Misurare i byte trasferiti prima della migrazione.
3. Sicurezza. Il controllo del prefisso PDF filtra errori di formato. Il contenuto resta generato dal browser. Prima di aprire registrazioni su larga scala, introdurre quote di invio per utente, idempotenza, PDF generato da dati validati sul server e sanificazione centralizzata del rich text.
4. Compatibilità. Mantenere gli identificatori di pacchetto nativi fino alla decisione sulla distribuzione. Verificare icone e splash su binari separati.

## Controlli prima del rilascio
Accesso e cambio utente con due aziende, ricerca da telefono, creazione dei tre tipi, aggiunta e rimozione stanza, quantità zero, sconto oltre il totale, riapertura offline, confronto PDF e riepilogo, invio a casella controllata. Verificare contrasto e tastiera anche in tema scuro. Rollback tramite deploy precedente, senza migrazioni DB.

## Integrazione

- stageQuote salva documento e operazione nello stesso commit IndexedDB. Aggiornamenti consecutivi dello stesso preventivo sostituiscono la coda più recente con una nuova chiave. Il replay è serializzato nella singola scheda e parte dopo 400 ms di inattività. La barra di stato consente di riprovare.
- La sostituzione di clienti e preventivi usa una sola transazione. Le foto di riferimento sono locali e vengono riassociate per ID. Le immagini di rendering e le note vengono lette da quote_data.
- useQuoteEmail serve tutte le anteprime. Controlla sessione e dimensione prima dell'invio. Il destinatario effettivo viene letto dal server. I dati della scheda devono essere sincronizzati.
- Per le anteprime usare l'alias di ramo autorizzato in Neon. Le URL temporanee delle singole build non sono autorizzate automaticamente.

## Qualità automatica e confini (#35, #27)

- Gate CI «checks» (`.github/workflows/quality.yml`): `npm run lint` (ESLint flat config), typecheck, scansione segreti (`scripts/secret-scan.mjs`, testata in `tests/secret-scan.test.mjs`), `npm audit --audit-level=high --omit=dev` (informativo finché restano advisory runtime, vedi ADR 0005), test, build con manifest, `check-bundle`, Playwright. Il job `visual` è separato.
- I confini tra livelli sono errori ESLint (`no-restricted-imports`): il dominio non importa React, UI, hook o servizi; `components/ui` non importa pagine, servizi o adapter; i servizi non importano UI; pagine, componenti, hook e contesti non importano `integrations/*` (solo tramite `src/services`). `react-hooks/rules-of-hooks` è errore ovunque (#37: `QuoteEditor` diviso in guardia + editor). Il debito noto resta in `warn` e non deve crescere.
- Decisioni: [0001 livelli](adr/0001-layered-architecture.md), [0002 offline/outbox](adr/0002-offline-outbox.md), [0003 design system](adr/0003-design-system.md), [0004 routing](adr/0004-routing.md), [0005 inventario e piano di migrazione](adr/0005-dependency-inventory.md). Rollback: [ROLLBACK.md](ROLLBACK.md).
- Protezione del ramo `main` (check obbligatori) e DB di test per le anteprime Vercel sono impostazioni esterne al repository: non ancora configurate da qui.
