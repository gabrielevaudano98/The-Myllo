import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import { QuoteEditor } from '../../src/pages/QuoteEditor';
import { DEFAULT_SETTINGS } from '../../src/constants/defaults';
import { QuoteType, type Quote, type ClientInfo } from '../../types';
import '../../src/index.css';
import '../../src/styles/workspace.css';

const client: ClientInfo = {
  id: 'fixture-client', name: 'Cliente Sintetico', address: 'Via di prova 1', city: 'Torino', province: 'TO',
  zip: '10100', taxId: '', email: 'cliente@example.com', phone: '', createdAt: '2025-01-01', pdfLanguage: 'it',
};
const settings = { ...DEFAULT_SETTINGS, name: 'Bottega di prova', email: 'fixture@example.com', address: 'Via di prova 2', city: 'Torino' };
const initial: Quote = {
  id: 'fixture-quote', quoteNumber: '42', type: QuoteType.GENERICA, date: '18/12/2026',
  subject: 'Restauro pareti e porte', rooms: [], totalCost: 125, discount: 0,
  customModules: [], workItems: [{ id: 'w1', name: 'Rasatura parete', title: 'Soggiorno', qty: 5, price: 25, billing: 'per_sqm' }],
  pdfLanguage: 'it',
};
function Fixture() {
  const params = new URLSearchParams(location.search);
  const discountCase = params.get('discount');
  const rowsCase = params.get('rows');
  const [quote, setQuote] = useState(() => {
    if (rowsCase) return { ...initial, type: params.get('type') === 'external' ? QuoteType.ESTERNI : QuoteType.GENERICA, externalArea: 10, totalCost: 0, workItems: [] };
    if (!discountCase) return initial;
    const discount = discountCase === 'legacy' ? -10 : discountCase === 'legacy-excess' ? 110 : 0;
    return { ...initial, discount, totalCost: discountCase === 'legacy-excess' ? 0 : 100 - discount,
      workItems: initial.workItems?.map(item => ({ ...item, qty: 4 })) };
  });
  const [writes, setWrites] = useState(0);
  const [failed, setFailed] = useState(false);
  return <div className="workspace studio">
    <main className="workspace-main">
      <button onClick={() => document.documentElement.classList.toggle('dark')}>Cambia tema</button>
      <button onClick={() => setFailed(previous => !previous)} aria-pressed={failed}>Simula errore salvataggio</button>
      {params.get('modules') && <output className="sr-only" data-testid="stored-modules">{JSON.stringify(quote.customModules || [])}</output>}
      {rowsCase && <output className="sr-only" data-testid="stored-work">{JSON.stringify(quote.workItems)}</output>}
      {discountCase && <output className="break-all" data-testid="stored-quote">{JSON.stringify({ discount: quote.discount, totalCost: quote.totalCost, writes })}</output>}
      <QuoteEditor selectedQuote={quote} selectedClientInfo={client} companySettings={settings} onBack={() => {}}
        onAddRoom={() => {}} onEditRoom={() => {}} onSaveRoom={() => {}} onCancelRoom={() => {}}
        onUpdateQuote={async updated => {
          if (failed) return false;
          setQuote(updated);
          setWrites(previous => previous + 1);
          return true;
        }}/>
    </main>
    <Toaster/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
