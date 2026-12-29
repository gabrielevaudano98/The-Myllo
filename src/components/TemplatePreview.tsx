import { useMemo, useState } from 'react';
import { Button, TextField } from '../../components/ui';
import { DEFAULT_COPY_OPTIONS, summarizeContent, templateFromQuote, type CopyOptions, type TemplateContent } from '../domain/templates';
import type { ClientInfo, Quote } from '../../types';
import '../styles/catalog.css';

/**
 * «Cosa verrà copiato» (#54). With `quote`: choose what to copy (save as template, duplicate);
 * with `content`: show what a saved template holds before using it. Customer, number, date and
 * photos are never copied, whatever is ticked.
 */
export interface TemplatePreviewProps {
  quote?: Quote;
  client?: ClientInfo;
  content?: TemplateContent;
  /** Ask for the template name. */
  askName?: boolean;
  initialName?: string;
  confirmLabel: string;
  onConfirm: (result: { name: string; options: CopyOptions }) => void;
  onCancel: () => void;
  busy?: boolean;
  /** The buttons are elsewhere (footer of a dialog): the id their submit refers to. */
  formId?: string;
}

const CHOICES: { key: keyof CopyOptions; label: string }[] = [
  { key: 'measures', label: 'Misure e quantità' },
  { key: 'clientNotes', label: 'Note per il cliente' },
  { key: 'modules', label: 'Testi pronti e condizioni' },
  { key: 'pricing', label: 'IVA, validità e acconto' },
  { key: 'subject', label: 'Titolo e annotazioni' },
];

const List = ({ title, items }: { title: string; items: string[] }) => items.length
  ? <div><h3>{title}</h3><ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
  : null;

export function TemplatePreview({ quote, client, content, askName, initialName = '', confirmLabel, onConfirm, onCancel, busy, formId }: TemplatePreviewProps) {
  const [options, setOptions] = useState<CopyOptions>(DEFAULT_COPY_OPTIONS);
  const [name, setName] = useState(initialName);
  const [error, setError] = useState(false);
  const copy = useMemo(() => quote ? templateFromQuote(quote, options, client) : { content: content ?? { rooms: [] }, omitted: [] }, [quote, client, content, options]);
  const summary = summarizeContent(copy.content);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (askName && !name.trim()) { setError(true); return; }
    onConfirm({ name: name.trim(), options });
  };

  return (
    <form id={formId} className="catalog__preview" onSubmit={submit} noValidate>
      {askName && <TextField label="Nome del modello" value={name} maxLength={120} placeholder="Ad esempio Bagno completo"
        error={error ? 'Dai un nome al modello.' : undefined} onChange={event => { setName(event.target.value); setError(false); }} />}
      {quote && (
        <fieldset>
          <legend>Cosa copiare</legend>
          {CHOICES.map(choice => (
            <label key={choice.key} className="catalog-check">
              <input type="checkbox" checked={options[choice.key]} onChange={event => setOptions({ ...options, [choice.key]: event.target.checked })} />
              {choice.label}
            </label>
          ))}
        </fieldset>
      )}
      <div className="catalog__contents">
        <List title="Stanze" items={summary.rooms} />
        <List title="Lavorazioni" items={summary.works} />
        <List title="Testi pronti" items={summary.modules} />
        {copy.omitted.length > 0 && <List title="Lasciato fuori" items={copy.omitted} />}
      </div>
      <p className="catalog__muted">Cliente, numero, data e foto non vengono copiati.</p>
      {!formId && <div className="catalog__actions">
        <Button variant="outline" onClick={onCancel} disabled={busy}>Annulla</Button>
        <Button type="submit" loading={busy}>{confirmLabel}</Button>
      </div>}
    </form>
  );
}

export default TemplatePreview;
