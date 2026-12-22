import React from 'react';
import { Pencil } from 'lucide-react';
import type { Quote } from '../../types';
import { Button, Card, InlineStatus } from '../../components/ui';
import { money } from '../domain/quote';
import type { DeliveryChecks, DeliveryIssue } from '../domain/deliveryChecks';
import type { QuoteStep, ReviewLine } from '../domain/quoteSteps';

interface Props {
  quote: Quote;
  clientName: string;
  clientEmail?: string;
  lines: ReviewLine[];
  checks: DeliveryChecks;
  onEdit: (step: QuoteStep) => void;
  onIssue: (issue: DeliveryIssue) => void;
  /** Whether a warning can lead to its field from here. */
  canFixIssue: (issue: DeliveryIssue) => boolean;
  /** Recipient, email form and preview actions. */
  delivery: React.ReactNode;
  /** «Prezzi e IVA» (slot quote-pricing), shown before the delivery. */
  pricing?: React.ReactNode;
}

const MAX_LINES = 6;
const plain = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? '';

function Row({ term, step, editLabel, onEdit, children }: { term: string; step: QuoteStep; editLabel: string; onEdit: (step: QuoteStep) => void; children: React.ReactNode }) {
  return (
    <div className="quote-review-row">
      <dt>{term}</dt>
      <dd>{children}</dd>
      <dd className="quote-review-row__action">
        <Button variant="ghost" iconStart={<Pencil size={16} aria-hidden />} onClick={() => onEdit(step)}>
          Modifica<span className="sr-only"> {editLabel}</span>
        </Button>
      </dd>
    </div>
  );
}

/** Step 4 (#44): check-answers summary with a way back to each part, delivery checks and delivery. */
export function QuoteReviewStep({ quote, clientName, clientEmail, lines, checks, onEdit, onIssue, canFixIssue, delivery, pricing }: Props) {
  const modules = quote.customModules ?? [];
  const notes = (quote.notes ?? '').trim();
  const shown = lines.slice(0, MAX_LINES);
  return (
    <div className="quote-stack quote-review-step" data-testid="delivery-summary">
      {checks.errors.length > 0 ? (
        <InlineStatus tone="danger" live="off" title="Da correggere prima del PDF">
          <ul className="quote-issues">{checks.errors.map(issue => <li key={issue.id}>
            <span>{issue.message}</span>
            <Button variant="outline" onClick={() => onIssue(issue)}>Vai al campo</Button>
          </li>)}</ul>
        </InlineStatus>
      ) : checks.warnings.length === 0 && (
        <InlineStatus tone="success" live="off" title="Nessun problema: il documento è pronto." />
      )}
      {checks.warnings.length > 0 && (
        <InlineStatus tone="warning" live="off" title="Avvisi facoltativi">
          <p>Non impediscono di salvare la bozza né di scaricare il PDF.</p>
          <ul className="quote-issues">{checks.warnings.map(issue => <li key={issue.id}>
            <span>{issue.message}</span>
            {canFixIssue(issue) && <Button variant="outline" onClick={() => onIssue(issue)}>Vai al campo</Button>}
          </li>)}</ul>
        </InlineStatus>
      )}

      <Card title="Contenuto del documento" headingLevel={3} padding="none" className="quote-review-card">
        <dl className="quote-review-list">
          <Row term="Cliente" step={1} editLabel="dati del preventivo" onEdit={onEdit}>
            <strong>{clientName}</strong>
            <span className="quote-review-muted">{clientEmail?.trim() || 'Email non indicata'}</span>
          </Row>
          <Row term="Oggetto" step={1} editLabel="oggetto" onEdit={onEdit}>
            {quote.subject?.trim() || <span className="quote-review-muted">Non indicato</span>}
          </Row>
          <Row term="Lavori" step={2} editLabel="lavori" onEdit={onEdit}>
            {lines.length === 0 ? <span className="quote-review-muted">Nessun lavoro inserito</span> : (
              <ul className="quote-review-lines">
                {shown.map(line => (
                  <li key={line.id}>
                    <span className="quote-review-lines__name">{line.name}{line.detail && <small>{line.detail}</small>}</span>
                    <span className="quote-review-lines__amount">{line.amountCents === null ? 'Da completare' : money(line.amountCents / 100)}</span>
                  </li>
                ))}
                {lines.length > shown.length && <li className="quote-review-muted">e altre {lines.length - shown.length} voci</li>}
              </ul>
            )}
          </Row>
          <Row term="Moduli" step={3} editLabel="moduli" onEdit={onEdit}>
            {modules.length === 0 ? <span className="quote-review-muted">Nessun modulo</span>
              : <ol className="quote-review-modules">{modules.map(item => <li key={item.id}>{item.title || 'Senza titolo'}</li>)}</ol>}
          </Row>
          <Row term="Note finali" step={3} editLabel="note finali" onEdit={onEdit}>
            {notes ? <span className="quote-review-clamp">{plain(notes)}</span> : <span className="quote-review-muted">Nessuna nota</span>}
          </Row>
        </dl>
      </Card>

      {pricing}

      <Card title={<span id="delivery-summary-title" tabIndex={-1}>Consegna</span>} headingLevel={3} className="quote-delivery">
        {delivery}
      </Card>
    </div>
  );
}

export default QuoteReviewStep;
