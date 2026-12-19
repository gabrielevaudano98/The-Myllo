import { normalizeCustomerName, validCustomerName } from '../src/domain/customer';
import React, { useRef, useState } from 'react';
import { ClientInfo } from '../types';
import { Button } from './Button';
import { User, MapPin, Mail, Phone, CheckCircle2, Building2, X, FileText, CreditCard } from 'lucide-react';

interface ClientFormProps {
  initialData?: ClientInfo;
  onSave: (info: ClientInfo) => void | Promise<void>;
  onCancel: () => void;
}

const LANG_OPTIONS = [
  { value: 'it', label: 'Italiano' },
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
  { value: 'de', label: 'Deutsch' },
  { value: 'pl', label: 'Polski' },
];

export const ClientForm: React.FC<ClientFormProps> = ({ initialData, onSave, onCancel }) => {
  const isEditing = !!initialData;

  const [info, setInfo] = useState<Partial<ClientInfo>>(
    initialData || {
      name: '',
      address: '',
      city: '',
      zip: '',
      province: '',
      taxId: '', // P.IVA / CF combined or separated logic if needed, currently generic
      email: '',
      phone: '',
      pdfLanguage: 'it' // default to Italian for new clients
    }
  );

  const handleChange = (field: keyof ClientInfo, value: string) => {
    setInfo({ ...info, [field]: value });
  };

  const submitting = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const handleSubmit = async () => {
    if (submitting.current || !validCustomerName(info.name || '')) return;
    submitting.current = true;
    setIsSaving(true);
    setSaveError('');

    const clientData: ClientInfo = {
      id: isEditing ? initialData!.id : Math.random().toString(36).substr(2, 9),
      createdAt: isEditing ? (initialData!.createdAt || new Date().toISOString()) : new Date().toISOString(),
      name: normalizeCustomerName(info.name || ''),
      address: info.address || '',
      city: info.city || '',
      zip: info.zip || '',
      province: info.province || '',
      taxId: info.taxId || '',
      email: info.email || '',
      phone: info.phone || '',
      pdfLanguage: (info.pdfLanguage as string) || 'it'
    };
    try {
      await onSave(clientData);
    } catch {
      setSaveError('Non è stato possibile salvare il cliente. Riprova.');
    } finally {
      submitting.current = false;
      setIsSaving(false);
    }
  };

  const isFormValid = validCustomerName(info.name || '');

  const inputClasses = "w-full p-3.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none text-slate-900 dark:text-white transition-all";
  const largeInputClasses = "w-full p-3.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none text-slate-900 dark:text-white font-bold text-lg placeholder:font-normal transition-all";

  return (
    <div className="fixed inset-0 z-40 bg-slate-100 dark:bg-slate-950 md:static md:bg-transparent md:z-auto flex flex-col h-full md:h-auto animate-slide-up md:animate-scale-in">

      <div className="flex-1 flex flex-col max-w-3xl mx-auto w-full md:bg-white md:dark:bg-slate-800 md:rounded-3xl md:shadow-2xl md:shadow-slate-900/20 md:dark:shadow-black/30 md:border md:border-slate-100 md:dark:border-slate-700 overflow-hidden relative">

        {/* --- HEADER --- */}
        <div className="bg-white dark:bg-slate-900 p-4 md:p-6 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center sticky top-0 z-10 shadow-sm">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 bg-brand-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-brand-500/30">
              <User size={20} />
            </div>
            <div>
              <h2 className="text-lg md:text-xl font-bold text-slate-900 dark:text-white leading-tight">
                {isEditing ? 'Modifica Cliente' : 'Nuovo Cliente'}
              </h2>
              <p className="text-slate-500 dark:text-slate-400 text-xs md:text-sm">
                {isEditing ? 'Aggiorna i dettagli esistenti' : 'Inserisci i dati per l\'anagrafica'}
              </p>
            </div>
          </div>
          <button
            aria-label="Chiudi"
            onClick={onCancel} disabled={isSaving}
            className="w-10 h-10 flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* --- SCROLLABLE CONTENT --- */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-8 bg-slate-50 dark:bg-slate-900/50 pb-24 md:pb-8">

          {/* Section 1: Anagrafica (Identity) */}
          <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
             <div className="flex items-center gap-2 mb-4 text-brand-600 dark:text-brand-400 border-b border-slate-100 dark:border-slate-700 pb-3">
                <Building2 size={18} />
                <h3 className="font-bold text-sm uppercase tracking-wider">Dati Identificativi</h3>
             </div>

             <div className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="client-name" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">
                    Nome e Cognome / Ragione Sociale <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="client-name"
                    type="text"
                    aria-describedby="client-name-help"
                    className={largeInputClasses}
                    placeholder="Es. Mario Rossi"
                    value={info.name}
                    onChange={(e) => handleChange('name', e.target.value)}
                    autoFocus
                  />
                  <p id="client-name-help" className="text-xs text-slate-500">Inserisci un nome.</p>
                </div>
             </div>
          </section>

          {/* Section 2: Contatti e Sede (Contact & Location) */}
          <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
             <div className="flex items-center gap-2 mb-4 text-brand-600 dark:text-brand-400 border-b border-slate-100 dark:border-slate-700 pb-3">
                <MapPin size={18} />
                <h3 className="font-bold text-sm uppercase tracking-wider">Sede e Contatti</h3>
             </div>

             <div className="space-y-4">
                {/* Contacts Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="client-phone" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1 flex items-center gap-1">
                      <Phone size={12}/> Telefono
                    </label>
                    <input id="client-phone"
                      type="tel"
                      className={inputClasses}
                      placeholder="+39 ..."
                      value={info.phone}
                      onChange={(e) => handleChange('phone', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="client-email" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1 flex items-center gap-1">
                      <Mail size={12}/> Email
                    </label>
                    <input id="client-email"
                      type="email"
                      className={inputClasses}
                      placeholder="esempio@email.com"
                      value={info.email}
                      onChange={(e) => handleChange('email', e.target.value)}
                    />
                  </div>
                </div>

                {/* Address */}
                <div className="space-y-1.5">
                   <label htmlFor="client-address" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Indirizzo</label>
                   <input id="client-address"
                    type="text"
                    className={inputClasses}
                    placeholder="Via Roma 1"
                    value={info.address}
                    onChange={(e) => handleChange('address', e.target.value)}
                  />
                </div>

                {/* City Grid */}
                <div className="grid grid-cols-12 gap-3">
                   <div className="col-span-3 md:col-span-2 space-y-1.5">
                      <label htmlFor="client-zip" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">CAP</label>
                      <input id="client-zip"
                        type="text"
                        className={inputClasses}
                        placeholder="00000"
                        value={info.zip}
                        onChange={(e) => handleChange('zip', e.target.value)}
                      />
                   </div>
                   <div className="col-span-6 md:col-span-8 space-y-1.5">
                      <label htmlFor="client-city" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Città</label>
                      <input id="client-city"
                        type="text"
                        className={inputClasses}
                        placeholder="Comune"
                        value={info.city}
                        onChange={(e) => handleChange('city', e.target.value)}
                      />
                   </div>
                   <div className="col-span-3 md:col-span-2 space-y-1.5">
                      <label htmlFor="client-province" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Prov</label>
                      <input id="client-province"
                        type="text"
                        className={inputClasses + " uppercase"}
                        placeholder="TO"
                        maxLength={2}
                        value={info.province}
                        onChange={(e) => handleChange('province', e.target.value)}
                      />
                   </div>
                </div>
             </div>
          </section>

          {/* Section 3: Dati Fiscali (Fiscal) */}
          <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
             <div className="flex items-center gap-2 mb-4 text-brand-600 dark:text-brand-400 border-b border-slate-100 dark:border-slate-700 pb-3">
                <CreditCard size={18} />
                <h3 className="font-bold text-sm uppercase tracking-wider">Dati Fiscali</h3>
             </div>

             <div className="space-y-1.5">
                <label htmlFor="client-tax" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Codice Fiscale / P.IVA</label>
                <div className="relative">
                  <input id="client-tax"
                    type="text"
                    className={inputClasses + " pl-12 font-mono uppercase"}
                    placeholder="RSSMRA80A01H501U"
                    value={info.taxId}
                    onChange={(e) => handleChange('taxId', e.target.value)}
                  />
                  <FileText className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                </div>
                <p className="text-[10px] text-slate-400 ml-1">Necessario per l'intestazione del preventivo.</p>
             </div>
          </section>

          {/* Section 4: PDF Language preference for this client */}
          <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
            <div className="flex items-center gap-2 mb-4 text-brand-600 dark:text-brand-400 border-b border-slate-100 dark:border-slate-700 pb-3">
              <FileText size={18} />
              <h3 className="font-bold text-sm uppercase tracking-wider">Lingua preferita per i PDF</h3>
            </div>

            <div className="space-y-2">
              <label htmlFor="client-language" className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase ml-1">Lingua</label>
              <select id="client-language"
                value={(info.pdfLanguage as string) || 'it'}
                onChange={(e) => handleChange('pdfLanguage', e.target.value)}
                className={inputClasses}
              >
                {LANG_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              <p className="text-[10px] text-slate-400">Questa impostazione verrà utilizzata come pre-selezione quando creerai nuovi preventivi per questo cliente.</p>
            </div>
          </section>

        </div>

        {saveError && <p role="alert" className="px-4 pb-24 text-sm text-red-700 dark:text-red-300">{saveError}</p>}

        {/* --- STICKY FOOTER ACTIONS --- */}
        <div className="absolute bottom-0 left-0 right-0 p-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-t border-slate-200 dark:border-slate-700 z-20 flex gap-3 shadow-[0_-5px_20px_-5px_rgba(0,0,0,0.1)] safe-footer-fixed">
           <Button
             variant="secondary"
             onClick={onCancel} disabled={isSaving}
             className="flex-1 py-4 text-sm bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300"
           >
             Annulla
           </Button>
           <Button
             onClick={handleSubmit}
             disabled={!isFormValid || isSaving}
             className="flex-[2] py-4 text-sm shadow-xl shadow-brand-500/20"
           >
             <CheckCircle2 size={20} /> {isSaving ? 'Salvataggio…' : isEditing ? 'Salva modifiche' : 'Crea cliente'}
           </Button>
        </div>

      </div>
    </div>
  );
};