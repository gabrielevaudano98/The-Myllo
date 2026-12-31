import { InlineStatus, TextField } from '../../components/ui';
import type { CompanySettings } from '../../types';

export interface EmailFieldsProps {
  values: CompanySettings;
  error?: string;
  onChange: (value: string) => void;
  onTouched: () => void;
}

/** Impostazioni › «Risposte alle email»: one address. */
export function EmailFields({ values, error, onChange, onTouched }: EmailFieldsProps) {
  return <div className="ui-card"><TextField id="settings-replyTo" label="Le risposte dei clienti arrivano a" type="email" autoComplete="email" spellCheck={false} optional
    placeholder={values.email || 'nome@impresa.it'} value={values.replyTo || ''} error={error}
    hint={values.email ? `Se lasci vuoto, arrivano a ${values.email}.` : 'Se lasci vuoto, arrivano all’email dei dati aziendali.'}
    onBlur={onTouched} onChange={event => onChange(event.target.value)} /></div>;
}

/** The message as the customer sees it: same sender and subject as api/_lib/emailTemplates.ts. */
export function EmailPreview({ values }: { values: CompanySettings }) {
  const name = values.name.trim();
  const reply = values.replyTo?.trim() || values.email?.trim();
  return <div className="settings-preview" role="group" aria-label="Anteprima dell’email al cliente">
    <p className="settings-preview__caption">Così la vede il cliente</p>
    <div className="settings-mail">
      <dl>
        <div><dt>Da</dt><dd>{name ? `${name} tramite Myllo` : 'Myllo'}</dd></div>
        <div><dt>Oggetto</dt><dd>Il tuo preventivo n. 12{name && ` da ${name}`}</dd></div>
      </dl>
      <p>Buongiorno Maria Rossi,<br />in allegato trova il suo preventivo n. 12 in PDF.</p>
      <dl className="settings-mail__reply"><div><dt>Se risponde, scrive a</dt><dd>{reply || 'nessun indirizzo'}</dd></div></dl>
    </div>
    {!reply && <InlineStatus tone="warning" live="off">Manca un’email: le risposte dei clienti non ti arrivano. Scrivila qui o nei dati aziendali.</InlineStatus>}
  </div>;
}
