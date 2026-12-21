# Epica #75 · indice delle evidenze per il rilascio 0.0.3

Indice di lavoro per il master plan [#75](https://github.com/gabrielevaudano98/The-Myllo/issues/75). Lo stato delle issue su GitHub resta la fonte di verità: questo file dice dove sono le evidenze e cosa manca. Il gate di rilascio è in [RELEASE-003-GATE.md](RELEASE-003-GATE.md) (#48).

#75 si chiude solo quando il gate #48 è verde: tutte le P0 risolte, P1 core accettate, E2E e accessibility review verdi, test con ICP eseguito, staging isolato con dati sintetici e rollback approvato.

## Stato delle sotto-issue ancora aperte (20/12/2026)

| Issue | Priorità | Fatto (riferimenti) | Manca |
|---|---|---|---|
| #27 Architettura | P0 | ADR 0001–0005 (#158), un solo albero componenti (#159); diagrammi e ADR 0006–0008 in PR #160 | Merge di #160; prova di migrazione dati versionata |
| #28 Dominio prezzi | P0 | Totale unico lista/editor/PDF in centesimi (#157); ricalcolo autorevole lato server `api/_lib/quoteTotals.ts` con 17 test (questa PR) | Collegare `verifyClientTotal` in `api/send-quote.ts` e nel client che invia (`expectedTotalCents`), dopo il rilascio della prenotazione #31 |
| #29 Sync offline | P0 | Outbox atomica, retry/backoff, coda bloccata visibile (#155, #161); riconciliazione per identità **e contenuto** dopo commit seguito da timeout, `sameCreatedPayload` con 9 test (questa PR) | Prova su Data API reale (header Retry-After/CORS) in staging isolato, checklist in docs/CONCURRENCY.md «Verifiche manuali in staging». Testo dedicato e scelte esplicite per il conflitto di contenuto: fatto (`sync-uncertain-commit.test.mjs`, `sync-resume.spec.ts` «#29 two tabs») |
| #31 Sicurezza API | P0 | Endpoint rafforzato (#155) | Prenotata da `sol-20261220-api-oak` |
| #32 Migrazioni/RLS | P0 | `database/schema.sql` | Prenotata da `sol-20261220-db-birch` |
| #34 Invio | P0 | Idempotenza, esiti veritieri, validazione destinatario (#157) | Tabella invii in Neon (dipende da #32), webhook di consegna Resend (serve segreto e credenziale server), test email controllato in staging |
| #42 Home e primo preventivo | P1 | Home, Riprendi, checklist leggera (#156); protocollo [USABILITY-ICP-003.md](USABILITY-ICP-003.md) (questa PR) | Sessioni con 5 artigiani reali (obiettivo < 5 min) |
| #45 Impostazioni | P1 | Sezioni, salvataggio con esito, versione da build (#155, #156); logo aziendale in impostazioni, anteprima e PDF (questa PR) | E2E di persistenza dopo ricarica in staging |
| #47 Stati ed errori | P1 | Stato condiviso editor/impostazioni, nessun successo fittizio (#161) | Scadenza token reale e rete reale in staging |
| #30 #35 #36 #37 #49 #50 #51 | — | Sessione milestone 0.0.3 | Vedi le issue |
| #48 Gate | P1 | Sessione gate, PR #162 | Esecuzione della matrice |

## Verifica di questa PR

Eseguita sul branch `claude/project-thread-tga2oi` da `ddbbd0d`, solo dati sintetici:

- `npm test`: 433/433
- `npm run typecheck`: pulito
- `npx eslint .`: 0 errori
- `npm run build -- --manifest` e `node scripts/check-bundle.mjs`: JS iniziale 182,6 KiB gzip su 250
- `npx playwright test`: 552/552 (Chromium, tre viewport)

Gap dichiarati: nessuna prova su Neon, Resend o dispositivi reali; nessuna sessione con utenti.
