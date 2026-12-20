import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui';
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

  const card = 'settings-section';
  const heading = (
    <h2 id="storage-title">Spazio sul dispositivo</h2>
  );
  if (failed) return <section className={card} data-testid="storage-panel" aria-labelledby="storage-title">{heading}<p className="settings-muted">Impossibile leggere lo spazio locale in questo momento.</p></section>;
  if (!report) return <section className={card} data-testid="storage-panel" aria-labelledby="storage-title">{heading}<p className="settings-muted">Calcolo in corso…</p></section>;

  const { classification: c } = report;
  const est = summarizeEstimate(report.estimate);
  const plan = cleanupPlan(c, picked);
  const rows: { key: CleanupCategory; label: string; hint: string; count: number; bytes: number }[] = [
    { key: 'orphan', label: 'Dati inutilizzati', hint: 'Foto non più collegate ad alcun preventivo.', count: c.orphan.count, bytes: c.orphan.bytes },
    { key: 'rebuildable', label: 'Cache ricostruibile', hint: 'Foto dei render di preventivi già sincronizzati: si riscaricano dal server.', count: c.rebuildable.count, bytes: c.rebuildable.bytes },
  ];
  return (
    <section className={card} data-testid="storage-panel" aria-labelledby="storage-title">
      {heading}
      {est.available ? (
        <div>
          <p className="settings-muted" data-testid="storage-estimate">
            Usati {formatBytes(est.usage)} di {formatBytes(est.quota)} ({Math.round(est.ratio * 100)}%)
          </p>
          <div style={{ height: 8, marginTop: 8, borderRadius: 4, background: 'var(--soft)', overflow: 'hidden' }} role="progressbar" aria-label="Spazio usato" aria-valuenow={Math.round(est.ratio * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ height: '100%', background: est.level === 'ok' ? 'var(--ink)' : 'var(--accent)', width: `${Math.round(est.ratio * 100)}%` }} />
          </div>
          {est.level !== 'ok' && <p className="settings-error" role="status">Spazio quasi esaurito: libera i dati recuperabili prima di aggiungere altre foto.</p>}
        </div>
      ) : <p className="settings-muted" data-testid="storage-no-estimate">Il browser non fornisce una stima dello spazio disponibile. Qui sotto trovi comunque cosa occupano le foto salvate su questo dispositivo.</p>}

      <div className="settings-muted" style={{ border: '1px solid var(--rule)', borderRadius: 8, padding: 12 }} data-testid="storage-local-only">
        <p style={{ fontWeight: 600 }}>Originali solo su questo dispositivo: {formatBytes(c.localOnly.bytes)} ({c.localOnly.count})</p>
        <p className="settings-muted">Foto di riferimento e modifiche non ancora sincronizzate. Non vengono mai eliminate dalla pulizia.</p>
      </div>
      {c.blocked && <p className="settings-error" role="status">Alcune operazioni in coda non sono leggibili da questa versione: la pulizia è disattivata per proteggere i tuoi dati.</p>}

      <fieldset className="settings-section" style={{ border: 0, padding: 0 }} disabled={c.blocked || busy}>
        <legend>Dati liberabili</legend>
        {rows.map(row => (
          <label key={row.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <input type="checkbox" style={{ width: 20, minHeight: 20, marginTop: 2, padding: 0 }} checked={picked.includes(row.key)} disabled={row.count === 0} onChange={() => toggle(row.key)} />
            <span><span className="font-medium">{row.label}: {formatBytes(row.bytes)} ({row.count})</span><br /><span className="settings-muted">{row.hint}</span></span>
          </label>
        ))}
      </fieldset>

      {message && (message.tone === 'error'
        ? <p role="alert" className="settings-error">{message.text}</p>
        : <p role="status" className="settings-muted">{message.text}</p>)}
      {confirming ? (
        <div role="group" aria-label="Conferma pulizia" style={{ display: 'grid', gap: 12 }} data-testid="storage-preview">
          <p ref={previewRef} tabIndex={-1}>Anteprima: verranno eliminati {plan.count} elementi per circa {formatBytes(plan.bytes)}. Nessun originale non sincronizzato sarà toccato.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={run} disabled={busy || plan.count === 0}>Conferma pulizia</Button>
            <Button variant="outline" onClick={() => { restoreFocus.current = true; setConfirming(false); }} disabled={busy}>Annulla</Button>
          </div>
        </div>
      ) : (
        <div ref={openerRef}><Button variant="outline" onClick={() => setConfirming(true)} disabled={c.blocked || plan.count === 0}>Anteprima pulizia</Button></div>
      )}
    </section>
  );
};
