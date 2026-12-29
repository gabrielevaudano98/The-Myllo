import { QrCode } from 'lucide-react';
import { TextAreaField, TextField } from '../../components/ui';
import { companyFooterLines } from '../domain/companyContact';
import { resolveQrTarget } from '../domain/qrTarget';
import type { CompanyFieldsProps } from './SettingsPageCompany';

/** Impostazioni › «Condizioni e QR del PDF»: what closes the document. */
export function PdfFields({ values, error, onChange, onTouched }: Omit<CompanyFieldsProps, 'onLogo'>) {
  const footer = companyFooterLines(values);
  const qr = resolveQrTarget(values.website);
  return <>
    <TextAreaField id="settings-disclaimer" label="Termini e condizioni" rows={4} value={values.disclaimer || ''} onChange={event => onChange('disclaimer', event.target.value)}/>
    <TextAreaField id="settings-footnote" label="Testo finale" rows={3} value={values.footnote || ''} onChange={event => onChange('footnote', event.target.value)}/>
    <TextField id="settings-website" label="Sito web per il QR code" placeholder="https://" inputMode="url" autoComplete="url" spellCheck={false}
      value={values.website || ''} error={error('website')}
      onBlur={() => onTouched('website')} onChange={event => onChange('website', event.target.value)}/>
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
  </>;
}

export default PdfFields;
