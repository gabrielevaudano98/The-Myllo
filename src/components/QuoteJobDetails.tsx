import React, { useEffect, useState } from 'react';
import { Mail, MapPin, Pencil, Phone } from 'lucide-react';
import type { ClientInfo, Quote, WorkSite } from '../../types';
import { Button, Select, TextField } from '../../components/ui';
import { isValidEmail, normalizeEmail } from '../domain/deliveryChecks';
import { addressLine, normalizeWorkSite } from '../domain/workSite';
import { linkQuoteToSite, siteTitle, sortSites } from '../domain/workSites';
import { useWorkSites } from '../hooks/useWorkSites';
import { WorkSiteFields } from './WorkSiteFields';

export interface ClientContacts { email: string; phone: string }

interface Props {
  quote: Quote;
  client: ClientInfo;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjectError?: string | null;
  onSubjectChange: (subject: string) => void;
  onWorkSiteChange: (site: WorkSite) => void;
  /** Saves email and phone of the client. Absent: the contacts are shown, not editable. */
  onSaveContacts?: (contacts: ClientContacts) => Promise<boolean>;
}

/** One line of the client's own address. */
export const clientPlace = (client: ClientInfo) =>
  [client.address, [client.zip, client.city, client.province && `(${client.province})`].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** Where the work is: its own address, otherwise the client's. */
export function jobPlace(quote: Quote, client: ClientInfo): string {
  const site = quote.workSite && !quote.workSite.sameAsClient ? normalizeWorkSite(quote.workSite) : undefined;
  return (site && addressLine(site)) || clientPlace(client);
}

/** Place of the work (and the title, while missing) on top of the work step (#134): one line, edited in place, always autosaved. */
export function QuoteJobDetails(props: Props) {
  const { quote, client, open, onOpenChange } = props;
  if (open) return <JobForm {...props} />;
  const subject = quote.subject?.trim();
  const place = jobPlace(quote, client);
  return (
    <div className="quote-job">
      <p className="quote-job__line">
        {/* Title and client are already in the header: here only what is missing there. */}
        {!subject && <span className="quote-job__missing">Titolo da scrivere</span>}
        {!subject && ' · '}{place || 'Indirizzo del lavoro non indicato'}
      </p>
      <Button id="quote-job-edit" variant="ghost" iconStart={<Pencil size={16} aria-hidden />} aria-expanded={false} onClick={() => onOpenChange(true)}>
        Modifica<span className="sr-only"> i dati del lavoro</span>
      </Button>
    </div>
  );
}

function JobForm({ quote, client, onOpenChange, subjectError, onSubjectChange, onWorkSiteChange, onSaveContacts }: Props) {
  // Local text so typing never jumps when a stored copy arrives; reset only for another document.
  const [subject, setSubject] = useState(quote.subject || '');
  useEffect(() => setSubject(quote.subject || ''), [quote.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    onOpenChange(false);
    requestAnimationFrame(() => document.getElementById('quote-job-edit')?.focus());
  };
  return (
    <section className="ui-card quote-job-form" aria-labelledby="quote-job-title">
      <header className="ui-card__header">
        <div><h3 id="quote-job-title" className="ui-card__title">Dati del lavoro</h3></div>
        <div className="ui-card__actions"><Button variant="outline" onClick={close}>Fine</Button></div>
      </header>
      <div className="quote-stack">
        <TextField id="quote-subject" label="Titolo del lavoro" value={subject} maxLength={160}
          hint="È l’oggetto del preventivo: compare in cima al PDF" error={subjectError || undefined}
          onChange={event => { setSubject(event.target.value); onSubjectChange(event.target.value); }} />
        {/* SLOT-004: work-site — closed by default: one button, no extra step. */}
        <WorkSiteFields value={quote.workSite} clientAddress={clientPlace(client)} onChange={onWorkSiteChange} />
        <SiteSelect quote={quote} clientId={client.id} onChange={onWorkSiteChange} />
        <ContactsForm client={client} onSave={onSaveContacts} />
      </div>
    </section>
  );
}

/** «Cantiere» (#62): one of the client's active ones. Nothing without cantieri or on a server without them. */
function SiteSelect({ quote, clientId, onChange }: { quote: Quote; clientId: string; onChange: (site: WorkSite) => void }) {
  const { sites, state } = useWorkSites();
  const linked = quote.workSite?.siteId;
  // An archived one stays listed on the quote that already has it.
  const options = sortSites(sites.filter(site => site.clientId === clientId && (site.status === 'active' || site.id === linked)));
  if (state === 'unavailable' || !options.length) return null;
  return <Select id="quote-site" label="Cantiere" value={options.some(site => site.id === linked) ? linked : ''}
    options={[{ value: '', label: 'Nessuno' }, ...options.map(site => ({ value: site.id, label: siteTitle(site) }))]}
    onChange={event => {
      const next = linkQuoteToSite(quote, options.find(site => site.id === event.target.value) ?? null).workSite;
      if (next) onChange(next);
    }} />;
}

function ContactsForm({ client, onSave }: { client: ClientInfo; onSave?: Props['onSaveContacts'] }) {
  const [phone, setPhone] = useState(client.phone ?? '');
  const [email, setEmail] = useState(client.email ?? '');
  const [error, setError] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  useEffect(() => { setPhone(client.phone ?? ''); setEmail(client.email ?? ''); }, [client.id, client.phone, client.email]);
  const place = clientPlace(client);
  const changed = phone.trim() !== (client.phone ?? '').trim() || normalizeEmail(email) !== normalizeEmail(client.email);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!onSave || state === 'saving' || !changed) return;
    if (normalizeEmail(email) && !isValidEmail(email)) { setError('Controlla l’email: serve un indirizzo come nome@dominio.it.'); document.getElementById('job-client-email')?.focus(); return; }
    setState('saving');
    const ok = await onSave({ email: normalizeEmail(email), phone: phone.trim() }).catch(() => false);
    setState(ok ? 'saved' : 'failed');
  };

  return (
    <div className="quote-job-contacts">
      <h4 className="work-site__title">{client.name}</h4>
      {place && <p className="quote-job-contacts__line"><MapPin size={18} aria-hidden /> <span>{place}</span></p>}
      {onSave ? (
        <form noValidate className="quote-job-contacts__form" onSubmit={event => void save(event)}>
          <TextField id="job-client-phone" label="Telefono" type="tel" inputMode="tel" autoComplete="off" value={phone}
            onChange={event => { setPhone(event.target.value); setState('idle'); }} />
          <TextField id="job-client-email" label="Email" type="email" inputMode="email" autoComplete="off" spellCheck={false} value={email} error={error || undefined}
            onChange={event => { setEmail(event.target.value); setError(''); setState('idle'); }} />
          {(changed || state === 'saving') && <Button type="submit" variant="secondary" loading={state === 'saving'}>Salva contatti</Button>}
          <p role="status" className={state === 'failed' ? 'quote-job-contacts__failed' : 'quote-muted'}>
            {state === 'saved' && !changed ? 'Contatti salvati nella scheda del cliente.' : state === 'failed' ? 'Contatti non salvati. Riprova.' : ''}
          </p>
        </form>
      ) : <>
        <p className="quote-job-contacts__line"><Phone size={18} aria-hidden /> <span>{client.phone?.trim() || 'Telefono non indicato'}</span></p>
        <p className="quote-job-contacts__line"><Mail size={18} aria-hidden /> <span>{client.email?.trim() || 'Email non indicata'}</span></p>
      </>}
    </div>
  );
}

export default QuoteJobDetails;
