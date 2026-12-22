import { useSession } from '../contexts/SessionContext';
import { AccountSecurity } from './AccountSecurity';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Building2, Database, FileText, HardDrive, ImagePlus, Info, Layers, LogOut, Mail, Moon, Palette, Receipt, ShieldCheck, Sun, Monitor, QrCode, Tags, Trash2, UserRound, Users } from 'lucide-react';
import { Button, Card, Dialog, InlineStatus, SegmentedControl, TextAreaField, TextField } from '../../components/ui';
import { CompanyLogo, CompanySettings, Pricing } from '../../types';
import { TermsFields } from './SettingsPageTerms';
import { CollaboratorsSection } from './CollaboratorsSection';
import { useCollaborators, useWorkspaceList } from '../hooks/useMembers';
import { WorkspaceMenu } from './WorkspaceMenu';
import { sectionMode } from '../domain/members';
import { LogoError, LOGO_ERROR_MESSAGES, processLogoFile } from '../domain/companyLogo';
import type { SaveOutcome, SettingsCommand } from '../domain/settingsSave';
import { pruneEdits, createDraftStore, type SettingsEdits } from '../domain/settingsDraft';
import { SECTION_KEYS, sectionEdits, sectionErrors, type SettingsSection } from '../domain/settingsValidation';
import { companyFooterLines, companyHeaderLines } from '../domain/companyContact';
import { resolveQrTarget } from '../domain/qrTarget';
import type { ThemePreference } from '../utils/theme';
import '../styles/settings.css';
import { StoragePanel } from './StoragePanel';
import { BackLink } from './BackLink';
import { SettingsNav, type SettingsNavGroup } from './SettingsNav';
import { APP_VERSION_LABEL } from '../utils/appVersion';
import { saveStatusView, type SaveState } from '../services/errors';
import { LEAVE_DISCARD_EVENT } from '../navigation/useWorkspaceRouter';

const draftStore = createDraftStore();

interface SettingsPageProps {
  theme: ThemePreference;
  setTheme: (t: ThemePreference) => void;
  onBack: () => void;
  /** Back destination name (#41); null hides the link (Settings reached from the navigation). */
  backLabel?: string | null;
  settings: CompanySettings;
  onSaveSettings: (c: SettingsCommand) => Promise<SaveOutcome>;
  onOpenModules: () => void;
  /** Opens "Eliminati" (#50). */
  onOpenTrash?: () => void;
  /** 0.0.4: «I miei prezzi» (#53) and «I tuoi dati» (#63, #65) screens. */
  onOpenCatalog?: () => void;
  onOpenYourData?: () => void;
}

type Phase = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; sync: 'scheduled' | 'offline'; at: Date } | { kind: 'failed'; message: string };

const companyFields = [
  { key: 'name', label: 'Ragione sociale', autoComplete: 'organization', wide: true },
  { key: 'address', label: 'Indirizzo', autoComplete: 'street-address' },
  { key: 'city', label: 'Città e CAP', autoComplete: 'address-level2' },
  { key: 'vat', label: 'Partita IVA', placeholder: '11 cifre', inputMode: 'numeric' },
  { key: 'cf', label: 'Codice fiscale', autoComplete: 'off' },
  { key: 'email', label: 'Email o PEC', type: 'email', autoComplete: 'email', spellCheck: false },
  { key: 'phone', label: 'Telefono', type: 'tel', autoComplete: 'tel' },
] as const;

export const SettingsPage: React.FC<SettingsPageProps> = ({ theme, setTheme, onBack, backLabel = 'Home', settings, onSaveSettings, onOpenModules, onOpenTrash, onOpenCatalog, onOpenYourData }) => {
  const { session, signOut } = useSession();
  const accountId = session?.user.id ?? 'anonymous';
  const [edits, setEdits] = useState<SettingsEdits>(() => pruneEdits(settings, draftStore.get(accountId)));
  const [phase, setPhase] = useState<Record<SettingsSection, Phase>>({ company: { kind: 'idle' }, pdf: { kind: 'idle' }, terms: { kind: 'idle' }, email: { kind: 'idle' } });
  // Collaboratori (#55): hidden for whoever works alone with invitations off.
  const collaborators = useCollaborators(settings.name);
  const showCollaborators = sectionMode(collaborators) !== 'hidden';
  // «Cambia impresa» (R-45): an entry of the account area, only with at least two imprese.
  const workspaceList = useWorkspaceList();
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [pending, setPending] = useState<(() => void) | null>(null);
  const dirty = pruneEdits(settings, edits);
  const values: CompanySettings = { ...settings, ...dirty };
  const hasChanges = Object.keys(dirty).length > 0;
  const saving = Object.values(phase).some(p => p.kind === 'saving');
  const busy = saving || signingOut;

  // The in-memory draft follows the edits (it survives the «Gestisci moduli» round trip) until
  // the user chooses to leave without saving: from then on nothing writes it back.
  const discarded = useRef(false);
  useEffect(() => { if (!discarded.current) draftStore.set(accountId, dirty); });
  const discardDraft = () => { discarded.current = true; draftStore.discard(accountId); };
  useEffect(() => {
    // «Esci senza salvare» in the workspace leave dialog (navigation bar, browser Back).
    const onDiscard = () => discardDraft();
    window.addEventListener(LEAVE_DISCARD_EVENT, onDiscard);
    return () => window.removeEventListener(LEAVE_DISCARD_EVENT, onDiscard);
  }, [accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!hasChanges && !saving) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasChanges, saving]);

  const guard = (action: () => void, discard = true) => {
    if (busy) return;
    if (!hasChanges) { action(); return; }
    setPending(() => () => { if (discard) discardDraft(); action(); });
  };
  async function handleSignOut() {
    setSigningOut(true);
    setLogoutError('');
    try { await signOut(); } catch {
      setLogoutError('Non è stato possibile uscire. Controlla la connessione e riprova.');
      setSigningOut(false);
    }
  }
  const [logoMessage, setLogoMessage] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  async function pickLogo(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLogoMessage('');
    setLogoBusy(true);
    try { setLogo(await processLogoFile(file)); } catch (error) { setLogoMessage(LOGO_ERROR_MESSAGES[error instanceof LogoError ? error.code : 'unreadable']); }
    setLogoBusy(false);
  }
  function setLogo(logo: CompanyLogo | null) {
    setEdits(previous => ({ ...previous, logo }));
    setPhase(previous => ({ ...previous, company: previous.company.kind === 'saved' || previous.company.kind === 'failed' ? { kind: 'idle' } : previous.company }));
  }
  const settle = (previous: Record<SettingsSection, Phase>) => Object.fromEntries(Object.entries(previous).map(([key, p]) =>
    [key, p.kind === 'saved' || p.kind === 'failed' ? { kind: 'idle' } : p])) as Record<SettingsSection, Phase>;
  function change(field: keyof CompanySettings, value: string) {
    setEdits(previous => ({ ...previous, [field]: value }));
    setPhase(settle);
  }
  function changePricing(next: Pricing | undefined) {
    setEdits(previous => ({ ...previous, pricingDefaults: next }));
    setPhase(settle);
  }
  const errorsFor = (section: SettingsSection) => sectionErrors(section, values);
  const visibleError = (section: SettingsSection, key: keyof SettingsEdits) => (shown[key] || shown[`#${section}`]) ? errorsFor(section)[key] : undefined;
  const sectionDirty = (section: SettingsSection) => Object.keys(sectionEdits(section, dirty)).length > 0;

  async function save(section: SettingsSection, event?: React.FormEvent) {
    event?.preventDefault();
    if (busy || !sectionDirty(section)) return;
    const errors = errorsFor(section);
    setShown(previous => ({ ...previous, [`#${section}`]: true }));
    const firstInvalid = SECTION_KEYS[section].find(key => errors[key]);
    if (firstInvalid) { document.getElementById(`settings-${firstInvalid}`)?.focus(); return; }
    const own = sectionEdits(section, dirty);
    setPhase(previous => ({ ...previous, [section]: { kind: 'saving' } }));
    let next: Phase;
    try {
      const outcome = await onSaveSettings({ type: 'edit-fields', edits: own });
      if (outcome.kind === 'saved') {
        setEdits(previous => { const rest = { ...previous }; for (const key of Object.keys(own) as (keyof SettingsEdits)[]) delete rest[key]; return rest; });
        next = { kind: 'saved', sync: outcome.sync, at: new Date() };
      } else next = { kind: 'failed', message: outcome.reason === 'busy' ? outcome.message : `${outcome.message} Le modifiche non sono andate perse.` };
    } catch { next = { kind: 'failed', message: 'Salvataggio non riuscito. Le modifiche non sono andate perse.' }; }
    setPhase(previous => ({ ...previous, [section]: next }));
  }
  function discard(section: SettingsSection) {
    setEdits(previous => { const rest = { ...previous }; for (const key of SECTION_KEYS[section]) delete rest[key]; return rest; });
    setShown(previous => { const rest = { ...previous }; for (const key of SECTION_KEYS[section]) delete rest[key]; delete rest[`#${section}`]; return rest; });
    setPhase(previous => ({ ...previous, [section]: { kind: 'idle' } }));
  }

  function status(section: SettingsSection) {
    const current = phase[section];
    const state: SaveState = current.kind === 'saving' ? { state: 'saving' }
      : current.kind === 'failed' ? { state: 'failed' }
      : sectionDirty(section) ? { state: 'dirty' }
      : current.kind === 'saved' ? { state: 'saved', at: current.at, offline: current.sync === 'offline' }
      : { state: 'idle' };
    const view = saveStatusView(state);
    if (current.kind === 'failed') return <InlineStatus tone={view.tone} title={view.text} action={<Button type="button" variant="outline" disabled={busy} onClick={() => void save(section)}>Riprova</Button>}>{current.message}</InlineStatus>;
    return <InlineStatus tone={view.tone} quiet live="polite">{view.text}</InlineStatus>;
  }

  const header = companyHeaderLines(values);
  const footer = companyFooterLines(values);
  const qr = resolveQrTarget(values.website);

  const groups: SettingsNavGroup[] = [
    { label: 'Azienda', items: [
      { id: 'dati-aziendali', label: 'Dati aziendali', icon: Building2, unsaved: sectionDirty('company') },
      { id: 'pdf', label: 'Preventivo PDF', icon: FileText, unsaved: sectionDirty('pdf') },
      { id: 'condizioni', label: 'Documento e condizioni', icon: Receipt, unsaved: sectionDirty('terms') },
      { id: 'invio-email', label: 'Invio email', icon: Mail, unsaved: sectionDirty('email') },
      { id: 'moduli', label: 'Moduli riutilizzabili', icon: Layers },
      ...(onOpenCatalog ? [{ id: 'prezzi', label: 'I miei prezzi', icon: Tags }] : []),
      ...(showCollaborators ? [{ id: 'collaboratori', label: 'Collaboratori', icon: Users }] : []),
    ] },
    { label: 'Accesso', items: [
      { id: 'account', label: 'Account', icon: UserRound },
      { id: 'sicurezza', label: 'Sicurezza', icon: ShieldCheck },
      ...(onOpenYourData ? [{ id: 'tuoi-dati', label: 'I tuoi dati', icon: Database }] : []),
    ] },
    { label: 'App', items: [
      { id: 'aspetto', label: 'Aspetto', icon: Palette },
      ...(session?.user.id ? [{ id: 'dispositivo', label: 'Spazio sul dispositivo', icon: HardDrive }] : []),
      ...(onOpenTrash ? [{ id: 'eliminati', label: 'Eliminati', icon: Trash2 }] : []),
      { id: 'informazioni', label: 'Informazioni', icon: Info },
    ] },
  ];

  const form = (section: SettingsSection, label: string, save_label: string, children: React.ReactNode) => (
    <form className="settings-form" noValidate onSubmit={event => void save(section, event)} aria-label={label}>
      {children}
      <div className="settings-save" data-dirty={sectionDirty(section) || undefined}>
        <div className="settings-save__status">{status(section)}</div>
        <div className="settings-save__actions">
          {sectionDirty(section) && <Button type="button" variant="ghost" onClick={() => discard(section)} disabled={busy}>Scarta</Button>}
          <Button type="submit" loading={phase[section].kind === 'saving'} disabled={!sectionDirty(section) || busy}>{save_label}</Button>
        </div>
      </div>
    </form>
  );

  return (
    <div className="settings-page">
      <div className="settings-head">
        {backLabel !== null && <BackLink label={backLabel} onClick={() => guard(onBack)} disabled={busy} />}
        <div className="settings-head__row">
          <h1>Impostazioni</h1>
          <Button variant="outline" aria-label="Esci dall’account" onClick={() => guard(() => void handleSignOut(), false)} disabled={busy}
            loading={signingOut} iconStart={<LogOut size={18} aria-hidden/>}>Esci</Button>
        </div>
        {logoutError && <InlineStatus tone="danger" live="assertive">{logoutError}</InlineStatus>}
      </div>
      <div className="settings-layout">
        <SettingsNav groups={groups} />
        <div className="settings-content">
          <div className="settings-group">
            <Card id="dati-aziendali" title="Dati aziendali" description="Compaiono sui preventivi. Solo la ragione sociale è obbligatoria.">
              <fieldset disabled={busy} style={{ display: 'contents' }}>
                {form('company', 'Dati aziendali', 'Salva dati aziendali', <>
                  <div className="settings-fields">
                    {companyFields.map(field => <TextField key={field.key} id={`settings-${field.key}`} fieldClassName={'wide' in field ? 'settings-wide' : undefined}
                      label={field.label} placeholder={'placeholder' in field ? field.placeholder : undefined} value={values[field.key] || ''}
                      type={'type' in field ? field.type : 'text'} autoComplete={'autoComplete' in field ? field.autoComplete : undefined}
                      inputMode={'inputMode' in field ? field.inputMode : undefined} spellCheck={'spellCheck' in field ? field.spellCheck : undefined}
                      error={visibleError('company', field.key)}
                      onBlur={() => setShown(previous => ({ ...previous, [field.key]: true }))}
                      onChange={event => change(field.key, event.target.value)}/>)}
                  </div>
                  <div className="settings-logo" role="group" aria-labelledby="settings-logo-label">
                    <div className="settings-logo__box">
                      {values.logo ? <img src={values.logo.dataUrl} width={values.logo.width} height={values.logo.height} alt="Anteprima del logo aziendale"/>
                        : <ImagePlus size={24} aria-hidden/>}
                    </div>
                    <div className="settings-logo__body">
                      <p id="settings-logo-label" className="settings-subtitle">Logo</p>
                      <p id="settings-logo-hint" className="settings-muted">PNG o JPEG, ridimensionato in automatico</p>
                      <div className="settings-logo__actions">
                        <input ref={logoInput} type="file" accept="image/png,image/jpeg" hidden tabIndex={-1} aria-hidden="true" data-testid="settings-logo-file" onChange={event => void pickLogo(event)}/>
                        <Button id="settings-logo" type="button" variant="outline" loading={logoBusy}
                          aria-describedby="settings-logo-hint" onClick={() => logoInput.current?.click()}>{values.logo ? 'Cambia logo' : 'Carica logo'}</Button>
                        {values.logo && <Button type="button" variant="ghost" onClick={() => { setLogoMessage(''); setLogo(null); }}>Rimuovi</Button>}
                      </div>
                    </div>
                    {(logoMessage || visibleError('company', 'logo')) && <InlineStatus className="settings-wide" tone="danger" live="assertive">{logoMessage || visibleError('company', 'logo')}</InlineStatus>}
                  </div>
                  <div className="letterhead" role="group" aria-label="Anteprima intestazione del PDF">
                    <p className="letterhead__caption">Così appare in testa al PDF</p>
                    <div className="letterhead__sheet">
                      {footer.name || header.length ? <>
                        <div>
                          {values.logo && <img src={values.logo.dataUrl} alt="Logo aziendale" className="letterhead__logo"/>}
                          <p className="letterhead__name">{footer.name || 'Ragione sociale'}</p>
                          <div className="letterhead__lines">{header.map(line => <span key={line}>{line}</span>)}</div>
                        </div>
                        <hr className="letterhead__rule"/>
                        <p className="letterhead__lines">{footer.contacts || 'Aggiungi email o telefono per i contatti'}</p>
                      </> : <p className="letterhead__empty">Inserisci i dati aziendali per vedere l’intestazione del preventivo.</p>}
                    </div>
                  </div>
                </>)}
              </fieldset>
            </Card>

            <Card id="pdf" title="Preventivo PDF" description="Cosa aggiungere in fondo al documento. Tutto facoltativo.">
              <fieldset disabled={busy} style={{ display: 'contents' }}>
                {form('pdf', 'Preventivo PDF', 'Salva preferenze PDF', <>
                  <TextField id="settings-website" label="Sito web per il QR code" placeholder="https://" inputMode="url" autoComplete="url" spellCheck={false}
                    value={values.website || ''} error={visibleError('pdf', 'website')}
                    onBlur={() => setShown(previous => ({ ...previous, website: true }))} onChange={event => change('website', event.target.value)}/>
                  <TextAreaField id="settings-disclaimer" label="Termini e condizioni" rows={4} value={values.disclaimer || ''} onChange={event => change('disclaimer', event.target.value)}/>
                  <TextAreaField id="settings-footnote" label="Nota finale" rows={3} value={values.footnote || ''} onChange={event => change('footnote', event.target.value)}/>
                  <div className="letterhead" role="group" aria-label="Anteprima piè di pagina del PDF">
                    <p className="letterhead__caption">Così appare in fondo al PDF</p>
                    <div className="letterhead__sheet">
                      {values.disclaimer?.trim() && <p className="letterhead__lines">{values.disclaimer.trim().slice(0, 200)}{values.disclaimer.trim().length > 200 ? '…' : ''}</p>}
                      {values.footnote?.trim() && <p className="letterhead__lines">{values.footnote.trim()}</p>}
                      <hr className="letterhead__rule"/>
                      <div className="letterhead__foot">
                        <span>{[footer.name, footer.contacts].filter(Boolean).join(' · ') || 'Nome e contatti dell’azienda'}</span>
                        {qr.ok && <span className="letterhead__qr"><span className="letterhead__qr-box"><QrCode size={28} aria-hidden/></span>{qr.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>}
                      </div>
                      {!qr.ok && <p className="letterhead__empty">{qr.message}</p>}
                    </div>
                  </div>
                </>)}
              </fieldset>
            </Card>

            <Card id="condizioni" title="Documento e condizioni" description="Come partono i nuovi preventivi. I preventivi già fatti non cambiano.">
              <fieldset disabled={busy} style={{ display: 'contents' }}>
                {form('terms', 'Documento e condizioni', 'Salva condizioni', <>
                  <TermsFields value={values.pricingDefaults} onChange={changePricing} error={visibleError('terms', 'pricingDefaults')} />
                </>)}
              </fieldset>
            </Card>

            <Card id="invio-email" title="Invio email" description="Le email partono da Myllo a nome della tua impresa.">
              <fieldset disabled={busy} style={{ display: 'contents' }}>
                {form('email', 'Invio email', 'Salva invio email', <>
                  <TextField id="settings-replyTo" label="Le risposte dei clienti arrivano a" type="email" autoComplete="email" spellCheck={false} optional
                    placeholder={values.email || 'nome@impresa.it'} value={values.replyTo || ''} error={visibleError('email', 'replyTo')}
                    hint={values.email ? `Se vuoto, all’email dei dati aziendali (${values.email}).` : 'Se vuoto, all’email dei dati aziendali.'}
                    onBlur={() => setShown(previous => ({ ...previous, replyTo: true }))} onChange={event => change('replyTo', event.target.value)}/>
                </>)}
              </fieldset>
            </Card>

            <Card id="moduli" title="Moduli riutilizzabili" description={`${settings.savedModules?.length ?? 0} ${settings.savedModules?.length === 1 ? 'modello pronto' : 'modelli pronti'} da inserire nei preventivi`}
              actions={<Button variant="outline" disabled={busy} onClick={() => { draftStore.set(accountId, dirty); onOpenModules(); }} iconEnd={<ArrowRight size={17} aria-hidden/>}>Gestisci moduli</Button>}>
              {hasChanges && <InlineStatus tone="info" quiet>Le modifiche non salvate restano in bozza finché torni qui.</InlineStatus>}
            </Card>

            {onOpenCatalog && <Card id="prezzi" title="I miei prezzi" description="Scegli le lavorazioni che fai e i tuoi prezzi: li ritrovi pronti in ogni preventivo."
              actions={<Button variant="outline" disabled={busy} onClick={() => { draftStore.set(accountId, dirty); onOpenCatalog(); }} iconEnd={<ArrowRight size={17} aria-hidden/>}>Apri i miei prezzi</Button>}/>}

            {showCollaborators && <div id="collaboratori"><CollaboratorsSection {...collaborators} /></div>}
          </div>

          <div className="settings-group">
            <Card id="account" title="Account" description={session?.user.email}>
              <WorkspaceMenu {...workspaceList} />
            </Card>

            <div id="sicurezza"><AccountSecurity /></div>

            {onOpenYourData && <Card id="tuoi-dati" title="I tuoi dati" description="Importa clienti, esporta tutto in CSV o JSON, chiudi l’account."
              actions={<Button variant="outline" disabled={busy} onClick={() => { draftStore.set(accountId, dirty); onOpenYourData(); }} iconEnd={<ArrowRight size={17} aria-hidden/>}>Apri I tuoi dati</Button>}/>}
          </div>

          <div className="settings-group">
            <Card id="aspetto" title="Aspetto" description="Si applica subito e resta su questo dispositivo.">
              <SegmentedControl label="Tema dell’app" hideLabel value={theme} onChange={setTheme} options={[
                { value: 'light', label: 'Chiaro', icon: <Sun size={18}/> },
                { value: 'dark', label: 'Scuro', icon: <Moon size={18}/> },
                { value: 'system', label: 'Sistema', icon: <Monitor size={18}/> },
              ]}/>
            </Card>

            {session?.user.id && <div id="dispositivo"><StoragePanel userId={session.user.id} /></div>}

            {onOpenTrash && <Card id="eliminati" title="Eliminati" description="Clienti e preventivi degli ultimi 30 giorni, da ripristinare o eliminare per sempre."
              actions={<Button variant="outline" disabled={busy} onClick={() => { draftStore.set(accountId, dirty); onOpenTrash(); }} iconEnd={<ArrowRight size={17} aria-hidden/>}>Apri Eliminati</Button>}/>}

            <Card id="informazioni" title="Informazioni" description={<>Versione dell’app: <span data-testid="app-version">{APP_VERSION_LABEL}</span></>}/>
          </div>
        </div>
      </div>
      <Dialog open={pending !== null} onClose={() => setPending(null)} role="alertdialog" variant="sheet" title="Uscire senza salvare?"
        description="Le modifiche ai dati aziendali non salvate andranno perse."
        footer={<>
          <Button variant="outline" data-autofocus onClick={() => setPending(null)}>Continua a modificare</Button>
          <Button variant="danger-solid" onClick={() => { const action = pending; setPending(null); action?.(); }}>Esci senza salvare</Button>
        </>}/>
    </div>
  );
};
