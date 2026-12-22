import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { PaymentPlan, Pricing, VatSetting } from '../../types';
import { Button, SegmentedControl, Select, TextAreaField } from '../../components/ui';
import { NumberField } from '../../components/ui/NumberInput';
import { cents, money } from '../domain/quote';
import {
  FORFETTARIO_DEFAULT_NOTE, FORFETTARIO_REVIEW_HINT, VAT_PRESETS, formatValidUntil,
  type PricingField, type PricingTotals,
} from '../domain/pricing';
import '../styles/pricing.css';

/**
 * Slot `quote-pricing` (docs/UI-SLOTS-004.md, #59): «Prezzi e IVA» panel and the total bar summary.
 * The component never computes money: `totals` always comes from src/domain/pricing.ts
 * (`pricingTotals(quotePricing(quote), quote.pricing)`). Not mounted yet (P3-A mounts it).
 */
export interface PricingPanelProps {
  value: Pricing;
  totals: PricingTotals;
  /** Predefiniti da Impostazioni › Documento e condizioni. */
  defaults: Pricing;
  onChange: (next: Pricing) => void;
  errors?: Partial<Record<PricingField, string>>;
  readOnly?: boolean;
  /** Start open (e.g. when an error points here). */
  defaultOpen?: boolean;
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

/** One closed line: «IVA 10% inclusa · validità 30 giorni». */
export function pricingSummaryLine(value: Pricing, totals: PricingTotals): string {
  const parts = [totals.vatLabel];
  if (totals.discountCents > 0) parts.push(`sconto ${euros(totals.discountCents)}`);
  if (totals.depositCents !== null) parts.push(`acconto ${euros(totals.depositCents)}`);
  if (value.validityDays) parts.push(`validità ${value.validityDays} giorni`);
  return parts.join(' · ');
}

export function PricingPanel({ value, totals, defaults, onChange, errors = {}, readOnly, defaultOpen }: PricingPanelProps) {
  const [open, setOpen] = useState(Boolean(defaultOpen) || Object.keys(errors).length > 0);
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
  const summary = pricingSummaryLine(value, totals);

  return (
    <section className="pricing" aria-label="Prezzi e IVA">
      <button type="button" className="pricing__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
        <span className="pricing__toggle-text">
          <span className="pricing__title">Prezzi e IVA</span>
          <span className="pricing__summary">{summary}</span>
        </span>
        <ChevronDown aria-hidden="true" size={20} className={open ? 'pricing__chevron pricing__chevron--open' : 'pricing__chevron'} />
      </button>

      <div id={bodyId} hidden={!open} className="pricing__body">
        <fieldset className="pricing__group" disabled={readOnly}>
          <legend className="pricing__legend">IVA</legend>
          <Select label="Come tratti l’IVA" value={vat.mode} error={errors.vat}
            onChange={event => setRegime(event.target.value as Regime)}
            options={[
              { value: 'rate', label: 'IVA applicata (totale IVA inclusa)' },
              { value: 'esclusa', label: 'IVA esclusa, da aggiungere' },
              { value: 'forfettario', label: 'Senza IVA — regime forfettario' },
            ]} />
          {vat.mode === 'rate' && <>
            <RateControl label="Aliquota" value={rateChoice} onChange={setRate}
              options={[{ value: '22', label: '22%' }, { value: '10', label: '10%' }, { value: '4', label: '4%' }, { value: 'other', label: 'Altra' }]} />
            {rateChoice === 'other' && <NumberField label="Altra aliquota" unit="%" unitName="per cento"
              value={vat.ratePct ?? Number.NaN} onChange={rate => set({ vat: { mode: 'rate', ratePct: rate } })} />}
            <p className="ui-field__hint">L’aliquota la scegli tu: Myllo non la propone in base al lavoro.</p>
          </>}
          {vat.mode === 'forfettario' && <>
            <TextAreaField label="Dicitura sul preventivo" rows={3} value={vat.note ?? FORFETTARIO_DEFAULT_NOTE}
              hint={FORFETTARIO_REVIEW_HINT} onChange={event => set({ vat: { mode: 'forfettario', note: event.target.value } })} />
            {(vat.note ?? FORFETTARIO_DEFAULT_NOTE) !== FORFETTARIO_DEFAULT_NOTE &&
              <Button variant="ghost" onClick={() => set({ vat: { mode: 'forfettario', note: FORFETTARIO_DEFAULT_NOTE } })}>Ripristina il testo predefinito</Button>}
          </>}
        </fieldset>

        <fieldset className="pricing__group" disabled={readOnly}>
          <legend className="pricing__legend">Sconto e arrotondamento</legend>
          <div className="pricing__row">
            <KindControl label="Sconto in" value={discountKind}
              onChange={kind => set({ discount: kind === 'amount' ? { kind, cents: 0 } : { kind, pct: 0 } })}
              options={[{ value: 'amount', label: '€' }, { value: 'percent', label: '%' }]} />
            {discountKind === 'percent'
              ? <NumberField label="Sconto" unit="%" unitName="per cento" optional emptyValue={0} error={errors.discount}
                value={value.discount?.kind === 'percent' ? value.discount.pct : 0}
                onChange={pct => set({ discount: pct ? { kind: 'percent', pct } : undefined })} />
              : <NumberField label="Sconto" unit="€" unitName="in euro" optional emptyValue={0} error={errors.discount}
                value={value.discount?.kind === 'amount' ? value.discount.cents / 100 : 0}
                onChange={amount => set({ discount: amount ? { kind: 'amount', cents: fromEuros(amount) } : undefined })} />}
          </div>
          <NumberField label="Arrotonda a" unit="€" unitName="in euro, imponibile" optional emptyValue={Number.NaN} error={errors.rounding}
            hint="Arrotonda l’imponibile per difetto, ad esempio «facciamo 2.500 tondi»."
            value={value.roundTo !== undefined ? value.roundTo / 100 : Number.NaN}
            onChange={amount => set({ roundTo: Number.isFinite(amount) ? fromEuros(amount) : undefined })} />
        </fieldset>

        <fieldset className="pricing__group" disabled={readOnly}>
          <legend className="pricing__legend">Pagamento e validità</legend>
          <div className="pricing__row">
            <KindControl label="Acconto in" value={depositKind}
              onChange={kind => setPayment(kind === 'amount'
                ? { depositCents: totals.depositCents ?? 0, depositPct: undefined }
                : { depositPct: value.payment?.depositPct ?? defaults.payment?.depositPct ?? 30, depositCents: undefined })}
              options={[{ value: 'percent', label: '%' }, { value: 'amount', label: '€' }]} />
            {depositKind === 'percent'
              ? <NumberField label="Acconto alla conferma" unit="%" unitName="per cento" optional emptyValue={Number.NaN} error={errors.deposit}
                value={value.payment?.depositPct ?? Number.NaN}
                onChange={pct => setPayment({ depositPct: Number.isFinite(pct) ? pct : undefined })} />
              : <NumberField label="Acconto alla conferma" unit="€" unitName="in euro" optional emptyValue={Number.NaN} error={errors.deposit}
                value={value.payment?.depositCents !== undefined ? value.payment.depositCents / 100 : Number.NaN}
                onChange={amount => setPayment({ depositCents: Number.isFinite(amount) ? fromEuros(amount) : undefined })} />}
          </div>
          <TextAreaField label="Rate e SAL" optional rows={2} placeholder="Es. 40% a metà lavori (SAL)"
            value={value.payment?.instalments ?? ''} onChange={event => setPayment({ instalments: event.target.value })} />
          <NumberField label="Validità dell’offerta" unit="giorni" unitName="in giorni" optional emptyValue={Number.NaN} error={errors.validity}
            hint={totals.validUntil ? `Valido fino al ${formatValidUntil(totals.validUntil)}` : undefined}
            value={value.validityDays ?? Number.NaN}
            onChange={days => set({ validityDays: Number.isFinite(days) ? Math.round(days) : undefined })} />
        </fieldset>
      </div>

      <PricingBreakdownList totals={totals} />
    </section>
  );
}

/** «Imponibile · IVA 10% · Totale IVA inclusa · Acconto · Saldo», then the optional rows apart. */
export function PricingBreakdownList({ totals }: { totals: PricingTotals }) {
  const rows: [string, string][] = [];
  if (totals.discountCents > 0 || totals.roundingCents !== 0 || totals.vatCents !== null) rows.push(['Subtotale', euros(totals.subtotalCents)]);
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
        <p className="pricing__optional">Voci facoltative: {euros(totals.optionalCents)} — opzionale: non compreso nel totale</p>}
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
