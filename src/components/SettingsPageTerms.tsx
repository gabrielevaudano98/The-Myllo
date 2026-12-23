// Impostazioni › «IVA, validità e acconto» (0.0.4, #59): starting «Prezzi e IVA» of new quotes.
// Not set = new quotes start exactly as in 0.0.3 (no `pricing`, totals IVA esclusa).
import type { Pricing, VatSetting } from '../../types';
import { SegmentedControl, Select, TextAreaField } from '../../components/ui';
import { NumberField } from '../../components/ui/NumberInput';
import { FORFETTARIO_DEFAULT_NOTE, FORFETTARIO_REVIEW_HINT } from '../domain/pricing';

type Mode = 'off' | VatSetting['mode'];
type Rate = '22' | '10' | '4';
// Typed once outside JSX: the dev component tagger cannot parse JSX type arguments.
const RateControl = SegmentedControl<Rate>;

export interface TermsFieldsProps {
  value: Pricing | undefined;
  onChange: (next: Pricing | undefined) => void;
  error?: string;
}

export function TermsFields({ value, onChange, error }: TermsFieldsProps) {
  const mode: Mode = value?.vat.mode ?? 'off';
  const set = (patch: Partial<Pricing>) => value && onChange({ ...value, ...patch });
  const setMode = (next: Mode) => {
    if (next === 'off') { onChange(undefined); return; }
    const vat: VatSetting = next === 'rate' ? { mode: 'rate', ratePct: 22 } : next === 'forfettario' ? { mode: 'forfettario', note: FORFETTARIO_DEFAULT_NOTE } : { mode: 'esclusa' };
    onChange({ validityDays: 30, ...(value ?? {}), vat });
  };
  const rate = value?.vat.mode === 'rate' && [22, 10, 4].includes(value.vat.ratePct) ? String(value.vat.ratePct) as Rate : '22';
  return <>
    <Select id="settings-pricingDefaults" label="IVA dei nuovi preventivi" value={mode} error={error}
      hint={value ? 'L’aliquota la scegli tu.' : 'Scegli come indicarla per impostare anche validità e acconto.'}
      onChange={event => setMode(event.target.value as Mode)}
      options={[
        { value: 'off', label: 'Non indicarla (prezzi IVA esclusa)' },
        { value: 'esclusa', label: 'IVA esclusa, da aggiungere' },
        { value: 'rate', label: 'IVA applicata (totale IVA inclusa)' },
        { value: 'forfettario', label: 'Senza IVA — regime forfettario' },
      ]} />
    {value?.vat.mode === 'rate' && <RateControl label="Aliquota" value={rate} onChange={next => set({ vat: { mode: 'rate', ratePct: Number(next) } })}
      options={[{ value: '22', label: '22%' }, { value: '10', label: '10%' }, { value: '4', label: '4%' }]} />}
    {value?.vat.mode === 'forfettario' && <TextAreaField label="Dicitura sul preventivo" rows={3} hint={FORFETTARIO_REVIEW_HINT}
      value={value.vat.note ?? FORFETTARIO_DEFAULT_NOTE} onChange={event => set({ vat: { mode: 'forfettario', note: event.target.value } })} />}
    {value && <div className="settings-fields">
      <NumberField id="settings-validityDays" label="Validità dell’offerta" unit="giorni" unitName="in giorni" optional emptyValue={Number.NaN}
        value={value.validityDays ?? Number.NaN} onChange={days => set({ validityDays: Number.isFinite(days) ? Math.round(days) : undefined })} />
      <NumberField id="settings-depositPct" label="Acconto alla conferma" unit="%" unitName="per cento" optional emptyValue={Number.NaN}
        value={value.payment?.depositPct ?? Number.NaN}
        onChange={pct => set({ payment: Number.isFinite(pct) ? { ...value.payment, depositPct: pct } : value.payment?.depositLabel || value.payment?.balanceLabel ? { ...value.payment, depositPct: undefined } : undefined })} />
    </div>}
  </>;
}

export default TermsFields;
