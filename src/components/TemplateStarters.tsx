// «Modelli pronti» (#54 C2): shown in «I miei prezzi › Modelli» while the impresa has none. One tap
// saves the starter among the templates; prices are indicative and corrected in the quote.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, InlineStatus } from '../../components/ui';
import { TEMPLATE_STARTERS, templateFromStarter, type TemplateStarter } from '../domain/templateStarters';
import { logger } from '../services/logger';
import type { QuoteTemplate } from '../../types';
import '../styles/catalog.css';

export interface TemplateStartersProps {
  taken: string[];
  onAdd: (template: QuoteTemplate) => Promise<void>;
}

export function TemplateStarters({ taken, onAdd }: TemplateStartersProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const add = async (starter: TemplateStarter) => {
    setBusy(starter.id); setFailed(false);
    try {
      await onAdd(templateFromStarter(starter, taken));
      setAdded(list => [...list, starter.id]);
    } catch (error) { logger.warn('TEMPLATE_STARTER_FAILED', { error: (error as Error)?.name }); setFailed(true); }
    finally { setBusy(null); }
  };
  return <div className="catalog__group">
    <p className="catalog__muted">Parti da un modello pronto per il tuo mestiere. Prezzi indicativi: li cambi nel preventivo.</p>
    <ul className="catalog__list" aria-label="Modelli pronti">
      {TEMPLATE_STARTERS.map(starter => <li key={starter.id} className="catalog-row">
        <span className="catalog-row__text"><span>{starter.name}</span><span className="catalog-row__meta">{starter.hint}</span></span>
        {added.includes(starter.id)
          ? <span className="catalog-row__meta" role="status">Aggiunto</span>
          : <Button variant="outline" loading={busy === starter.id} disabled={!!busy} onClick={() => { void add(starter); }}
            iconStart={<Plus size={18} aria-hidden="true" />} aria-label={`Aggiungi il modello ${starter.name}`}>Aggiungi</Button>}
      </li>)}
    </ul>
    {failed && <InlineStatus tone="danger">Non è stato possibile salvare su questo dispositivo. Riprova.</InlineStatus>}
  </div>;
}

export default TemplateStarters;
