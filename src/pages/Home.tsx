import React from 'react';
import { ArrowRight, Check, ChevronRight, FilePlus2, UserPlus } from 'lucide-react';
import { Button, Card, InlineStatus, Skeleton } from '../../components/ui';
import type { Client, CompanySettings } from '../../types';
import { customerDescriptor } from '../domain/customer';
import { missingCompanyProfile } from '../domain/companyContact';
import { homeHeadline, onboardingSteps, pickResume, recentClients, recentQuotes, showOnboarding, type OnboardingStepId, type QuoteEntry } from '../domain/home';
import { dateKey, money, quoteLabel } from '../domain/quote';
import { formatRoute } from '../navigation/routes';
import { HomeStats } from '../components/HomeStats';
import { TodoList } from '../components/TodoList';
import type { CommercialData } from '../hooks/useCommercialData';
import { useCommercialActions } from '../hooks/useCommercialActions';
import { commercialQuotes, commercialStats, todoItems } from '../domain/commercialStats';
import { followUpIcs, followUpIn, snoozeDate, type SnoozeUntil } from '../domain/followUp';
import '../styles/home.css';

export interface HomeProps {
  clients: Client[];
  settings: CompanySettings;
  lastQuoteId: string | null;
  onboardingHidden: boolean;
  onHideOnboarding: () => void;
  onNewQuote: () => void;
  onNewClient: () => void;
  onOpenQuote: (quoteId: string) => void;
  onOpenClient: (clientId: string) => void;
  onOpenProfile: () => void;
  onShowQuotes: () => void;
  onShowClients: () => void;
  /** «Vedi andamento» under the numbers (Titolare only). */
  onOpenStats?: () => void;
  /**
   * The archive is still being opened (#58 C2): greeting, date and actions at once, the lists as
   * placeholders. Shown on a device with nothing stored yet, until the first server answer.
   */
  loading?: boolean;
  /** For fixtures: the moment the greeting refers to. */
  now?: Date;
  /** For fixtures: states and reminders instead of the device and server ones. */
  commercial?: CommercialData | null;
  onFollowUp?: (quoteId: string, on: string | null, snoozed: boolean) => void;
}

const shortDate = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const longToday = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const dayMonth = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** «12 dic» for this year, «12 dic 2025» otherwise: shorter rows on a phone. */
const displayDate = (value: string, now: Date) => {
  const key = dateKey(value);
  if (!key) return value;
  return new Date(key).getUTCFullYear() === now.getFullYear() ? dayMonth.format(key) : shortDate.format(key);
};
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const quoteTitle = (entry: QuoteEntry) => entry.quote.subject || `Preventivo ${quoteLabel(entry.quote)}`;
const modified = (event: React.MouseEvent) => event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

/** Row link: real href (new tab works), in-app navigation on a plain tap. */
/** The accessible name is the visible text (WCAG 2.5.3 Label in Name). */
function RowLink({ href, onOpen, children }: { href: string; onOpen: () => void; children: React.ReactNode }) {
  return <a className="home-row" href={href}
    onClick={event => { if (modified(event)) return; event.preventDefault(); onOpen(); }}>{children}</a>;
}

const stepCopy: Record<OnboardingStepId, { title: string; hint: string; action: string }> = {
  profile: { title: 'Completa il profilo aziendale', hint: 'Nome, contatti e P.IVA compaiono su ogni PDF', action: 'Apri profilo' },
  client: { title: 'Aggiungi il primo cliente', hint: 'Bastano nome e telefono', action: 'Aggiungi cliente' },
  quote: { title: 'Crea il primo preventivo', hint: 'Scegli il tipo di lavoro e inserisci le misure', action: 'Crea preventivo' },
};

function Onboarding({ steps, onHide, run }: { steps: ReturnType<typeof onboardingSteps>; onHide: () => void; run: (id: OnboardingStepId) => void }) {
  const done = steps.filter(step => step.done).length;
  const next = steps.find(step => !step.done && !step.optional) ?? steps.find(step => !step.done);
  return <Card className="home-onboarding" aria-labelledby="home-onboarding-title">
    <div className="home-section-head">
      <div>
        <h2 id="home-onboarding-title" className="home-h2">Per iniziare</h2>
        <p className="home-muted" id="home-onboarding-progress">{done} di {steps.length} passi fatti · nessuno è obbligatorio</p>
      </div>
      <Button variant="ghost" onClick={onHide} aria-label="Nascondi la guida per iniziare">Nascondi</Button>
    </div>
    <div className="home-progress" aria-hidden="true"><span style={{ inlineSize: `${(done / steps.length) * 100}%` }} /></div>
    <ol className="home-steps" aria-describedby="home-onboarding-progress">
      {steps.map((step, index) => {
        const copy = stepCopy[step.id];
        return <li key={step.id} className="home-step" data-done={step.done || undefined}>
          <span className="home-step__mark" aria-hidden="true">{step.done ? <Check size={18} strokeWidth={2.5} /> : index + 1}</span>
          <div className="home-step__text">
            <p className="home-step__title">{copy.title}{step.optional && <span className="home-muted"> (facoltativo)</span>}</p>
            <p className="home-muted">{step.done ? 'Fatto' : copy.hint}</p>
            <span className="sr-only">{step.done ? 'Completato.' : 'Da fare.'}</span>
          </div>
          {!step.done && <Button variant={step === next ? 'secondary' : 'ghost'} className="home-step__action" onClick={() => run(step.id)}>{copy.action}</Button>}
        </li>;
      })}
    </ol>
  </Card>;
}

/** Returning account with work done but no company profile: one quiet nudge instead of a checklist. */
function ProfileNudge({ onOpen, onHide }: { onOpen: () => void; onHide: () => void }) {
  return <Card className="home-nudge" aria-labelledby="home-nudge-title">
    <h2 id="home-nudge-title" className="home-h2">Metti il tuo nome sui PDF</h2>
    <p className="home-muted">Nome, contatti e P.IVA dell’azienda compaiono in testa a ogni preventivo. Facoltativo: puoi farlo quando vuoi.</p>
    <div className="home-nudge__actions">
      <Button variant="secondary" onClick={onOpen}>Completa profilo</Button>
      <Button variant="ghost" onClick={onHide} aria-label="Non ora, nascondi il promemoria del profilo">Non ora</Button>
    </div>
  </Card>;
}

/** «Da fare» (#64) and the numbers (#66). null = no data or no quotes: nothing is shown. */
function useHomeCommercial({ clients, commercial, onFollowUp, now }: Pick<HomeProps, 'clients' | 'commercial' | 'onFollowUp'> & { now: Date }) {
  const { data, remind, canRemind } = useCommercialActions({ commercial, onFollowUp });
  if (!data || !clients.some(client => client.quotes.length > 0)) return null;
  const quotes = commercialQuotes(clients, data.records);
  const phones = new Map(clients.flatMap(({ info, quotes: own }) => info.phone?.trim() ? own.map(q => [q.id, info.phone.trim()] as const) : []));
  const snooze = (quoteId: string, until: SnoozeUntil) => {
    const on = snoozeDate(until, now);
    if (on) remind(quoteId, on, true);
  };
  const addToCalendar = (quoteId: string) => {
    const quote = quotes.find(q => q.quoteId === quoteId);
    if (!quote?.record.followUpOn) return;
    // A late reminder goes in the calendar today, not in the past.
    const today = followUpIn(0, now);
    const on = quote.record.followUpOn < today ? today : quote.record.followUpOn;
    const url = URL.createObjectURL(new Blob([followUpIcs({ quoteId, on, clientName: quote.clientName, subject: quote.subject }, now)], { type: 'text/calendar;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: 'richiamo.ics' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return {
    stats: commercialStats(quotes, now),
    items: todoItems(quotes, data.deliveries, now),
    phoneOf: (quoteId: string) => phones.get(quoteId),
    onRemind: canRemind ? (quoteId: string, days: 3 | 7) => remind(quoteId, followUpIn(days, now)) : undefined,
    onSnooze: canRemind ? snooze : undefined,
    onDone: canRemind ? (quoteId: string) => remind(quoteId, null) : undefined,
    onAddToCalendar: canRemind ? addToCalendar : undefined,
  };
}

/** Lists while the archive opens (#58 C2): placeholders under the same headings, a quiet status line. */
function OpeningLists() {
  return <div className="home-grid">
    <div className="home-main">
      <section className="home-section" aria-labelledby="home-quotes-title">
        <h2 id="home-quotes-title" className="home-h2">Preventivi recenti</h2>
        <InlineStatus quiet>Apertura dell’archivio…</InlineStatus>
        <Skeleton lines={4} />
      </section>
    </div>
    <aside className="home-side" aria-label="Clienti e primi passi">
      <section className="home-section" aria-labelledby="home-clients-title">
        <h2 id="home-clients-title" className="home-h2">Clienti recenti</h2>
        <Skeleton lines={3} />
      </section>
    </aside>
  </div>;
}

/** Operational home (#42): what do I do now? Resume, recent work, quick actions, light onboarding. */
export const Home: React.FC<HomeProps> = ({
  clients, settings, lastQuoteId, onboardingHidden, onHideOnboarding, onNewQuote, onNewClient,
  onOpenQuote, onOpenClient, onOpenProfile, onShowQuotes, onShowClients, onOpenStats, now = new Date(), commercial, onFollowUp, loading = false,
}) => {
  const commercialView = useHomeCommercial({ clients, commercial, onFollowUp, now });
  const resume = pickResume(clients, lastQuoteId);
  const quotes = recentQuotes(clients, 6).filter(entry => entry.quote.id !== resume?.quote.id).slice(0, 5);
  const people = recentClients(clients, 4);
  const steps = onboardingSteps({ profileComplete: missingCompanyProfile(settings).length === 0, clients });
  const onboarding = showOnboarding(steps, onboardingHidden);
  const onlyProfileLeft = steps.every(step => step.done || step.optional);
  // While the archive opens nothing is known about it yet: not a first run.
  const firstRun = !resume && !loading;
  const run = (id: OnboardingStepId) => (id === 'profile' ? onOpenProfile : id === 'client' ? onNewClient : onNewQuote)();

  const lede = loading
    ? `${capitalise(longToday.format(now))} · apertura dell’archivio in corso, un momento.`
    : firstRun
    ? 'Per il primo preventivo bastano il nome del cliente e le misure.'
    : capitalise(longToday.format(now));

  // One tree for both states, so the greeting and the date stay the same elements when the lists arrive.
  return <div className={`home${firstRun ? ' home--first' : ''}`} aria-busy={loading || undefined}>
    <header className="home-hero">
      <h1 className="page-title">{homeHeadline(settings.name, now)}</h1>
      <p className="home-lede">{lede}</p>
      <div className="home-actions">
        <Button size="lg" iconStart={<FilePlus2 size={20} aria-hidden="true" />} onClick={onNewQuote} id="home-new-quote" disabled={loading}>
          {firstRun ? 'Crea il primo preventivo' : 'Nuovo preventivo'}
        </Button>
        <Button size="lg" variant="outline" iconStart={<UserPlus size={20} aria-hidden="true" />} onClick={onNewClient} id="home-new-client" disabled={loading}>Nuovo cliente</Button>
      </div>
    </header>

    {loading ? <OpeningLists /> : <div className="home-grid">
      <div className="home-main">
        {commercialView && <TodoList items={commercialView.items} onOpen={onOpenQuote} now={now} phoneOf={commercialView.phoneOf}
          onSnooze={commercialView.onSnooze} onDone={commercialView.onDone} onAddToCalendar={commercialView.onAddToCalendar} />}

        {resume && <section aria-labelledby="home-resume-title" className="home-section">
          <h2 id="home-resume-title" className="home-h2">Riprendi</h2>
          <Card className="home-resume">
            <div className="home-resume__body">
              <h3 className="home-resume__title">{quoteTitle(resume)}</h3>
              <p className="home-muted">{resume.client.name} · {quoteLabel(resume.quote)} · {displayDate(resume.quote.date, now)}</p>
            </div>
            <p className="home-resume__total"><span className="home-muted">Totale</span><strong>{money(resume.quote.totalCost)}</strong></p>
            <Button variant="secondary" className="home-resume__action" iconEnd={<ArrowRight size={18} aria-hidden="true" />}
              onClick={() => onOpenQuote(resume.quote.id)} aria-label={`Apri preventivo ${quoteTitle(resume)}`}>Apri preventivo</Button>
          </Card>
        </section>}

        {commercialView && <HomeStats stats={commercialView.stats} onOpen={onOpenQuote} now={now} onRemind={commercialView.onRemind} onOpenStats={onOpenStats} />}

        {onboarding && firstRun && <Onboarding steps={steps} onHide={onHideOnboarding} run={run} />}

        {quotes.length > 0 && <section aria-labelledby="home-quotes-title" className="home-section">
          <div className="home-section-head">
            <h2 id="home-quotes-title" className="home-h2">Preventivi recenti</h2>
            <Button variant="ghost" onClick={onShowQuotes} iconEnd={<ChevronRight size={18} aria-hidden="true" />}>Tutti i preventivi</Button>
          </div>
          <ul className="home-list">
            {quotes.map(entry => <li key={entry.quote.id}>
              <RowLink href={formatRoute({ name: 'quote', quoteId: entry.quote.id })} onOpen={() => onOpenQuote(entry.quote.id)}>
                <span className="home-row__text">
                  <span className="home-row__title">{quoteTitle(entry)}</span>
                  <span className="home-row__meta">{entry.client.name} · {quoteLabel(entry.quote)} · {displayDate(entry.quote.date, now)}</span>
                </span>
                <span className="home-row__amount">{money(entry.quote.totalCost)}</span>
                <ChevronRight size={18} aria-hidden="true" className="home-row__chevron" />
              </RowLink>
            </li>)}
          </ul>
        </section>}
      </div>

      <aside className="home-side" aria-label="Clienti e primi passi">
        {onboarding && !firstRun && (onlyProfileLeft
          ? <ProfileNudge onOpen={onOpenProfile} onHide={onHideOnboarding} />
          : <Onboarding steps={steps} onHide={onHideOnboarding} run={run} />)}
        {people.length > 0 && <section aria-labelledby="home-clients-title" className="home-section">
          <div className="home-section-head">
            <h2 id="home-clients-title" className="home-h2">Clienti recenti</h2>
            <Button variant="ghost" onClick={onShowClients} iconEnd={<ChevronRight size={18} aria-hidden="true" />}>Tutti i clienti</Button>
          </div>
          <ul className="home-list">
            {people.map(({ info, quotes: own }) => <li key={info.id}>
              <RowLink href={formatRoute({ name: 'client', clientId: info.id })} onOpen={() => onOpenClient(info.id)}>
                <span className="home-row__avatar" aria-hidden="true">{info.name.trim().slice(0, 1)}</span>
                <span className="home-row__text">
                  <span className="home-row__title">{info.name}</span>
                  <span className="home-row__meta">{customerDescriptor(info) || 'Nessun contatto'}</span>
                </span>
                <span className="home-row__count">{own.length} {own.length === 1 ? 'preventivo' : 'preventivi'}</span>
                <ChevronRight size={18} aria-hidden="true" className="home-row__chevron" />
              </RowLink>
            </li>)}
          </ul>
        </section>}
      </aside>
    </div>}
  </div>;
};

export default Home;
