import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, InlineStatus } from '../../components/ui';
import { cleanupPlan, formatBytes, summarizeEstimate, type CleanupCategory } from '../domain/storageUsage';
import { cleanupStorage, getStorageReport, type StorageReport } from '../services/offline';

export const StoragePanel: React.FC<{ userId: string }> = ({ userId }) => {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<CleanupCategory[]>(['orphan', 'rebuildable']);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLParagraphElement>(null);
  const openerRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (confirming) previewRef.current?.focus();
    else if (restoreFocus.current) { restoreFocus.current = false; (openerRef.current?.querySelector<HTMLElement>('button:not(:disabled)') ?? doneRef.current)?.focus(); }
  }, [confirming]);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    try { setReport(await getStorageReport(userId)); setFailed(false); } catch { setFailed(true); }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  const toggle = (key: CleanupCategory) => {
    setConfirming(false);
    setPicked(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  };
  const run = async () => {
    setBusy(true);
    try {
      const done = await cleanupStorage(picked, userId);
      setMessage({ tone: 'ok', text: `Liberati ${formatBytes(done.bytes)}. Le foto ancora da mettere online sono al loro posto.` });
      await load();
      restoreFocus.current = true;
      setConfirming(false); // the focus goes to the outcome when nothing is left to free
    } catch { setMessage({ tone: 'error', text: 'Pulizia non riuscita. Nessun dato è stato eliminato.' }); }
    finally { setBusy(false); }
  };

  if (failed || !report) return <Card title="Spazio sul dispositivo" data-testid="storage-panel"
    description={failed ? 'Impossibile leggere lo spazio locale in questo momento.' : 'Calcolo in corso…'} />;

  const { classification: c } = report;
  const est = summarizeEstimate(report.estimate);
  const plan = cleanupPlan(c, picked);
  const rows = [
    { key: 'orphan', label: 'Foto non più usate', hint: 'Non fanno più parte di nessun preventivo.', count: c.orphan.count, bytes: c.orphan.bytes },
    { key: 'rebuildable', label: 'Foto già salvate online', hint: 'Se servono di nuovo, Myllo le riscarica.', count: c.rebuildable.count, bytes: c.rebuildable.bytes },
  ].filter((row): row is { key: CleanupCategory; label: string; hint: string; count: number; bytes: number } => row.count > 0);
  const percent = Math.round(est.ratio * 100);
  return (
    <Card title="Spazio sul dispositivo" data-testid="storage-panel">
      <div className="settings-stack">
        {est.available ? (
          <div className="settings-storage">
            <p className="settings-muted" data-testid="storage-estimate">
              Usati {formatBytes(est.usage)} di {formatBytes(est.quota)} ({percent}%)
            </p>
            <div className="settings-meter" data-level={est.level} role="progressbar" aria-label="Spazio usato" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <div style={{ width: `${percent}%` }} />
            </div>
            {est.level !== 'ok' && <InlineStatus tone="warning">Spazio quasi esaurito: liberane un po’ prima di aggiungere altre foto.</InlineStatus>}
          </div>
        ) : <p className="settings-muted" data-testid="storage-no-estimate">Questo browser non dice quanto spazio resta. Qui sotto vedi quanto occupano le foto.</p>}

        {c.localOnly.count > 0 && <div data-testid="storage-local-only">
          <p className="settings-subtitle">Foto ancora da mettere online: {formatBytes(c.localOnly.bytes)} ({c.localOnly.count})</p>
          <p className="settings-muted">Per ora sono solo su questo dispositivo: la pulizia non le tocca mai.</p>
        </div>}
        {c.blocked && <InlineStatus tone="warning">Ci sono modifiche in attesa che questa versione non sa leggere: per proteggerle, la pulizia è ferma. Aggiorna Myllo.</InlineStatus>}

        {!rows.length && !message && <p className="settings-muted">Non c’è niente da liberare.</p>}
        {rows.length > 0 && <fieldset className="settings-checks" disabled={c.blocked || busy}>
          <legend className="settings-subtitle">Cosa puoi eliminare</legend>
          {rows.map(row => (
            <label key={row.key} className="settings-check">
              <input type="checkbox" checked={picked.includes(row.key)} disabled={row.count === 0} onChange={() => toggle(row.key)} />
              <span><span className="settings-check__label">{row.label}: {formatBytes(row.bytes)} ({row.count})</span><span className="settings-muted">{row.hint}</span></span>
            </label>
          ))}
        </fieldset>}

        {message && <div ref={doneRef} tabIndex={-1}><InlineStatus tone={message.tone === 'error' ? 'danger' : 'success'} quiet={message.tone === 'ok'}>{message.text}</InlineStatus></div>}
        {confirming ? (
          <div role="group" aria-label="Conferma pulizia" className="settings-stack" data-testid="storage-preview">
            <p ref={previewRef} tabIndex={-1}>{plan.count === 1 ? 'Verrà eliminata 1 foto' : `Verranno eliminate ${plan.count} foto`} da questo dispositivo, circa {formatBytes(plan.bytes)}. Quelle ancora da mettere online restano.</p>
            <div className="settings-logo__actions">
              <Button onClick={run} disabled={busy || plan.count === 0}>Libera spazio</Button>
              <Button variant="outline" onClick={() => { restoreFocus.current = true; setConfirming(false); }} disabled={busy}>Annulla</Button>
            </div>
          </div>
        ) : rows.length > 0 && (
          <div ref={openerRef}><Button variant="outline" onClick={() => setConfirming(true)} disabled={c.blocked || plan.count === 0}>Libera spazio…</Button></div>
        )}
      </div>
    </Card>
  );
};
