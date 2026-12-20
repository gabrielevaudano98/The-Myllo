import React from 'react';
import { FileQuestion } from 'lucide-react';
import { Button } from '../../components/ui';

export type MissingKind = 'quote' | 'client' | 'unreadable-quote' | 'page';

const copy: Record<MissingKind, { title: string; description: string; action: string }> = {
  quote: {
    title: 'Preventivo non trovato',
    description: 'Il link non corrisponde a nessun preventivo di questo account. Potrebbe essere stato eliminato o appartenere a un altro account.',
    action: 'Torna ai preventivi',
  },
  'unreadable-quote': {
    title: 'Preventivo non leggibile',
    description: 'Questo preventivo è stato salvato da una versione più recente di Myllo ed è conservato senza modifiche. Aggiorna l’app per aprirlo.',
    action: 'Torna ai preventivi',
  },
  client: {
    title: 'Cliente non trovato',
    description: 'Il link non corrisponde a nessun cliente di questo account. Potrebbe essere stato eliminato.',
    action: 'Torna ai clienti',
  },
  page: {
    title: 'Pagina non trovata',
    description: 'Questo indirizzo non esiste in Myllo. Dalla home trovi i preventivi recenti e le azioni rapide.',
    action: 'Vai alla home',
  },
};

/** Recoverable page for an invalid link or a deleted resource (#41): never a blank screen. */
export const NotFound: React.FC<{ kind: MissingKind; onRecover: () => void }> = ({ kind, onRecover }) => {
  const text = copy[kind];
  // EmptyState markup with the title as the page H1 (it is the only heading here).
  return <div className="page-missing ui-empty">
    <span className="ui-empty__icon" aria-hidden="true"><FileQuestion size={28} /></span>
    <h1 className="ui-empty__title">{text.title}</h1>
    <p className="ui-empty__description">{text.description}</p>
    <div className="ui-empty__actions"><Button onClick={onRecover}>{text.action}</Button></div>
  </div>;
};

export default NotFound;
