import { useEffect, useState } from 'react';
import { Mail, MapPin, Phone } from 'lucide-react';
import type { ClientInfo, Quote } from '../../types';
import { Card, TextField } from '../../components/ui';
import { quoteLabel } from '../domain/quote';
import { QUOTE_TYPE_COPY } from '../domain/quoteSteps';

interface Props {
  quote: Quote;
  client: ClientInfo;
  subjectError?: string | null;
  onSubjectChange: (subject: string) => void;
}

/** Step 1 (#44): what the document is about and for whom. Only fields that apply to every quote type. */
export function QuoteDetailsStep({ quote, client, subjectError, onSubjectChange }: Props) {
  // Local text so typing never jumps when a stored copy arrives; reset only for another document.
  const [subject, setSubject] = useState(quote.subject || '');
  useEffect(() => setSubject(quote.subject || ''), [quote.id]);
  const town = [client.zip, client.city, client.province && `(${client.province})`].filter(Boolean).join(' ');
  const place = [client.address, town].filter(Boolean).join(', ');
  return (
    <div className="quote-stack quote-details">
      <Card title="Lavoro" headingLevel={3}>
        <div className="quote-stack">
          <TextField id="quote-subject" label="Oggetto del preventivo" required value={subject} maxLength={160}
            hint="Comparirà come titolo del PDF, ad esempio «Tinteggiatura appartamento»" error={subjectError || undefined}
            onChange={event => { setSubject(event.target.value); onSubjectChange(event.target.value); }} />
          <dl className="quote-facts">
            <div><dt>Tipo</dt><dd>{QUOTE_TYPE_COPY[quote.type]?.label ?? 'Preventivo'}</dd></div>
            <div><dt>Numero</dt><dd>{quoteLabel(quote)}</dd></div>
            <div><dt>Data</dt><dd>{quote.date || '—'}</dd></div>
          </dl>
        </div>
      </Card>
      <Card title="Cliente" headingLevel={3} description="I contatti si modificano dalla scheda cliente.">
        <p className="quote-client-name">{client.name}</p>
        <ul className="quote-client-lines">
          {place && <li><MapPin size={18} aria-hidden /> <span>{place}</span></li>}
          <li><Mail size={18} aria-hidden /> <span>{client.email?.trim() || 'Email non indicata'}</span></li>
          {client.phone?.trim() && <li><Phone size={18} aria-hidden /> <span>{client.phone}</span></li>}
        </ul>
      </Card>
    </div>
  );
}

export default QuoteDetailsStep;
