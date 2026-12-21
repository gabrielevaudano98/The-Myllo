# Runbook migrazioni 0.0.4 (produzione)

Progetto Neon: `the-myllo`. Vale per ogni migrazione 0004-0010 (numerazione in
[database/migrations/README.md](../database/migrations/README.md)).

**Il recupero puntuale (PITR) del progetto copre solo 6 ore** (`history_retention_seconds = 21600`). Un errore
scoperto il giorno dopo non è recuperabile con il PITR: per questo serve sempre il branch di protezione.

## Regole

1. **Serve l'OK del proprietario**, esplicito, per quella singola migrazione. Un agente non applica nulla in produzione senza.
2. Una migrazione alla volta. La successiva solo dopo la verifica della precedente.
3. Branch di protezione prima di ogni migrazione, senza eccezioni.

## Prima

- [ ] `npm run test:migrations` termina con `ALL OK` sul commit che si applica (annotare lo SHA).
- [ ] Prova su un branch Neon temporaneo creato dalla produzione: eseguire il file, poi
      `node scripts/neon-branch-check.mjs` con due account di test (uso in testa allo script).
- [ ] OK del proprietario (data e migrazione annotate nella PR).
- [ ] Orario tranquillo, con tempo per verificare subito dopo.
- [ ] Creare il branch di protezione `pre-NNNN-AAAAMMGG` dalla produzione **subito prima**. Conservarlo
      almeno 14 giorni (contiene dati reali: stessi accessi della produzione, nessun uso per test).
- [ ] Salvare i conteggi di riferimento:

```sql
SELECT (SELECT count(*) FROM public.clients) AS clients,
       (SELECT count(*) FROM public.quotes) AS quotes,
       (SELECT count(*) FROM public.company_settings) AS settings,
       (SELECT md5(coalesce(string_agg(id || quote_number || quote_data::text, '' ORDER BY id), '')) FROM public.quotes) AS quotes_hash;
```

## Applicare

Eseguire il solo file `NNNN_nome.sql`, per intero, sul branch di produzione, con il ruolo proprietario.
Se fallisce, la transazione si annulla: non correggere a mano, fermarsi e tornare al repository.
Se il Data API non vede le novità: `NOTIFY pgrst, 'reload schema';`.

## Verificare

- [ ] Conteggi e hash uguali a prima (salvo scritture degli utenti nel frattempo: controllarle).
- [ ] RLS attiva su tutte le tabelle (nessuna riga attesa):

```sql
SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity;
```

- [ ] Nessuna funzione `SECURITY DEFINER` eseguibile da `PUBLIC` (nessuna riga attesa):

```sql
SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'auth') AND p.prosecdef
   AND EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
               WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE');
```

- [ ] Nell'app, con un account di test: aprire l'archivio, salvare un preventivo, cestinare e ripristinare.
- [ ] Verifiche specifiche della migrazione (scritte nella sua PR).
- [ ] Annotare nella PR: ora, branch di protezione, conteggi, esito.

## Se qualcosa non va: andare avanti o tornare indietro

| Situazione | Cosa fare |
| --- | --- |
| La funzione non ha ancora scritto dati (finestra di verifica) | Si può usare `NNNN_nome.down.sql`, con OK del proprietario |
| La funzione ha già scritto dati, o il down è marcato `-- DISTRUTTIVO` | **Roll-forward**: nuova migrazione correttiva, provata su branch |
| Dati persi o alterati | Fermare le scritture se possibile; recuperare **le sole righe interessate** dal branch `pre-NNNN` (o dal PITR entro 6 ore) |

Ripristinare l'intero branch di produzione perde tutte le scritture successive: solo come ultima risorsa e con
OK del proprietario. Il rollback del codice è separato: [ROLLBACK.md](ROLLBACK.md).
