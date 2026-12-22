import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button, TextField } from '../../components/ui';

interface DiscountFieldProps {
  discountText: string;
  discountError: string | null;
  onDiscountChange: (text: string) => void;
  disabled?: boolean;
}

/** Discount in euro, kept as text so an incomplete value never becomes zero silently. */
export function QuoteDiscountInput({ discountText, discountError, onDiscountChange, disabled }: DiscountFieldProps) {
  return (
    <TextField id="quote-discount" label="Sconto (€)" numeric autoComplete="off" value={discountText} disabled={disabled}
      hint={discountError ? undefined : 'Importo da togliere al subtotale'} error={discountError || undefined}
      aria-invalid={discountError ? true : false} fieldClassName="quote-discount-field"
      onChange={event => onDiscountChange(event.target.value)} />
  );
}

interface PanelProps extends DiscountFieldProps {
  subtotal: string;
  /** Formatted total, or «Da verificare» while the discount is invalid. */
  total: string;
  /** Short composition, e.g. «3 voci · 2 moduli». */
  composition: string;
  /** Whether the amounts block is shown in the page flow on phones (it is always shown in the desktop column). */
  amountsOnPhone: boolean;
  /** #59: breakdown of a document with «Prezzi e IVA»; replaces the euro discount and the total. */
  pricing?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * Live summary (#44): a sticky column on desktop; on phones the amounts sit at the end of the
 * Lavori and Riepilogo steps and the step bar (children) is fixed at the bottom of the screen.
 * Amounts are passed in already computed by domain/quote: this component never recomputes them.
 */
export function QuoteSummaryPanel({ subtotal, total, composition, amountsOnPhone, pricing, children, ...discount }: PanelProps) {
  return (
    <aside className="quote-summary quote-side" aria-labelledby="quote-amounts-title" data-phone-amounts={amountsOnPhone ? 'shown' : 'hidden'}>
      <section className="quote-side__amounts">
        <div className="quote-side__head">
          <h2 id="quote-amounts-title">Importi</h2>
          {composition && <p className="quote-side__meta">{composition}</p>}
        </div>
        {pricing ?? <>
          <dl className="quote-side__rows">
            <div><dt>Subtotale</dt><dd>{subtotal}</dd></div>
          </dl>
          <QuoteDiscountInput {...discount} />
          <div className="quote-total"><span>Totale preventivo</span><strong>{total}</strong></div>
        </>}
      </section>
      {children}
    </aside>
  );
}

interface StepBarProps {
  total: string;
  back?: { label: string; onClick: () => void } | null;
  primary: {
    label: string;
    /** Prefix of `label` shown alone on narrow phones (the full label stays the accessible name). */
    short?: string;
    onClick: () => void; disabled?: boolean; loading?: boolean; icon?: React.ReactNode;
  };
  /** Compact autosave state shown under the total on phones (the desktop column shows its own). */
  status?: React.ReactNode;
  /** Optional line under the actions on desktop (e.g. why the next step is blocked). */
  note?: React.ReactNode;
}

/** Back / next for the current step. Fixed at the bottom on phones with the live total, inline in the side column on desktop. */
export function QuoteStepBar({ total, back, primary, status, note }: StepBarProps) {
  const short = primary.short && primary.label.startsWith(primary.short) ? primary.short : null;
  return (
    <div className="quote-stepbar" role="group" aria-label="Azioni del passo">
      <div className="quote-stepbar__total">
        <span>Totale</span>
        <strong>{total}</strong>
        {status && <span className="quote-stepbar__status">{status}</span>}
      </div>
      <div className="quote-stepbar__actions">
        {back && <Button className="quote-stepbar__back" variant="outline" size="lg"
          iconStart={<ArrowLeft size={20} aria-hidden />} onClick={back.onClick}><span className="quote-stepbar__back-text">{back.label}</span></Button>}
        <Button className="quote-stepbar__next" size="lg" onClick={primary.onClick} disabled={primary.disabled} loading={primary.loading} iconEnd={primary.icon}>
          {short ? <span>{short}<span className="quote-stepbar__rest">{primary.label.slice(short.length)}</span></span> : primary.label}
        </Button>
      </div>
      {note && <div className="quote-stepbar__note">{note}</div>}
    </div>
  );
}
