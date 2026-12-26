// «Cantieri» of a customer and the single cantiere (#62 C2, routes #/clienti/:id/cantieri[/:siteId]).
// The cantiere shows its address (Mappe), notes, quotes and photos («prima e dopo», read only here:
// the photos are marked from the quote, #/preventivi/:id/foto).
import { useState } from 'react';
import { Archive, ArchiveRestore, ChevronRight, ExternalLink, Pencil, Plus } from 'lucide-react';
import { BackLink } from '../components/BackLink';
import { Button, Dialog, InlineStatus, Menu } from '../../components/ui';
import { CantiereList } from '../components/CantiereList';
import { CantiereForm } from '../components/CantiereForm';
import { BeforeAfterGallery } from '../components/BeforeAfterGallery';
import { SubjectNotes } from '../components/notes/SubjectNotes';
import type { ClientNotesSource } from '../hooks/useClientNotes';
import type { TeamMember } from '../hooks/useTeam';
import { useWorkSites } from '../hooks/useWorkSites';
import { usePhotoUrls } from '../hooks/usePhotoUrls';
import { addressLine, mapsPlatform, mapsUrl } from '../domain/workSite';
import { quotesOfSite, siteTitle } from '../domain/workSites';
import { galleryPhotos } from '../domain/beforeAfter';
import { isQuoteShell } from '../domain/quoteIndex';
import { compareQuotesNewest, money, quoteLabel } from '../domain/quote';
import { QuoteType, type Cantiere, type Client, type Quote } from '../../types';
import '../styles/catalog.css';
import '../styles/sites.css';

export interface WorkSitesScreenProps {
  client: Client;
  /** Absent: the list of the customer's cantieri. */
  siteId?: string;
  backLabel: string;
  onBack: () => void;
  onOpenSite: (site: Cantiere) => void;
  onOpenQuote: (quoteId: string) => void;
  onOpenPhotos: (quoteId: string) => void;
  /** New quote already linked to the cantiere. Absent: the role does not allow it. */
  onNewQuote?: (site: Cantiere, type: QuoteType) => Promise<void> | void;
  /** Fixtures and tests: the cantieri given instead of read from the device and the server. */
  store?: WorkSitesStore;
  notes?: ClientNotesSource;
  team?: readonly TeamMember[];
}
export type WorkSitesStore = ReturnType<typeof useWorkSites>;

const TYPE_LABEL: Record<QuoteType, string> = { [QuoteType.INTERNI]: 'Interni', [QuoteType.ESTERNI]: 'Esterni', [QuoteType.GENERICA]: 'Lavori' };

function SitePhotos({ quotes, onOpenPhotos }: { quotes: Quote[]; onOpenPhotos: (quoteId: string) => void }) {
  const photos = quotes.filter(quote => !isQuoteShell(quote)).flatMap(galleryPhotos);
  const urls = usePhotoUrls(photos);
  return <section className="catalog__group" aria-labelledby="site-photos-title">
    <h2 id="site-photos-title">Foto prima e dopo</h2>
    <BeforeAfterGallery photos={photos} urls={urls} />
    {quotes.length > 0 && photos.length > 0 && <p className="catalog__muted">Per segnare «prima» e «dopo» apri le foto di un preventivo:</p>}
    {photos.length > 0 && <div className="catalog__actions">
      {quotes.filter(quote => !isQuoteShell(quote) && galleryPhotos(quote).length).map(quote =>
        <Button key={quote.id} variant="outline" onClick={() => onOpenPhotos(quote.id)}>Foto di {quote.subject || `Preventivo ${quoteLabel(quote)}`}</Button>)}
    </div>}
  </section>;
}

export function WorkSitesScreen({ client, siteId, backLabel, onBack, onOpenSite, onOpenQuote, onOpenPhotos, onNewQuote, store, notes, team }: WorkSitesScreenProps) {
  const own = useWorkSites(!store);
  const sites = store ?? own;
  const [editing, setEditing] = useState<'new' | Cantiere | null>(null);
  const mine = sites.sites.filter(site => site.clientId === client.info.id);
  const site = siteId ? mine.find(candidate => candidate.id === siteId) ?? null : null;

  const form = <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Nuovo cantiere' : 'Modifica cantiere'} variant="sheet">
    {editing && <CantiereForm key={editing === 'new' ? 'new' : editing.id} clientId={client.info.id} site={editing === 'new' ? undefined : editing}
      onCancel={() => setEditing(null)}
      onSave={async (saved, isNew) => { await sites.save(saved, isNew); setEditing(null); if (isNew) onOpenSite(saved); }}
      onRemove={sites.remove ? async removed => { await sites.remove!(removed); setEditing(null); onBack(); } : undefined} />}
  </Dialog>;

  if (sites.state === 'unavailable') return <div className="catalog">
    <BackLink label={backLabel} onClick={onBack} />
    <h1 className="catalog__title">Cantieri</h1>
    <InlineStatus tone="info">I cantieri non sono ancora attivi per la tua impresa. Intanto l’indirizzo del lavoro si scrive nel preventivo.</InlineStatus>
  </div>;

  if (!siteId) {
    const counts = Object.fromEntries(mine.map(s => [s.id, quotesOfSite(client.quotes, s).length]));
    return <div className="catalog">
      <BackLink label={backLabel} onClick={onBack} />
      <h1 className="catalog__title">Cantieri di {client.info.name}</h1>
      <CantiereList sites={mine} state={sites.state} fresh={sites.fresh} quoteCounts={counts} title="Dove lavori per questo cliente"
        onOpen={onOpenSite} onAdd={sites.canWrite ? () => setEditing('new') : undefined} />
      {form}
    </div>;
  }

  if (!site) return <div className="catalog">
    <BackLink label={backLabel} onClick={onBack} />
    <h1 className="catalog__title">Cantiere</h1>
    {sites.state === 'loading' ? <p className="catalog__muted" role="status">Carico il cantiere…</p>
      : <InlineStatus tone={sites.state === 'unknown' ? 'offline' : 'info'}>{sites.state === 'unknown'
        ? 'Questo cantiere non è salvato sul dispositivo. Collegati a internet per aprirlo.'
        : 'Questo cantiere non c’è più: è stato eliminato.'}</InlineStatus>}
  </div>;

  const quotes = quotesOfSite(client.quotes, site).sort(compareQuotesNewest);
  const address = addressLine(site);
  const maps = mapsUrl(site, typeof navigator === 'undefined' ? 'web' : mapsPlatform(navigator.userAgent, navigator.maxTouchPoints));
  const archived = site.status === 'archived';
  return <div className="catalog">
    <BackLink label={backLabel} onClick={onBack} />
    <div className="site-detail">
      <h1 className="catalog__title site-title"><span>{siteTitle(site)}</span> {archived && <span className="site-badge">Archiviato</span>}</h1>
      <p className="catalog__muted">Cliente: {client.info.name}</p>
      {site.name && address && <p>{address}</p>}
      {maps && <a className="site-link" href={maps} target="_blank" rel="noopener noreferrer">Apri in Mappe <ExternalLink size={16} aria-hidden="true" /></a>}
      {site.notes && <p className="catalog__muted">{site.notes}</p>}
    </div>
    {!sites.fresh && <InlineStatus tone="offline">Sei senza rete: le modifiche partono alla connessione.</InlineStatus>}
    {sites.canWrite && <div className="catalog__actions">
      <Button variant="outline" iconStart={<Pencil size={18} aria-hidden="true" />} onClick={() => setEditing(site)}>Modifica</Button>
      <Button variant="ghost" iconStart={archived ? <ArchiveRestore size={18} aria-hidden="true" /> : <Archive size={18} aria-hidden="true" />}
        onClick={() => { void sites.save({ ...site, status: archived ? 'active' : 'archived', updatedAt: new Date().toISOString() }, false); }}>
        {archived ? 'Riattiva' : 'Archivia'}
      </Button>
    </div>}

    <section className="catalog__group" aria-labelledby="site-quotes-title">
      <h2 id="site-quotes-title">Preventivi</h2>
      {quotes.length ? <ul className="catalog__list">
        {quotes.map(quote => <li key={quote.id}>
          <button type="button" className="catalog-row" onClick={() => onOpenQuote(quote.id)}>
            <span className="catalog-row__text">
              <span>{quote.subject || `Preventivo ${quoteLabel(quote)}`}</span>
              <span className="catalog-row__meta">{[quoteLabel(quote), quote.date, TYPE_LABEL[quote.type]].filter(Boolean).join(' · ')}</span>
            </span>
            {!isQuoteShell(quote) && <span className="catalog-row__price">{money(quote.totalCost)}</span>}
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </li>)}
      </ul> : <p className="catalog__muted">Nessun preventivo collegato. Creane uno qui, oppure scegli questo cantiere nei dettagli di un preventivo.</p>}
      {onNewQuote && !archived && <Menu label="Nuovo preventivo per questo cantiere" align="start"
        trigger={<><Plus size={18} aria-hidden="true" /> Nuovo preventivo qui</>}
        items={(Object.values(QuoteType) as QuoteType[]).map(type => ({ id: type, label: TYPE_LABEL[type], onSelect: () => { void onNewQuote(site, type); } }))} />}
    </section>

    <SubjectNotes key={site.id} subject={{ clientId: client.info.id, siteId: site.id }} notes={notes} team={team} />

    <SitePhotos quotes={quotes} onOpenPhotos={onOpenPhotos} />
    {form}
  </div>;
}

export default WorkSitesScreen;
