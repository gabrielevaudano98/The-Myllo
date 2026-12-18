import React, { useEffect, useState } from 'react';
import { Button } from './Button';
import { Globe, Check, EyeOff, LayoutList, Camera } from 'lucide-react';
import Portal from '../../components/Portal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (lang: string, options: { hideFooter: boolean; showDetails: boolean; showImages: boolean }) => void;
  initialShowImages?: boolean;
  initialLanguage?: string;
}

const LANGUAGES = [
  { value: 'it', label: 'Italiano' },
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
  { value: 'de', label: 'Deutsch' },
  { value: 'pl', label: 'Polski' },
];

export const LanguageSelectModal: React.FC<Props> = ({ isOpen, onClose, onConfirm, initialShowImages = true, initialLanguage = 'it' }) => {
  const [selected, setSelected] = useState('it');
  const [hideFooter, setHideFooter] = useState(false);
  const [showDetails, setShowDetails] = useState(true);
  const [showImages, setShowImages] = useState(initialShowImages);

  useEffect(() => {
    if (isOpen) {
      setSelected(LANGUAGES.some(language => language.value === initialLanguage) ? initialLanguage : 'it');
      setShowImages(initialShowImages);
    }
  }, [isOpen, initialLanguage, initialShowImages]);

  if (!isOpen) return null;

  return (
    <Portal>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
        <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl max-w-sm w-full p-6 border border-slate-100 dark:border-slate-700 animate-scale-in">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 bg-brand-50 dark:bg-brand-500/10 text-brand-600 rounded-xl flex items-center justify-center">
              <Globe size={20} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Lingua e Opzioni PDF</h3>
          </div>
          
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
            Configura le opzioni per la generazione del documento:
          </p>

          <div className="grid grid-cols-2 gap-2 mb-6">
            {LANGUAGES.map((lang) => (
              <button
                key={lang.value}
                onClick={() => setSelected(lang.value)}
                aria-pressed={selected === lang.value}
                className={`flex items-center justify-between p-3 rounded-xl border text-sm font-bold transition-all ${
                  selected === lang.value 
                    ? 'bg-brand-600 border-brand-600 text-white shadow-lg shadow-brand-500/20' 
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {lang.label}
                {selected === lang.value && <Check size={14} />}
              </button>
            ))}
          </div>

          <div className="space-y-3 mb-8">
            {/* Toggle for Images */}
            <div className="p-3 rounded-2xl bg-brand-50 dark:bg-brand-500/10 border border-brand-200 dark:border-brand-500/20">
               <label className="flex items-center justify-between cursor-pointer group">
                 <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${showImages ? 'bg-brand-500 text-white' : 'bg-slate-200 text-slate-500'}`}>
                      <Camera size={16} />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Mostra Allegati Foto</span>
                      <span className="text-[10px] text-slate-400">Includi foto stanze/rendering</span>
                    </div>
                 </div>
                 <input 
                    type="checkbox" 
                    className="w-5 h-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500" 
                    checked={showImages} 
                    onChange={(e) => setShowImages(e.target.checked)} 
                 />
               </label>
            </div>

            {/* Toggle for Hiding Details Column */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
               <label className="flex items-center justify-between cursor-pointer group">
                 <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${!showDetails ? 'bg-brand-100 text-brand-600' : 'bg-slate-200 text-slate-500'}`}>
                      <LayoutList size={16} />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Colonna Dettagli</span>
                      <span className="text-[10px] text-slate-400">{showDetails ? 'Visibile (materiali)' : 'Nascosta'}</span>
                    </div>
                 </div>
                 <input 
                    type="checkbox" 
                    className="w-5 h-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500" 
                    checked={showDetails} 
                    onChange={(e) => setShowDetails(e.target.checked)} 
                 />
               </label>
            </div>

            {/* Toggle for Hiding Footer */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
               <label className="flex items-center justify-between cursor-pointer group">
                 <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${hideFooter ? 'bg-amber-100 text-amber-600' : 'bg-slate-200 text-slate-500'}`}>
                      <EyeOff size={16} />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Nascondi Piè di Pagina</span>
                      <span className="text-[10px] text-slate-400">Rimuove QR Code e portfolio</span>
                    </div>
                 </div>
                 <input 
                    type="checkbox" 
                    className="w-5 h-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500" 
                    checked={hideFooter} 
                    onChange={(e) => setHideFooter(e.target.checked)} 
                 />
               </label>
            </div>
          </div>

          <div className="flex gap-3">
            <Button variant="secondary" onClick={onClose} className="flex-1">Annulla</Button>
            <Button onClick={() => onConfirm(selected, { hideFooter, showDetails, showImages })} className="flex-1">Conferma</Button>
          </div>
        </div>
      </div>
    </Portal>
  );
};