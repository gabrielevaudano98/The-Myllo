import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { RotateCcw, Trash2 } from 'lucide-react';
import { BackLink } from '../components/BackLink';
import { ConfirmationModal } from '../components/ConfirmationModal';
import { Button, Card, EmptyState, InlineStatus } from '../../components/ui';
import type { ClientInfo } from '../../types';
import * as offline from '../services/offline';
import { getServerFeatures } from '../services/db';
import { fetchServerTrash } from '../services/archiveSnapshot';
import { logger } from '../services/logger';
import { quoteLabel } from '../domain/quote';
import { emptyTrashConfirmation, purgeClientConfirmation, purgeQuoteConfirmation, trashExpiryLabel, TRASH_RETENTION_DAYS } from '../domain/trash';
import '../styles/settings.css';

interface Props {
  userId: string | null;
  /** Customers currently in the archive: a quote can be restored only under a live customer. */
  liveClients: ClientInfo[];
  onBack: () => void;
}

type Schema = 'unknown' | 'trash' | 'baseline';
type Confirm = { title: string; message: string; details?: string[]; confirmLabel: string; run: () => Promise<void> } | null;

const EMPTY: offline.TrashView = { clients: [], quotes: [] };

/**
 * "Eliminati" (#50): customers and quotes deleted in the last 30 days, with
 * restore and a controlled permanent deletion. Reads the device copy first (so
 * it works offline); when online and nothing trash-related is still queued it
 * replaces that copy with the server's. Every action goes through the outbox.
 */
export const TrashScreen: React.FC<Props> = ({ userId, liveClients, onBack }) => {
  const [view, setView] = useState<offline.TrashView>(EMPTY);
  const [schema, setSchema] = useState<Schema>(() => offline.serverKeepsTrash() ? 'trash' : 'unknown');
  const [refresh, setRefresh] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const loadLocal = useCallback(async () => {
    if (!userId) return;
    try {
      const next = await offline.getTrash(userId);
      if (mounted.current) setView(next);
    } catch (error) { logger.warn('trash.local_read_failed', { error }); }
  }, [userId]);

  const loadServer = useCallback(async () => {
    if (!userId || !navigator.onLine) return;
    setRefresh('loading');
    try {
      const features = await getServerFeatures(userId);
      if (!mounted.current) return;
      setSchema(features.trash ? 'trash' : 'baseline');
      if (features.trash && !(await offline.hasPendingTrashOperations(userId))) {
        const server = await fetchServerTrash(userId);
        if (server) await offline.replaceTrash(server, userId);
      }
      await loadLocal();
      if (mounted.current) setRefresh('idle');
    } catch (error) {
      logger.warn('trash.server_read_failed', { error });
      if (mounted.current) setRefresh('failed');
    }
  }, [loadLocal, userId]);

  useEffect(() => {
    void loadLocal().then(loadServer);
    const onQueue = () => { void loadLocal(); };
    const onOnline = () => { void loadServer(); };
    window.addEventListener('myllo:queue', onQueue);
    window.addEventListener('online', onOnline);
    return () => { window.removeEventListener('myllo:queue', onQueue); window.removeEventListener('online', onOnline); };
  }, [loadLocal, loadServer]);

  const live = new Set(liveClients.map(c => c.id));
  const sync = () => { if (userId && navigator.onLine) offline.scheduleSync(userId); };
  const act = async (task: () => Promise<void>, failure: string) => {
    if (!userId || busy) return;
    setBusy(true);
    try { await task(); sync(); await loadLocal(); }
    catch (error) {
      logger.warn('trash.action_failed', { error });
      toast.error(error instanceof offline.ClientMissingError ? 'Ripristina prima il cliente di questo preventivo.'
        : error instanceof offline.TrashItemMissingError ? error.message : failure, { id: 'trash-action', duration: 8000 });
    } finally { if (mounted.current) setBusy(false); }
  };

  const restoreClient = (id: string, name: string) => act(async () => {
    await offline.stageRestoreClient(id, userId!);
    toast.success(`Cliente “${name}” ripristinato.`, { id: `restored-${id}` });
  }, 'Ripristino non riuscito. Riprova.');
  const restoreQuote = (id: string, label: string) => act(async () => {
    await offline.stageRestoreQuote(id, userId!);
    toast.success(`Preventivo ${label} ripristinato.`, { id: `restored-${id}` });
  }, 'Ripristino non riuscito. Riprova.');
  const ask = (c: Omit<NonNullable<Confirm>, 'run'>, items: { clients?: string[]; quotes?: string[] }, done: string) =>
    setConfirm({ ...c, run: () => act(async () => { await offline.stagePurge(items, userId!); toast.success(done, { id: 'trash-purged' }); }, 'Eliminazione non riuscita. Riprova.') });

  const total = view.clients.length + view.quotes.length;
  const offlineNote = !navigator.onLine;

  return <div className="settings-page trash-page" data-testid="trash-page">
    <div className="settings-head">
      <BackLink label="Impostazioni" onClick={onBack} />
      <h1>Eliminati</h1>
      <p className="settings-muted">I clienti e i preventivi eliminati restano qui {TRASH_RETENTION_DAYS} giorni: puoi ripristinarli o eliminarli definitivamente. Poi vengono eliminati per sempre.</p>
    </div>

    {schema === 'baseline' && <InlineStatus tone="info" title="Eliminati non ancora attivo">
      Su questo archivio le eliminazioni diventano definitive dopo i pochi secondi in cui puoi annullare. Il ripristino sarà disponibile dopo l’aggiornamento del server.
    </InlineStatus>}
    {offlineNote && <InlineStatus tone="warning" quiet>Sei offline: ripristini ed eliminazioni vengono salvati sul dispositivo e inviati al ritorno della connessione.</InlineStatus>}
    {refresh === 'failed' && <InlineStatus tone="warning" action={<Button variant="outline" onClick={() => void loadServer()}>Riprova</Button>}>
      Non riesco a leggere gli Eliminati dal server: vedi la copia sul dispositivo.
    </InlineStatus>}

    {total === 0 ? <EmptyState icon={<Trash2 size={24} />} title="Nessun elemento eliminato"
      description={refresh === 'loading' ? 'Aggiornamento in corso…' : 'Quando elimini un cliente o un preventivo lo trovi qui.'} /> : <>
      {view.clients.length > 0 && <Card title="Clienti" headingLevel={2} description="Con i preventivi eliminati insieme a loro.">
        <ul className="settings-list" aria-label="Clienti eliminati">
          {view.clients.map(c => <li key={c.info.id} data-testid="trash-client">
            <div className="settings-stack" style={{ gap: 'var(--space-1)' }}>
              <strong>{c.info.name || 'Cliente senza nome'}</strong>
              <span className="settings-muted">{c.quotes.length === 1 ? '1 preventivo' : `${c.quotes.length} preventivi`} · {trashExpiryLabel(c.deletedAt)}</span>
            </div>
            <div className="settings-row">
              <Button variant="outline" disabled={busy} iconStart={<RotateCcw size={17} aria-hidden />}
                aria-label={`Ripristina ${c.info.name}`} onClick={() => void restoreClient(c.info.id, c.info.name)}>Ripristina</Button>
              <Button variant="ghost" disabled={busy} aria-label={`Elimina definitivamente ${c.info.name}`}
                onClick={() => ask(purgeClientConfirmation(c.info.name, c.quotes), { clients: [c.info.id] }, `Cliente “${c.info.name}” eliminato definitivamente.`)}>Elimina definitivamente</Button>
            </div>
          </li>)}
        </ul>
      </Card>}
      {view.quotes.length > 0 && <Card title="Preventivi" headingLevel={2}>
        <ul className="settings-list" aria-label="Preventivi eliminati">
          {view.quotes.map(q => {
            const label = quoteLabel(q.quote);
            const orphan = !live.has(q.clientId);
            return <li key={q.quote.id} data-testid="trash-quote">
              <div className="settings-stack" style={{ gap: 'var(--space-1)' }}>
                <strong>Preventivo {label}{q.quote.subject ? ` · ${q.quote.subject}` : ''}</strong>
                <span className="settings-muted">{q.clientName || 'Cliente'} · {trashExpiryLabel(q.deletedAt)}{orphan ? ' · ripristina prima il cliente' : ''}</span>
              </div>
              <div className="settings-row">
                <Button variant="outline" disabled={busy || orphan} iconStart={<RotateCcw size={17} aria-hidden />}
                  aria-label={`Ripristina preventivo ${label}`} onClick={() => void restoreQuote(q.quote.id, label)}>Ripristina</Button>
                <Button variant="ghost" disabled={busy} aria-label={`Elimina definitivamente preventivo ${label}`}
                  onClick={() => ask(purgeQuoteConfirmation(q.quote, q.clientName), { quotes: [q.quote.id] }, `Preventivo ${label} eliminato definitivamente.`)}>Elimina definitivamente</Button>
              </div>
            </li>;
          })}
        </ul>
      </Card>}
      <div className="settings-row">
        <Button variant="danger" disabled={busy} iconStart={<Trash2 size={17} aria-hidden />}
          onClick={() => ask(emptyTrashConfirmation(view.clients.length, view.quotes.length),
            { clients: view.clients.map(c => c.info.id), quotes: view.quotes.map(q => q.quote.id) }, 'Eliminati svuotati.')}>Svuota Eliminati</Button>
      </div>
    </>}

    <ConfirmationModal
      isOpen={!!confirm}
      title={confirm?.title ?? ''}
      message={confirm?.message ?? ''}
      details={confirm?.details}
      confirmLabel={confirm?.confirmLabel}
      isDanger
      onConfirm={async () => { const run = confirm?.run; setConfirm(null); await run?.(); }}
      onCancel={() => setConfirm(null)}
    />
  </div>;
};
