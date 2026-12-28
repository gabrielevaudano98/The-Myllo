import { useEffect, useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { PaymentPlan, Pricing, VatSetting } from '../../types';
import { Button, SegmentedControl, Select, TextAreaField } from '../../components/ui';
import { NumberField } from '../../components/ui/NumberInput';
import { cents, money } from '../domain/quote';
import {
  FORFETTARIO_DEFAULT_NOTE, FORFETTARIO_REVIEW_HINT, VAT_PRESETS, formatValidUntil,
  type PricingField, type PricingTotals,
} from '../domain/pricing';
import { SpacedText } from './SpacedText';
import '../styles/pricing.css';

/**
 * Slot `quote-pricing` (docs/UI-SLOTS-004.md, #59): «Prezzi e IVA» panel and the total bar summary.
 * The component never computes money: `totals` always comes from src/domain/pricing.ts
 * (`pricingTotals(quotePricing(quote), quote.pricing)`). VAT, discount, deposit and validity are always in view;
 * the rest sits behind «Arrotondamento e rate».
 */
export interface PricingPanelProps {
  value: Pricing;
  totals: PricingTotals;
  /** Predefiniti da Impostazioni › Documento e condizioni. */
  defaults: Pricing;
  onChange: (next: Pricing) => void;
  errors?: Partial<Record<PricingField, string>>;
  readOnly?: boolean;
  /** Start with «Arrotondamento e rate» open. */
  defaultOpen?: boolean;
  /** 0.0.3 document: its euro discount field, in place of the panel's own until pricing is used. */
  euroDiscount?: ReactNode;
  /** False while an amount is invalid: no total is better than a wrong one. Default true. */
  showTotals?: boolean;
}

export interface PricingSummaryProps {
  totals: PricingTotals | null;
  onOpen?: () => void;
}

type Regime = VatSetting['mode'];
type RateChoice = '22' | '10' | '4' | 'other';

// Typed once outside JSX: the dev component tagger cannot parse JSX type arguments.
const RateControl = SegmentedControl<RateChoice>;
const KindControl = SegmentedControl<'amount' | 'percent'>;

const euros = (amountCents: number) => money(amountCents / 100);
const fromEuros = (value: number) => (Number.isFinite(value) ? cents(value) : 0);
const isPreset = (rate: number | undefined) => VAT_PRESETS.some(preset => preset === rate);

/** The conditions on one line: «IVA 10% inclusa · validità 30 giorni». */
export function pricingSummaryLine(value: Pricing, totals: PricingTotals): string {
  const parts = [totals.vatLabel];
  if (totals.discountCents > 0) parts.push(`sconto ${euros(totals.discountCents)}`);
  if (totals.depositCents !== null) parts.push(`acconto ${euros(totals.depositCents)}`);
  if (value.validityDays) parts.push(`validità ${value.validityDays} giorni`);
  return parts.join(' · ');
}

const MORE_FIELDS: PricingField[] = ['rounding'];

/** What the closed options already hold. */
function moreLine(value: Pricing): string {
  const parts: string[] = [];
  if (value.roundTo !== undefined) parts.push(`Prezzo arrotondato a ${euros(value.roundTo)}`);
  if (value.payment?.instalments?.trim()) parts.push('Pagamento a rate');
  return parts.join(' · ') || 'Prezzo tondo, pagamento a tappe';
}

/** One decision: what it is and what it does on one side, its control on the other. The title is the visible label of the first field. */
function Block({ title, text, optional, result, disabled, children }: { title: string; text: string; optional?: boolean; result?: string; disabled?: boolean; children: ReactNode }) {
  return <fieldset className="pricing__block" disabled={disabled}>
    <div className="pricing__about">
      <p className="pricing__title">{title}{optional && <span className="ui-field__optional"> (facoltativo)</span>}</p>
      <p className="ui-field__hint">{text}</p>
    </div>
    <div className="pricing__control">
      {children}
      {result && <p className="pricing__result" role="status">{result}</p>}
    </div>
  </fieldset>;
}

export function PricingPanel({ value, totals, defaults, onChange, errors = {}, readOnly, defaultOpen, euroDiscount, showTotals = true }: PricingPanelProps) {
  const moreErrors = MORE_FIELDS.some(field => errors[field]);
  const [open, setOpen] = useState(Boolean(defaultOpen) || moreErrors);
  // An error never stays hidden behind the closed options.
  useEffect(() => { if (moreErrors) setOpen(true); }, [moreErrors]);
  const bodyId = useId();
  const set = (patch: Partial<Pricing>) => onChange({ ...value, ...patch });
  const vat = value.vat;
  const [customRate, setCustomRate] = useState(vat.mode === 'rate' && !isPreset(vat.ratePct));
  const rateChoice: RateChoice = vat.mode === 'rate' && !customRate && isPreset(vat.ratePct) ? String(vat.ratePct) as RateChoice : 'other';

  const setRegime = (mode: Regime) => {
    if (mode === 'rate') {
      const previous = defaults.vat.mode === 'rate' ? defaults.vat.ratePct : 22;
      setCustomRate(!isPreset(previous));
      set({ vat: { mode: 'rate', ratePct: previous } });
    } else if (mode === 'forfettario') {
      set({ vat: { mode: 'forfettario', note: defaults.vat.mode === 'forfettario' && defaults.vat.note ? defaults.vat.note : FORFETTARIO_DEFAULT_NOTE } });
    } else set({ vat: { mode: 'esclusa' } });
  };
  const setRate = (choice: RateChoice) => {
    setCustomRate(choice === 'other');
    if (choice !== 'other') set({ vat: { mode: 'rate', ratePct: Number(choice) } });
  };
  const setPayment = (patch: Partial<PaymentPlan>) => {
    const next: PaymentPlan = { ...value.payment, ...patch };
    for (const key of Object.keys(next) as (keyof PaymentPlan)[]) if (next[key] === undefined || next[key] === '') delete next[key];
    set({ payment: Object.keys(next).length ? next : undefined });
  };

  const discountKind = value.discount?.kind ?? 'amount';
  const depositKind: 'percent' | 'amount' = value.payment?.depositCents !== undefined ? 'amount' : 'percent';

  return (
    <section className="ui-card pricing" aria-label="Prezzi e IVA">
      <div className="pricing__intro">
        <h3 className="ui-card__title">Prezzi e IVA</h3>
        <p className="ui-field__hint">Quello che scegli qui si vede nel totale e nel PDF.</p>
      </div>

      <Block title="IVA" text="Come compare nel preventivo." disabled={readOnly}>
        <Select label="IVA" value={vat.mode} error={errors.vat}
          onChange={event => setRegime(event.target.value as Regime)}
          options={[
            { value: 'esclusa', label: 'Esclusa dal totale' },
            { value: 'rate', label: 'Aggiunta al totale' },
            { value: 'forfettario', label: 'Senza IVA, regime forfettario' },
          ]} />
        {vat.mode === 'rate' && <div className="pricing__labelled">
          <RateControl label="Aliquota" value={rateChoice} onChange={setRate}
            options={[{ value: '22', label: '22%' }, { value: '10', label: '10%' }, { value: '4', label: '4%' }, { value: 'other', label: 'Altra' }]} />
          {rateChoice === 'other' && <NumberField label="Altra aliquota" unit="%" unitName="per cento"
            value={vat.ratePct ?? Number.NaN} onChange={rate => set({ vat: { mode: 'rate', ratePct: rate } })} />}
          <p className="ui-field__hint">Scegli tu quella giusta per questo lavoro: Myllo non la suggerisce.</p>
        </div>}
        {vat.mode === 'forfettario' && <div className="pricing__labelled">
          <TextAreaField label="Dicitura sul preventivo" rows={3} value={vat.note ?? FORFETTARIO_DEFAULT_NOTE}
            hint={FORFETTARIO_REVIEW_HINT} onChange={event => set({ vat: { mode: 'forfettario', note: event.target.value } })} />
          {(vat.note ?? FORFETTARIO_DEFAULT_NOTE) !== FORFETTARIO_DEFAULT_NOTE &&
            <Button variant="ghost" onClick={() => set({ vat: { mode: 'forfettario', note: FORFETTARIO_DEFAULT_NOTE } })}>Ripristina il testo predefinito</Button>}
        </div>}
      </Block>

      <Block title="Sconto" optional text="Si toglie dal prezzo dei lavori, prima dell’IVA." disabled={readOnly}
        result={totals.discountCents > 0 ? `Il cliente risparmia ${euros(totals.discountCents)}` : undefined}>
        <div className="pricing__amount">
          {discountKind === 'percent'
            ? <NumberField label="Sconto" unit="%" unitName="per cento" optional emptyValue={0} error={errors.discount}
              value={value.discount?.kind === 'percent' ? value.discount.pct : 0}
              onChange={pct => set({ discount: pct ? { kind: 'percent', pct } : undefined })} />
            : euroDiscount ?? <NumberField label="Sconto" unit="€" unitName="in euro" optional emptyValue={0} error={errors.discount}
              value={value.discount?.kind === 'amount' ? value.discount.cents / 100 : 0}
              onChange={amount => set({ discount: amount ? { kind: 'amount', cents: fromEuros(amount) } : undefined })} />}
          <KindControl label="Sconto in" value={discountKind}
            onChange={kind => { if (kind !== discountKind) set({ discount: kind === 'amount' ? { kind, cents: 0 } : { kind, pct: 0 } }); }}
            options={[{ value: 'amount', label: '€' }, { value: 'percent', label: '%' }]} />
        </div>
      </Block>

      <Block title="Acconto alla conferma" optional text="Quanto chiedi quando il cliente accetta." disabled={readOnly}
        result={totals.depositCents !== null && totals.balanceCents !== null ? `${euros(totals.depositCents)} subito, ${euros(totals.balanceCents)} a fine lavori` : undefined}>
        <div className="pricing__amount">
          {depositKind === 'percent'
            ? <NumberField label="Acconto alla conferma" unit="%" unitName="per cento" optional emptyValue={Number.NaN} error={errors.deposit}
              value={value.payment?.depositPct ?? Number.NaN}
              onChange={pct => setPayment({ depositPct: Number.isFinite(pct) ? pct : undefined })} />
            : <NumberField label="Acconto alla conferma" unit="€" unitName="in euro" optional emptyValue={Number.NaN} error={errors.deposit}
              value={value.payment?.depositCents !== undefined ? value.payment.depositCents / 100 : Number.NaN}
              onChange={amount => setPayment({ depositCents: Number.isFinite(amount) ? fromEuros(amount) : undefined })} />}
          <KindControl label="Acconto in" value={depositKind}
            onChange={kind => setPayment(kind === 'amount'
              ? { depositCents: totals.depositCents ?? 0, depositPct: undefined }
              : { depositPct: value.payment?.depositPct ?? defaults.payment?.depositPct ?? 30, depositCents: undefined })}
            options={[{ value: 'amount', label: '€' }, { value: 'percent', label: '%' }]} />
        </div>
      </Block>

      <Block title="Validità dell’offerta" optional text="Per quanti giorni tieni fermo questo prezzo." disabled={readOnly}
        result={totals.validUntil ? `Valido fino al ${formatValidUntil(totals.validUntil)}` : undefined}>
        <div className="pricing__days">
          <NumberField id="quote-validity" label="Validità dell’offerta" unit="giorni" unitName="in giorni" optional emptyValue={Number.NaN} error={errors.validity}
            value={value.validityDays ?? Number.NaN}
            onChange={days => set({ validityDays: Number.isFinite(days) ? Math.round(days) : undefined })} />
          <div className="pricing__quick" role="group" aria-label="Durate frequenti">
            {[15, 30, 60].map(days => <button key={days} type="button" aria-label={`${days} giorni`} aria-pressed={value.validityDays === days} onClick={() => set({ validityDays: days })}>{days}</button>)}
          </div>
        </div>
      </Block>

      <div className="pricing__more">
        <button type="button" className="pricing__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          <span className="pricing__toggle-text">
            <span className="pricing__title">Arrotondamento e rate</span>
            {!open && <SpacedText className="pricing__summary" text={moreLine(value)} />}
          </span>
          <ChevronDown aria-hidden="true" size={20} className={open ? 'pricing__chevron pricing__chevron--open' : 'pricing__chevron'} />
        </button>
        <div id={bodyId} hidden={!open} className="pricing__body">
          <Block title="Arrotonda il prezzo" optional text="Abbassa l’imponibile alla cifra che scrivi, come «facciamo 2.500 tondi»." disabled={readOnly}>
            <NumberField label="Arrotonda a" unit="€" unitName="in euro, imponibile" optional emptyValue={Number.NaN} error={errors.rounding}
              value={value.roundTo !== undefined ? value.roundTo / 100 : Number.NaN}
              onChange={amount => set({ roundTo: Number.isFinite(amount) ? fromEuros(amount) : undefined })} />
          </Block>
          <Block title="Pagamento a rate" optional text="Scrivi le tappe, ad esempio a ogni stato di avanzamento lavori (SAL)." disabled={readOnly}>
            <TextAreaField label="Rate e SAL" optional rows={2} placeholder="Es. 40% a metà lavori (SAL)"
              value={value.payment?.instalments ?? ''} onChange={event => setPayment({ instalments: event.target.value })} />
          </Block>
        </div>
      </div>

      {showTotals && <PricingBreakdownList totals={totals} />}
    </section>
  );
}

/** «Imponibile · IVA 10% · Totale IVA inclusa · Acconto · Saldo», then the optional rows apart. */
export function PricingBreakdownList({ totals }: { totals: PricingTotals }) {
  const rows: [string, string][] = [];
  // Alone, it would only repeat the next row.
  if (totals.discountCents > 0 || totals.roundingCents !== 0) rows.push(['Subtotale', euros(totals.subtotalCents)]);
  if (totals.discountCents > 0) rows.push(['Sconto', `− ${euros(totals.discountCents)}`]);
  if (totals.roundingCents !== 0) rows.push(['Arrotondamento', `− ${euros(-totals.roundingCents)}`]);
  if (totals.vatCents !== null && totals.vatRowLabel) rows.push(['Imponibile', euros(totals.netCents)], [totals.vatRowLabel, euros(totals.vatCents)]);
  return (
    <div className="pricing__totals">
      <dl className="pricing__list">
        {rows.map(([name, amount]) => <div key={name} className="pricing__line"><dt>{name}</dt><dd>{amount}</dd></div>)}
        <div className="pricing__line pricing__line--total"><dt>{totals.totalLabel}</dt><dd>{euros(totals.grossCents)}</dd></div>
        {totals.depositCents !== null && totals.balanceCents !== null && <>
          <div className="pricing__line"><dt>{totals.depositLabel}</dt><dd>{euros(totals.depositCents)}</dd></div>
          <div className="pricing__line"><dt>{totals.balanceLabel}</dt><dd>{euros(totals.balanceCents)}</dd></div>
        </>}
      </dl>
      {totals.vatNote && <p className="pricing__note">{totals.vatNote}</p>}
      {totals.optionalCents > 0 &&
        <p className="pricing__optional">Lavorazioni facoltative: {euros(totals.optionalCents)}, non comprese nel totale</p>}
    </div>
  );
}

/** Total bar: «2.540,00 € · IVA 10% inclusa». Without totals (loading) nothing is shown. */
export function PricingSummary({ totals, onOpen }: PricingSummaryProps) {
  if (!totals) return null;
  const content = <>
    <span className="pricing-summary__label">{totals.totalLabel}</span>
    <strong className="pricing-summary__amount">{euros(totals.grossCents)}</strong>
    <span className="pricing-summary__vat">{totals.vatLabel}</span>
  </>;
  return onOpen
    ? <button type="button" className="pricing-summary pricing-summary--action" onClick={onOpen} aria-label={`${totals.totalLabel} ${euros(totals.grossCents)}, ${totals.vatLabel}. Apri Prezzi e IVA`}>{content}</button>
    : <p className="pricing-summary">{content}</p>;
}

export default PricingPanel;
