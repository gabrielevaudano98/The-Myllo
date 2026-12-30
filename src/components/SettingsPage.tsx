import React, { useEffect, useRef, useState } from 'react';
import { BellRing, CheckCheck, EyeOff, ListChecks, Monitor, Moon, NotebookPen, PhoneCall, Sun } from 'lucide-react';
import { Button, Card, InlineStatus, SegmentedControl, Switch } from '../../components/ui';
import type { CompanyLogo, CompanySettings, Pricing } from '../../types';
import { useSession } from '../contexts/SessionContext';
import { useCollaborators, useWorkspaceList } from '../hooks/useMembers';
import { useRole } from '../hooks/useRole';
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
import { SettingsFacts, type SettingsFact } from './SettingsFacts';
import { EmailFields, EmailPreview } from './SettingsPageEmail';
import { CompanyFields, CompanyPreview } from './SettingsPageCompany';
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

/** Parts of the app the impresa can do without: what each one brings. */
const PARTS: Record<'crm' | 'notes', { label: string; on: string; off: string; offText: string; facts: SettingsFact[] }> = {
  crm: {
    label: 'Stati e richiami', on: 'Attivi per tutta l’impresa', off: 'Spenti per tutta l’impresa',
    offText: 'Vedi solo clienti, preventivi, importi e note. Niente è andato perso: se li mostri di nuovo ritrovi tutto aggiornato.',
    facts: [
      { icon: CheckCheck, title: 'A che punto è ogni preventivo', text: 'Bozza, inviato, accettato o rifiutato.' },
      { icon: PhoneCall, title: 'Chi richiamare', text: 'Il prossimo passo di ogni cliente, nella sua scheda e nella Home.' },
      { icon: BellRing, title: 'I promemoria', text: 'Scegli un giorno e ritrovi il cliente da richiamare.' },
    ],
  },
  notes: {
    label: 'Note interne e attività', on: 'Attive per tutta l’impresa', off: 'Spente per tutta l’impresa',
    offText: 'Le note interne restano salvate e tornano come prima quando le mostri di nuovo. Finché sono nascoste non ricevi avvisi sulle attività.',
    facts: [
      { icon: NotebookPen, title: 'Note interne', text: 'Una pagina di appunti in ogni cliente, cantiere e preventivo.' },
      { icon: ListChecks, title: 'Attività', text: 'Le cose da fare, tutte insieme dalla Home.' },
      { icon: EyeOff, title: 'Solo per voi', text: 'Il cliente non le vede mai.' },
    ],
  },
};

const INTRO: Record<SettingsPageId, string> = {
  azienda: 'Compaiono in testa ai preventivi. Solo la ragione sociale è obbligatoria.',
  collaboratori: 'Chi lavora con te sugli stessi clienti e preventivi.',
  condizioni: 'I nuovi preventivi partono così. Puoi sempre cambiare nel singolo preventivo.',
  pdf: 'Cosa compare in fondo a ogni preventivo. È tutto facoltativo.',
  email: 'Myllo invia i preventivi a nome della tua impresa. Scegli dove ricevere le risposte.',
  richiami: 'Myllo può tenere il filo dei preventivi: a che punto sono e chi richiamare. Se non ti serve, nascondilo.',
  note: 'Appunti e cose da fare, dove servono. Se non ti servono, nascondili.',
  notifiche: 'Un avviso sul telefono o sul computer quando hai qualcosa da fare.',
  account: 'Chi sei su Myllo, come accedi e da quali dispositivi.',
  app: 'Queste scelte valgono solo su questo dispositivo.',
};

export const SettingsPage: React.FC<SettingsPageProps> = ({ page, theme, setTheme, onBack, backLabel = null, onOpen, settings, onSaveSettings }) => {
  const { session } = useSession();
  const accountId = session?.user.id ?? 'anonymous';
  const [edits, setEdits] = useState<SettingsEdits>(() => pruneEdits(settings, draftStore.get(accountId)));
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const collaborators = useCollaborators(settings.name);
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
  useEffect(() => {
    if (shownPage.current === page) return;
    shownPage.current = page;
    setPhase({ kind: 'idle' });
    setShown({});
    setQuery('');
    const part = target.current ? document.getElementById(target.current) : null;
    target.current = null;
    // A choice takes the focus on what is chosen, a panel on its title or on the button that opens it.
    const element = part?.matches('input, select, textarea, button') ? part : part?.querySelector<HTMLElement>('input:checked') ?? part?.querySelector<HTMLElement>('h2, button') ?? title.current;
    if (!element) return;
    if (element.tabIndex < 0) element.tabIndex = -1;
    element.focus({ preventScroll: true });
    if (!part) return;
    // After the router has moved the new screen to the top.
    const frame = requestAnimationFrame(() => part.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [page]);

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
    collaborators: { count: collaborators.members?.length ?? 1, invites: collaborators.invites.length, owner: !readOnly }, readOnly, push });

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
          <div className="ui-card settings-split__fields">{fields}</div>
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
    return <Card className="settings-part" title={on ? part.on : part.off} actions={
      <Switch label={`Mostra ${part.label.toLowerCase()}`} checked={on} busy={busy} disabled={readOnly} onChange={next => void toggle(key, next)} />}>
      {!on && <p className="settings-part__off">{part.offText}</p>}
      <SettingsFacts facts={part.facts} muted={!on} />
      {phase.kind === 'failed' && <InlineStatus tone="danger">{phase.message}</InlineStatus>}
    </Card>;
  };
  const body = () => {
    switch (page) {
      case 'azienda':
        return form('company', <CompanyFields values={values} error={visibleError('company')} onChange={change} onTouched={touch}
          onLogo={(logo: CompanyLogo | null) => edit({ logo })} />, <CompanyPreview values={values} />);
      case 'pdf':
        return form('pdf', <PdfFields values={values} error={visibleError('pdf')} onChange={change} onTouched={touch} />, <PdfPreview values={values} />);
      case 'condizioni':
        return form('terms', <TermsFields value={values.pricingDefaults} error={visibleError('terms')('pricingDefaults')}
          onChange={(next: Pricing | undefined) => edit({ pricingDefaults: sameTerms(next, settings.pricingDefaults) ? settings.pricingDefaults : next })} />,
          <TermsPreview value={values.pricingDefaults} />);
      case 'email':
        return form('email', <EmailFields values={values} error={visibleError('email')('replyTo')} onChange={value => change('replyTo', value)} onTouched={() => touch('replyTo')} />,
          <EmailPreview values={values} />);
      case 'richiami':
        return visibility('crm');
      case 'note':
        return visibility('notes');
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
          <Card title="Copia dei dati e chiusura" description="Puoi scaricare clienti e preventivi. Chi chiude l’account elimina tutto."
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
        <SettingsNav groups={groups} current={page} onOpen={entry => {
          if (entry.id !== page) onOpen(entry.route, { replace: entry.route.name === 'settings' });
        }} />
        <div className="settings-content" data-split={FORM_OF[page] ? true : undefined}>
          <div className="settings-head">
            {backLabel !== null && <BackLink label={backLabel} onClick={onBack} />}
            <h1 ref={title} tabIndex={-1}>{SETTINGS_PAGE_TITLES[page]}</h1>
            <p className="settings-intro">{INTRO[page]}</p>
          </div>
          {readOnly && (FORM_OF[page] || page === 'richiami' || page === 'note') && <InlineStatus tone="info">Puoi leggere questi dati. Li cambia solo il Titolare dell’impresa.</InlineStatus>}
          {body()}
        </div>
      </div>
    </div>
  );
};
