import { useSession } from '../src/contexts/SessionContext';
import { AccountSecurity } from './AccountSecurity';
import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Moon, Sun, LogOut, Check } from 'lucide-react';
import { Button } from './Button';
import { CompanySettings } from '../types';
import type { SaveOutcome, SettingsCommand } from '../src/domain/settingsSave';
import { pruneEdits, createDraftStore, type SettingsEdits } from '../src/domain/settingsDraft';
import '../src/styles/settings.css';
import { StoragePanel } from '../src/components/StoragePanel';
import { APP_VERSION_LABEL } from '../src/utils/appVersion';

const draftStore = createDraftStore();

interface SettingsPageProps {
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
  onBack: () => void;
  /** Back destination name (#41); null hides the link. */
  backLabel?: string | null;
  settings: CompanySettings;
  onSaveSettings: (c: SettingsCommand) => Promise<SaveOutcome>;
  onOpenModules: () => void;
}

const fields = [
  { key: 'name', label: 'Ragione sociale', autoComplete: 'organization', wide: true },
  { key: 'address', label: 'Indirizzo', autoComplete: 'street-address' },
  { key: 'city', label: 'Città e CAP', autoComplete: 'address-level2' },
  { key: 'vat', label: 'Partita IVA' },
  { key: 'cf', label: 'Codice fiscale' },
  { key: 'email', label: 'Email / PEC', type: 'email', autoComplete: 'email' },
  { key: 'phone', label: 'Telefono', type: 'tel', autoComplete: 'tel' },
] as const;

export const SettingsPage: React.FC<SettingsPageProps> = ({ theme, setTheme, onBack, backLabel = 'Archivio', settings, onSaveSettings, onOpenModules }) => {
  const { session, signOut } = useSession();
  const accountId = session?.user.id ?? 'anonymous';
  const [edits, setEdits] = useState<SettingsEdits>(() => pruneEdits(settings, draftStore.get(accountId)));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const dirty = pruneEdits(settings, edits);
  const formData: CompanySettings = { ...settings, ...dirty };
  const hasChanges = Object.keys(dirty).length > 0;
  const busy = saving || signingOut;
  useEffect(() => { draftStore.set(accountId, dirty); });
  function discardDraft() {
    draftStore.discard(accountId);
    setEdits({});
    setSaveMessage('Bozza scartata.');
    setSaveError('');
  }
  useEffect(() => {
    if (!hasChanges && !saving) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasChanges, saving]);

  function leave(action: () => void) {
    if (!busy && (!hasChanges || window.confirm('Vuoi uscire senza salvare le modifiche?'))) { draftStore.discard(accountId); action(); }
  }
  function openModules() {
    if (busy) return;
    draftStore.set(accountId, dirty);
    onOpenModules();
  }
  async function handleSignOut() {
    if (busy || (hasChanges && !window.confirm('Vuoi uscire senza salvare le modifiche?'))) return;
    setSigningOut(true);
    setLogoutError('');
    try {
      await signOut();
    } catch {
      setLogoutError('Non è stato possibile uscire. Controlla la connessione e riprova.');
      setSigningOut(false);
    }
  }
  function handleChange(field: keyof CompanySettings, value: string) {
    setEdits(previous => ({ ...previous, [field]: value }));
    setSaveMessage('');
    setSaveError('');
  }
  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !hasChanges) return;
    setSaving(true);
    setSaveError('');
    try {
      const outcome = await onSaveSettings({ type: 'edit-fields', edits: dirty });
      if (outcome.kind === 'saved') {
        draftStore.discard(accountId);
        setEdits({});
        setSaveMessage(outcome.sync === 'offline'
          ? 'Modifiche salvate sul dispositivo. Sincronizzazione in attesa di connessione.'
          : 'Modifiche salvate sul dispositivo. Sincronizzazione in corso.');
      } else setSaveError(outcome.reason === 'busy' ? outcome.message : `${outcome.message} Le modifiche non sono state perse.`);
    } catch {
      setSaveError('Salvataggio non riuscito. Riprova.');
    } finally { setSaving(false); }
  }
  return (
    <div className="settings-page">
      {backLabel !== null && <button type="button" className="settings-back" onClick={() => leave(onBack)} disabled={busy}><ArrowLeft size={18} aria-hidden/> {backLabel}</button>}
      <h1>Impostazioni</h1>
      <div className="settings-grid">
        <div className="settings-stack">
          <section className="settings-section" aria-labelledby="account-title">
            <h2 id="account-title">Account</h2>
            <p className="settings-email">{session?.user.email}</p>
            <Button variant="outline" onClick={() => void handleSignOut()} disabled={busy}><LogOut size={18} aria-hidden/>{signingOut ? 'Uscita in corso…' : 'Esci dall’account'}</Button>
            {logoutError && <p role="alert" className="settings-error">{logoutError}</p>}
          </section>
          <section className="settings-section" aria-labelledby="appearance-title">
            <h2 id="appearance-title">Aspetto</h2>
            <div className="settings-choice" role="group" aria-label="Tema dell’app">
              <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}><Sun size={18} aria-hidden/> Chiaro</button>
              <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}><Moon size={18} aria-hidden/> Scuro</button>
            </div>
          </section>
          <section className="settings-section">
            <h2>Moduli riutilizzabili</h2>
            <p className="settings-muted">{settings.savedModules?.length ?? 0} modelli per i preventivi</p>
            {hasChanges && <p className="settings-muted">Le modifiche ai dati aziendali restano in bozza finché non torni qui.</p>}
            <Button variant="outline" disabled={busy} onClick={() => openModules()}>Gestisci moduli <ArrowRight size={17} aria-hidden/></Button>
          </section>
          <AccountSecurity />
          {session?.user.id && <StoragePanel userId={session.user.id} />}
          <section className="settings-section" aria-labelledby="about-title">
            <h2 id="about-title">Informazioni</h2>
            <p className="settings-muted">Versione app: <span data-testid="app-version">{APP_VERSION_LABEL}</span></p>
          </section>
        </div>
        <form className="settings-stack" onSubmit={handleSave}>
          <fieldset disabled={busy} className="settings-section">
            <legend>Dati aziendali</legend>
            <p className="settings-muted">Queste informazioni compaiono nei tuoi preventivi.</p>
            <div className="settings-fields">
              {fields.map(field => <label key={field.key} className={'wide' in field ? 'settings-wide' : undefined}>
                {field.label}
                <input value={formData[field.key] || ''} type={'type' in field ? field.type : 'text'} autoComplete={'autoComplete' in field ? field.autoComplete : undefined}
                  onChange={event => handleChange(field.key, event.target.value)}/>
              </label>)}
            </div>
          </fieldset>
          <fieldset disabled={busy} className="settings-section">
            <legend>Preferenze PDF</legend>
            <label>Sito web per il QR code
              <input value={formData.website || ''} placeholder="https://..." inputMode="url" autoComplete="url" onChange={event => handleChange('website', event.target.value)}/>
            </label>
            <label>Termini e condizioni
              <textarea rows={4} value={formData.disclaimer || ''} onChange={event => handleChange('disclaimer', event.target.value)}/>
            </label>
            <label>Nota finale
              <textarea rows={3} value={formData.footnote || ''} onChange={event => handleChange('footnote', event.target.value)}/>
            </label>
          </fieldset>
          <div className="settings-save">
            <div role="status">{saveMessage || (hasChanges ? 'Modifiche da salvare' : '')}</div>
            {saveError && <p role="alert" className="settings-error">{saveError}</p>}
            {hasChanges && <Button type="button" variant="outline" onClick={discardDraft} disabled={busy}>Scarta modifiche</Button>}
            <Button type="submit" disabled={!hasChanges || busy}><Check size={18} aria-hidden/>{saving ? 'Salvataggio…' : 'Salva modifiche'}</Button>
          </div>
        </form>
      </div>
    </div>
  );
};
