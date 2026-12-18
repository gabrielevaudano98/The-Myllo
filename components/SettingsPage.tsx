import { useSession } from '../src/contexts/SessionContext';
import { AccountSecurity } from './AccountSecurity';
import React, { useState } from 'react';
import { ArrowLeft, Moon, Sun, Smartphone, Building2, ShieldCheck, Info, Globe, FileText, CheckCircle2, LogOut } from 'lucide-react';
import { Button } from './Button';
import { CompanySettings } from '../types';

interface SettingsPageProps {
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
  onBack: () => void;
  settings: CompanySettings;
  onSaveSettings: (s: CompanySettings) => void;
  onOpenModules: () => void; // NEW: navigate to Modules settings page
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ theme, setTheme, onBack, settings, onSaveSettings, onOpenModules }) => {
  const [formData, setFormData] = useState<CompanySettings>({ ...settings, savedModules: settings.savedModules || [], footnote: settings.footnote || '' });
  const [hasChanges, setHasChanges] = useState(false);
  const { session, signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  async function handleSignOut() {
    if (signingOut) return;
    if (hasChanges && !window.confirm('Hai modifiche non salvate. Vuoi uscire senza salvarle?')) return;
    setSigningOut(true);
    setLogoutError('');
    try {
      await signOut();
    } catch {
      setLogoutError('Non è stato possibile uscire. Controlla la connessione e riprova.');
      setSigningOut(false);
    }
  }

  const handleChange = (field: keyof CompanySettings, value: string) => {
    const updated = { ...formData, [field]: value };
    setFormData(updated);
    setHasChanges(true);
  };

  const handleSave = () => {
    onSaveSettings(formData);
    setHasChanges(false);
  };

  const inputClasses = "w-full p-3 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none text-slate-900 dark:text-white";
  const textareaClasses = "w-full p-3 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none text-slate-900 dark:text-white text-sm leading-relaxed";

  return (
    <div className="max-w-3xl mx-auto animate-slide-in space-y-6 pb-20">
      
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-4">
            <button 
            onClick={onBack} 
            className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition-colors"
            >
            <ArrowLeft size={20} />
            </button>
            <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Impostazioni</h2>
            {/* sottotitolo rimosso */}
            </div>
        </div>
        {hasChanges && (
            <Button onClick={handleSave} className="animate-fade-in shadow-xl shadow-brand-500/20">
                <CheckCircle2 size={18} /> Salva Modifiche
            </Button>
        )}
      </div>

      <div className="grid gap-6">

        <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-100 dark:border-slate-700 space-y-3" aria-label="Account">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h3 className="font-semibold text-slate-900 dark:text-white">Il tuo account</h3>
              <p className="text-sm break-all text-slate-500 dark:text-slate-400">{session?.user.email}</p>
            </div>
            <button type="button" className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-3 font-semibold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60" disabled={signingOut} onClick={() => void handleSignOut()}>
              <LogOut aria-hidden size={18} /> {signingOut ? 'Uscita in corso…' : 'Esci'}
            </button>
          </div>
          {logoutError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{logoutError}</p>}
        </section>

        {/* Section: Appearance */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-6">
            <h3 className="text-xs font-bold text-brand-600 dark:text-brand-500 uppercase tracking-wider flex items-center gap-2">
            <Smartphone size={14} /> Aspetto Applicazione
            </h3>

            <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl p-1.5 flex relative">
            <div 
                className={`absolute top-1.5 bottom-1.5 w-[calc(50%-6px)] bg-white dark:bg-slate-700 rounded-xl shadow-sm transition-all duration-300 ease-out ${theme === 'light' ? 'left-1.5' : 'left-[calc(50%+3px)]'}`}
            />
            
            <button
                onClick={() => setTheme('light')}
                className={`flex-1 relative z-10 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                theme === 'light' ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
                }`}
            >
                <Sun size={18} /> Chiara
            </button>
            
            <button
                onClick={() => setTheme('dark')}
                className={`flex-1 relative z-10 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                theme === 'dark' ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
                }`}
            >
                <Moon size={18} /> Scura
            </button>
            </div>
        </div>

        {/* Section: Company Data */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-5">
            <h3 className="text-xs font-bold text-brand-600 dark:text-brand-500 uppercase tracking-wider flex items-center gap-2">
            <Building2 size={14} /> Dati aziendali
            </h3>
            
            <div className="space-y-4">
                <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Ragione Sociale</label>
                    <input 
                        value={formData.name}
                        onChange={(e) => handleChange('name', e.target.value)}
                        className={inputClasses}
                    />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Indirizzo</label>
                        <input 
                            value={formData.address}
                            onChange={(e) => handleChange('address', e.target.value)}
                            className={inputClasses}
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Città / CAP</label>
                        <input 
                            value={formData.city}
                            onChange={(e) => handleChange('city', e.target.value)}
                            className={inputClasses}
                        />
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Partita IVA</label>
                        <input 
                            value={formData.vat}
                            onChange={(e) => handleChange('vat', e.target.value)}
                            className={inputClasses}
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Codice Fiscale</label>
                        <input 
                            value={formData.cf}
                            onChange={(e) => handleChange('cf', e.target.value)}
                            className={inputClasses}
                        />
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Email / PEC</label>
                        <input 
                            value={formData.email}
                            onChange={(e) => handleChange('email', e.target.value)}
                            className={inputClasses}
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Telefono</label>
                        <input 
                            value={formData.phone}
                            onChange={(e) => handleChange('phone', e.target.value)}
                            className={inputClasses}
                        />
                    </div>
                </div>
            </div>
        </div>

        {/* Section: Saved Modules - open as sub-page */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold text-brand-600 dark:text-brand-500 uppercase tracking-wider flex items-center gap-2">
                <FileText size={14} /> Moduli Salvati
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Gestisci moduli salvati</p>
            </div>

            {/* Responsive right-side: compact on mobile, expanded on larger screens */}
            <div className="flex items-center gap-3">
              {/* Count: small and readable; placed before the button for compactness on mobile */}
              <div className="text-xs text-slate-400 mr-1 hidden sm:block">{(formData.savedModules || []).length} template</div>

              {/* Icon-only always */}
              <Button
                onClick={onOpenModules}
                className="w-10 h-10 p-0 flex items-center justify-center rounded-xl text-sm"
                aria-label="Gestisci Moduli"
              >
                <FileText size={16} />
              </Button>
            </div>
          </div>
        </div>

        {/* Section: QR & Website (unchanged) */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-5">
          <h3 className="text-xs font-bold text-brand-600 dark:text-brand-500 uppercase tracking-wider flex items-center gap-2">
            <Globe size={14} /> QR Code
          </h3>
          
          <div className="space-y-4">
              <div className="p-4 bg-brand-50 dark:bg-brand-500/10 border border-brand-100 dark:border-brand-500/20 rounded-xl text-sm text-brand-800 dark:text-brand-200">
                  <p>Il link qui sotto verrà trasformato in un <strong>QR Code</strong> e inserito in un banner grafico in fondo ad ogni preventivo PDF.</p>
              </div>
              <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Indirizzo web</label>
                  <input 
                      value={formData.website}
                      onChange={(e) => handleChange('website', e.target.value)}
                      placeholder="https://..."
                      className={inputClasses}
                  />
              </div>
          </div>
        </div>

        {/* Section: Terms & Footnote */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-5">
            <h3 className="text-xs font-bold text-brand-600 dark:text-brand-500 uppercase tracking-wider flex items-center gap-2">
            <FileText size={14} /> Termini e Note
            </h3>
            
            <div className="space-y-1">
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Testo disclaimer</label>
                <textarea 
                    value={formData.disclaimer}
                    onChange={(e) => { handleChange('disclaimer', e.target.value) }}
                    rows={4}
                    className={textareaClasses}
                />
            </div>

            <div className="space-y-1">
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Pie di pagina</label>
                <textarea
                    value={formData.footnote}
                    onChange={(e) => { handleChange('footnote', e.target.value) }}
                    rows={3}
                    className={textareaClasses}
                />
                <p className="text-xs text-slate-400">Questo testo verrà inserito nel PDF subito dopo la sezione Termini e Condizioni.</p>
            </div>
        </div>

        <AccountSecurity />
        {/* Section: Info (unchanged) */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-4">
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-2">
            <Info size={14} /> Informazioni
            </h3>
            
            <button className="w-full flex items-center justify-between p-4 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl transition-colors group">
            <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-brand-100 dark:bg-brand-500/20 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                    <ShieldCheck size={16} />
                </div>
                <div className="text-left">
                    <div className="font-bold text-slate-900 dark:text-white text-sm">Versione App</div>
                    <div className="text-xs text-slate-500">v1.3.0</div>
                </div>
            </div>
            </button>
            
            <div className="text-center pt-4 border-t border-slate-100 dark:border-slate-700">
            <p className="text-xs text-slate-400">Myllo</p>
            </div>
        </div>
      </div>
    </div>
  );
};