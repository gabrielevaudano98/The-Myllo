import React, { useEffect, useRef, useState } from 'react';
import { Check, FileText } from 'lucide-react';
import type { jsPDF } from 'jspdf';
import type { CompanySettings, PdfStyle } from '../../types';
import { Button, InlineStatus, SegmentedControl, Skeleton } from '../../components/ui';
import { BackLink } from '../components/BackLink';
import { PdfPagePreview } from '../components/PdfPagePreview';
import { useRole } from '../hooks/useRole';
import { isValidLogo } from '../domain/companyLogo';
import { normalizePdfStyle, PDF_COLORS, PDF_FONTS, PDF_LOGO_SIZES, PDF_TEMPLATES, pdfPalette, rgbToHex, samePdfStyle, templatePreset, withTemplate } from '../domain/pdfStyle';
import { saveFeedback, type SaveOutcome, type SettingsCommand } from '../domain/settingsSave';
import type { PreviewShape } from '../services/pdfPreview';
import '../styles/settings.css';
import '../styles/pdf-style.css';

interface Props {
  settings: CompanySettings;
  onSaveSettings: (command: SettingsCommand) => Promise<SaveOutcome>;
  onBack: () => void;
  backLabel?: string;
  /** Where the logo is uploaded (company data). */
  onOpenCompany: () => void;
}

/** The drawn page, with the choices it was drawn from. */
type Preview = { doc: jsPDF; shapes: PreviewShape[]; settings: CompanySettings; style: PdfStyle };

/** Every template as it would look now, drawn one at a time by the real generator after the main preview. */
function useTemplateThumbs(settings: CompanySettings, style: PdfStyle) {
  const [thumbs, setThumbs] = useState<Partial<Record<PdfStyle['template'], PreviewShape[]>>>({});
  // Moving between untouched templates changes nothing here: draw again only when a thumbnail would differ.
  const looks = JSON.stringify(PDF_TEMPLATES.map(template => withTemplate(style, template.value)));
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { buildPreview } = await import('../services/pdfPreview');
        for (const look of JSON.parse(looks) as PdfStyle[]) {
          const { shapes } = await buildPreview(settings, look, controller.signal);
          if (controller.signal.aborted) return;
          setThumbs(current => ({ ...current, [look.template]: shapes }));
          await new Promise(resolve => window.setTimeout(resolve)); // let taps through between two pages
        }
      } catch { /* the names still tell the templates apart; the main preview reports the failure */ }
    }, 400);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [settings, looks]);
  return thumbs;
}

/** «Aspetto del PDF»: a template, then its details, and the first page as it will really be printed. */
export const PdfStyleScreen: React.FC<Props> = ({ settings, onSaveSettings, onBack, backLabel = 'Impostazioni', onOpenCompany }) => {
  // A Collaboratore sees the look but only the Titolare changes the company settings (the server refuses the save).
  const { role } = useRole();
  const readOnly = role !== null && role !== 'owner';
  const saved = normalizePdfStyle(settings.pdfStyle);
  const [style, setStyle] = useState<PdfStyle>(saved);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<ReturnType<typeof saveFeedback> | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [openError, setOpenError] = useState(false);
  const upToDate = preview?.style === style && preview.settings === settings;
  const dirty = !samePdfStyle(style, saved);
  const hasLogo = isValidLogo(settings.logo);
  const thumbs = useTemplateThumbs(settings, style);
  const customColor = !PDF_COLORS.some(color => color.value === style.color);

  // Settings that arrive after the screen opened (sync, reload) replace a style the user has not touched.
  const lastSaved = useRef(saved);
  useEffect(() => {
    const before = lastSaved.current;
    lastSaved.current = saved;
    if (!samePdfStyle(before, saved)) setStyle(current => samePdfStyle(current, before) ? saved : current);
  });

  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saving]);

  useEffect(() => {
    const controller = new AbortController();
    // Dragging in the colour picker sends many values: draw only when it pauses.
    const timer = window.setTimeout(async () => {
      try {
        const { buildPreview } = await import('../services/pdfPreview');
        const next = await buildPreview(settings, style, controller.signal);
        if (controller.signal.aborted) return;
        setPreview({ ...next, settings, style });
        setPreviewFailed(false);
      } catch {
        if (controller.signal.aborted) return;
        setPreview(null); // an old page must not pass for the current choices
        setPreviewFailed(true);
      }
    }, 120);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [settings, style, attempt]);

  const change = (patch: Partial<PdfStyle>) => {
    setFeedback(null);
    setOpenError(false);
    setStyle(current => normalizePdfStyle({ ...current, ...patch }));
  };

  async function save() {
    if (saving || readOnly || !dirty) return;
    setSaving(true);
    setFeedback(null);
    try {
      setFeedback(saveFeedback(await onSaveSettings({ type: 'edit-fields', edits: { pdfStyle: style } })));
    } catch {
      setFeedback({ tone: 'error', message: 'Salvataggio non riuscito. Le tue scelte sono ancora qui: riprova.' });
    } finally { setSaving(false); }
  }

  function openSample() {
    if (!preview || !upToDate) return;
    try { preview.doc.save('Preventivo_di_prova.pdf'); setOpenError(false); } catch { setOpenError(true); }
  }

  return (
    <div className="settings-page pdf-style">
      <div className="settings-head">
        <BackLink label={backLabel} onClick={onBack} disabled={saving} />
        <h1>Aspetto del PDF</h1>
        <p className="settings-muted">Vale per i prossimi PDF e per la pagina che apre il cliente. I preventivi già inviati restano come sono.</p>
      </div>
      <div className="pdf-style__layout">
        <section className="pdf-style__preview" aria-label="Anteprima">
          <div className="pdf-style__sheet" tabIndex={0} role="group" aria-label="Prima pagina, scorri per vederla tutta" aria-busy={!upToDate && !previewFailed}>
            {preview ? <PdfPagePreview shapes={preview.shapes} label="Prima pagina di un preventivo di prova con le tue scelte" />
              : previewFailed ? <InlineStatus tone="danger" title="Anteprima non disponibile" action={<Button variant="outline" onClick={() => { setPreviewFailed(false); setAttempt(value => value + 1); }}>Riprova</Button>}>Controlla la connessione. Puoi comunque scegliere e salvare.</InlineStatus>
              : <div className="pdf-style__loading"><Skeleton lines={3} /><Skeleton lines={6} /></div>}
          </div>
        </section>

        <form className="settings-form pdf-style__form" aria-label="Aspetto del PDF" onSubmit={event => { event.preventDefault(); void save(); }}>
          {readOnly && <InlineStatus tone="info">Puoi vedere l’aspetto dei preventivi. Lo cambia solo il Titolare dell’impresa.</InlineStatus>}
          <fieldset className="pdf-style__group" disabled={saving || readOnly}>
            <legend>Scegli un template</legend>
            <div className="pdf-style__templates">
              {PDF_TEMPLATES.map(template => (
                <label key={template.value} className="pdf-style__template">
                  <input type="radio" name="pdf-template" value={template.value} checked={style.template === template.value} onChange={() => change(withTemplate(style, template.value))} />
                  <span className="pdf-style__thumb" aria-hidden="true">{thumbs[template.value] && <PdfPagePreview shapes={thumbs[template.value]!} />}</span>
                  <span className="pdf-style__template-name">{template.label}</span>
                </label>
              ))}
            </div>
            <p className="settings-muted pdf-style__hint">{PDF_TEMPLATES.find(template => template.value === style.template)?.hint}{' '}
              {!readOnly && 'Usalo così oppure cambia colore e carattere qui sotto.'}</p>
          </fieldset>

          <fieldset className="pdf-style__group" disabled={saving || readOnly}>
            <legend>Colore</legend>
            <div className="pdf-style__colors">
              {PDF_COLORS.map(color => (
                <label key={color.value} className="pdf-style__color" title={color.label}>
                  <input type="radio" name="pdf-color" value={color.value} checked={style.color === color.value} onChange={() => change({ color: color.value })} />
                  <span className="sr-only">{color.label}</span>
                  <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="18" fill={color.value} /></svg>
                  <Check size={18} color={rgbToHex(pdfPalette({ ...style, color: color.value }).onFill)} aria-hidden="true" />
                </label>
              ))}
              <label className="pdf-style__custom" data-checked={customColor || undefined}>
                <input type="color" value={style.color} onChange={event => change({ color: event.target.value })} />
                <span>Il tuo colore</span>
              </label>
            </div>
          </fieldset>

          <fieldset disabled={saving || readOnly} style={{ display: 'contents' }}>
            <SegmentedControl label="Carattere" options={[...PDF_FONTS]} value={style.font} onChange={font => change({ font })} />
            {hasLogo && <SegmentedControl label="Grandezza del logo" options={[...PDF_LOGO_SIZES]} value={style.logoSize} onChange={logoSize => change({ logoSize })} />}
          </fieldset>

          {!hasLogo && !readOnly && <div className="settings-row"><p className="settings-muted">Non hai ancora caricato un logo.</p>
            <Button variant="outline" onClick={onOpenCompany}>Vai ai dati aziendali</Button></div>}

          <div className="settings-row">
            <Button variant="outline" onClick={openSample} disabled={!upToDate} iconStart={<FileText size={18} aria-hidden="true" />}>Scarica un PDF di prova</Button>
            {!readOnly && !samePdfStyle(style, templatePreset(style)) && <Button variant="ghost" onClick={() => change(templatePreset(style))} disabled={saving}>Torna a colore e carattere del template</Button>}
          </div>
          {openError && <InlineStatus tone="danger">Non riesco a scaricare il PDF di prova. Riprova.</InlineStatus>}

          {!readOnly && (dirty || saving || feedback) && <div className="settings-save settings-save--bar" data-dirty={dirty || undefined}>
            <div className="settings-save__status">
              {feedback?.tone === 'error' ? <InlineStatus tone="danger" title="Non salvato">{feedback.message}</InlineStatus>
                : dirty ? <InlineStatus tone="warning" quiet>Modifiche non salvate</InlineStatus>
                : feedback ? <InlineStatus tone="success" quiet live="polite">{feedback.message}</InlineStatus> : null}
            </div>
            <div className="settings-save__actions">
              {dirty && <Button variant="ghost" onClick={() => { setFeedback(null); setStyle(saved); }} disabled={saving}>Annulla</Button>}
              <Button type="submit" loading={saving} disabled={!dirty}>Salva aspetto</Button>
            </div>
          </div>}
        </form>
      </div>
    </div>
  );
};

export default PdfStyleScreen;
