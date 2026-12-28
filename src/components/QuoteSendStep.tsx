import React from 'react';
import { Info, Pencil, Plus } from 'lucide-react';
import { QuoteType, type Quote } from '../../types';
import { Button, Card, InlineStatus } from '../../components/ui';
import { money } from '../domain/quote';
import { SpacedText } from './SpacedText';
import type { ReviewLine, SendIssue } from '../domain/quoteSteps';

/** Part of the quote a «Modifica» leads back to. */
export type ReviewPart = 'job' | 'work' | 'texts';

interface Props {
  quote: Quote;
  clientName: string;
  /** «+39 333 … · rossi@example.com»; empty when the client has no contacts. */
  contacts: string;
  /** Where the work is. */
  place: string;
  total: string;
  /** VAT, discount, deposit and validity on one line. */
  conditions: string;
  lines: ReviewLine[];
  issues: { errors: SendIssue[]; warnings: SendIssue[] };
  onEdit: (part: ReviewPart) => void;
  onIssue: (issue: SendIssue) => void;
  /** Label of the button that fixes a warning; null when there is no way to fix it from here. */
  warningAction: (issue: SendIssue) => string | null;
  /** PDF actions and channels. */
  delivery: React.ReactNode;
  /** Empty quote: adds the first room or work. */
  onAddWork: () => void;
  /** Emails, link and sent versions: each renders nothing until it exists. */
  sent?: React.ReactNode;
}

const MAX_LINES = 6;
const MAX_PRICES = 3;
const plain = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? '';

function Row({ term, part, editLabel, onEdit, children }: { term: string; part: ReviewPart; editLabel: string; onEdit: (part: ReviewPart) => void; children: React.ReactNode }) {
  return (
    <div className="quote-review-row">
      <dt>{term}</dt>
      <dd>{children}</dd>
      <dd className="quote-review-row__action">
        <Button variant="ghost" iconStart={<Pencil size={16} aria-hidden />} onClick={() => onEdit(part)}>
          Modifica<span className="sr-only"> {editLabel}</span>
        </Button>
      </dd>
    </div>
  );
}

/** Step 3 (#134): what still has to be fixed (only if anything), how to send it, then a short check of the content. */
export function QuoteSendStep({ quote, clientName, contacts, place, total, conditions, lines, issues, onEdit, onIssue, warningAction, delivery, onAddWork, sent }: Props) {
  const rooms = quote.type === QuoteType.INTERNI;
  const texts = quote.customModules ?? [];
  const notes = plain(quote.notes ?? '');
  const shown = lines.slice(0, MAX_LINES);
  const hidden = lines.length - shown.length;
  const empty = lines.length === 0;
  const errors = issues.errors.filter(issue => issue.id !== 'empty');
  // Work that would go out at 0 €: said before the channels, not among the optional tips under them.
  const prices = issues.warnings.filter(issue => issue.id.startsWith('price:'));
  const unpriced = new Set(prices.map(issue => issue.itemId ?? issue.roomId));
  const tips = issues.warnings.filter(issue => !issue.id.startsWith('price:'));
  return (
    <div className="quote-stack quote-send-step" data-testid="delivery-summary">
      {errors.length > 0 && (
        <InlineStatus id="quote-send-issues" tone="danger" live="off" title="Da sistemare prima dell’invio">
          <ul className="quote-issues">{errors.map(issue => <li key={issue.id}>
            <span>{issue.message}</span>
            <Button variant="outline" onClick={() => onIssue(issue)}>Vai al campo<span className="sr-only">: {issue.message}</span></Button>
          </li>)}</ul>
        </InlineStatus>
      )}
      {prices.length > 0 && (
        <InlineStatus id="quote-price-issues" tone="warning" live="off" title={prices.length === 1 ? 'Controlla il prezzo' : 'Controlla i prezzi'}>
          <ul className="quote-issues">{prices.slice(0, MAX_PRICES).map(issue => <li key={issue.id}>
            <span>{issue.message}</span>
            <Button variant="outline" onClick={() => onIssue(issue)}>{issue.target === 'discount' ? 'Controlla lo sconto' : 'Inserisci prezzo'}<span className="sr-only">: {issue.message}</span></Button>
          </li>)}
            {prices.length > MAX_PRICES && <li><span>{prices.length - MAX_PRICES === 1 ? 'E un’altra senza prezzo.' : `E altre ${prices.length - MAX_PRICES} senza prezzo.`}</span></li>}
          </ul>
        </InlineStatus>
      )}

      {empty && <section className="ui-card quote-send-empty" aria-labelledby="quote-send-empty-title">
        <h3 id="quote-send-empty-title" className="ui-card__title">Il preventivo è ancora vuoto</h3>
        <p className="quote-muted">{rooms ? 'Aggiungi almeno una stanza: poi lo mandi da qui.' : 'Aggiungi almeno una lavorazione: poi lo mandi da qui.'}</p>
        <Button className="quote-only-desktop" variant="outline" iconStart={<Plus size={18} aria-hidden />} onClick={onAddWork}>{rooms ? 'Aggiungi stanza' : 'Aggiungi lavorazione'}</Button>
      </section>}

      {!empty && <section className="ui-card quote-send" aria-labelledby="delivery-summary-title">
        <div className="quote-send__head">
          <div>
            <h3 id="delivery-summary-title" tabIndex={-1} className="ui-card__title">Invia a {clientName}</h3>
            {contacts && <SpacedText className="quote-muted" text={contacts} />}
          </div>
          <p className="quote-send__total"><strong>{total}</strong><SpacedText text={conditions} /></p>
        </div>
        {delivery}
        {tips.length > 0 && <ul className="quote-tips" aria-label="Consigli facoltativi">
          {tips.map(issue => {
            const action = warningAction(issue);
            return <li key={issue.id}>
              <Info size={18} aria-hidden />
              <span>{issue.message}</span>
              {action && <Button variant="ghost" onClick={() => onIssue(issue)}>{action}</Button>}
            </li>;
          })}
        </ul>}
      </section>}

      {!empty && <Card title="Cosa contiene" headingLevel={3} padding="none" className="quote-review-card">
        <dl className="quote-review-list">
          <Row term="Lavoro" part="job" editLabel="titolo e luogo" onEdit={onEdit}>
            {quote.subject?.trim() || <span className="quote-review-muted">Titolo da scrivere</span>}
            {place && <span className="quote-review-muted">{place}</span>}
          </Row>
          <Row term={rooms ? 'Stanze' : 'Lavorazioni'} part="work" editLabel={rooms ? 'stanze' : 'lavorazioni'} onEdit={onEdit}>
            {lines.length === 0 ? <span className="quote-review-muted">Nessuna</span> : (
              <ul className="quote-review-lines">
                {shown.map(line => (
                  <li key={line.id}>
                    <span className="quote-review-lines__name">{line.name}{line.detail && <small>{line.detail}</small>}</span>
                    <span className={`quote-review-lines__amount${line.amountCents ? '' : ' is-pending'}`}>{line.amountCents === null ? 'Da completare' : unpriced.has(line.id) ? 'Senza prezzo' : money(line.amountCents / 100)}</span>
                  </li>
                ))}
                {hidden > 0 && <li className="quote-review-muted">{hidden === 1 ? 'e un’altra' : `e altre ${hidden}`}</li>}
              </ul>
            )}
          </Row>
          <Row term="Testi e note" part="texts" editLabel="testi e note" onEdit={onEdit}>
            {texts.length === 0 && !notes && <span className="quote-review-muted">Nessuno</span>}
            {texts.length > 0 && <ol className="quote-review-modules">{texts.map(item => <li key={item.id}>{item.title || 'Senza titolo'}</li>)}</ol>}
            {notes && <span className="quote-review-clamp">{notes}</span>}
          </Row>
        </dl>
      </Card>}

      <div className="quote-sent">{sent}</div>
    </div>
  );
}

export default QuoteSendStep;
