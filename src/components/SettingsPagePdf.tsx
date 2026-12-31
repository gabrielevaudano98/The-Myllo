import { QrCode } from 'lucide-react';
import { TextAreaField, TextField } from '../../components/ui';
import { companyFooterLines } from '../domain/companyContact';
import { resolveQrTarget } from '../domain/qrTarget';
import type { CompanySettings } from '../../types';
import type { CompanyFieldsProps } from './SettingsPageCompany';

/** Impostazioni › «Condizioni e QR del PDF»: what closes the document. */
export function PdfFields({ values, error, onChange, onTouched }: Omit<CompanyFieldsProps, 'onLogo'>) {
  return <>
    <div className="ui-card"><TextAreaField id="settings-disclaimer" label="Termini e condizioni" optional rows={4} placeholder="Es. I prezzi comprendono materiali e manodopera." value={values.disclaimer || ''} onChange={event => onChange('disclaimer', event.target.value)}/></div>
    <div className="ui-card"><TextAreaField id="settings-footnote" label="Testo finale" optional rows={3} placeholder="Es. Grazie per averci contattato." value={values.footnote || ''} onChange={event => onChange('footnote', event.target.value)}/></div>
    <div className="ui-card"><TextField id="settings-website" label="Sito web per il QR code" optional hint="Il cliente inquadra il codice e apre il tuo sito." placeholder="https://" inputMode="url" autoComplete="url" spellCheck={false}
      value={values.website || ''} error={error('website')}
      onBlur={() => onTouched('website')} onChange={event => onChange('website', event.target.value)}/></div>
  </>;
}

/** The foot of the PDF, as it changes while typing. */
export function PdfPreview({ values }: { values: CompanySettings }) {
  const footer = companyFooterLines(values);
  const qr = resolveQrTarget(values.website);
  return (
    <div className="settings-preview" role="group" aria-label="Anteprima piè di pagina del PDF">
      <p className="settings-preview__caption">Così appare in fondo al PDF</p>
      <div className="letterhead__sheet">
        {values.disclaimer?.trim() && <p className="letterhead__lines">{values.disclaimer.trim().slice(0, 200)}{values.disclaimer.trim().length > 200 ? '…' : ''}</p>}
        {values.footnote?.trim() && <p className="letterhead__lines">{values.footnote.trim()}</p>}
        <hr className="letterhead__rule"/>
        <div className="letterhead__foot">
          <span>{[footer.name, footer.contacts].filter(Boolean).join(' · ') || 'Nome e contatti dell’azienda'}</span>
          {qr.ok && <span className="letterhead__qr"><span className="letterhead__qr-box"><QrCode size={28} aria-hidden/></span>{qr.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>}
        </div>
        {!qr.ok && <p className="letterhead__empty">{values.website?.trim() ? 'Il QR code compare quando l’indirizzo del sito è corretto.' : 'Senza un sito web il QR code non c’è.'}</p>}
      </div>
    </div>
  );
}

export default PdfFields;
