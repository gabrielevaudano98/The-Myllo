// Cantieri of a customer (#62 C2). Presentational: data from useWorkSites, mounted by WorkSitesScreen
// and meant for the «Cantieri» section of the customer card (see report/UI-SLOTS-004). `available`
// false (no migration 0016) renders nothing.
import { ChevronRight, MapPin, Plus } from 'lucide-react';
import { Button, InlineStatus } from '../../components/ui';
import { addressLine } from '../domain/workSite';
import { siteTitle, sortSites } from '../domain/workSites';
import type { Cantiere } from '../../types';
import '../styles/catalog.css';
import '../styles/sites.css';

export interface CantiereListProps {
  sites: Cantiere[];
  state: 'loading' | 'ready' | 'unavailable' | 'unknown';
  fresh?: boolean;
  /** Quotes linked to each cantiere, by id (shown as «2 preventivi»). */
  quoteCounts?: Record<string, number>;
  onOpen: (site: Cantiere) => void;
  /** Absent: the role does not allow creating. */
  onAdd?: () => void;
  /** On a screen with its own main action, «Nuovo cantiere» stays secondary. */
  quiet?: boolean;
  /** Heading level 2 by default; the customer card may want a compact title. */
  title?: string;
}

const count = (n: number) => n === 1 ? '1 preventivo' : `${n} preventivi`;

export function CantiereList({ sites, state, fresh = true, quoteCounts = {}, onOpen, onAdd, quiet, title = 'Cantieri' }: CantiereListProps) {
  if (state === 'unavailable') return null;
  const sorted = sortSites(sites);
  return <section className="catalog__group" aria-labelledby="sites-title">
    <h2 id="sites-title">{title}</h2>
    {state === 'loading' && !sites.length && <p className="catalog__muted" role="status">Carico i cantieri…</p>}
    {state === 'unknown' && !sites.length && <InlineStatus tone="offline">I cantieri si vedono quando torni online.</InlineStatus>}
    {!fresh && sites.length > 0 && <InlineStatus tone="offline">Sei senza rete: vedi i cantieri salvati su questo dispositivo.</InlineStatus>}
    {state !== 'loading' && state !== 'unknown' && !sites.length && <p className="catalog__muted">
      Un cantiere è un indirizzo dove lavori per questo cliente: casa, ufficio, seconda casa. Ci trovi i suoi preventivi e le foto.
    </p>}
    {sorted.length > 0 && <ul className="catalog__list">
      {sorted.map(site => {
        const meta = [site.name ? addressLine(site) : '', count(quoteCounts[site.id] ?? 0)].filter(Boolean).join(' · ');
        return <li key={site.id}>
          <button type="button" className="catalog-row" onClick={() => onOpen(site)}>
            <span className="catalog-row__text">
              <span><MapPin size={16} aria-hidden="true" /> {siteTitle(site)} {site.status === 'archived' && <span className="site-badge">Archiviato</span>}</span>
              <span className="catalog-row__meta">{meta}</span>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </li>;
      })}
    </ul>}
    {onAdd && state !== 'unknown' && <div className="catalog__actions">
      <Button variant={sites.length || quiet ? 'outline' : 'primary'} onClick={onAdd} iconStart={<Plus size={18} aria-hidden="true" />}>Nuovo cantiere</Button>
    </div>}
  </section>;
}

export default CantiereList;
