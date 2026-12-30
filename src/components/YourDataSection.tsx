import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { Button, Dialog, InlineStatus, TextField } from '../../components/ui';
import { useSession } from '../contexts/SessionContext';
import { useRole } from '../hooks/useRole';
import { closeAccount, CONFIRM_WORD, exportData, type ExportKind } from '../services/exportWorkspace';
import { saveTextFile } from '../utils/downloadCsv';
import '../styles/your-data.css';

export interface YourDataViewProps {
  /** Titolare: may export. */
  isOwner: boolean;
  /** Working in someone else's impresa: it cannot be closed from here. */
  shared: boolean;
  /** No public policy page exists yet: without an address the link is not shown. */
  privacyUrl?: string;
  onExport: (kind: ExportKind) => Promise<void>;
  onCloseAccount: () => Promise<void>;
  /** Other data topics, after the export (the agreement). */
  children?: ReactNode;
}

const EXPORTS: readonly { kind: ExportKind; label: string; text: string }[] = [
  { kind: 'clients_csv', label: 'Clienti (CSV)', text: 'La rubrica, da aprire con Excel.' },
  { kind: 'quotes_csv', label: 'Riepilogo preventivi (CSV)', text: 'Un preventivo per riga, con cliente e importo.' },
  { kind: 'full_json', label: 'Tutti i dati (JSON)', text: 'Una copia completa, per archivio o assistenza.' },
];

const message = (error: unknown) => error instanceof Error ? error.message : 'Operazione non riuscita. Controlla la connessione e riprova.';

/** «I tuoi dati» (#63): what is kept, the export and an honest «Chiudi account». */
export function YourDataView({ isOwner, shared, privacyUrl, onExport, onCloseAccount, children }: YourDataViewProps) {
  const [busy, setBusy] = useState<ExportKind | 'close' | ''>('');
  const [exported, setExported] = useState('');
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const [typed, setTyped] = useState('');

  const runExport = async (kind: ExportKind, label: string) => {
    setBusy(kind); setError(''); setExported('');
    try { await onExport(kind); setExported(`${label}: file pronto nei download.`); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(''); }
  };
  const confirmed = typed.trim().toUpperCase() === CONFIRM_WORD;
  const close = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!confirmed || busy) return;
    setBusy('close'); setError('');
    try { await onCloseAccount(); }
    catch (failure) { setError(message(failure)); setBusy(''); }
  };

  return <>
    <section aria-labelledby="export-title">
      <h2 id="export-title">Scarica una copia</h2>
      {isOwner ? <>
        <ul className="your-data__exports">
          {EXPORTS.map(item => <li key={item.kind}>
            <span><strong>{item.label}</strong><span className="your-data__muted">{item.text}</span></span>
            <Button variant="outline" loading={busy === item.kind} disabled={!!busy} aria-label={`Scarica ${item.label}`}
              iconStart={<Download size={18} aria-hidden="true" />} onClick={() => void runExport(item.kind, item.label)}>Scarica</Button>
          </li>)}
        </ul>
        <details className="your-data__more">
          <summary>Cosa c’è in «Tutti i dati»</summary>
          <p className="your-data__muted">Clienti, preventivi (anche quelli in Eliminati), impostazioni, listino e modelli. Non contiene i file delle foto private e dei PDF, le versioni inviate, le risposte dei clienti e il registro degli invii.</p>
        </details>
        <p className="your-data__muted">I file contengono dati dei clienti: conservali con cura.</p>
      </> : <p>Solo il Titolare dell’impresa può esportare i dati.</p>}
      {exported && <InlineStatus tone="success">{exported}</InlineStatus>}
      {error && !closing && <InlineStatus tone="danger">{error}</InlineStatus>}
    </section>

    {children}

    <section aria-labelledby="your-data-title">
      <h2 id="your-data-title">Privacy</h2>
      <p>I dati sono nel nostro database e nell’archivio privato delle foto. Una copia resta su questo dispositivo per lavorare senza rete.</p>
      <details className="your-data__more">
        <summary>Cosa conserviamo</summary>
        <ul>
          <li>I clienti: nome, contatti, indirizzo, P.IVA o codice fiscale.</li>
          <li>I preventivi, le versioni che hai inviato, le foto e le risposte dei clienti.</li>
          <li>I dati dell’impresa (logo, IBAN, condizioni), il listino e i modelli.</li>
          <li>Il registro degli invii email (non l’indirizzo del destinatario) e delle operazioni sull’impresa.</li>
        </ul>
        <p className="your-data__muted">Le email partono tramite il servizio Resend.</p>
      </details>
      {privacyUrl
        ? <p><a href={privacyUrl} target="_blank" rel="noreferrer">Informativa sulla privacy</a></p>
        : <p className="your-data__muted">L’informativa sulla privacy definitiva è in preparazione.</p>}
    </section>

    {isOwner && !shared && <section className="your-data__closing" aria-labelledby="close-title">
      <h2 id="close-title">Chiudi account</h2>
      <p>Elimina per sempre clienti, preventivi, versioni inviate, listino, modelli e impostazioni di questa impresa. Non si può annullare: prima scarica ciò che ti serve.</p>
      <div className="your-data__actions">
        <Button variant="danger" iconStart={<Trash2 size={18} aria-hidden="true" />} disabled={!!busy}
          onClick={() => { setTyped(''); setError(''); setClosing(true); }}>Chiudi account…</Button>
      </div>
    </section>}

    {closing && <Dialog open role="alertdialog" title="Chiudere l’account?" dismissible={busy !== 'close'} onClose={() => setClosing(false)}
      footer={<>
        <Button variant="outline" disabled={busy === 'close'} onClick={() => setClosing(false)}>Annulla</Button>
        <Button variant="danger-solid" loading={busy === 'close'} disabled={!confirmed} onClick={() => void close()}>Elimina tutto</Button>
      </>}>
      <div className="your-data">
        <ul>
          <li>I dati vengono eliminati subito dal database; i collaboratori perdono l’accesso e i link inviati ai clienti smettono di funzionare.</li>
          <li>I file delle foto non sono più accessibili; la loro rimozione dall’archivio avviene con una pulizia successiva.</li>
          <li>Le copie di sicurezza non si cancellano subito: spariscono alla loro scadenza.</li>
          <li>Resta un registro tecnico dell’operazione, senza dati dei clienti.</li>
          <li>L’accesso con la tua email non viene eliminato: rientrando troveresti un archivio vuoto.</li>
          <li>Esci da Myllo anche sugli altri dispositivi: le loro modifiche non sincronizzate potrebbero ricreare dei dati.</li>
        </ul>
        <form onSubmit={close} noValidate>
          <TextField label={`Scrivi ${CONFIRM_WORD} per confermare`} value={typed} autoComplete="off" autoCapitalize="characters"
            onChange={event => setTyped(event.target.value)} />
        </form>
        {error && <InlineStatus tone="danger">{error}</InlineStatus>}
      </div>
    </Dialog>}
  </>;
}

/** Connected section: mount it wherever «I tuoi dati» belongs. */
export function YourDataSection({ privacyUrl, children }: { privacyUrl?: string; children?: ReactNode }) {
  const { userId, signOut } = useSession();
  const { isOwner, shared } = useRole();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    // Sign out reloads the app; if the server cannot be reached, reload anyway.
    void signOut().catch(() => window.location.replace(window.location.pathname));
  }, [leaving, signOut]);
  if (!userId) return null;
  return <YourDataView isOwner={isOwner} shared={shared} privacyUrl={privacyUrl}
    onExport={async kind => { const file = await exportData(userId, kind); saveTextFile(file.filename, file.text, file.type); }}
    onCloseAccount={async () => { await closeAccount(userId); setLeaving(true); }}>{children}</YourDataView>;
}

export default YourDataSection;
