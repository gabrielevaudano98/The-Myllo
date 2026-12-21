# Gate di rilascio 0.0.3 (#48)

La 0.0.3 si rilascia solo quando questo gate è superato. Il gate si basa su evidenze, non su una demo. Lo stato si legge con un solo comando:

```
npm run release:gate          # legge le issue della milestone 0.0.3 da GitHub
node scripts/release-gate.mjs --offline issues.json   # senza rete
```

Lo script esce con codice 1 finché manca anche una sola condizione. Controlla tre cose:
1. `package.json` è alla versione `0.0.3`.
2. Nella milestone 0.0.3 non ci sono issue P0 aperte, né le P1 del core (#36, #51). #48 e #75 sono escluse perché si chiudono dopo il gate.
3. Ogni controllo in [`release-evidence/0.0.3.json`](release-evidence/0.0.3.json) è `passed`, con il link all'evidenza e la data. I controlli in staging e con utenti richiedono anche `testedBuild`, cioè il commit o il deployment provato.

Un controllo `planned` vuol dire "previsto, non eseguito". Non va mai segnato `passed` senza un'evidenza consultabile.

## 1. Verifiche automatiche (eseguite in CI su ogni PR)

| Area | Issue | Dove | Stato |
|---|---|---|---|
| Totale uguale in editor, salvataggio, riapertura e PDF (interni, esterni, generico) | #28 #43 #71 #29 | `tests/release-gate-003.test.mjs`, `tests/pricing-consistency.test.mjs` | automatico |
| Lingua PDF del cliente | #33 | `tests/pdf-language.test.mjs` | automatico |
| Superficie vuota che non addebita la stanza, tinteggiatura stanza = PDF | #77 #78 | `tests/release-gate-003.test.mjs`, `tests/room-measurements.test.mjs`, `tests/pdf-room-lines.test.mjs` | automatico |
| Tipo di lavorazione separato dal nome | #79 | `tests/workKind.test.mjs` | automatico |
| Note interne mai nel PDF, note cliente sì | #80 | `tests/release-gate-003.test.mjs`, `tests/room-notes.test.mjs` | automatico |
| Impaginazione A4 e contenuto del PDF | #83 #128 | `tests/pdf-layout.test.mjs`, `tests/pdf-golden.test.mjs` | automatico |
| Stanza con tariffa soffitto distinta, riaperta e modificata solo nella nota | #85 #86 #90 | `tests/release-gate-003.test.mjs`, `tests/ceilingPaint.test.mjs` | automatico |
| Sconto invalido che blocca download e invio | #85 | `tests/release-gate-003.test.mjs`, `tests/delivery-checks.test.mjs` | automatico |
| Due clausole con testo uguale, una modificata, una annullata | #87 #88 #89 | `tests/release-gate-003.test.mjs`, `tests/modules.test.mjs`, `tests/module-editor.test.mjs` | automatico |
| Errore di persistenza e nuovo tentativo con un solo esito | #71 | `tests/quote-editor-state.test.mjs`, `tests/db-retry.test.mjs` | automatico |
| Coda offline, vecchia scheda, ripresa, bozza stanza, spazio locale | #101 #103 #105 #106 #107 | `tests/offline.test.mjs`, `tests/roomDrafts.test.mjs`, `tests/storage-usage.test.mjs` | automatico |
| Omonimi, email dall'anteprima, scelta foto, copia leggera, simulatore email | #95 #93 #118 #116 #130 | `tests/customer.test.mjs`, `tests/email-attachment.test.mjs`, `tests/send-quote-staging.test.mjs` | automatico |
| Recupero scheda dopo deploy, Work Sans locale, regressioni visive | #122 #125 #129 | `tests/chunk-recovery.test.mjs`, `tests/fonts.test.mjs`, `npm run test:visual` | automatico |
| Gate stesso | #48 | `tests/release-gate.test.mjs` | automatico |

Tutti i test usano fixture sintetiche: nessun dato reale, nessuna rete, nessun invio email.

## 2. Verifiche in staging (manuali, da registrare)

Ogni riga va eseguita sul build candidato, annotando commit, dispositivo, browser e risultato. Le prove (screenshot, PDF, log) vanno allegate alla PR di rilascio o a #48.

| Scenario | Issue | Telefono | Desktop |
|---|---|---|---|
| Matrice §1 rieseguita sul build di staging, confrontando editor, PDF e documento riaperto | #28 #43 #33 #71 #29 | ☐ | ☐ |
| Primo preventivo e modifica da archivio: durata, errori, passaggi, abbandoni, confronto con baseline | #36 #41 #51 | ☐ | ☐ |
| Righe su schermo stretto; stesso preventivo per note, allegati e traduzione parziale; ogni pagina A4 confrontata | #84 #80 #81 #82 #83 | ☐ | ☐ |
| Errore di persistenza forzato in test, nuovo tentativo, un solo esito nella UI | #71 | ☐ | ☐ |
| Sopralluogo interrotto: storage limitato, stanza a metà, sospensione, seconda scheda, ripresa; coda prima/dopo | #101 #103 #105 #106 #107 | ☐ | ☐ |
| Invio da telefono: due omonimi, email aggiunta dall'anteprima, una foto esclusa, copia leggera; verifica nel simulatore | #95 #93 #116 #118 #128 #130 | ☐ | ☐ |
| Aggiornamento dell'app: scheda con asset superati e font esterni bloccati | #122 #125 #129 | ☐ | ☐ |
| Smoke auth 0.0.2: login, recupero, logout, sessione scaduta | #19 | ☐ | ☐ |
| Gate design: #36 chiusa, screenshot prima/dopo su tutte le schermate, Work Sans su ogni controllo, nessuna UI legacy | #36 | ☐ | ☐ |

## 3. Test di usabilità con 5 utenti ICP (spostato alla 1.0.0)

Decisione di Gabriele del 21 dicembre 2026: il test con 5 artigiani non blocca la 0.0.3 e si esegue per la 1.0.0. Il controllo `usability-icp-5` è stato tolto dal gate 0.0.3. Il protocollo resta valido per la 1.0.0.

Protocollo: `docs/USABILITY-ICP-003.md` (preparato con #42/#75). Compiti: cliente, tre preventivi, correzione, PDF e offline. Superamento: 0 difetti bloccanti, nessuna perdita dati, almeno 4 partecipanti su 5 completano i compiti principali. Risultati e decisioni andranno registrati nel gate della 1.0.0.

## 4. Chiusura

1. `npm run release:gate` restituisce "GATE SUPERATO" sul commit candidato.
2. Note di rilascio [`RELEASE-NOTES-0.0.3.md`](RELEASE-NOTES-0.0.3.md) riviste e tolte da bozza.
3. Piano di rollback verificato ([`ROLLBACK.md`](ROLLBACK.md), sezione 0.0.3).
4. Solo dopo: tag `v0.0.3`, deploy di produzione autorizzato, chiusura di #48 e #75.

Indice delle evidenze dell'epica #75: `docs/RELEASE-003-EPIC-75.md`.

## Controlli manuali su staging (#45, #47)

Non automatizzabili qui (nessun account di staging): con un account di test autorizzato, (1) modificare i dati aziendali, ricaricare e verificare la persistenza dal server dopo aver svuotato IndexedDB; (2) salvare offline, tornare online e verificare la sincronizzazione; (3) far scadere la sessione e verificare che la coda resti intatta e compaia l'invito ad accedere; (4) limitare la rete (3G lento) e verificare che nessuno stato resti in «sincronizzazione» oltre 30 s. Le prove simulate sono in `tests/browser/settings-persistence.spec.ts` e `tests/save-failures.test.mjs`.

## Controlli rinviati

Un controllo può avere stato `deferred` solo per decisione esplicita del proprietario: deve indicare `deferredTo` (issue di una milestone successiva), `decision` e `date`. Il 21 dicembre 2026 Gabriele ha rinviato le quattro verifiche di staging alla 0.0.4 in #186.
