import React, { useEffect, useRef, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { Button, Card, InlineStatus, SegmentedControl, Switch } from '../../components/ui';
import type { CompanyLogo, CompanySettings, Pricing } from '../../types';
import { useSession } from '../contexts/SessionContext';
import { useCollaborators, useWorkspaceList } from '../hooks/useMembers';
import { useQuoteNumbering } from '../hooks/useNumbering';
import { useRole } from '../hooks/useRole';
import { formatQuoteCode, italianDay } from '../domain/quoteNumbering';
import type { SaveOutcome, SettingsCommand } from '../domain/settingsSave';
import { createDraftStore, pruneEdits, type SettingsEdits } from '../domain/settingsDraft';
import { SECTION_KEYS, sectionEdits, sectionErrors, type SettingsSection } from '../domain/settingsValidation';
import { settingsIndex, type SettingsEntryId } from './SettingsPageEntries';
import { SETTINGS_PAGE_TITLES, type Route, type SettingsPageId } from '../navigation/routes';
import { LEAVE_DISCARD_EVENT } from '../navigation/useWorkspaceRouter';
import { pushState } from '../services/pushDevice';
import { saveStatusView, type SaveState } from '../services/errors';
import type { ThemePreference } from '../utils/theme';
import { APP_VERSION_LABEL } from '../utils/appVersion';
import { AccountSecurity } from './AccountSecurity';
import { BackLink } from './BackLink';
import { CollaboratorsSection } from './CollaboratorsSection';
import { NotificationsPanel } from './NotificationsPanel';
import { SettingsIndex, SettingsNav } from './SettingsNav';
import { EmailFields, EmailPreview } from './SettingsPageEmail';
import { CompanyFields, CompanyPreview } from './SettingsPageCompany';
import { NumberingPanel } from './SettingsPageNumbering';
import { PdfFields, PdfPreview } from './SettingsPagePdf';
import { SettingsSearch } from './SettingsPageSearch';
import { sameTerms, TermsFields, TermsPreview } from './SettingsPageTerms';
import { SignOutButton } from './SignOutButton';
import { StoragePanel } from './StoragePanel';
import { WorkspaceMenu } from './WorkspaceMenu';
import '../styles/settings.css';

// Unsaved edits per account, in memory only: they survive a session that ends under the page.
const draftStore = createDraftStore();

export interface SettingsPageProps {
  /** The topic shown; without it, the index (#209). */
  page?: SettingsPageId;
  theme: ThemePreference;
  setTheme: (t: ThemePreference) => void;
  onBack: () => void;
  /** Back destination name (#41); null hides the link (Settings reached from the navigation). */
  backLabel?: string | null;
  /** Opens a topic. The workspace router asks first when the current one has unsaved changes. */
  onOpen: (route: Route, options?: { replace?: boolean }) => void;
  settings: CompanySettings;
  onSaveSettings: (c: SettingsCommand) => Promise<SaveOutcome>;
}

type Phase = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; sync: 'scheduled' | 'offline'; at: Date } | { kind: 'failed'; message: string };

/** Pages with a form: one page, one save. */
const FORM_OF: Partial<Record<SettingsPageId, SettingsSection>> = { azienda: 'company', pdf: 'pdf', condizioni: 'terms', email: 'email' };

/** Parts of the app the impresa can do without. */
const PARTS: Record<'crm' | 'notes', { label: string; on: string; off: string }> = {
  crm: {
    label: 'Stati e richiami', on: 'A che punto è ogni preventivo e quali clienti richiamare.',
    off: 'Spenti: vedi solo clienti, preventivi e importi. Niente è andato perso.',
  },
  notes: {
    label: 'Note interne e attività', on: 'Appunti e cose da fare. Il cliente non le vede mai.',
    off: 'Spente: niente avvisi sulle attività. Le note restano salvate.',
  },
};

const INTRO: Record<SettingsPageId, string> = {
  azienda: 'Compaiono in testa ai preventivi.',
  collaboratori: 'Chi lavora con te sugli stessi preventivi.',
  numerazione: 'Il codice che ogni nuovo preventivo riceve da solo.',
  condizioni: 'I nuovi preventivi partono così.',
  pdf: 'Cosa compare in fondo al preventivo.',
  email: 'Dove ti rispondono i clienti.',
  richiami: 'Tieni solo quello che ti serve. Vale per tutta l’impresa.',
  note: 'Tieni solo quello che ti serve. Vale per tutta l’impresa.',
  notifiche: 'Un avviso quando hai qualcosa da fare.',
  account: 'Come accedi e da quali dispositivi.',
  app: 'Valgono solo su questo dispositivo.',
};

export const SettingsPage: React.FC<SettingsPageProps> = ({ page, theme, setTheme, onBack, backLabel = null, onOpen, settings, onSaveSettings }) => {
  const { session } = useSession();
  const accountId = session?.user.id ?? 'anonymous';
  const [edits, setEdits] = useState<SettingsEdits>(() => pruneEdits(settings, draftStore.get(accountId)));
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const collaborators = useCollaborators(settings.name);
  const numbering = useQuoteNumbering();
  // The company belongs to the Titolare: a Collaboratore reads it (#55).
  const { role } = useRole();
  const readOnly = role !== null && role !== 'owner';
  // «Cambia impresa» (R-45): an entry of the account page, only with at least two imprese.
  const workspaceList = useWorkspaceList();
  const dirty = pruneEdits(settings, edits);
  const values: CompanySettings = { ...settings, ...dirty };
  const hasChanges = Object.keys(dirty).length > 0;
  const busy = phase.kind === 'saving';

  useEffect(() => { draftStore.set(accountId, dirty); });
  useEffect(() => {
    // «Esci senza salvare» in the workspace leave dialog (links, navigation bar, browser Back, sign-out).
    const onDiscard = () => { draftStore.discard(accountId); setEdits({}); };
    window.addEventListener(LEAVE_DISCARD_EVENT, onDiscard);
    return () => window.removeEventListener(LEAVE_DISCARD_EVENT, onDiscard);
  }, [accountId]);
  useEffect(() => {
    if (!hasChanges && !busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasChanges, busy]);

  // A new topic starts clean, with the focus on its title or on the field chosen in the search.
  const title = useRef<HTMLHeadingElement>(null);
  const target = useRef<string | null>(null);
  const shownPage = useRef(page);
  const waiting = page === 'numerazione' && numbering.status === 'loading';
  useEffect(() => {
    if (shownPage.current === page) return;
    shownPage.current = page;
    setPhase({ kind: 'idle' });
    setShown({});
    setQuery('');
    const part = target.current ? document.getElementById(target.current) : null;
    if (!waiting) target.current = null;
    // A choice takes the focus on what is chosen, a panel on its title or on the button that opens it.
    const element = part?.matches('input, select, textarea, button') ? part : part?.querySelector<HTMLElement>('input:checked') ?? part?.querySelector<HTMLElement>('h2, button') ?? title.current;
    if (!element) return;
    if (element.tabIndex < 0) element.tabIndex = -1;
    element.focus({ preventScroll: true });
    if (!part) return;
    // After the router has moved the new screen to the top.
    const frame = requestAnimationFrame(() => part.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new page moves the focus
  }, [page]);
  // «Numerazione» comes from the server: the field chosen in the search takes the focus once it is there, unless the person moved on.
  useEffect(() => {
    if (waiting || page !== 'numerazione' || !target.current) return;
    const part = document.getElementById(target.current);
    target.current = null;
    if (!part || (document.activeElement !== title.current && document.activeElement !== document.body)) return;
    (part.matches('input, select') ? part : part.querySelector<HTMLElement>('input:checked'))?.focus({ preventScroll: true });
    part.scrollIntoView({ block: 'center' });
  }, [page, waiting]);

  const edit = (patch: SettingsEdits) => { setEdits(previous => ({ ...previous, ...patch })); setPhase(previous => previous.kind === 'saving' ? previous : { kind: 'idle' }); };
  const change = (key: keyof CompanySettings, value: string) => edit({ [key]: value });
  const touch = (key: keyof SettingsEdits) => setShown(previous => ({ ...previous, [key]: true }));
  const errorsFor = (section: SettingsSection) => sectionErrors(section, values);
  const visibleError = (section: SettingsSection) => (key: keyof SettingsEdits) => (shown[key] || shown[`#${section}`]) ? errorsFor(section)[key] : undefined;
  const sectionDirty = (section: SettingsSection) => Object.keys(sectionEdits(section, dirty)).length > 0;

  async function save(section: SettingsSection, event?: React.FormEvent) {
    event?.preventDefault();
    if (busy || !sectionDirty(section)) return;
    const errors = errorsFor(section);
    setShown(previous => ({ ...previous, [`#${section}`]: true }));
    const firstInvalid = SECTION_KEYS[section].find(key => errors[key]);
    if (firstInvalid) {
      // After the message is on its field.
      requestAnimationFrame(() => (document.querySelector<HTMLElement>('.settings-form [aria-invalid="true"]') ?? document.getElementById(`settings-${firstInvalid}`))?.focus());
      return;
    }
    const own = sectionEdits(section, dirty);
    setPhase({ kind: 'saving' });
    let next: Phase;
    try {
      const outcome = await onSaveSettings({ type: 'edit-fields', edits: own });
      if (outcome.kind === 'saved') {
        setEdits(previous => { const rest = { ...previous }; for (const key of Object.keys(own) as (keyof SettingsEdits)[]) delete rest[key]; return rest; });
        next = { kind: 'saved', sync: outcome.sync, at: new Date() };
      } else next = { kind: 'failed', message: outcome.reason === 'busy' ? outcome.message : `${outcome.message} Le modifiche non sono andate perse.` };
    } catch { next = { kind: 'failed', message: 'Salvataggio non riuscito. Le modifiche non sono andate perse.' }; }
    if (shownPage.current !== page) return; // left meanwhile: nothing to report on another topic
    setPhase(next);
    if (next.kind === 'saved') title.current?.focus({ preventScroll: true }); // «Salva» goes away with nothing left to save
  }
  /** One choice, saved as it is made. */
  async function toggle(key: 'crm' | 'notes', on: boolean) {
    setPhase({ kind: 'saving' });
    const outcome = await onSaveSettings({ type: 'edit-fields', edits: { [key]: on } }).catch(() => null);
    setPhase(outcome?.kind === 'saved' ? { kind: 'idle' } : { kind: 'failed', message: outcome?.kind === 'failed' ? outcome.message : 'Salvataggio non riuscito. Riprova.' });
  }
  function discard(section: SettingsSection) {
    setEdits(previous => { const rest = { ...previous }; for (const key of SECTION_KEYS[section]) delete rest[key]; return rest; });
    setShown({});
    setPhase({ kind: 'idle' });
    title.current?.focus({ preventScroll: true }); // the bar with the pressed button goes away
  }

  function status(section: SettingsSection) {
    const state: SaveState = phase.kind === 'saving' ? { state: 'saving' }
      : phase.kind === 'failed' ? { state: 'failed' }
      : sectionDirty(section) ? { state: 'dirty' }
      : phase.kind === 'saved' ? { state: 'saved', at: phase.at, offline: phase.sync === 'offline' }
      : { state: 'idle' };
    const view = saveStatusView(state);
    if (phase.kind === 'failed') return <InlineStatus tone={view.tone} title={view.text} action={<Button type="button" variant="outline" disabled={busy} onClick={() => void save(section)}>Riprova</Button>}>{phase.message}</InlineStatus>;
    return <InlineStatus tone={view.tone} quiet live="polite">{view.text}</InlineStatus>;
  }

  const device = session?.user.id && settings.notes !== false ? pushState(session.user.id) : null;
  const push = device === 'on' || device === 'off' ? device : undefined;
  const groups = settingsIndex({ settings, accountEmail: session?.user.email, theme, severalWorkspaces: workspaceList.workspaces.length > 1,
    collaborators: { count: collaborators.members?.length ?? 1, invites: collaborators.invites.length, owner: !readOnly }, readOnly, push,
      nextQuoteCode: numbering.value ? formatQuoteCode(numbering.value, numbering.value.next, italianDay()) : undefined });

  if (!page) {
    const unsaved = new Set<SettingsEntryId>((Object.keys(FORM_OF) as SettingsPageId[]).filter(id => sectionDirty(FORM_OF[id]!)));
    return (
      <div className="settings-page">
        <div className="settings-top">
        <div className="settings-head">
          {backLabel !== null && <BackLink label={backLabel} onClick={onBack} />}
          <h1 ref={title} tabIndex={-1}>Impostazioni</h1>
        </div>
        <SettingsSearch groups={groups} query={query} onQueryChange={setQuery}
          onOpen={match => { target.current = match.target ?? null; onOpen(match.entry.route); }} />
        </div>
        {!query.trim() && <SettingsIndex groups={groups} settings={settings} unsaved={unsaved} onOpen={entry => onOpen(entry.route)} />}
      </div>
    );
  }

  /** Fields, what they change beside them, and a bar that shows up only when there is something to save. */
  const form = (section: SettingsSection, fields: React.ReactNode, preview: React.ReactNode) => {
    const changed = sectionDirty(section);
    return (
      <fieldset disabled={busy || readOnly} style={{ display: 'contents' }}>
        <form className="settings-form settings-split" noValidate onSubmit={event => void save(section, event)} aria-label={SETTINGS_PAGE_TITLES[page]}>
          <div className="settings-split__fields">{fields}</div>
          {preview}
          {!readOnly && (changed || phase.kind !== 'idle') && <div className="settings-save settings-save--bar" data-dirty={changed || undefined}>
            <div className="settings-save__status">{status(section)}</div>
            <div className="settings-save__actions">
              {changed && <Button type="button" variant="ghost" onClick={() => discard(section)}>Scarta</Button>}
              {(changed || busy) && <Button type="submit" loading={busy} disabled={busy}>Salva</Button>}
            </div>
          </div>}
        </form>
      </fieldset>
    );
  };

  /** A part of the app shown or hidden for the whole impresa: applied at once, no «Salva». */
  const visibility = (key: 'crm' | 'notes') => {
    const part = PARTS[key];
    const on = settings[key] !== false;
    return <Card key={key} id={`funzione-${key}`} className="settings-part" title={part.label} description={on ? part.on : part.off} actions={
      <Switch label={`Mostra ${part.label.toLowerCase()}`} checked={on} busy={busy} disabled={readOnly} onChange={next => void toggle(key, next)} />} />;
  };
  const body = () => {
    switch (page) {
      case 'azienda':
        return form('company', <CompanyFields values={values} error={visibleError('company')} onChange={change} onTouched={touch}
          onLogo={(logo: CompanyLogo | null) => edit({ logo })} />, <CompanyPreview values={values} />);
      case 'pdf':
        return form('pdf', <PdfFields values={values} error={visibleError('pdf')} onChange={change} onTouched={touch} />, <PdfPreview values={values} />);
      case 'numerazione':
        return <NumberingPanel {...numbering} readOnly={readOnly} onSettled={() => title.current?.focus({ preventScroll: true })} />;
      case 'condizioni':
        return form('terms', <TermsFields value={values.pricingDefaults} error={visibleError('terms')('pricingDefaults')}
          onChange={(next: Pricing | undefined) => edit({ pricingDefaults: sameTerms(next, settings.pricingDefaults) ? settings.pricingDefaults : next })} />,
          <TermsPreview value={values.pricingDefaults} />);
      case 'email':
        return form('email', <EmailFields values={values} error={visibleError('email')('replyTo')} onChange={value => change('replyTo', value)} onTouched={() => touch('replyTo')} />,
          <EmailPreview values={values} />);
      case 'richiami': case 'note': // one page, two addresses
        return <>
          {visibility('crm')}{visibility('notes')}
          {phase.kind === 'failed' && <InlineStatus tone="danger">{phase.message}</InlineStatus>}
        </>;
      case 'collaboratori':
        return <CollaboratorsSection {...collaborators} />;
      case 'notifiche':
        return session?.user.id ? <NotificationsPanel userId={session.user.id} /> : null;
      case 'account':
        return <>
          <Card id="account" title="Il tuo account" description={session?.user.email} actions={<SignOutButton variant="button" />}>
            <WorkspaceMenu {...workspaceList} />
          </Card>
          <div id="sicurezza"><AccountSecurity /></div>
          <Card title="Copia dei dati e chiusura" description="Scarica clienti e preventivi, o chiudi l’account."
            actions={<Button variant="outline" onClick={() => onOpen({ name: 'import-export' })}>Vai ai dati</Button>} />
        </>;
      case 'app':
        return <>
          <Card id="aspetto" title="Tema">
            <SegmentedControl label="Tema dell’app" hideLabel value={theme} onChange={setTheme} options={[
              { value: 'light', label: 'Chiaro', icon: <Sun size={18}/> },
              { value: 'dark', label: 'Scuro', icon: <Moon size={18}/> },
              { value: 'system', label: 'Sistema', icon: <Monitor size={18}/> },
            ]}/>
          </Card>
          {session?.user.id && <div id="dispositivo"><StoragePanel userId={session.user.id} /></div>}
          <Card id="informazioni" title="Versione dell’app" description={<span data-testid="app-version">{APP_VERSION_LABEL}</span>} />
        </>;
    }
  };

  return (
    <div className="settings-page">
      <div className="settings-layout">
        {/* Topics replace each other in the history: Back always leaves towards where Settings was opened. */}
        <SettingsNav groups={groups} current={page === 'note' ? 'richiami' : page} onOpen={entry => {
          if (entry.id !== page) onOpen(entry.route, { replace: entry.route.name === 'settings' });
        }} />
        <div className="settings-content" data-split={FORM_OF[page] || page === 'numerazione' ? true : undefined}>
          <div className="settings-head">
            {backLabel !== null && <BackLink label={backLabel} onClick={onBack} />}
            <h1 ref={title} tabIndex={-1}>{SETTINGS_PAGE_TITLES[page]}</h1>
            <p className="settings-intro">{INTRO[page]}</p>
          </div>
          {readOnly && (FORM_OF[page] || page === 'richiami' || page === 'note' || page === 'numerazione') && <InlineStatus tone="info">Puoi leggere questi dati. Li cambia solo il Titolare dell’impresa.</InlineStatus>}
          {body()}
        </div>
      </div>
    </div>
  );
};
