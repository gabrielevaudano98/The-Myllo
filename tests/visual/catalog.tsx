import { SettingsFrame } from '../../src/components/SettingsFrame';
import { DEFAULT_SETTINGS } from '../../src/constants/defaults';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CatalogPicker, SaveToCatalogButton } from '../../src/components/CatalogPicker';
import { TemplatePicker } from '../../src/components/TemplatePicker';
import { TemplateManager } from '../../src/components/TemplateManager';
import { TemplatePreview } from '../../src/components/TemplatePreview';
import { CatalogView } from '../../src/pages/CatalogScreen';
import { buildItem, searchCatalog, toView, toWorkItem } from '../../src/domain/catalog';
import { buildTemplate } from '../../src/domain/templates';
import { QuoteType, type CatalogItem, type Quote, type WorkItem } from '../../types';
import '../../src/index.css';
import '../../src/styles/workspace.css';

// Price list and template components with synthetic data and no network (#53, #54).
// ?view=picker (default) | screen | template | templates (&member=1) ; &theme=dark
const params = new URLSearchParams(location.search);
document.documentElement.classList.toggle('dark', params.get('theme') === 'dark');
const view = params.get('view') ?? 'picker';

const seed: CatalogItem[] = [
  buildItem({ name: 'Idropittura lavabile', category: 'tinteggiatura', unit: 'm2', priceCents: 700 }, { id: 'a' }),
  buildItem({ name: 'Rasatura armata', category: 'rasatura', unit: 'm2', priceCents: 1400 }, { id: 'b' }),
  buildItem({ name: 'Protezione pavimenti', category: 'protezioni', unit: 'corpo', priceCents: 8000 }, { id: 'c' }),
];
const source: Quote = {
  id: 'q', date: '01/12/2026', type: QuoteType.GENERICA, rooms: [], discount: 0, totalCost: 0,
  workItems: [{ id: 'w', name: 'Cartongesso', price: 35, billing: 'per_sqm', qty: 20 }],
};

function Picker() {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<WorkItem[]>([]);
  return <>
    <CatalogPicker listId="prices" query={query} onQueryChange={setQuery} results={searchCatalog(seed, query).map(toView)}
      onPick={picked => { setRows(r => [...r, toWorkItem(seed.find(i => i.id === picked.id)!, `r${r.length}`)]); setQuery(''); }}
      onAddFree={name => { setRows(r => [...r, { id: `r${r.length}`, name, price: 0, billing: 'fixed' }]); setQuery(''); }} />
    <ul data-testid="rows">{rows.map(row => <li key={row.id}>{row.name} · {row.price} · {row.billing}</li>)}</ul>
    <SaveToCatalogButton state="idle" onSave={() => {}} />
  </>;
}

function Screen() {
  const [items, setItems] = useState(params.has('empty') ? [] : seed);
  return <CatalogView items={items} state="ready" fresh canEdit canDelete onBack={() => {}}
    onSave={async item => setItems(list => [...list.filter(i => i.id !== item.id), item])}
    onRemove={async item => setItems(list => list.filter(i => i.id !== item.id))} />;
}

function Templates() {
  const [used, setUsed] = useState('');
  return <>
    <TemplatePicker templates={[buildTemplate(source, 'Bagno completo', {}, undefined, { id: 't1' })]} onUse={t => setUsed(t.name)} onRemove={() => {}} />
    <output data-testid="used">{used}</output>
    <h2>Salva come modello</h2>
    <TemplatePreview quote={source} askName confirmLabel="Salva il modello" onConfirm={result => setUsed(result.name)} onCancel={() => {}} />
  </>;
}

function Manager() {
  const [list, setList] = useState([
    buildTemplate(source, 'Bagno completo', {}, undefined, { id: 't1' }),
    buildTemplate(source, 'Cucina', {}, undefined, { id: 't2' }),
  ]);
  const owner = !params.has('member');
  return <TemplateManager templates={list} state="ready" fresh
    onRename={owner ? async (t, name) => setList(l => l.map(x => x.id === t.id ? { ...x, name: name.trim() } : x)) : undefined}
    onRemove={owner ? async t => setList(l => l.filter(x => x.id !== t.id)) : undefined} />;
}

createRoot(document.getElementById('root')!).render(
  <main className="studio workspace" style={{ padding: 16 }}>
    {view !== 'screen' && <h1>Listino e modelli</h1>}
    {view === 'screen' ? <SettingsFrame current="prezzi" settings={DEFAULT_SETTINGS} onOpen={() => {}}><Screen /></SettingsFrame> : view === 'template' ? <Templates /> : view === 'templates' ? <Manager /> : <Picker />}
  </main>,
);
