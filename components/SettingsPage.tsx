import { useSession } from '../src/contexts/SessionContext';
import { AccountSecurity } from './AccountSecurity';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, LogOut, Moon, Sun, Monitor, QrCode } from 'lucide-react';
import { Button, Card, Dialog, InlineStatus, SegmentedControl, TextAreaField, TextField } from './ui';
import { CompanySettings } from '../types';
import type { SaveOutcome, SettingsCommand } from '../src/domain/settingsSave';
import { pruneEdits, createDraftStore, type SettingsEdits } from '../src/domain/settingsDraft';
import { SECTION_KEYS, sectionEdits, sectionErrors, type SettingsSection } from '../src/domain/settingsValidation';
import { companyFooterLines, companyHeaderLines } from '../src/domain/companyContact';
import { resolveQrTarget } from '../src/domain/qrTarget';
import type { ThemePreference } from '../src/utils/theme';
import '../src/styles/settings.css';
import { StoragePanel } from '../src/components/StoragePanel';
import { BackLink } from '../src/components/BackLink';
import { APP_VERSION_LABEL } from '../src/utils/appVersion';
import { LEAVE_DISCARD_EVENT } from '../src/navigation/useWorkspaceRouter';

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
}

type Phase = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; sync: 'scheduled' | 'offline'; at: string } | { kind: 'failed'; message: string };
const clock = () => new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date());

const companyFields = [
  { key: 'name', label: 'Ragione sociale', autoComplete: 'organization', wide: true },
  { key: 'address', label: 'Indirizzo', autoComplete: 'street-address' },
  { key: 'city', label: 'Città e CAP', autoComplete: 'address-level2' },
  { key: 'vat', label: 'Partita IVA', hint: '11 cifre', inputMode: 'numeric' },
  { key: 'cf', label: 'Codice fiscale', autoComplete: 'off' },
  { key: 'email', label: 'Email o PEC', type: 'email', autoComplete: 'email', spellCheck: false },
  { key: 'phone', label: 'Telefono', type: 'tel', autoComplete: 'tel' },
] as const;

const sections = [
  ['account', 'Account'], ['aspetto', 'Aspetto'], ['dati-aziendali', 'Dati aziendali'], ['pdf', 'Preventivo PDF'],
  ['moduli', 'Moduli riutilizzabili'], ['sicurezza', 'Sicurezza'], ['dispositivo', 'Dati sul dispositivo'], ['informazioni', 'Informazioni'],
] as const;

export const SettingsPage: React.FC<SettingsPageProps> = ({ theme, setTheme, onBack, backLabel = 'Home', settings, onSaveSettings, onOpenModules }) => {
  const { session, signOut } = useSession();
  const accountId = session?.user.id ?? 'anonymous';
  const [edits, setEdits] = useState<SettingsEdits>(() => pruneEdits(settings, draftStore.get(accountId)));
  const [phase, setPhase] = useState<Record<SettingsSection, Phase>>({ company: { kind: 'idle' }, pdf: { kind: 'idle' } });
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [pending, setPending] = useState<(() => void) | null>(null);
  const dirty = pruneEdits(settings, edits);
  const values: CompanySettings = { ...settings, ...dirty };
  const hasChanges = Object.keys(dirty).length > 0;
  const saving = phase.company.kind === 'saving' || phase.pdf.kind === 'saving';
  const busy = saving || signingOut;
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;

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
  function change(field: keyof CompanySettings, value: string) {
    setEdits(previous => ({ ...previous, [field]: value }));
    setPhase(previous => ({ company: previous.company.kind === 'saved' || previous.company.kind === 'failed' ? { kind: 'idle' } : previous.company,
      pdf: previous.pdf.kind === 'saved' || previous.pdf.kind === 'failed' ? { kind: 'idle' } : previous.pdf }));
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
        next = { kind: 'saved', sync: outcome.sync === 'offline' || !online ? 'offline' : 'scheduled', at: clock() };
      } else next = { kind: 'failed', message: outcome.reason === 'busy' ? outcome.message : `${outcome.message} Le modifiche non sono andate perse.` };
    } catch { next = { kind: 'failed', message: 'Salvataggio non riuscito. Le modifiche non sono andate perse.' }; }
    setPhase(previous => ({ ...previous, [section]: next }));
  }
  function discard(section: SettingsSection) {
    setEdits(previous => { const rest = { ...previous }; for (const key of SECTION_KEYS[section]) delete rest[key]; return rest; });
    setShown(previous => { const rest = { ...previous }; for (const key of SECTION_KEYS[section]) delete rest[key]; delete rest[`#${section}`]; return rest; });
    setPhase(previous => ({ ...previous, [section]: { kind: 'idle' } }));
  }

  function status(section: SettingsSection, label: string) {
    const current = phase[section];
    const isDirty = sectionDirty(section);
    if (current.kind === 'saving') return <InlineStatus tone="info" quiet>Salvataggio…</InlineStatus>;
    if (current.kind === 'failed') return <InlineStatus tone="danger" title="Non salvato" action={<Button variant="outline" onClick={() => void save(section)}>Riprova</Button>}>{current.message}</InlineStatus>;
    if (isDirty) return <InlineStatus tone="warning" quiet>Modifiche non salvate</InlineStatus>;
    if (current.kind === 'saved') return current.sync === 'offline'
      ? <InlineStatus tone="offline" title={`Salvato su questo telefono · ${current.at}`}>In coda: verrà inviato quando sei online.</InlineStatus>
      : <InlineStatus tone="success" quiet>Salvato · {current.at}. Sincronizzazione in corso.</InlineStatus>;
    return <InlineStatus tone="info" live="off" quiet>{label}</InlineStatus>;
  }

  const header = companyHeaderLines(values);
  const footer = companyFooterLines(values);
  const qr = resolveQrTarget(values.website);

  const form = (section: SettingsSection, label: string, save_label: string, children: React.ReactNode) => (
    <form className="settings-form" noValidate onSubmit={event => void save(section, event)} aria-label={label}>
      {children}
      <div className="settings-save">
        <div className="settings-save__status">{status(section, 'Nessuna modifica da salvare')}</div>
        <div className="settings-save__actions">
          {sectionDirty(section) && <Button type="button" variant="ghost" onClick={() => discard(section)} disabled={busy}>Scarta modifiche</Button>}
          <Button type="submit" loading={phase[section].kind === 'saving'} disabled={!sectionDirty(section) || busy}>{save_label}</Button>
        </div>
      </div>
    </form>
  );

  return (
    <div className="settings-page">
      <div className="settings-head">
        {backLabel !== null && <BackLink label={backLabel} onClick={() => guard(onBack)} disabled={busy} />}
        <h1>Impostazioni</h1>
      </div>
      <div className="settings-layout">
        <nav className="settings-index" aria-label="Sezioni delle impostazioni">
          <ul>{sections.map(([id, label]) => <li key={id}><a href={`#${id}`}>{label}</a></li>)}</ul>
        </nav>
        <div className="settings-content">
          <Card id="account" title="Account" headingLevel={2}>
            <div className="settings-stack">
              <p className="settings-email">{session?.user.email}</p>
              <div><Button variant="outline" onClick={() => guard(() => void handleSignOut(), false)} disabled={busy} iconStart={<LogOut size={18} aria-hidden/>}>{signingOut ? 'Uscita in corso…' : 'Esci dall’account'}</Button></div>
              {logoutError && <InlineStatus tone="danger">{logoutError}</InlineStatus>}
            </div>
          </Card>

          <Card id="aspetto" title="Aspetto" description="Si applica subito e resta su questo dispositivo.">
            <SegmentedControl label="Tema dell’app" hideLabel value={theme} onChange={setTheme} options={[
              { value: 'light', label: 'Chiaro', icon: <Sun size={18}/> },
              { value: 'dark', label: 'Scuro', icon: <Moon size={18}/> },
              { value: 'system', label: 'Sistema', icon: <Monitor size={18}/> },
            ]}/>
          </Card>

          <Card id="dati-aziendali" title="Dati aziendali" description="Compaiono in testa e a piè di pagina dei preventivi.">
            <fieldset disabled={busy} style={{ display: 'contents' }}>
              {form('company', 'Dati aziendali', 'Salva dati aziendali', <>
                <div className="settings-fields">
                  {companyFields.map(field => <TextField key={field.key} id={`settings-${field.key}`} fieldClassName={'wide' in field ? 'settings-wide' : undefined}
                    label={field.label} hint={'hint' in field ? field.hint : undefined} value={values[field.key] || ''}
                    type={'type' in field ? field.type : 'text'} autoComplete={'autoComplete' in field ? field.autoComplete : undefined}
                    inputMode={'inputMode' in field ? field.inputMode : undefined} spellCheck={'spellCheck' in field ? field.spellCheck : undefined}
                    optional={field.key !== 'name'} error={visibleError('company', field.key)}
                    onBlur={() => setShown(previous => ({ ...previous, [field.key]: true }))}
                    onChange={event => change(field.key, event.target.value)}/>)}
                </div>
                <div className="letterhead" role="group" aria-label="Anteprima intestazione del PDF">
                  <p className="letterhead__caption">Così appare in testa al PDF</p>
                  <div className="letterhead__sheet">
                    {footer.name || header.length ? <>
                      <div>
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

          <Card id="pdf" title="Preventivo PDF" description="Sito, termini e nota finale in fondo al documento.">
            <fieldset disabled={busy} style={{ display: 'contents' }}>
              {form('pdf', 'Preventivo PDF', 'Salva preferenze PDF', <>
                <TextField id="settings-website" label="Sito web per il QR code" optional placeholder="https://" inputMode="url" autoComplete="url" spellCheck={false}
                  hint="Il QR nel PDF aprirà questo indirizzo" value={values.website || ''} error={visibleError('pdf', 'website')}
                  onBlur={() => setShown(previous => ({ ...previous, website: true }))} onChange={event => change('website', event.target.value)}/>
                <TextAreaField id="settings-disclaimer" label="Termini e condizioni" optional rows={4} value={values.disclaimer || ''} onChange={event => change('disclaimer', event.target.value)}/>
                <TextAreaField id="settings-footnote" label="Nota finale" optional rows={3} value={values.footnote || ''} onChange={event => change('footnote', event.target.value)}/>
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

          <Card id="moduli" title="Moduli riutilizzabili" description={`${settings.savedModules?.length ?? 0} ${settings.savedModules?.length === 1 ? 'modello' : 'modelli'} per i preventivi`}>
            <div className="settings-stack">
              {hasChanges && <InlineStatus tone="info">Le modifiche non salvate restano in bozza finché torni qui.</InlineStatus>}
              <div><Button variant="outline" disabled={busy} onClick={() => { draftStore.set(accountId, dirty); onOpenModules(); }} iconEnd={<ArrowRight size={17} aria-hidden/>}>Gestisci moduli</Button></div>
            </div>
          </Card>

          <div id="sicurezza"><AccountSecurity /></div>
          {session?.user.id && <div id="dispositivo"><StoragePanel userId={session.user.id} /></div>}

          <Card id="informazioni" title="Informazioni">
            <p className="settings-muted">Versione dell’app: <span data-testid="app-version">{APP_VERSION_LABEL}</span></p>
          </Card>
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
