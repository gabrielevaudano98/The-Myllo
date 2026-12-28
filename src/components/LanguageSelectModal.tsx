import { resolvePdfLanguage } from '../domain/pdfLanguage';
import '../styles/pdf-dialogs.css';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ImageOff } from 'lucide-react';
import { Button, Dialog, IconButton, InlineStatus } from '../../components/ui';
import { resolveQrTarget } from '../domain/qrTarget';
import type { Quote } from '../../types';
import { loadImage } from '../services/helpers';
import {
  buildPdfImageItems, countByGroup, moveKey, orderItems, problemCount, resolveSelection, statusOf,
  type PdfImageChoice, type PdfImageSelection,
} from '../domain/pdfImages';

export interface PdfDialogOptions { hideFooter: boolean; showDetails: boolean; showImages: boolean; excludeQr: boolean; imageSelection: PdfImageSelection }

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (lang: string, options: PdfDialogOptions) => void;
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
  const dialogId = useId().replace(/:/g, '');
  // The title receives focus on open so screen readers start from the top of a long dialog.
  const titleFocus = useMemo(() => ({ get current() { return document.getElementById(dialogId)?.querySelector<HTMLElement>('.ui-dialog__title') ?? null; } }), [dialogId]);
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
  // Choices of the last confirmation: the dialog reopens on them for as long as the editor stays open.
  const confirmed = useRef<{ selected: string; hideFooter: boolean; showDetails: boolean; showImages: boolean; excludeQr: boolean; order: string[]; excluded: Set<string> } | null>(null);
  const choice: PdfImageChoice = { order, excluded, unreadable };
  const ordered = orderItems(items, order);
  const counts = countByGroup(items, choice);
  const problems = problemCount(items, choice);
  const includedTotal = resolveSelection(items, choice).entries.length;
  const needsAck = showImages && ((problems > 0 && !acknowledged) || probing);

  useEffect(() => {
    if (isOpen) {
      const last = confirmed.current;
      setSelected(last?.selected ?? resolvePdfLanguage(initialLanguage));
      setShowImages(last?.showImages ?? initialShowImages);
      if (last) { setHideFooter(last.hideFooter); setShowDetails(last.showDetails); setExcludeQr(last.excludeQr); }
      setOrder(last?.order ?? []); setExcluded(new Set(last?.excluded)); setAcknowledged(false); setAnnounce('');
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

  return (
    <Dialog id={dialogId} open={isOpen} onClose={onClose} initialFocus={titleFocus} size="wide" variant="sheet"
      className="pdf-options" title="Lingua e opzioni PDF"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Annulla</Button>
        <Button disabled={needsAck} aria-describedby={probing && showImages ? 'pdf-probe-status' : undefined}
          onClick={() => {
            confirmed.current = { selected, hideFooter, showDetails, showImages, excludeQr, order, excluded };
            onConfirm(selected, { hideFooter, showDetails, showImages, excludeQr, imageSelection: resolveSelection(items, choice) });
          }}>Crea il PDF</Button>
      </>}>
      <section className="pdf-options__section" aria-labelledby={`${dialogId}-lang`}>
        <h3 id={`${dialogId}-lang`} className="pdf-options__heading">Lingua</h3>
        <div className="pdf-options__languages" role="group" aria-labelledby={`${dialogId}-lang`}>
          {LANGUAGES.map(lang => (
            <button key={lang.value} type="button" lang={lang.value} className="pdf-options__language"
              onClick={() => setSelected(lang.value)} aria-pressed={selected === lang.value}>
              <span>{lang.label}</span>
              {selected === lang.value && <Check size={18} aria-hidden="true" />}
            </button>
          ))}
        </div>
        {selected !== 'it' && <p className="pdf-options__hint">Titolo, lavorazioni e note per il cliente vengono tradotti in automatico: rileggi il PDF prima di inviarlo.</p>}
      </section>

      <section className="pdf-options__section" aria-labelledby={`${dialogId}-content`}>
        <h3 id={`${dialogId}-content`} className="pdf-options__heading">Contenuto</h3>
        <ul className="pdf-options__list">
          <OptionRow label="Dettagli delle lavorazioni" hint="Tipo di pittura o descrizione sotto ogni lavorazione" checked={showDetails} onChange={setShowDetails} />
          <OptionRow label="Foto allegate" hint="In fondo al PDF, su pagine a parte" checked={showImages} onChange={setShowImages} />
          <OptionRow label="Sito e contatti nel piè di pagina" hint="Se lo togli restano nome, numero e pagina" checked={!hideFooter} onChange={on => setHideFooter(!on)} />
          {!hideFooter && <OptionRow nested label="Codice QR del sito" checked={!excludeQr} onChange={on => setExcludeQr(!on)}
            hint={<span data-testid="qr-target">{excludeQr ? 'QR escluso dal PDF.' : qr.ok ? <>Il QR aprirà <strong>{qr.url}</strong></> : null}</span>} />}
        </ul>
        {!hideFooter && !excludeQr && !qr.ok && <InlineStatus tone="warning" live="assertive">{qr.message}</InlineStatus>}
      </section>

      {showImages && (
        <section aria-labelledby="pdf-images-title" className="pdf-options__section" data-testid="pdf-images">
          <h3 id="pdf-images-title" className="pdf-options__heading">Foto da includere</h3>
          {items.length === 0 ? (
            <p className="pdf-options__hint" data-testid="pdf-images-empty">Nessuna foto nel preventivo: il PDF non avrà la pagina degli allegati.</p>
          ) : (<>
            <p className="pdf-options__count" role="status" data-testid="pdf-images-count">
              {includedTotal} {includedTotal === 1 ? 'foto verrà inclusa' : 'foto verranno incluse'} su {items.length}
              {includedTotal === 0 ? ' · nessuna pagina allegati' : ''}
            </p>
            <ul className="pdf-options__summary" aria-label="Foto per stanza">
              {counts.map(g => (
                <li key={g.groupId} data-testid={`pdf-images-summary-${g.groupId}`}>
                  <strong>{g.label}</strong>: {g.available} disponibili · {g.excluded} escluse · {g.missing + g.unreadable} mancanti o illeggibili
                </li>
              ))}
            </ul>
            {problems > 0 && (
              <div role="alert" className="ui-status ui-status--warning pdf-options__problems" data-testid="pdf-images-problems">
                <ImageOff size={18} aria-hidden="true" />
                <div className="ui-status__body">
                  <p>{problems} {problems === 1 ? 'foto non è disponibile' : 'foto non sono disponibili'} su questo dispositivo (mancanti o illeggibili). Per recuperarle apri il preventivo sul dispositivo dove sono state scattate e caricale di nuovo, oppure sostituiscile.</p>
                  <label className="pdf-options__check">
                    <input type="checkbox" className="pdf-checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} />
                    <span>Genera il PDF senza queste foto</span>
                  </label>
                </div>
              </div>
            )}
            {counts.map(g => {
              const groupItems = ordered.filter(i => i.groupId === g.groupId);
              const allIncluded = groupItems.every(i => !excluded.has(i.key));
              return (
                <div key={g.groupId} role="group" aria-label={g.label} className="pdf-options__group">
                  <label className="pdf-options__check pdf-options__group-title">
                    <input type="checkbox" className="pdf-checkbox" checked={allIncluded} onChange={e => toggleGroup(g.groupId, e.target.checked)} aria-label={`Includi tutte le foto: ${g.label}`} />
                    <span>{g.label}</span>
                  </label>
                  <ol className="pdf-options__photos">
                    {groupItems.map(item => {
                      const status = statusOf(item, choice);
                      const position = ordered.indexOf(item) + 1;
                      return (
                        <li key={item.key} className="pdf-options__photo" data-status={status} data-testid="pdf-image-row">
                          <input type="checkbox" className="pdf-checkbox" checked={!excluded.has(item.key)} disabled={status === 'missing'}
                            onChange={e => toggle(item.key, e.target.checked)} aria-label={`Includi ${item.label} (${g.label})`} />
                          {item.available
                            ? <img src={item.dataUrl} alt="" className="pdf-options__thumb" />
                            : <span className="pdf-options__thumb pdf-options__thumb--missing" aria-hidden="true"><ImageOff size={18} /></span>}
                          <span className="pdf-options__photo-label">
                            <span className="pdf-options__position">{position}.</span> {item.label}
                            {status !== 'included' && <span className="pdf-options__photo-status">
                              {status === 'missing' && ' · mancante'}{status === 'unreadable' && ' · illeggibile'}{status === 'excluded' && ' · esclusa'}
                            </span>}
                          </span>
                          <IconButton label={`Sposta su ${item.label}`} icon={<ArrowUp size={18} />} variant="ghost" disabled={position === 1} onClick={() => move(item.key, -1)} />
                          <IconButton label={`Sposta giù ${item.label}`} icon={<ArrowDown size={18} />} variant="ghost" disabled={position === ordered.length} onClick={() => move(item.key, 1)} />
                        </li>
                      );
                    })}
                  </ol>
                </div>
              );
            })}
            <p className="sr-only" aria-live="polite">{announce}</p>
            <p className="pdf-options__hint">Le foto che togli dal PDF restano nel preventivo.</p>
          </>)}
        </section>
      )}

      {probing && showImages && <p id="pdf-probe-status" role="status" className="pdf-options__hint">Verifica delle foto in corso…</p>}
    </Dialog>
  );
};

interface OptionRowProps {
  label: string;
  hint?: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  nested?: boolean;
}

/** A whole-row checkbox: label and hint are part of the 48px+ target. */
const OptionRow: React.FC<OptionRowProps> = ({ label, hint, checked, onChange, nested }) => {
  const id = useId();
  return (
    <li className={`pdf-options__row${nested ? ' pdf-options__row--nested' : ''}`}>
      <input id={id} type="checkbox" className="pdf-checkbox" checked={checked} onChange={e => onChange(e.target.checked)}
        aria-describedby={hint ? `${id}-hint` : undefined} />
      <label htmlFor={id}>
        <span className="pdf-options__row-label">{label}</span>
        {hint && <span id={`${id}-hint`} className="pdf-options__row-hint">{hint}</span>}
      </label>
    </li>
  );
};
