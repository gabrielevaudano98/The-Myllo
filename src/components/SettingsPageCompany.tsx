import { useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { Button, InlineStatus, TextField } from '../../components/ui';
import type { CompanyLogo, CompanySettings } from '../../types';
import { LogoError, LOGO_ERROR_MESSAGES, processLogoFile } from '../domain/companyLogo';
import { companyFooterLines, companyHeaderLines } from '../domain/companyContact';
import type { SettingsEdits } from '../domain/settingsDraft';

const groups = [
  { title: 'Chi sei', fields: [
    { key: 'name', label: 'Ragione sociale', autoComplete: 'organization', wide: true },
    { key: 'vat', label: 'Partita IVA', placeholder: '11 cifre', inputMode: 'numeric' },
    { key: 'cf', label: 'Codice fiscale', autoComplete: 'off' },
  ] },
  { title: 'Sede e contatti', fields: [
    { key: 'address', label: 'Indirizzo', autoComplete: 'street-address' },
    { key: 'city', label: 'Città e CAP', autoComplete: 'address-level2' },
    { key: 'email', label: 'Email o PEC', type: 'email', autoComplete: 'email', spellCheck: false },
    { key: 'phone', label: 'Telefono', type: 'tel', autoComplete: 'tel' },
  ] },
] as const;

export interface CompanyFieldsProps {
  values: CompanySettings;
  error: (key: keyof SettingsEdits) => string | undefined;
  onChange: (key: keyof CompanySettings, value: string) => void;
  onTouched: (key: keyof SettingsEdits) => void;
  onLogo: (logo: CompanyLogo | null) => void;
}

/** Impostazioni › «Dati aziendali»: who you are, where you are, the logo and how the PDF starts. */
export function CompanyFields({ values, error, onChange, onTouched, onLogo }: CompanyFieldsProps) {
  const [logoMessage, setLogoMessage] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  async function pickLogo(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLogoMessage('');
    setLogoBusy(true);
    try { onLogo(await processLogoFile(file)); } catch (failure) { setLogoMessage(LOGO_ERROR_MESSAGES[failure instanceof LogoError ? failure.code : 'unreadable']); }
    setLogoBusy(false);
  }
  const logoFailure = logoMessage || error('logo');

  return <>
    {groups.map(group => (
      <div key={group.title} className="settings-block" role="group" aria-label={group.title}>
        <h2 className="settings-subtitle">{group.title}</h2>
        <div className="settings-fields">
          {group.fields.map(field => <TextField key={field.key} id={`settings-${field.key}`} fieldClassName={'wide' in field ? 'settings-wide' : undefined}
            label={field.label} placeholder={'placeholder' in field ? field.placeholder : undefined} value={values[field.key] || ''}
            type={'type' in field ? field.type : 'text'} autoComplete={'autoComplete' in field ? field.autoComplete : undefined}
            inputMode={'inputMode' in field ? field.inputMode : undefined} spellCheck={'spellCheck' in field ? field.spellCheck : undefined}
            error={error(field.key)} onBlur={() => onTouched(field.key)} onChange={event => onChange(field.key, event.target.value)}/>)}
        </div>
      </div>
    ))}
    <div className="settings-logo" role="group" aria-labelledby="settings-logo-label">
      <div className="settings-logo__box">
        {values.logo ? <img src={values.logo.dataUrl} width={values.logo.width} height={values.logo.height} alt="Anteprima del logo aziendale"/>
          : <ImagePlus size={24} aria-hidden/>}
      </div>
      <div className="settings-logo__body">
        <h2 id="settings-logo-label" className="settings-subtitle">Logo</h2>
        <p id="settings-logo-hint" className="settings-muted">PNG o JPEG, ridimensionato in automatico</p>
        <div className="settings-logo__actions">
          <input ref={logoInput} type="file" accept="image/png,image/jpeg" hidden tabIndex={-1} aria-hidden="true" data-testid="settings-logo-file" onChange={event => void pickLogo(event)}/>
          <Button id="settings-logo" type="button" variant="outline" loading={logoBusy}
            aria-describedby="settings-logo-hint" onClick={() => logoInput.current?.click()}>{values.logo ? 'Cambia logo' : 'Carica logo'}</Button>
          {values.logo && <Button type="button" variant="ghost" onClick={() => { setLogoMessage(''); onLogo(null); }}>Rimuovi</Button>}
        </div>
      </div>
      {logoFailure && <InlineStatus className="settings-wide" tone="danger" live="assertive">{logoFailure}</InlineStatus>}
    </div>
  </>;
}

/** The head of the PDF, as it changes while typing. */
export function CompanyPreview({ values }: { values: CompanySettings }) {
  const header = companyHeaderLines(values);
  const footer = companyFooterLines(values);
  return (
    <div className="settings-preview" role="group" aria-label="Anteprima intestazione del PDF">
      <p className="settings-preview__caption">Così appare in testa al PDF</p>
      <div className="letterhead__sheet">
        {footer.name || header.length ? <>
          <div>
            {values.logo && <img src={values.logo.dataUrl} alt="Logo aziendale" className="letterhead__logo"/>}
            <p className="letterhead__name">{footer.name || 'Ragione sociale'}</p>
            <div className="letterhead__lines">{header.map(line => <span key={line}>{line}</span>)}</div>
          </div>
          <hr className="letterhead__rule"/>
          <p className="letterhead__lines">{footer.contacts || 'Aggiungi email o telefono per i contatti'}</p>
        </> : <p className="letterhead__empty">Inserisci i dati aziendali per vedere l’intestazione del preventivo.</p>}
      </div>
    </div>
  );
}

export default CompanyFields;
