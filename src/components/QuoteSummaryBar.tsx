import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button, TextField, type ButtonVariant } from '../../components/ui';
import { blurField, keepFocus } from '../utils/keepFocus';
import { SpacedText } from './SpacedText';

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
      error={discountError || undefined}
      aria-invalid={discountError ? true : false} fieldClassName="quote-discount-field"
      onChange={event => onDiscountChange(event.target.value)} />
  );
}

interface PanelProps {
  subtotal: string;
  /** Formatted euro discount; null when there is none. */
  discount: string | null;
  /** Formatted total, or «Da verificare» while an amount is invalid. */
  total: string;
  /** Short composition, e.g. «3 lavorazioni · 2 testi pronti». */
  composition: string;
  /** Amount of the optional rows, kept out of the total. */
  optional?: string | null;
  /** #59: breakdown of a document with «Prezzi e IVA»; replaces subtotal, discount and total. */
  pricing?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * Live summary (#44): a sticky column on desktop. On phones only the step bar (children) stays,
 * fixed at the bottom with the total. Read only: amounts come computed from domain/quote and are
 * changed in «Prezzi e testi».
 */
export function QuoteSummaryPanel({ subtotal, discount, total, composition, optional, pricing, children }: PanelProps) {
  return (
    <aside className="quote-summary quote-side" aria-labelledby="quote-amounts-title">
      <section className="quote-side__amounts">
        <div className="quote-side__head">
          <h2 id="quote-amounts-title">Importi</h2>
          {composition && <SpacedText className="quote-side__meta" text={composition} />}
        </div>
        {pricing ?? <>
          {discount && <dl className="quote-side__rows">
            <div><dt>Subtotale</dt><dd>{subtotal}</dd></div>
            <div><dt>Sconto</dt><dd>− {discount}</dd></div>
          </dl>}
          <div className="quote-total"><span>Totale</span><strong>{total}</strong></div>
          {optional && <p className="quote-muted">Lavorazioni facoltative: {optional}, non comprese nel totale</p>}
        </>}
      </section>
      {children}
    </aside>
  );
}

export interface StepAction {
  label: string;
  /** Prefix of `label` shown alone on narrow phones (the full label stays the accessible name). */
  short?: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  variant?: ButtonVariant;
}

interface StepBarProps {
  total: string;
  /** Desktop only: phones go back from the stepper, and the bar keeps one action. */
  back?: { label: string; onClick: () => void } | null;
  primary: StepAction;
  /** Action of the desktop column when it differs from the phone bar (step «Invia»). */
  desktopPrimary?: StepAction;
  /** Compact autosave state shown under the total on phones (the desktop column shows its own). */
  status?: React.ReactNode;
}

const ActionButton = ({ action, className }: { action: StepAction; className: string }) => {
  const short = action.short && action.label.startsWith(action.short) ? action.short : null;
  return (
    <Button className={className} variant={action.variant} size="lg" {...keepFocus} onClick={() => { blurField(); action.onClick(); }} disabled={action.disabled} loading={action.loading} iconEnd={action.icon}>
      {short ? <span>{short}<span className="quote-stepbar__rest">{action.label.slice(short.length)}</span></span> : action.label}
    </Button>
  );
};

/** The action of the current step. Fixed at the bottom on phones with the live total, inline in the side column on desktop. */
export function QuoteStepBar({ total, back, primary, desktopPrimary, status }: StepBarProps) {
  return (
    <div className="quote-stepbar" role="group" aria-label="Azioni del passo">
      <div className="quote-stepbar__total">
        <span>Totale</span>
        <strong>{total}</strong>
        {status && <span className="quote-stepbar__status">{status}</span>}
      </div>
      <div className="quote-stepbar__actions">
        {back && <Button className="quote-stepbar__back" variant="ghost" size="lg"
          iconStart={<ArrowLeft size={20} aria-hidden />} onClick={back.onClick}>{back.label}</Button>}
        <ActionButton action={primary} className={`quote-stepbar__next${desktopPrimary ? ' quote-only-phone' : ''}`} />
        {desktopPrimary && <ActionButton action={desktopPrimary} className="quote-stepbar__next quote-only-desktop" />}
      </div>
    </div>
  );
}
