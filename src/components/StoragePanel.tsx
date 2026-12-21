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
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (confirming) previewRef.current?.focus();
    else if (restoreFocus.current) { restoreFocus.current = false; openerRef.current?.querySelector('button')?.focus(); }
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
      setMessage({ tone: 'ok', text: `Liberati ${formatBytes(done.bytes)} (${done.count} elementi). Le foto non ancora caricate non sono state toccate.` });
      restoreFocus.current = true;
      setConfirming(false);
      await load();
    } catch { setMessage({ tone: 'error', text: 'Pulizia non riuscita. Nessun dato è stato eliminato.' }); }
    finally { setBusy(false); }
  };

  if (failed || !report) return <Card title="Spazio sul dispositivo" data-testid="storage-panel"
    description={failed ? 'Impossibile leggere lo spazio locale in questo momento.' : 'Calcolo in corso…'} />;

  const { classification: c } = report;
  const est = summarizeEstimate(report.estimate);
  const plan = cleanupPlan(c, picked);
  const rows: { key: CleanupCategory; label: string; hint: string; count: number; bytes: number }[] = [
    { key: 'orphan', label: 'Dati inutilizzati', hint: 'Foto non più collegate ad alcun preventivo.', count: c.orphan.count, bytes: c.orphan.bytes },
    { key: 'rebuildable', label: 'Cache ricostruibile', hint: 'Foto dei render di preventivi già sincronizzati: si riscaricano dal server.', count: c.rebuildable.count, bytes: c.rebuildable.bytes },
  ];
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
            {est.level !== 'ok' && <InlineStatus tone="warning">Spazio quasi esaurito: libera i dati recuperabili prima di aggiungere altre foto.</InlineStatus>}
          </div>
        ) : <p className="settings-muted" data-testid="storage-no-estimate">Il browser non fornisce una stima dello spazio disponibile. Qui sotto trovi comunque cosa occupano le foto salvate su questo dispositivo.</p>}

        <div data-testid="storage-local-only">
          <p className="settings-subtitle">Originali solo su questo dispositivo: {formatBytes(c.localOnly.bytes)} ({c.localOnly.count})</p>
          <p className="settings-muted">Foto non ancora sincronizzate. La pulizia non le elimina mai.</p>
        </div>
        {c.blocked && <InlineStatus tone="warning">Alcune operazioni in coda non sono leggibili da questa versione: la pulizia è disattivata per proteggere i tuoi dati.</InlineStatus>}

        <fieldset className="settings-checks" disabled={c.blocked || busy}>
          <legend className="settings-subtitle">Dati liberabili</legend>
          {rows.map(row => (
            <label key={row.key} className="settings-check">
              <input type="checkbox" checked={picked.includes(row.key)} disabled={row.count === 0} onChange={() => toggle(row.key)} />
              <span><span className="settings-check__label">{row.label}: {formatBytes(row.bytes)} ({row.count})</span><span className="settings-muted">{row.hint}</span></span>
            </label>
          ))}
        </fieldset>

        {message && <InlineStatus tone={message.tone === 'error' ? 'danger' : 'success'} quiet={message.tone === 'ok'}>{message.text}</InlineStatus>}
        {confirming ? (
          <div role="group" aria-label="Conferma pulizia" className="settings-stack" data-testid="storage-preview">
            <p ref={previewRef} tabIndex={-1}>Anteprima: verranno eliminati {plan.count} elementi per circa {formatBytes(plan.bytes)}. Nessun originale non sincronizzato sarà toccato.</p>
            <div className="settings-logo__actions">
              <Button onClick={run} disabled={busy || plan.count === 0}>Conferma pulizia</Button>
              <Button variant="outline" onClick={() => { restoreFocus.current = true; setConfirming(false); }} disabled={busy}>Annulla</Button>
            </div>
          </div>
        ) : (
          <div ref={openerRef}><Button variant="outline" onClick={() => setConfirming(true)} disabled={c.blocked || plan.count === 0}>Anteprima pulizia</Button></div>
        )}
      </div>
    </Card>
  );
};
