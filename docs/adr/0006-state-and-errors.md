# ADR 0006 — Stato applicativo, salvataggi ed errori (#27, #47)

Stato: accettata come decisione architetturale; adozione parziale sul baseline `9def36d`. Non certifica #47.

## Contesto

React mantiene copie con responsabilità diverse: sessione, archivio, bozza in editor e PDF. Una conferma locale non equivale alla conferma remota. Una risposta tardiva, una quota IndexedDB esaurita o un cambio identità non devono apparire come salvataggi riusciti.

## Decisione

| Responsabilità | Fonte / implementazione attuale |
|---|---|
| Identità e lifecycle | `SessionContext` (session, loading, error; generazioni e timeout), `App` monta `Workspace key={userId}`; replay verifica identità fresca separatamente |
| Navigazione | `src/navigation` (ADR 0004); route opache, stato transitorio nel router; guard di uscita per la bozza |
| Archivio di lavoro | `useClientData`: stato React derivato da dati commessi in IndexedDB o snapshot remoto completo/commesso, non sostituzione cieca |
| Bozza | `QuoteEditor` mantiene l'ultima versione mediante `createLatestWriter`, `reconcileIncoming` e storico edit; Settings usa draft/command e `createSaveGuard`. Le bozze non ancora commesse possono andare perse se il processo termina: non chiamarle durevoli |
| Salvataggio | `stageQuote/Client/Settings` e delete in `offline.ts` atomici; `domain/saveOutcome.ts` e `domain/settingsSave.ts` convertono outcome esplicito, non presumono successo remoto |
| Sincronizzazione | outbox IndexedDB, replay per scope e `queueStatus`/`getReplayStatus` per Header (ADR 0002). Non inferire drain da assenza di errori o connettività |
| Documento in consegna | Snapshot di quote e cliente al momento della generazione, verifica `writer.version`; la copia PDF è una proiezione, non fonte per mutare la bozza |

Conviene mantenere stato React locale, reducer/funzioni di dominio pure e servizi iniettati dove riducono le dipendenze. Non introdurre state manager globale finché non è motivato da un flusso reale; eviterebbe pochi prop ma aggiungerebbe una nuova sorgente di stato e migrazione.

Gli stati UI devono distinguere:
- input modificato, non ancora scritto;
- salvataggio locale in corso;
- commit locale (offline oppure sincronizzazione attesa/pianificata);
- replay confermato per il proprio scope, non dedotto dal solo commit locale;
- fallimento, rifiuto remoto permanente, stato incerto o sessione non valida.

`src/services/errors.ts` centralizza classificazione e testo italiano (`classifyError`, `errorMessage`, `saveStatusView`); `domain/syncRetry.ts` classifica il replay. Errori di quota, rete, timeout, auth, validazione, conflitto, rate limit, server e chunk devono restare distinti, con riprova contestuale, senza esporre errore raw/token/PII. `FeatureErrorBoundary` per route mantiene il guscio e offre recupero; `ChunkErrorBoundary` gestisce asset obsoleti. UI persistente e accessibile secondo design system. Un errore di auth trattiene la coda, non cambia l'utente implicitamente; nessuna eliminazione di input come rimedio generico.

## Confini e residui

Nel baseline editor/impostazioni hanno ancora presentazioni locali non uniformi con `saveStatusView`: adottare la semantica comune #47 senza spacciare "online" per conferma di sync. La revisione del writer e il token di cache sono locali; #30 deve introdurre conflitti/revisioni remote. #28/#71/#46 mirano a proiezioni UI/PDF della medesima revisione autorevole. L'errore del replay può rappresentare anche risultato remoto incerto (#29): non inviare un clone con un nuovo ID per ripararlo, riconciliare il comando originale prima.

## Verifica e rollback

Test presenti: `tests/errors.test.mjs`, `quote-editor-state.test.mjs`, `settings-save.test.mjs`, `settings-draft.test.mjs`, `offline.test.mjs`, `tests/browser/quote-save-race.spec.ts`, `error-boundary.spec.ts`, `sync-status.spec.ts`, `settings.spec.ts` (questi ultimi in tests/browser). Riprodurre rete lenta/offline, quota browser, timeout, auth scaduta, 4xx/5xx, retry, due schede, draft/commit/ack; verificare invarianti su fixture sintetiche e proof staging autorizzato dove richiesto. Non dichiarare pass dal solo inventario.

Rollback del codice senza azzerare la coda, compatibilità writer/lettori con build precedente. Migrazioni dello schema separatamente (ADR 0008); non annullare una sincronizzazione confermata per il solo rollback UI.
