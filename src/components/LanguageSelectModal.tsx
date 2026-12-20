import { resolvePdfLanguage } from '../domain/pdfLanguage';
import '../styles/pdf-dialogs.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from './Button';
import { Globe, Check, EyeOff, LayoutList, Camera } from 'lucide-react';
import { resolveQrTarget } from '../domain/qrTarget';
import Portal from '../../components/Portal';
import type { Quote } from '../../types';
import { loadImage } from '../services/helpers';
import {
  buildPdfImageItems, countByGroup, moveKey, orderItems, problemCount, resolveSelection, statusOf,
  type PdfImageChoice, type PdfImageSelection,
} from '../domain/pdfImages';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (lang: string, options: { hideFooter: boolean; showDetails: boolean; showImages: boolean; excludeQr: boolean; imageSelection: PdfImageSelection }) => void;
  /** Company website as saved in the profile; the QR target is derived from it. */
  website?: string;
  initialShowImages?: boolean;
  initialLanguage?: string;
  /** Quote whose photos can be chosen and ordered (#118) and checked for missing files (#81). */
  quote?: Pick<Quote, 'type' | 'rooms' | 'renderingPhotos'>;
}

const LANGUAGES = [
  { value: 'it', label: 'Italiano' },
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
  { value: 'de', label: 'Deutsch' },
  { value: 'pl', label: 'Polski' },
];

export const LanguageSelectModal: React.FC<Props> = ({ isOpen, onClose, onConfirm, initialShowImages = true, initialLanguage = 'it', website, quote }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState('it');
  const [hideFooter, setHideFooter] = useState(false);
  const [showDetails, setShowDetails] = useState(true);
  const [showImages, setShowImages] = useState(initialShowImages);
  const [excludeQr, setExcludeQr] = useState(false);
  const qr = resolveQrTarget(website);
  const items = useMemo(() => buildPdfImageItems(quote ?? { type: undefined as never, rooms: [], renderingPhotos: [] }), [quote]);
  const [order, setOrder] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [unreadable, setUnreadable] = useState<Set<string>>(new Set());
  const [probing, setProbing] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [announce, setAnnounce] = useState('');
  const choice: PdfImageChoice = { order, excluded, unreadable };
  const ordered = orderItems(items, order);
  const counts = countByGroup(items, choice);
  const problems = problemCount(items, choice);
  const includedTotal = resolveSelection(items, choice).entries.length;
  const needsAck = showImages && ((problems > 0 && !acknowledged) || probing);

  useEffect(() => {
    if (isOpen) {
      setSelected(resolvePdfLanguage(initialLanguage));
      setShowImages(initialShowImages);
      setOrder([]); setExcluded(new Set()); setAcknowledged(false); setAnnounce('');
    }
  }, [isOpen, initialLanguage, initialShowImages]);

  // Probe the stored photos so unreadable files are counted before generating (#81).
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setUnreadable(new Set());
    setProbing(items.some(item => item.available));
    (async () => {
      const bad = new Set<string>();
      for (const item of items) {
        if (!item.available) continue;
        const image = await loadImage(item.dataUrl);
        if (!image || !image.width || !image.height) bad.add(item.key);
      }
      if (!cancelled) { setUnreadable(bad); setProbing(false); }
    })();
    return () => { cancelled = true; };
  }, [isOpen, items]);

  const toggle = (key: string, on: boolean) => setExcluded(prev => { const n = new Set(prev); if (on) n.delete(key); else n.add(key); return n; });
  const toggleGroup = (groupId: string, on: boolean) => setExcluded(prev => {
    const n = new Set(prev);
    for (const item of items) if (item.groupId === groupId) { if (on) n.delete(item.key); else n.add(item.key); }
    return n;
  });
  const move = (key: string, delta: -1 | 1) => {
    const next = moveKey(items, order, key, delta);
    setOrder(next);
    const item = items.find(i => i.key === key);
    setAnnounce(`${item?.label ?? 'Foto'} spostata alla posizione ${next.indexOf(key) + 1} di ${next.length}`);
  };

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    titleRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onCloseRef.current(); return; }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (!items.length) { event.preventDefault(); return; }
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && (index === items.length - 1 || index < 0)) { event.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <Portal>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="pdf-options-title" className="pdf-dialog pdf-options fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-6 max-h-[90vh] overflow-y-auto border border-slate-100 dark:border-slate-700">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 bg-brand-50 dark:bg-brand-500/10 text-brand-600 rounded-xl flex items-center justify-center">
              <Globe size={20} />
            </div>
            <h3 ref={titleRef} tabIndex={-1} id="pdf-options-title" className="text-lg font-bold text-slate-900 dark:text-white">Lingua e opzioni PDF</h3>
          </div>

          <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
            Scegli cosa includere nel preventivo.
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
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Foto allegate</span>
                      <span className="text-[10px] text-slate-400">Includi foto stanze/rendering</span>
                    </div>
                 </div>
                 <input
                    type="checkbox"
                    className="pdf-checkbox w-5 h-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    checked={showImages}
                    onChange={(e) => setShowImages(e.target.checked)}
                 />
               </label>
            </div>


            {showImages && (
              <section aria-labelledby="pdf-images-title" className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-3" data-testid="pdf-images">
                <p id="pdf-images-title" className="text-xs font-bold text-slate-700 dark:text-slate-200">Foto da condividere</p>
                {items.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="pdf-images-empty">Nessuna foto nel preventivo: il PDF non avrà la pagina degli allegati.</p>
                ) : (<>
                  <p className="text-xs text-slate-600 dark:text-slate-300" role="status" data-testid="pdf-images-count">
                    {includedTotal} {includedTotal === 1 ? 'foto verrà inclusa' : 'foto verranno incluse'} su {items.length}
                    {includedTotal === 0 ? ' · nessuna pagina allegati' : ''}
                  </p>
                  <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300" aria-label="Riepilogo per ambiente">
                    {counts.map(g => (
                      <li key={g.groupId} data-testid={`pdf-images-summary-${g.groupId}`}>
                        <strong>{g.label}</strong>: {g.available} disponibili · {g.excluded} escluse · {g.missing + g.unreadable} mancanti o illeggibili
                      </li>
                    ))}
                  </ul>
                  {problems > 0 && (
                    <div role="alert" className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/10 rounded-xl p-2" data-testid="pdf-images-problems">
                      <p>{problems} {problems === 1 ? 'foto non è disponibile' : 'foto non sono disponibili'} su questo dispositivo (mancanti o illeggibili). Per recuperarle apri il preventivo sul dispositivo dove sono state scattate e caricale di nuovo, oppure sostituiscile.</p>
                      <label className="flex items-center gap-2 mt-2 min-h-[44px] cursor-pointer">
                        <input type="checkbox" className="pdf-checkbox w-5 h-5" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} />
                        <span>Genera il PDF senza queste foto</span>
                      </label>
                    </div>
                  )}
                  {counts.map(g => {
                    const groupItems = ordered.filter(i => i.groupId === g.groupId);
                    const allIncluded = groupItems.every(i => !excluded.has(i.key));
                    return (
                      <div key={g.groupId} role="group" aria-label={g.label}>
                        <label className="flex items-center gap-2 min-h-[44px] text-xs font-bold cursor-pointer">
                          <input type="checkbox" className="pdf-checkbox w-5 h-5" checked={allIncluded} onChange={e => toggleGroup(g.groupId, e.target.checked)} aria-label={`Includi tutte le foto: ${g.label}`} />
                          {g.label}
                        </label>
                        <ol className="space-y-1">
                          {groupItems.map(item => {
                            const status = statusOf(item, choice);
                            const position = ordered.indexOf(item) + 1;
                            return (
                              <li key={item.key} className="flex items-center gap-2" data-status={status} data-testid="pdf-image-row">
                                <input type="checkbox" className="pdf-checkbox w-5 h-5" checked={!excluded.has(item.key)} disabled={status === 'missing'}
                                  onChange={e => toggle(item.key, e.target.checked)} aria-label={`Includi ${item.label} (${g.label})`} />
                                {item.available
                                  ? <img src={item.dataUrl} alt="" className="w-10 h-10 object-cover rounded" />
                                  : <span className="w-10 h-10 rounded bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-[10px]" aria-hidden="true">N/D</span>}
                                <span className="flex-1 min-w-0 truncate text-xs">
                                  {position}. {item.label}
                                  {status === 'missing' && ' · mancante'}{status === 'unreadable' && ' · illeggibile'}{status === 'excluded' && ' · esclusa'}
                                </span>
                                <button type="button" className="min-w-[44px] min-h-[44px] rounded-lg bg-slate-100 dark:bg-slate-700 text-xs" disabled={position === 1}
                                  aria-label={`Sposta su ${item.label}`} onClick={() => move(item.key, -1)}>Su</button>
                                <button type="button" className="min-w-[44px] min-h-[44px] rounded-lg bg-slate-100 dark:bg-slate-700 text-xs" disabled={position === ordered.length}
                                  aria-label={`Sposta giù ${item.label}`} onClick={() => move(item.key, 1)}>Giù</button>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    );
                  })}
                  <p className="sr-only" aria-live="polite">{announce}</p>
                  <p className="text-[10px] text-slate-400">Escludere una foto non elimina il file originale dal preventivo.</p>
                </>)}
              </section>
            )}

            {/* Toggle for Hiding Details Column */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
               <label className="flex items-center justify-between cursor-pointer group">
                 <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${!showDetails ? 'bg-brand-100 text-brand-600' : 'bg-slate-200 text-slate-500'}`}>
                      <LayoutList size={16} />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Dettagli lavorazioni</span>
                      <span className="text-[10px] text-slate-400">{showDetails ? 'Visibile (materiali)' : 'Nascosta'}</span>
                    </div>
                 </div>
                 <input
                    type="checkbox"
                    className="pdf-checkbox w-5 h-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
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
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Nascondi QR e sito</span>
                      <span className="text-[10px] text-slate-400">Rimuove QR Code e portfolio</span>
                    </div>
                 </div>
                 <input
                    type="checkbox"
                    className="pdf-checkbox w-5 h-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    checked={hideFooter}
                    onChange={(e) => setHideFooter(e.target.checked)}
                 />
               </label>
            </div>
            {!hideFooter && <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
               <label className="flex items-center justify-between cursor-pointer group">
                 <div className="flex flex-col">
                   <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Escludi solo il QR</span>
                   <span className="text-[10px] text-slate-400">Mantiene sito e contatti nel piè di pagina</span>
                 </div>
                 <input type="checkbox" className="pdf-checkbox w-5 h-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                   checked={excludeQr} onChange={(e) => setExcludeQr(e.target.checked)} />
               </label>
               <p className="text-xs mt-2 break-all text-slate-600 dark:text-slate-300" data-testid="qr-target">
                 {excludeQr ? 'QR escluso dal PDF.' : qr.ok ? <>Il QR aprirà: <strong>{qr.url}</strong></> : null}
               </p>
               {!excludeQr && !qr.ok && <p role="alert" className="text-xs mt-2 text-red-600 dark:text-red-400">{qr.message}</p>}
            </div>}
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 mb-4" aria-live="polite">
            {LANGUAGES.find(lang => lang.value === selected)?.label} · Foto {showImages ? 'incluse' : 'escluse'} · Dettagli {showDetails ? 'visibili' : 'nascosti'} · Piè di pagina {hideFooter ? 'nascosto' : 'visibile'}
          </p>
          {probing && showImages && <p id="pdf-probe-status" role="status" className="text-xs text-slate-500 mb-2">Verifica delle foto in corso…</p>}
          <div className="flex gap-3">
            <button onClick={onClose} className="flex-1 min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-700">Annulla</button>
            <Button disabled={needsAck} onClick={() => onConfirm(selected, { hideFooter, showDetails, showImages, excludeQr, imageSelection: resolveSelection(items, choice) })} className="flex-1">Conferma</Button>
          </div>
        </div>
      </div>
    </Portal>
  );
};
