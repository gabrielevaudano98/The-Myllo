# ADR 0009 — Validazione runtime ai confini dei dati, senza Zod (#37)

Stato: accettata.

## Contesto
Tre confini portano dati non fidati dentro l'app: righe del Data API Neon, JSON salvati (`quotes.quote_data`, `company_settings.settings`) e record IndexedDB (clienti, preventivi, impostazioni, coda). Il tipo TypeScript non dice nulla a runtime: payload vecchi, incompleti o scritti da una versione futura arrivano comunque. Regola di #27: ciò che non si capisce resta intatto, in sola lettura, mai scartato né riscritto.

## Alternative valutate
- **Zod**: schemi dichiarativi e messaggi d'errore ricchi, ma è una dipendenza runtime nuova nel bundle iniziale (budget 250 KiB gzip, `scripts/check-bundle.mjs`; ADR 0005 mantiene l'inventario minimo). Il suo comportamento predefinito (strip delle chiavi sconosciute, errore al primo campo errato) va contro il requisito di non perdere dati: servirebbe `.passthrough()` ovunque e un tipo derivato che duplica `types.ts`. Valore basso: i nostri controlli sono pochi (oggetto/lista/numero finito/versione).
- **Validatori scritti a mano** in `src/services/contracts/`: nessuna dipendenza, ~150 righe, costo di bundle trascurabile, semantica "tollera o segnala" esplicita.

## Decisione
Validatori a mano, senza dipendenze:
- `contracts/guards.ts`: primitive (`isPlainObject`, `isFiniteNumber`, …).
- `contracts/records.ts`: `inspectQuoteRecord`, `parseQuoteRow`, `parseClientRow`, `mapClientRows`, `checkCompanySettings`, `isSettingsWritable`, `checkQueueEntry`, `hasRecordId`. Un parser non lancia mai su dati, non muta l'input, restituisce l'originale (stesso oggetto) in caso di versione futura/forma non valida. Righe senza id cliente o senza cliente sono restituite (`invalidClients`, `orphanQuotes`), mai perse in silenzio.
- `archiveContract.ts` usa `hasRecordId` per le righe del download paginato (#110).

I test di contratto dei repository (`tests/repository-contract.test.mjs`) usano un Data API finto in memoria (`tests/helpers/fakeDataApi.mjs`): nessun backend, dati sintetici.

## Rivalutazione
Rivedere Zod se i confini superano ~15 forme distinte, o se il payload del preventivo (stanze, extra, foto) deve essere validato in profondità: in quel caso misurare il costo in gzip e usare solo `passthrough`.

## Integrazione
`db.ts` non ha più mappature proprie: `getClientsWithQuotes` usa `mapClientRows` e `inspectQuoteRecord` è riesportato da `contracts/records`. Righe malformate (campi di tipo errato, data non valida) sono riparate con i default storici; payload non comprensibili restano intatti in sola lettura; righe senza id o senza cliente non mandano in errore l'archivio. I campi sconosciuti dentro `quote_data` non vengono rimossi (i parser non mutano). Gli errori remoti restano espliciti (stato HTTP preservato). Le richieste verso `api/` hanno validazione manuale a tipo/formato per endpoint, coperta da `tests/api-boundary-security.test.mjs`.

Il raggruppamento per feature è deciso in ADR 0010.
