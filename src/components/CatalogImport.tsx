import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button, InlineStatus } from '../../components/ui';
import { decodeCsv } from '../domain/csv';
import { importTemplateCsv, previewImport, priceLabel, type CatalogDraft, type CatalogImportPreview } from '../domain/catalog';
import { downloadCsv } from '../utils/downloadCsv';
import type { CatalogItem } from '../../types';
import '../styles/catalog.css';

/** «Importa da Excel o CSV» (#53, #65): choose a file, check the preview, then import the valid rows. */
export interface CatalogImportProps {
  existing: readonly CatalogItem[];
  onImport: (drafts: CatalogDraft[]) => Promise<void>;
  onClose: () => void;
}

const MAX_BYTES = 2_000_000;
const PREVIEW_ROWS = 5;

export function CatalogImport({ existing, onImport, onClose }: CatalogImportProps) {
  const [preview, setPreview] = useState<CatalogImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  const read = async (file: File | undefined) => {
    setDone(null); setFailed(false); setPreview(null);
    if (!file) return;
    const problem = (fileError: string) => setPreview({ rows: [], errors: [], fileError });
    if (file.size > MAX_BYTES) return problem('Il file è troppo grande (massimo 2 MB).');
    const bytes = new Uint8Array(await file.arrayBuffer());
    // .xlsx and .xls are not text.
    if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) {
      return problem('Questo è un file Excel. In Excel scegli «Salva con nome» e il formato CSV, poi riprova.');
    }
    setPreview(previewImport(decodeCsv(bytes), existing));
  };

  const run = async () => {
    if (!preview?.rows.length) return;
    setBusy(true); setFailed(false);
    try { await onImport(preview.rows.map(row => row.draft)); setDone(preview.rows.length); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  };

  return (
    <div className="catalog__preview">
      <p className="catalog__muted">Servono le colonne Nome, Unità e Prezzo. Categoria, Costo e Note sono facoltative.</p>
      <Button variant="ghost" iconStart={<Download size={18} aria-hidden="true" />} onClick={() => downloadCsv('modello-listino.csv', importTemplateCsv())}>Scarica modello</Button>
      <label className="catalog__muted">
        File CSV
        <input className="catalog__file" type="file" accept=".csv,.txt,text/csv" disabled={busy}
          onChange={event => { void read(event.target.files?.[0]); }} />
      </label>
      {preview?.fileError && <InlineStatus tone="danger">{preview.fileError}</InlineStatus>}
      {preview && !preview.fileError && (
        <>
          <p role="status">
            {done !== null ? `${done} importate` : `${preview.rows.length} da importare`}
            {preview.errors.length ? `, ${preview.errors.length} saltate` : ''}
          </p>
          {preview.rows.length > 0 && done === null && (
            <div className="catalog__table" tabIndex={0} role="region" aria-label="Anteprima delle prime righe">
              <table>
                <thead><tr><th>Nome</th><th className="num">Prezzo</th></tr></thead>
                <tbody>
                  {preview.rows.slice(0, PREVIEW_ROWS).map(row => (
                    <tr key={row.line}><td>{row.draft.name}</td><td className="num">{priceLabel(row.draft.priceCents, row.draft.unit)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {preview.errors.length > 0 && (
            <>
              <h3>Righe saltate</h3>
              <ul>{preview.errors.map(error => <li key={error.line}>Riga {error.line}{error.name ? ` (${error.name})` : ''}: {error.message}</li>)}</ul>
            </>
          )}
        </>
      )}
      {failed && <InlineStatus tone="danger">Importazione non riuscita. Riprova: le voci già salvate non vengono duplicate.</InlineStatus>}
      <div className="catalog__actions">
        <Button variant="outline" onClick={onClose} disabled={busy}>{done !== null ? 'Chiudi' : 'Annulla'}</Button>
        {done === null && !!preview?.rows.length && <Button loading={busy} onClick={() => { void run(); }}>Importa {preview.rows.length} voci</Button>}
      </div>
    </div>
  );
}

export default CatalogImport;
