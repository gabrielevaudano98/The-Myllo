# Capacità e costi per impresa attiva (0.0.4, #69 ridotta)

Stato: **stima di lavoro**, pacchetto P3-F. Ogni numero che non viene dal repository o dallo spike è marcato **ipotesi** o **da verificare sul listino**. Non è un preventivo di fornitura e non sostituisce le fatture reali: la prima stima dei costi reali va fatta con i dati di fatturazione di Neon, Vercel e Resend dopo il primo mese di uso (vedi §7). Il load test su 1.000 imprese (PLAN-004) non è stato eseguito.

## 1. Prezzi e limiti presi dal repository

| Voce | Valore | Fonte |
| --- | --- | --- |
| Neon Object Storage, piano a pagamento | 0,023 USD per GB-mese; egress incluso 500 GB, poi 0,09 USD/GB | `docs/SPIKE-004-provider.md` §2.6 (documentazione Neon, prova del 21/12/2026) |
| Neon Object Storage, piano free | 5 GB per progetto; 5 GB/mese di egress condivisi con Postgres; oltre, il compute si sospende e le richieste HTTP danno 402 | `docs/SPIKE-004-provider.md` §2.6 |
| Dimensione massima di un allegato | 10 MiB (vincolo di tabella `attachments.bytes`) | `database/migrations/0006_attachments.sql` |
| Vercel Hobby: funzioni | massimo 12 per deployment | `docs/SPIKE-004-provider.md` §5 |
| Vercel Hobby: cron | uno al giorno, precisione di un'ora | `docs/SPIKE-004-provider.md` §5; `vercel.json` (`0 3 * * *`) |
| Vercel Hobby: log runtime | 1 ora, nessun drain | `docs/SPIKE-004-provider.md` §5 |
| Resend, piano | **da verificare sul listino** (volume mensile e giornaliero) | non presente nel repository |
| Neon compute e storage del database | **da verificare sul listino del piano** | non presente nel repository |

## 2. Funzioni Vercel contate sul codice

Conteggio dei file fuori da `api/_lib` (ogni file in `api/` è una funzione; `api/cron/maintenance.ts` conta come funzione):

| File | Funzione |
| --- | --- |
| `api/attachments.ts` | allegati (presigned PUT, complete) |
| `api/auth-email.js` | email di autenticazione |
| `api/auth-events.ts` | telemetria di accesso |
| `api/auth-notice.js` | avvisi di sicurezza sull'account |
| `api/public-quote.ts` | area cliente |
| `api/resend-webhook.ts` | esiti di consegna |
| `api/send-quote.ts` | invio del preventivo |
| `api/translate.ts` | traduzione |
| `api/cron/maintenance.ts` | manutenzione giornaliera |

**Totale: 9 su 12.** Lo spike contava 4 funzioni e 7 con allegati, area cliente e cron; oggi il ramo ne ha 9. Restano 3 posti. Un'altra funzione va decisa insieme alla rimozione o all'accorpamento di una esistente (per esempio `auth-events` e `auth-notice` possono diventare un'unica funzione con un parametro; da valutare, non fatto).

Il conteggio va ripetuto a ogni PR che aggiunge un file in `api/`. Il test `tests/public-quote.test.mjs` («within the Hobby function limit») verifica il limite.

## 3. Ipotesi per un'impresa attiva (per mese)

| Grandezza | Ipotesi | Nota |
| --- | --- | --- |
| Preventivi inviati, comprese le revisioni | 20 | ipotesi di lavoro; da sostituire con i dati reali |
| Email inviate con il PDF | 20 | una per invio; esclusi gli avvisi di autenticazione (pochi) |
| Foto allegate per preventivo | 4 da 1,5 MB | dopo la compressione JPEG della app (qualità 0,82, ridimensionamento) |
| PDF per revisione | 0,3 MB | ipotesi; da misurare sui PDF reali |
| Dati nel database per preventivo (JSON e snapshot della revisione) | 0,2 MB | ipotesi: 0,1 MB per documento più 0,1 MB per lo snapshot della revisione |
| Apertura del link del cliente | 10 per preventivo | ipotesi; il traffico della pagina è piccolo (testo e immagine del logo) |

## 4. Stima per impresa attiva

| Voce | Calcolo | Stima per mese | Stato |
| --- | --- | --- | --- |
| Object Storage, nuovo al mese | 20 × (4 × 1,5 MB + 0,3 MB) = 126 MB | ~0,13 GB | ipotesi |
| Object Storage, dopo 12 mesi senza cancellazioni | 0,13 × 12 | ~1,5 GB | ipotesi; la cancellazione (`docs/RETENTION.md` §3) lo riduce |
| Costo storage (piano a pagamento), a 12 mesi | 1,5 GB × 0,023 USD | ~0,035 USD/mese | calcolo sul listino citato |
| Egress | 0,1 GB/mese | ~0,1 GB | ipotesi; incluso nei 500 GB |
| Email | 20 | 20 | ipotesi; costo Resend da verificare |
| Database Neon (crescita) | 20 × 0,2 MB = 4 MB/mese | ~48 MB dopo 12 mesi | ipotesi; costo da verificare |
| Compute Neon | non misurato | da inserire | da verificare |
| Vercel | funzioni e invocazioni non misurate; piano da decidere | da inserire | da verificare |

Il costo storage è trascurabile per impresa; diventa rilevante per la **capacità** del progetto, che è condivisa.

## 5. Scenari (ipotesi, non misure)

| Scenario | Storage a fine anno 1 | Storage: costo mensile a fine anno 1 | Egress mensile | Email mensili |
| --- | --- | --- | --- | --- |
| 10 imprese | ~15 GB | ~0,35 USD (piano a pagamento) | ~1 GB (incluso) | 200 |
| 100 imprese | ~150 GB | ~3,5 USD | ~10 GB (incluso) | 2.000 |
| 1.000 imprese | ~1,5 TB | ~35 USD | ~100 GB (incluso) | 20.000 |

Lettura:

- Il piano **free** (5 GB di storage per progetto e 5 GB di egress condiviso con Postgres) si esaurisce con circa 4 imprese per 10 mesi (5 GB / 0,13 GB al mese ≈ 38 impresa-mese). Non è adatto oltre il pilota.
- Il costo di storage è basso; il collo di bottiglia è il **volume di email** (Resend, limiti giornalieri) e la **crescita senza cancellazione** degli allegati, perché il job di purge non è ancora attivo (`docs/RETENTION.md` §3).
- Il database Postgres, il compute e i costi Vercel non sono stimati con numeri di listino: vanno aggiunti dopo la verifica sui piani.

## 6. Soglie e allarmi (proposta)

Nessuna soglia è configurata. Per gli allarmi già proposti vedi `docs/RUNBOOK-OBSERVABILITY.md`. Le soglie qui sono proposte da approvare.

| Segnale | Soglia proposta | Dove si legge | Prima azione |
| --- | --- | --- | --- |
| Storage Object Storage | 80% della quota del piano (4 GB su free); crescita anomala > 1 GB in una settimana | pannello Neon, Billing / Usage | verificare il job di purge; cancellare allegati scaduti; valutare piano |
| Egress Neon | 80% della quota mensile del piano (4 GB su free) | pannello Neon | verificare chi scarica (client page, PDF); passare al piano |
| Compute e connessioni Neon | > 80% per 15 minuti | pannello Neon Monitoring | query lente, compute più grande |
| Email Resend | > 80% del volume mensile del piano; > 80% del limite giornaliero nei giorni di fine mese | pannello Resend | verificare il dominio; non reinviare alla cieca |
| Funzioni Vercel | 10 di 12 | conteggio nel repository (§2) | nessuna nuova funzione senza accorpamento |
| Cron di manutenzione | un giorno senza `status: ok` | log runtime (1 ora su Hobby: serve un controllo manuale quotidiano) | rieseguire il cron; verificare `CRON_SECRET` e `MAINTENANCE_DATABASE_URL` |
| Richieste rifiutate dell'area cliente | > 5% in 15 minuti (`429`) | log runtime | verificare abuso o regola WAF |
| Costo mensile reale | > 120% della proiezione di questo documento | fatture dei tre fornitori | rivedere ipotesi e piani |

Soglie di conteggio assoluto (come in `RUNBOOK-OBSERVABILITY.md`) restano valide finché il volume è basso; vanno riviste con il numero di imprese.

## 7. Cosa manca per una stima reale

1. Dati di fatturazione Neon, Vercel e Resend del primo mese con clienti reali (anonimi: solo totali).
2. Misura di PDF e foto reali (dimensione media) su dieci preventivi di prova sintetici.
3. Load test su 1.000 imprese sintetiche (PLAN-004), non ancora eseguito.
4. Decisione del proprietario sul piano Vercel: il piano Hobby è riservato a uso personale non commerciale secondo le condizioni del provider (vedi `docs/SPIKE-004-provider.md` §5). Se Myllo è usato da imprese, il costo del piano Pro va inserito nella stima.
5. Decisione sul piano Neon (PITR e snapshot, vedi `docs/BACKUP-RESTORE.md`).
