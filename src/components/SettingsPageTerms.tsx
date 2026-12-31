// Impostazioni › «IVA e acconto» (0.0.4, #59): starting «Prezzi e IVA» of new quotes.
// Not set = new quotes start exactly as in 0.0.3 (no `pricing`, totals IVA esclusa): the same as «Esclusa dal totale».
import { useId } from 'react';
import type { Pricing, VatSetting } from '../../types';
import { SegmentedControl, TextAreaField } from '../../components/ui';
import { NumberField } from '../../components/ui/NumberInput';
import { computePricing, FORFETTARIO_DEFAULT_NOTE, FORFETTARIO_REVIEW_HINT, formatValidUntil, pricingErrors, pricingTotals } from '../domain/pricing';
import { PricingBreakdownList } from './PricingPanel';

type Rate = '22' | '10' | '4';
// Typed once outside JSX: the dev component tagger cannot parse JSX type arguments.
const RateControl = SegmentedControl<Rate>;

const NOT_SET: Pricing = { vat: { mode: 'esclusa' } };
/** Same starting conditions, whatever the order in which they were written; «not set» equals «Esclusa dal totale» and nothing else. */
export function sameTerms(a: Pricing | undefined, b: Pricing | undefined): boolean {
  const key = ({ vat, validityDays, payment }: Pricing = NOT_SET) => JSON.stringify([vat.mode, vat.mode === 'rate' ? vat.ratePct : vat.mode === 'forfettario' ? vat.note : null, validityDays ?? null, Object.entries(payment ?? {}).filter(([, value]) => value !== undefined).sort()]);
  return key(a) === key(b);
}

const MODES: { value: VatSetting['mode']; label: string; text: string }[] = [
  { value: 'esclusa', label: 'Esclusa dal totale', text: 'Il cliente legge «IVA esclusa» accanto al prezzo.' },
  { value: 'rate', label: 'Aggiunta al totale', text: 'Il cliente vede l’IVA e il totale da pagare.' },
  { value: 'forfettario', label: 'Senza IVA, regime forfettario', text: 'Il PDF riporta la dicitura di legge.' },
];

export interface TermsFieldsProps {
  value: Pricing | undefined;
  onChange: (next: Pricing | undefined) => void;
  error?: string;
}

export function TermsFields({ value = NOT_SET, onChange, error }: TermsFieldsProps) {
  const ids = useId();
  const set = (patch: Partial<Pricing>) => onChange({ ...value, ...patch });
  const setMode = (mode: VatSetting['mode']) => set({ vat: mode === 'rate' ? { mode, ratePct: 22 } : mode === 'forfettario' ? { mode, note: FORFETTARIO_DEFAULT_NOTE } : { mode } });
  const setDeposit = (pct: number | undefined) => {
    const { depositPct: _previous, ...rest } = value.payment ?? {};
    const payment = pct === undefined ? rest : { ...rest, depositPct: pct };
    set({ payment: Object.values(payment).some(item => item !== undefined) ? payment : undefined });
  };
  const rate = value.vat.mode === 'rate' && [22, 10, 4].includes(value.vat.ratePct) ? String(value.vat.ratePct) as Rate : '22';
  // One message for the whole page: it goes on the field it speaks of.
  const wrong = error && pricingErrors({ subtotalCents: 100_000, pricing: value });
  const depositError = error && (wrong as { deposit?: string }).deposit ? error : undefined;
  return <>
    <div className="ui-card settings-block">
    <div id="settings-pricingDefaults" className="settings-choices" role="radiogroup" aria-labelledby={`${ids}-vat`}>
      <h2 id={`${ids}-vat`} className="settings-subtitle">IVA</h2>
      {MODES.map(mode => (
        <label key={mode.value} className="settings-choice">
          <input type="radio" name={`${ids}-vat`} value={mode.value} checked={value.vat.mode === mode.value} onChange={() => setMode(mode.value)} aria-describedby={value.vat.mode === mode.value ? `${ids}-${mode.value}` : undefined} />
          <span className="settings-choice__text"><span className="settings-choice__title">{mode.label}</span>{value.vat.mode === mode.value && <span id={`${ids}-${mode.value}`} className="settings-muted">{mode.text}</span>}</span>
        </label>
      ))}
    </div>
    {value.vat.mode === 'rate' && <RateControl label="Aliquota" value={rate} onChange={next => set({ vat: { mode: 'rate', ratePct: Number(next) } })}
      options={[{ value: '22', label: '22%' }, { value: '10', label: '10%' }, { value: '4', label: '4%' }]} />}
    {value.vat.mode === 'forfettario' && <TextAreaField label="Dicitura sul preventivo" rows={3} hint={FORFETTARIO_REVIEW_HINT}
      value={value.vat.note ?? FORFETTARIO_DEFAULT_NOTE} onChange={event => set({ vat: { mode: 'forfettario', note: event.target.value } })} />}
    </div>
    <div className="settings-pair">
    <div className="ui-card settings-quick">
      <NumberField id="settings-validityDays" label="Validità dell’offerta" unit="giorni" unitName="in giorni" optional emptyValue={Number.NaN}
        value={value.validityDays ?? Number.NaN} error={error && !depositError ? error : undefined}
        onChange={days => set({ validityDays: Number.isFinite(days) ? Math.round(days) : undefined })} />
      <Quick label="Durate frequenti" values={[15, 30, 60]} unit=" giorni" current={value.validityDays} onPick={days => set({ validityDays: days })} />
    </div>
    <div className="ui-card settings-quick">
      <NumberField id="settings-depositPct" label="Acconto alla conferma" unit="%" unitName="per cento" optional emptyValue={Number.NaN}
        value={value.payment?.depositPct ?? Number.NaN} error={depositError}
        onChange={pct => setDeposit(Number.isFinite(pct) ? pct : undefined)} />
      <Quick label="Acconti frequenti" values={[20, 30, 50]} unit="%" current={value.payment?.depositPct} onPick={setDeposit} />
    </div>
    </div>
  </>;
}

function Quick({ label, values, unit, current, onPick }: { label: string; values: number[]; unit: string; current?: number; onPick: (value: number) => void }) {
  return <div className="settings-quick__chips" role="group" aria-label={label}>
    {values.map(value => <button key={value} type="button" aria-label={`${value}${unit}`} aria-pressed={current === value} onClick={() => onPick(value)}>{value}{unit === '%' && unit}</button>)}
  </div>;
}

/** The choices on a round figure, with the same sums and words as a real quote. */
export function TermsPreview({ value: chosen = NOT_SET }: { value: Pricing | undefined }) {
  // An emptied wording prints the legal one.
  const value: Pricing = chosen.vat.mode === 'forfettario' && !chosen.vat.note?.trim() ? { ...chosen, vat: { mode: 'forfettario' } } : chosen;
  const now = new Date();
  const input = { subtotalCents: 100_000, pricing: value, date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` };
  const valid = !Object.keys(pricingErrors(input)).length;
  const totals = valid ? pricingTotals(computePricing(input), value) : null;
  return <div className="settings-preview" role="group" aria-label="Esempio di totale">
    <p className="settings-preview__caption">Esempio: lavori per 1.000 €</p>
    <div className="settings-preview__sheet">
      {totals ? <>
        <PricingBreakdownList totals={totals} />
        <p className="settings-muted">{totals.validUntil ? `Valido fino al ${formatValidUntil(totals.validUntil)}` : 'Nessuna scadenza sull’offerta'}</p>
      </> : <p className="settings-muted">Correggi il campo segnalato per vedere l’esempio.</p>}
    </div>
  </div>;
}
