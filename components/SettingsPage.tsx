import { useSession } from '../src/contexts/SessionContext';
import { AccountSecurity } from './AccountSecurity';
import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Moon, Sun, LogOut, Check } from 'lucide-react';
import { Button } from './Button';
import { CompanySettings } from '../types';
import '../src/styles/settings.css';

interface SettingsPageProps {
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
  onBack: () => void;
  settings: CompanySettings;
  onSaveSettings: (s: CompanySettings) => Promise<boolean>;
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

export const SettingsPage: React.FC<SettingsPageProps> = ({ theme, setTheme, onBack, settings, onSaveSettings, onOpenModules }) => {
  const [formData, setFormData] = useState<CompanySettings>(settings);
  const [savedData, setSavedData] = useState<CompanySettings>(settings);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const { session, signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const hasChanges = JSON.stringify(formData) !== JSON.stringify(savedData);
  const busy = saving || signingOut;
  useEffect(() => {
    if (!hasChanges && !busy) {
      setFormData(settings);
      setSavedData(settings);
    }
  }, [settings, hasChanges, busy]);
  useEffect(() => {
    if (!hasChanges && !saving) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasChanges, saving]);

  function leave(action: () => void) {
    if (!busy && (!hasChanges || window.confirm('Vuoi uscire senza salvare le modifiche?'))) action();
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
    setFormData(previous => ({ ...previous, [field]: value }));
    setSaveMessage('');
    setSaveError('');
  }
  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !hasChanges) return;
    setSaving(true);
    setSaveError('');
    try {
      if (await onSaveSettings(formData)) {
        setSavedData(formData);
        setSaveMessage('Modifiche salvate sul dispositivo.');
      } else setSaveError('Salvataggio non riuscito. Le modifiche non sono state perse: riprova.');
    } catch {
      setSaveError('Salvataggio non riuscito. Riprova.');
    } finally { setSaving(false); }
  }
  return (
    <div className="settings-page">
      <button type="button" className="settings-back" onClick={() => leave(onBack)} disabled={busy}><ArrowLeft size={18} aria-hidden/> Archivio</button>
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
            <Button variant="outline" disabled={busy} onClick={() => leave(onOpenModules)}>Gestisci moduli <ArrowRight size={17} aria-hidden/></Button>
          </section>
          <AccountSecurity />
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
            <Button type="submit" disabled={!hasChanges || busy}><Check size={18} aria-hidden/>{saving ? 'Salvataggio…' : 'Salva modifiche'}</Button>
          </div>
        </form>
      </div>
    </div>
  );
};
