import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, FilePlus2, PencilLine } from 'lucide-react';
import { Button, Card, InlineStatus, Skeleton } from '../../components/ui';
import type { Client, ClientNote, CompanySettings } from '../../types';
import { customerDescriptor } from '../domain/customer';
import { missingCompanyProfile } from '../domain/companyContact';
import { firstSteps, greeting, homeHeadline, pickResume, recentClients, recentQuotes, type QuoteEntry } from '../domain/home';
import { dateKey, money, quoteLabel } from '../domain/quote';
import { formatRoute } from '../navigation/routes';
import { FirstSteps, TipLabel } from '../components/FirstSteps';
import { HomeSections, type HomeSection } from '../components/HomeSections';
import { HomeStats } from '../components/HomeStats';
import { QuoteStatusChip } from '../components/QuoteStatusChip';
import { TodoList } from '../components/TodoList';
import type { CommercialData } from '../hooks/useCommercialData';
import { useCommercialActions } from '../hooks/useCommercialActions';
import { commercialQuotes, commercialStats, todoItems, todoRows, upcomingDays, type TodoItem } from '../domain/commercialStats';
import { changeNote, noteTasks, reachableNotes } from '../domain/clientNotes';
import { useNotes, type ClientNotesSource } from '../hooks/useClientNotes';
import { useTeam, type TeamMember } from '../hooks/useTeam';
import { HomeTasks } from '../components/HomeTasks';
import { followUpIcs, followUpIn, snoozeDate, type SnoozeUntil } from '../domain/followUp';
import { statusView, type QuoteStatusView } from '../domain/quoteLifecycle';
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
  /** «Vedi andamento» beside the sent quotes (Titolare only). */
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
  /** Every task, from the notes of the clients. */
  onOpenTasks?: () => void;
  /** The page where a task was written; absent = its client. */
  onOpenTask?: (task: ClientNote) => void;
  /** For fixtures: the notes instead of the device and server ones. */
  notes?: ClientNotesSource;
  team?: readonly TeamMember[];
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
function RowLink({ href, onOpen, children, className = '' }: { className?: string; href: string; onOpen: () => void; children: React.ReactNode }) {
  return <a className={`home-row ${className}`} href={href}
    onClick={event => { if (modified(event)) return; event.preventDefault(); onOpen(); }}>{children}</a>;
}

/** The brush strokes of the brand mark, large and quiet, behind the greeting. */
function HeroStrokes() {
  return <svg className="home-hero__strokes" viewBox="0 0 150 120" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
    <path d="M12 120 58 0" strokeWidth="24" /><path d="M58 120 92 32" strokeWidth="13" /><path className="home-hero__stroke--accent" d="M92 120 138 0" strokeWidth="24" />
  </svg>;
}

/** Unfinished quotes listed when the card is open: the rest is in the archive. */
const RESUME_MORE = 5;

/** «Riprendi»: the quote to finish, all of the card the link. With more than one, the others open under it. */
function Resume({ entries, onOpen, onShowAll, now }: { entries: QuoteEntry[]; onOpen: (quoteId: string) => void; onShowAll: () => void; now: Date }) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The rows open above the button: move there, so keyboard and screen reader reach them.
  useEffect(() => { if (open) list.current?.querySelector('a')?.focus(); }, [open]);
  const [first, ...others] = entries;
  const text = (entry: QuoteEntry, title: string) => <span className="home-row__text">
    <span className={title}>{quoteTitle(entry)}</span>
    <span className="home-row__meta"><span>{entry.client.name}</span> · {displayDate(entry.quote.date, now)}</span>
  </span>;
  const link = (entry: QuoteEntry) => ({ href: formatRoute({ name: 'quote', quoteId: entry.quote.id }), onOpen: () => onOpen(entry.quote.id) });
  return <section aria-labelledby="home-resume-title" className="home-resume">
    <div className="home-resume__first">
      <span className="home-resume__mark" aria-hidden="true"><PencilLine size={22} /></span>
      <h2 id="home-resume-title" className="home-resume__label">Riprendi</h2>
      <RowLink className="home-resume__link" {...link(first)}>
        {text(first, 'home-resume__title')}
        <span className="home-row__amount">{money(first.quote.totalCost)}</span>
      </RowLink>
      <span className="home-resume__go" aria-hidden="true"><ArrowRight size={20} /></span>
    </div>
    {others.length > 0 && <div className="home-resume__more">
      <ul id="home-resume-others" className="home-list" ref={list} hidden={!open}>
        {open && others.slice(0, RESUME_MORE).map(entry => <li key={entry.quote.id}>
          <RowLink {...link(entry)}>
            {text(entry, 'home-row__title')}
            <span className="home-row__amount">{money(entry.quote.totalCost)}</span>
          </RowLink>
        </li>)}
      </ul>
      <div className="home-resume__foot">
        <button type="button" className="home-resume__toggle" aria-expanded={open} aria-controls="home-resume-others" onClick={() => setOpen(!open)}>
          {open ? 'Mostra meno' : `Mostra altro (${others.length})`}<ChevronDown size={16} aria-hidden="true" className="home-first__chevron" />
        </button>
        {open && others.length > RESUME_MORE && <button type="button" className="home-resume__toggle" onClick={onShowAll}>Vedi tutti i preventivi</button>}
      </div>
    </div>}
  </section>;
}

/** No company profile yet: one quiet, optional suggestion, and it says it is one. */
function ProfileNudge({ onOpen, onHide }: { onOpen: () => void; onHide: () => void }) {
  return <Card className="home-nudge" aria-labelledby="home-nudge-title">
    <TipLabel />
    <h2 id="home-nudge-title" className="home-h2">Metti il tuo nome sui PDF</h2>
    <p className="home-muted">Nome, contatti e P.IVA compaiono in testa a ogni preventivo.</p>
    <div className="home-nudge__actions">
      <Button variant="outline" onClick={onOpen}>Completa profilo</Button>
      <Button variant="ghost" onClick={onHide} aria-label="Non ora, nascondi il consiglio">Non ora</Button>
    </div>
  </Card>;
}

/** «Da fare» (#64) and the numbers (#66). null = no data or no quotes: nothing is shown. */
function useHomeCommercial({ clients, commercial, onFollowUp, now }: Pick<HomeProps, 'clients' | 'commercial' | 'onFollowUp'> & { now: Date }) {
  const { data, recorded, remind, canRemind } = useCommercialActions({ commercial, onFollowUp });
  const sent = [...recorded?.records.values() ?? []].some(record => !!record.lastSentAt);
  if (!data || !clients.some(client => client.quotes.length > 0)) return { sent, view: null };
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
  const stats = commercialStats(quotes, now);
  return { sent, view: {
    stats,
    // Nothing sent yet, or the server not heard yet: «niente da fare» would be a guess.
    items: ((items: TodoItem[]) => items.length || (stats && !data.partial) ? items : null)(todoItems(quotes, data.deliveries, now)),
    upcoming: upcomingDays(quotes, now),
    statusOf: (quoteId: string): QuoteStatusView | null => {
      const record = data.records.get(quoteId);
      return record || !data.partial ? statusView(record, { now }) : null;
    },
    phoneOf: (quoteId: string) => phones.get(quoteId),
    onRemind: canRemind ? (quoteId: string, days: 3 | 7) => remind(quoteId, followUpIn(days, now)) : undefined,
    onSnooze: canRemind ? snooze : undefined,
    onDone: canRemind ? (quoteId: string) => remind(quoteId, null) : undefined,
    onAddToCalendar: canRemind ? addToCalendar : undefined,
  } };
}

/** The tasks of the notes that are mine or nobody's in particular: due today or late, and how many in all. */
function useHomeTasks({ clients, notes, team: givenTeam, now }: Pick<HomeProps, 'clients' | 'notes' | 'team'> & { now: Date }) {
  const source = useNotes(notes);
  const ownTeam = useTeam(!givenTeam && source.available);
  const team = givenTeam ?? ownTeam;
  const me = team.find(member => member.isMe)?.userId;
  const names = new Map(clients.map(({ info }) => [info.id, info.name]));
  const { todo } = noteTasks(source.available ? reachableNotes(source.notes, clients).filter(note => (!note.assignee || !me || note.assignee === me)) : []);
  const today = followUpIn(0, now);
  return {
    total: todo.length, due: todo.filter(task => task.dueOn && task.dueOn <= today), canWrite: source.canWrite,
    clientName: (clientId: string) => names.get(clientId),
    nameOf: (userId: string) => team.find(member => member.userId === userId)?.name,
    done: (task: ClientNote) => void source.save(changeNote(task, { done: true }), false),
  };
}

/** List while the archive opens (#58 C2): placeholders under the same heading, a quiet status line. */
function OpeningLists() {
  return <section className="home-section" aria-labelledby="home-quotes-title">
    <h2 id="home-quotes-title" className="home-h2">Preventivi recenti</h2>
    <InlineStatus quiet>Apertura dell’archivio…</InlineStatus>
    <Skeleton lines={4} />
  </section>;
}

/** Operational home (#42, #220): start a quote, do what is due, resume the draft, check the rest. */
export const Home: React.FC<HomeProps> = ({
  clients, settings, lastQuoteId, onboardingHidden, onHideOnboarding, onNewQuote, onNewClient,
  onOpenQuote, onOpenClient, onOpenProfile, onShowQuotes, onShowClients, onOpenStats, now = new Date(), commercial, onFollowUp, loading = false, onOpenTasks, onOpenTask, notes, team,
}) => {
  const { sent, view } = useHomeCommercial({ clients, commercial, onFollowUp, now });
  const tasks = useHomeTasks({ clients, notes, team, now });
  const last = pickResume(clients, lastQuoteId);
  // Quotes still to finish, the last one opened first. Already sent: not here, it stays in the lists with its state.
  // States not known: only the last one opened is offered.
  const drafts = last ? [last, ...recentQuotes(clients, Infinity).filter(entry => entry.quote.id !== last.quote.id)].filter(entry => {
    const status = view?.statusOf(entry.quote.id);
    return status ? status.status === 'draft' && !status.archived : entry === last;
  }) : [];
  const resume = drafts[0] ?? null;
  const quotes = recentQuotes(clients, 5).filter(entry => entry.quote.id !== resume?.quote.id).slice(0, 4);
  // While the archive opens nothing is known about it yet: not a first run.
  const firstRun = !last && !loading;
  const people = firstRun ? recentClients(clients, 3) : [];
  const profileDone = missingCompanyProfile(settings).length === 0;
  const steps = onboardingHidden || loading ? null : firstSteps(clients, { profileDone, sent });
  const nudge = !steps && !onboardingHidden && !loading && !profileDone;
  const newest = recentQuotes(clients, 1)[0]?.quote.id;
  const openNewest = newest ? () => onOpenQuote(newest) : undefined;

  const company = settings.name?.trim();
  const lede = loading
    ? `${capitalise(longToday.format(now))} · apertura dell’archivio in corso, un momento.`
    : firstRun
    ? 'Per il primo preventivo bastano il nome del cliente e le misure.'
    : capitalise(longToday.format(now));

  // Same reasons as «Da fare»: the number on the tab counts the rows that carry one.
  const due = new Map(todoRows(view?.items ?? [], now).map(row => [row.quoteId, row]));
  const attention = quotes.flatMap(entry => due.get(entry.quote.id) ?? []);
  const recent = quotes.length > 0 && <>
    <div className="home-section-head">
      <h2 id="home-quotes-title" className="home-h2">Preventivi recenti</h2>
      <Button variant="ghost" onClick={onShowQuotes} iconEnd={<ChevronRight size={18} aria-hidden="true" />}>Vedi tutti</Button>
    </div>
    <ul className="home-list">
      {quotes.map(entry => <li key={entry.quote.id}>
        <RowLink href={formatRoute({ name: 'quote', quoteId: entry.quote.id })} onOpen={() => onOpenQuote(entry.quote.id)}>
          <span className="home-row__text">
            <span className="home-row__title">{quoteTitle(entry)}</span>
            <span className="home-row__meta"><span>{entry.client.name}</span> · {displayDate(entry.quote.date, now)}</span>
            {due.has(entry.quote.id) && <span className="home-todo__label" data-overdue={due.get(entry.quote.id)!.overdue || undefined}>{due.get(entry.quote.id)!.reason}</span>}
          </span>
          <span className="home-row__end">
            <span className="home-row__amount">{money(entry.quote.totalCost)}</span>
            {view && <QuoteStatusChip view={view.statusOf(entry.quote.id)} size="sm" short />}
          </span>
        </RowLink>
      </li>)}
    </ul>
  </>;

  const sections: HomeSection[] = [];
  const calls = view?.items ?? null;
  if (calls || (tasks.total && !loading)) sections.push({
    id: 'todo', label: 'Da fare', count: new Set(calls?.map(item => item.quoteId)).size + tasks.due.length,
    late: !!calls?.some(item => item.overdue) || tasks.due.some(task => task.dueOn! < followUpIn(0, now)),
    content: <>
      {calls ? <TodoList items={calls} upcoming={view!.upcoming} onOpen={onOpenQuote} now={now} phoneOf={view!.phoneOf} nameOf={tasks.nameOf} hideEmpty={tasks.due.length > 0}
        onSnooze={view!.onSnooze} onDone={view!.onDone} onAddToCalendar={view!.onAddToCalendar} /> : <h2 className="sr-only">Da fare</h2>}
      {onOpenTasks && <HomeTasks due={tasks.due} total={tasks.total} canWrite={tasks.canWrite} clientName={tasks.clientName}
        onDone={tasks.done} onOpenTask={onOpenTask ?? (task => onOpenClient(task.clientId))} onOpenAll={onOpenTasks} now={now} />}
    </>,
  });
  if (recent) sections.push({ id: 'recent', label: 'Recenti', count: attention.length, late: attention.some(row => row.overdue), content: recent });
  if (view?.stats) for (const [kind, label] of [['awaiting', 'In attesa'], ['accepted', 'Accettati']] as const) sections.push({
    id: kind, label, count: view.stats[kind].quotes.length,
    content: <HomeStats kind={kind} stats={view.stats} onOpen={onOpenQuote} now={now} onRemind={view.onRemind} onOpenStats={onOpenStats} />,
  });
  const callout = steps && <FirstSteps steps={steps} open={firstRun} onHide={onHideOnboarding}
    actions={{ quote: onNewQuote, work: openNewest, profile: onOpenProfile, send: openNewest }} />;
  // One list alone needs no tabs.
  const tabbed = sections.length > 1;
  const invite = !!view && !view.stats;
  const aside = invite || nudge || (!!steps && !firstRun);

  // One tree for both states, so the greeting and the date stay the same elements when the lists arrive.
  return <div className="home" aria-busy={loading || undefined}>
    <header className="home-hero">
      <HeroStrokes />
      <div className="home-hero__text">
        {/* One sentence for who listens, two weights for who looks: the greeting is quiet, the name is the title. */}
        <h1 className="page-title">{company
          ? <><span className="home-hero__greeting">{greeting(now)},</span>{' '}<span className="home-hero__name">{company}</span></>
          : homeHeadline('', now)}</h1>
        <p className="home-lede">{lede}</p>
      </div>
      <div className="home-actions">
        <Button size="lg" iconStart={<FilePlus2 size={20} aria-hidden="true" />} onClick={onNewQuote} id="home-new-quote" disabled={loading}>
          {firstRun ? 'Crea il primo preventivo' : 'Nuovo preventivo'}
        </Button>
        <Button size="lg" variant="outline" onClick={onNewClient} id="home-new-client" disabled={loading}>Nuovo cliente</Button>
      </div>
    </header>

    <div className={`home-grid${aside ? '' : ' home-grid--single'}`}>
      <div className="home-main">
        {loading && <OpeningLists />}
        {firstRun && callout}
        {/* Clients saved but no quote yet: they must not look lost. With quotes, their names are in the rows below. */}
        {firstRun && people.length > 0 && <section aria-labelledby="home-clients-title" className="home-section">
          <div className="home-section-head">
            <h2 id="home-clients-title" className="home-h2">I tuoi clienti</h2>
            <Button variant="ghost" onClick={onShowClients} iconEnd={<ChevronRight size={18} aria-hidden="true" />}>Vedi tutti</Button>
          </div>
          <ul className="home-list">
            {people.map(({ info }) => <li key={info.id}>
              <RowLink href={formatRoute({ name: 'client', clientId: info.id })} onOpen={() => onOpenClient(info.id)}>
                <span className="home-row__text">
                  <span className="home-row__title">{info.name}</span>
                  <span className="home-row__meta">{customerDescriptor(info) || 'Nessun contatto'}</span>
                </span>
                <ChevronRight size={18} aria-hidden="true" className="home-row__chevron" />
              </RowLink>
            </li>)}
          </ul>
        </section>}
        {resume && <Resume entries={drafts} onOpen={onOpenQuote} onShowAll={onShowQuotes} now={now} />}
        {tabbed && <HomeSections label="Preventivi e cose da fare" sections={sections} />}

        {!tabbed && recent && <section aria-labelledby="home-quotes-title" className="home-section">{recent}</section>}
      </div>

      {aside && <aside className="home-side" aria-label="Consigli">
        {invite && <p className="home-muted home-stats-invite">Quando invii un preventivo, qui vedi chi deve ancora rispondere e cosa ti hanno accettato.</p>}
        {!firstRun && callout}
        {nudge && <ProfileNudge onOpen={onOpenProfile} onHide={onHideOnboarding} />}
      </aside>}
    </div>
  </div>;
};

export default Home;
