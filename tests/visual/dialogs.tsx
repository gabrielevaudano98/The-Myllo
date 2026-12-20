import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfirmationModal } from '../../src/components/ConfirmationModal';
import { ModuleLeaveDialog } from '../../src/components/ModuleLeaveDialog';
import { LightCopyDialog } from '../../src/components/LightCopyDialog';
import { NewQuoteDialog } from '../../src/components/NewQuoteDialog';
import '../../src/index.css';
import '../../src/styles/workspace.css';

// Every app dialog on the one shared primitive, with synthetic data and no network (#51).
// ?busy keeps the light-copy dialog in its "sending" state (Esc must be ignored); &theme=dark.
const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');
const clients = [{ info: { id: 'c1', name: 'Maria Rossi', city: 'Torino', phone: '+39 000 1234567', email: 'maria@example.invalid' }, quotes: [] }] as never;

function Fixture() {
  const [open, setOpen] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const close = (what: string) => () => { setOpen(''); setLog(l => [...l, what]); };
  return <main className="studio workspace">
    <button onClick={() => setOpen('confirm')}>Apri eliminazione</button>
    <button onClick={() => setOpen('leave')}>Apri modulo</button>
    <button onClick={() => setOpen('light')}>Apri copia leggera</button>
    <button onClick={() => setOpen('new')}>Apri nuovo preventivo</button>
    <button onClick={() => document.documentElement.classList.toggle('dark')}>Cambia tema</button>
    <output data-testid="log">{log.join(',')}</output>
    <ConfirmationModal isOpen={open === 'confirm'} title="Eliminare “Cucina”?" message="La stanza verrà rimossa dal preventivo." confirmLabel="Elimina stanza" isDanger
      onConfirm={close('confirm')} onCancel={close('cancel')} />
    <ModuleLeaveDialog isOpen={open === 'leave'} canSave onSave={close('save')} onDiscard={close('discard')} onContinue={close('continue')} />
    {open === 'light' && <LightCopyDialog originalBase64Length={9_000_000} base64Length={3_000_000} imageCount={4}
      previewUrl="data:application/pdf;base64,JVBERi0=" recipient="cliente@example.com" busy={params.has('busy')} onConfirm={close('send')} onCancel={close('cancel')} />}
    <NewQuoteDialog open={open === 'new'} clients={clients} onClose={close('close')} onCreate={async () => { close('create')(); }} />
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
