# Esiti di consegna email (webhook Resend) - runbook

Obiettivo (#34): l'app dice "accettata" quando Resend accetta il messaggio e registra l'esito reale (consegnata, ritardata, rimbalzata, segnalata come spam, fallita) solo quando Resend lo conferma via webhook. Nella tabella non viene salvato nessun indirizzo email né nome del destinatario.

Eseguire tutto in **produzione** (non staging). Prima di ogni passo fare un backup/branch Neon.

## 1. Applicare la migrazione

Con psql (usare la connection string con ruolo proprietario del database, non quella del webhook):

```
psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/migrations/0002_quote_deliveries.sql
```

Oppure: Neon Console, SQL Editor, branch di produzione, incollare il contenuto di `database/migrations/0002_quote_deliveries.sql` ed eseguire. La migrazione è idempotente e non modifica le tabelle esistenti. Crea la tabella `public.quote_deliveries`, le policy RLS e il ruolo `myllo_webhook` (NOLOGIN).

Dopo la migrazione, nella console Neon apri Data API e aggiorna la cache dello schema, se il pannello lo propone: altrimenti la nuova tabella `quote_deliveries` non è visibile dall'app e l'invio risponde con `record: 'failed'` (l'email parte comunque).

## 2. Creare il ruolo di login del webhook

Nel SQL Editor (scegliere una password lunga e casuale, almeno 32 caratteri; non salvarla nel repository):

```sql
CREATE ROLE myllo_webhook_login LOGIN PASSWORD '<password-forte>';
GRANT myllo_webhook TO myllo_webhook_login WITH INHERIT TRUE;
```

`WITH INHERIT TRUE` serve su PostgreSQL 16 e successivi: senza, il ruolo di login non eredita i permessi di `myllo_webhook`.

Stato in produzione (20/12/2026): migrazione 0002 applicata, ruolo `myllo_webhook_login` creato e verificato (nessun accesso a `clients` e `quotes`), `WEBHOOK_DATABASE_URL` impostata in Vercel (Production). Resta da creare il webhook in Resend e impostare `RESEND_WEBHOOK_SECRET`.

Questo ruolo può solo leggere `provider_message_id` e `status` e aggiornare `status`, `last_event_at`, `updated_at`. Non vede nulla altro.

La connection string per Vercel è quella del database con questo utente, es. `postgresql://myllo_webhook_login:***@<host-neon>/<db>?sslmode=require`. Usare l'host diretto o pooled mostrato in Neon Console.

## 3. Variabili d'ambiente Vercel (solo Production)

Vercel, Project, Settings, Environment Variables. Spuntare solo "Production":

- `WEBHOOK_DATABASE_URL` = connection string del passo 2
- `RESEND_WEBHOOK_SECRET` = signing secret del webhook (`whsec_...`, passo 4)

Poi rifare il deploy di produzione, perché le variabili valgano.

## 4. Creare il webhook in Resend

Resend Dashboard, Webhooks, Add Webhook:

- Endpoint: `https://myllo.tyave.com/api/resend-webhook`
- Eventi: `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`
- Copiare il "Signing Secret" in `RESEND_WEBHOOK_SECRET` (passo 3).

## 5. Verifica

1. Dal sito di produzione inviare un preventivo a un indirizzo proprio. La risposta dell'app deve dire "accettata", non "consegnata".
2. Nel SQL Editor: `SELECT status, provider_message_id, last_event_at FROM public.quote_deliveries ORDER BY created_at DESC LIMIT 5;` Subito dopo l'invio: `accepted`. Dopo qualche secondo: `delivered` con `last_event_at` valorizzato.
3. Resend, Webhooks, il webhook, Logs: risposte `200`.
4. Un POST senza firma a `/api/resend-webhook` deve rispondere `401`; senza variabili configurate `503`.
5. Nei log Vercel compaiono solo tipo evento, stato e un hash breve dell'id messaggio, mai indirizzi.

Se la riga resta `accepted`: controllare i log del webhook in Resend e la risposta (401 = secret errato; 500 = connessione database/ruolo).

## Rollback

1. Resend: eliminare (o disattivare) il webhook.
2. Vercel: rimuovere `WEBHOOK_DATABASE_URL` e `RESEND_WEBHOOK_SECRET` e rifare il deploy. L'invio dei preventivi continua a funzionare: se la tabella manca l'app risponde comunque "inviato" con `record: 'failed'`.
3. Database:
   ```sql
   DROP ROLE IF EXISTS myllo_webhook_login;
   ```
   poi eseguire `database/migrations/0002_quote_deliveries.down.sql` (elimina la tabella e tutti gli storici di invio).

## 0.0.4: cronologia, deduplica e brand (#60)

1. Applicare `database/migrations/0009_delivery_events.sql` (dopo 0004 e 0005), poi aggiornare la cache dello schema del Data API. Senza la migrazione il webhook e l'invio continuano a funzionare come prima.
2. Resend, Webhooks: agli eventi del passo 4 aggiungere `email.suppressed`.
3. Resend, Domains, `mail.tyave.com`: **Open tracking e Click tracking disattivati** (si configurano per dominio, non dal codice).
4. Facoltativo, solo quando l'area cliente è attiva: `MYLLO_CLIENT_LINKS=1` (e `PUBLIC_APP_URL` se diverso da `https://myllo.tyave.com`).
5. Verifica con un invio proprio: mittente «Impresa tramite Myllo», «Rispondi» va all'email dell'impresa, logo visibile, nessun pixel nel sorgente del messaggio.

Rollback del database: `0009_delivery_events.down.sql` (elimina la cronologia degli eventi).
