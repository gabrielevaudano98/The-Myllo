import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Plus, Trash2, Phone, Users } from 'lucide-react';
import '../../src/index.css';
import { Button, Card, Dialog, EmptyState, IconButton, InlineStatus, Menu, SegmentedControl, Select, Skeleton, TextField } from '../../components/ui';

// Living gallery of the #36 primitives with synthetic content only. ?theme=dark for the dark tokens.
document.documentElement.classList.toggle('dark', new URLSearchParams(location.search).get('theme') === 'dark');

function Gallery() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'persona' | 'azienda'>('persona');
  const [area, setArea] = useState('12,5');
  const [log, setLog] = useState<string[]>([]);
  const note = (entry: string) => setLog(items => [...items, entry]);
  return (
    <main className="workspace-main" style={{ display: 'grid', gap: 24, maxWidth: 720 }}>
      <h1 style={{ font: '400 var(--text-headline)/1.1 var(--font-display)' }}>Primitivi</h1>
      <Card title="Azioni" description="Una sola primaria per vista." actions={<Menu label="Altre azioni per Cliente Demo" items={[
        { id: 'call', label: 'Chiama', icon: <Phone size={18} />, onSelect: () => note('call') },
        { id: 'delete', label: 'Elimina cliente', icon: <Trash2 size={18} />, tone: 'danger', separated: true, onSelect: () => note('delete') },
      ]} />}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <Button iconStart={<Plus size={18} />} onClick={() => setOpen(true)}>Apri dialogo</Button>
          <Button variant="outline">Secondaria</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Elimina</Button>
          <Button loading>Salvataggio…</Button>
          <IconButton label="Rimuovi riga" icon={<Trash2 size={20} />} variant="outline" />
        </div>
      </Card>
      <Card title="Campi">
        <div style={{ display: 'grid', gap: 16 }}>
          <SegmentedControl label="Tipo cliente" value={kind} onChange={setKind} options={[{ value: 'persona', label: 'Persona' }, { value: 'azienda', label: 'Azienda' }]} />
          <TextField label="Nome e cognome" required hint="Come compare nel preventivo" autoComplete="name" />
          <TextField label="Superficie pareti (m²)" numeric value={area} onChange={event => setArea(event.target.value)} error={/^\d+([.,]\d+)?$/.test(area) ? undefined : 'Inserisci un numero, ad esempio 12,50'} />
          <Select label="Ordina per" optional options={[{ value: 'recent', label: 'Più recenti' }, { value: 'az', label: 'Nome A–Z' }]} />
        </div>
      </Card>
      <InlineStatus tone="success" title="Salvato">Ultimo salvataggio alle 10:42.</InlineStatus>
      <InlineStatus tone="offline" title="Sei offline">Le modifiche restano su questo telefono e verranno inviate al ritorno della rete.</InlineStatus>
      <InlineStatus tone="danger" title="Non salvato" live="off" action={<Button variant="outline">Riprova</Button>}>Il server non risponde.</InlineStatus>
      <Skeleton lines={3} />
      <EmptyState icon={<Users size={24} />} title="Nessun cliente ancora" description="Aggiungi il primo cliente per preparare un preventivo." action={<Button>Nuovo cliente</Button>} />
      <output data-testid="log">{log.join(',')}</output>
      <Dialog open={open} onClose={() => { setOpen(false); note('close'); }} variant="sheet" title="Eliminare “Cucina”?"
        description="Le misure e le voci della stanza verranno rimosse dal preventivo." role="alertdialog"
        footer={<><Button variant="outline" data-autofocus onClick={() => setOpen(false)}>Annulla</Button><Button variant="danger-solid" onClick={() => { setOpen(false); note('confirm'); }}>Elimina stanza</Button></>} />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Gallery />);
