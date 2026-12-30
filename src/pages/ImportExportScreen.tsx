import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { BookUser, Download, FileUp } from 'lucide-react';
import { Button, InlineStatus, Select } from '../../components/ui';
import { BackLink } from '../components/BackLink';
import { YourDataSection } from '../components/YourDataSection';
import { useSession } from '../contexts/SessionContext';
import { useRole } from '../hooks/useRole';
import * as offline from '../services/offline';
import { stageClientImport } from '../services/outbox/importOps';
import { toCsv } from '../domain/csv';
import {
  autoMap, buildPreview, CLIENT_CSV_HEADERS, clientCsvRow, IMPORT_FIELDS, planImport, readImportFile, tableOf,
  type ClientChange, type DuplicateChoice, type ImportField, type ImportMapping, type ImportRead, type ImportTable,
} from '../domain/clientImport';
import { downloadCsv } from '../utils/downloadCsv';
import { importWithRetry } from '../services/chunkRecovery';
import type { ClientInfo, CompanySettings } from '../../types';
import '../styles/your-data.css';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const PREVIEW_ROWS = 5;
const LISTED_PROBLEMS = 50;
const REASON_LABEL = { phone: 'telefono', email: 'email', name: 'nome' } as const;
const CHOICES: { value: DuplicateChoice; label: string }[] = [
  { value: 'skip', label: 'Salta' },
  { value: 'merge', label: 'Completa i campi vuoti' },
  { value: 'create', label: 'Importa comunque' },
];

// ---- Address book (Contact Picker API: Chrome on Android) --------------------

interface PickedContact { name?: string[]; tel?: string[]; email?: string[]; address?: { addressLine?: string[]; city?: string; postalCode?: string; region?: string }[] }
interface ContactsManager { getProperties(): Promise<string[]>; select(properties: string[], options: { multiple: boolean }): Promise<PickedContact[]> }

const contactsManager = (): ContactsManager | null => {
  const contacts = (globalThis.navigator as Navigator & { contacts?: ContactsManager } | undefined)?.contacts;
  return contacts && 'ContactsManager' in globalThis && typeof contacts.select === 'function' ? contacts : null;
};

async function pickContacts(manager: ContactsManager): Promise<string[][]> {
  const available = await manager.getProperties();
  const picked = await manager.select(['name', 'tel', 'email', 'address'].filter(p => available.includes(p)), { multiple: true });
  return picked.map(c => {
    const address = c.address?.[0];
    return clientCsvRow({
      name: c.name?.[0], phone: c.tel?.[0], email: c.email?.[0], address: address?.addressLine?.join(' '),
      city: address?.city, zip: address?.postalCode, province: address?.region, taxId: '',
    }).map(value => String(value ?? ''));
  });
}

// ---- Import ------------------------------------------------------------------

export interface ImportViewProps {
  /** Null while the saved customers are being read. */
  existing: readonly ClientInfo[] | null;
  onImport: (changes: ClientChange[]) => Promise<void>;
}

export function ImportView({ existing, onImport }: ImportViewProps) {
  const [table, setTable] = useState<ImportTable | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [choices, setChoices] = useState<Record<number, DuplicateChoice>>({});
  const [fileError, setFileError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [failed, setFailed] = useState(false);
  // Frozen at reading time: after the import the new customers must not count as duplicates of themselves.
  const [known, setKnown] = useState<readonly ClientInfo[]>([]);
  const manager = contactsManager();

  const rows = useMemo(() => table ? buildPreview(table, mapping, known) : [], [table, mapping, known]);
  const plan = useMemo(() => planImport(rows, choices, known), [rows, choices, known]);
  const duplicates = rows.filter(row => row.duplicate);
  const invalid = rows.filter(row => row.errors.length);

  const show = (read: ImportRead) => {
    setDone(''); setFailed(false); setChoices({}); setKnown(existing ?? []);
    if ('fileError' in read) { setTable(null); setFileError(read.fileError); return; }
    setFileError(''); setTable(read.table); setMapping(autoMap(read.table.headers));
  };
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    try { show(readImportFile(new Uint8Array(await file.arrayBuffer()))); }
    catch { show({ fileError: 'Non riesco a leggere il file. Non è stato importato nulla.' }); }
  };
  const fromContacts = async () => {
    if (!manager) return;
    try {
      const picked = await pickContacts(manager);
      if (picked.length) show(tableOf([[...CLIENT_CSV_HEADERS], ...picked]));
    } catch { show({ fileError: 'La rubrica non è disponibile. Puoi importare un file CSV.' }); }
  };
  const run = async () => {
    setBusy(true); setFailed(false);
    try {
      await onImport(plan.changes);
      setDone(`${count(plan.created, 'nuovo cliente', 'nuovi clienti')}, ${count(plan.merged, 'completato', 'completati')}, ${count(plan.skipped, 'riga saltata', 'righe saltate')}.`);
      setTable(null);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };

  return <section aria-labelledby="import-title">
    <h2 id="import-title">Importa i clienti</h2>
    <p className="your-data__muted">Da un file CSV (anche salvato da Excel). Serve almeno il nome. Prima di salvare vedi un’anteprima.</p>
    <div className="your-data__actions">
      <label className="myllo-button myllo-button--outline your-data__pick" data-disabled={!existing || busy || undefined}>
        <FileUp size={18} aria-hidden="true" /> Scegli il file CSV
        <input type="file" accept=".csv,.txt,text/csv" disabled={!existing || busy}
          onChange={event => { void readFile(event.target.files?.[0]); event.target.value = ''; }} />
      </label>
      {manager && <Button variant="outline" iconStart={<BookUser size={18} aria-hidden="true" />} disabled={!existing || busy}
        onClick={() => void fromContacts()}>Scegli dalla rubrica</Button>}
      <Button variant="ghost" iconStart={<Download size={18} aria-hidden="true" />}
        onClick={() => downloadCsv('modello-clienti.csv', toCsv([CLIENT_CSV_HEADERS]))}>Scarica modello</Button>
    </div>
    {fileError && <InlineStatus tone="danger">{fileError}</InlineStatus>}
    {done && <InlineStatus tone="success">Importazione completata: {done}</InlineStatus>}

    {table && <>
      <h3>Colonne</h3>
      <div className="your-data__columns">
        {IMPORT_FIELDS.map(field => <Select key={field.id} label={field.label} value={mapping[field.id] ?? ''} disabled={busy}
          onChange={event => {
            const value = event.target.value;
            setChoices({});
            setMapping(current => ({ ...current, [field.id]: value === '' ? undefined : Number(value) }) as Partial<Record<ImportField, number>>);
          }}>
          <option value="">Non importare</option>
          {table.headers.map((header, index) => <option key={index} value={index}>{header || `Colonna ${index + 1}`}</option>)}
        </Select>)}
      </div>

      <h3>Anteprima</h3>
      <p role="status">{plan.created} da creare, {plan.merged} da completare, {plan.skipped} da saltare</p>
      <ul>
        {rows.slice(0, PREVIEW_ROWS).map(row => <li key={row.line}>
          {[row.draft.name || '(senza nome)', row.draft.phone, row.draft.email, row.draft.city].filter(Boolean).join(' · ')}
        </li>)}
      </ul>

      {duplicates.length > 0 && <>
        <h3>Possibili doppioni ({duplicates.length})</h3>
        <Select label="Scelta per tutti i doppioni" value="" disabled={busy} onChange={event => {
          const choice = event.target.value as DuplicateChoice;
          if (choice) setChoices(Object.fromEntries(duplicates.map(row => [row.line, choice])));
        }}>
          <option value="">Scegli…</option>
          {CHOICES.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </Select>
        <ul className="your-data__duplicates">
          {duplicates.slice(0, LISTED_PROBLEMS).map(row => <li key={row.line}>
            <Select label={`Riga ${row.line}: ${row.draft.name}`} disabled={busy} value={choices[row.line] ?? 'skip'}
              hint={`Stesso ${row.duplicate!.reasons.map(r => REASON_LABEL[r]).join(', ')} di ${row.duplicate!.id ? `«${row.duplicate!.name}», già in archivio` : `riga ${row.duplicate!.line} del file`}`}
              options={CHOICES}
              onChange={event => setChoices(current => ({ ...current, [row.line]: event.target.value as DuplicateChoice }))} />
          </li>)}
        </ul>
        {duplicates.length > LISTED_PROBLEMS && <p className="your-data__muted">Per gli altri {duplicates.length - LISTED_PROBLEMS} vale la scelta per tutti (se non scegli, vengono saltati).</p>}
      </>}

      {invalid.length > 0 && <>
        <h3>Righe con errori ({invalid.length}), non verranno importate</h3>
        <ul>{invalid.slice(0, LISTED_PROBLEMS).map(row => <li key={row.line}>Riga {row.line}{row.draft.name ? ` (${row.draft.name})` : ''}: {row.errors.join(', ')}</li>)}</ul>
        {invalid.length > LISTED_PROBLEMS && <p className="your-data__muted">E altre {invalid.length - LISTED_PROBLEMS}.</p>}
      </>}

      {failed && <InlineStatus tone="danger">Importazione non riuscita: non è stato salvato nulla. Controlla lo spazio sul dispositivo e riprova.</InlineStatus>}
      <div className="your-data__actions">
        <Button variant="outline" disabled={busy} onClick={() => setTable(null)}>Annulla</Button>
        {plan.changes.length > 0 && <Button loading={busy} onClick={() => void run()}>Importa {count(plan.changes.length, 'cliente', 'clienti')}</Button>}
      </div>
    </>}
  </section>;
}

const DataAgreementSection = lazy(() => importWithRetry(() => import('../components/DataAgreement')).then(m => ({ default: m.DataAgreementSection })));

export const ImportExportScreen: React.FC<{ onBack: () => void; backLabel?: string; company?: CompanySettings }> = ({ onBack, backLabel = 'Impostazioni', company }) => {
  const { userId, workspaceId } = useSession();
  const { isOwner } = useRole();
  const [existing, setExisting] = useState<ClientInfo[] | null>(null);
  const [unreadable, setUnreadable] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setExisting((await offline.getAllClientsWithQuotes(userId)).map(client => client.info));
      setUnreadable(false);
    } catch { setUnreadable(true); }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  return <div className="your-data">
    <BackLink label={backLabel} onClick={onBack} />
    <h1>Importa, esporta e privacy</h1>
    {isOwner ? <>
      {unreadable && <InlineStatus tone="danger" action={<Button variant="outline" onClick={() => void load()}>Riprova</Button>}>Non riesco a leggere l’archivio su questo dispositivo.</InlineStatus>}
      <ImportView existing={existing} onImport={async changes => { await stageClientImport(changes, userId!); await load(); }} />
    </> : <InlineStatus tone="info">Solo il Titolare dell’impresa può importare i clienti.</InlineStatus>}
    <YourDataSection>
      {company && workspaceId && <Suspense fallback={null}><DataAgreementSection workspaceId={workspaceId} company={company} isOwner={isOwner} /></Suspense>}
    </YourDataSection>
  </div>;
};

export default ImportExportScreen;
