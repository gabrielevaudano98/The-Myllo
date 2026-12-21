import type { PaymentPlan, Pricing, PricingDiscount, VatSetting } from '../../types.ts';
import { pricingLabel as translateLabel } from '../i18n/pricingLabels.ts';

/**
 * Prices and VAT (#59): the single implementation used by the editor, the archive, the PDF and the
 * server (api/_lib/quoteTotals.ts). Every amount is an integer number of euro cents.
 *
 * Order of computation (documented rounding, R-13):
 *  1. subtotal   = Σ non-optional line amounts (each line already rounded once, see quote.ts);
 *                  optional lines are summed apart (`optionalCents`) and never enter the total.
 *  2. discount   = fixed cents, or round_half_up(subtotal × % / 100) — rounded ONCE.
 *  3. rounding   = «arrotonda a»: target taxable amount − (subtotal − discount); only downwards.
 *  4. net        = subtotal − discount + rounding (the taxable amount, «imponibile»).
 *  5. VAT        = round_half_up(net × rate / 100), computed ONCE on the imponibile, never per line.
 *                  «IVA esclusa» and «forfettario» compute no VAT.
 *  6. gross      = net + VAT: the document total.
 *  7. deposit    = fixed cents, or round_half_up(gross × % / 100); balance = gross − deposit
 *                  (the remainder: deposit + balance is the total to the cent, no double rounding).
 *
 * Percentages are exact decimals (up to 4 decimals); products use BigInt so no binary-float
 * error can move a half cent.
 */

export type VatMode = VatSetting['mode'];

/** Default legal wording for the flat-rate scheme. Editable; to be confirmed by a commercialista. */
export const FORFETTARIO_DEFAULT_NOTE =
  'Operazione senza applicazione dell’IVA ai sensi dell’art. 1, commi 54–89, L. 190/2014 (regime forfettario)';
/** Shown next to the forfettario wording in the editor, never printed. */
export const FORFETTARIO_REVIEW_HINT = 'Verifica la dicitura con il tuo commercialista.';
/** Validity used when the professional sets none (ICP: 30 days). */
export const DEFAULT_VALIDITY_DAYS = 30;
export const MAX_VALIDITY_DAYS = 3650;
export const VAT_PRESETS = [22, 10, 4] as const;

export interface PricingInput {
  /** Σ non-optional line amounts, cents. */
  subtotalCents: number;
  /** Σ optional line amounts, cents (shown apart, never in the total). */
  optionalCents?: number;
  /** Legacy `quote.discount` in euros: used only when `pricing` is absent. */
  legacyDiscount?: number;
  pricing?: Pricing;
  /** Document date (`dd/mm/yyyy` or ISO) for «Valido fino al». */
  date?: string;
}

export interface PricingBreakdown {
  /** False for documents without `pricing` (0.0.3): they render exactly as before. */
  explicit: boolean;
  vatMode: VatMode;
  vatRatePct: number | null;
  subtotalCents: number;
  optionalCents: number;
  discountCents: number;
  /** Discount percentage when the discount is a percentage. */
  discountPct: number | null;
  /** Signed adjustment of «arrotonda a» (≤ 0 when valid). */
  roundingCents: number;
  netCents: number;
  vatCents: number | null;
  grossCents: number;
  depositCents: number | null;
  depositPct: number | null;
  balanceCents: number | null;
  validityDays: number | null;
  /** ISO date (YYYY-MM-DD) of the last valid day, or null. */
  validUntil: string | null;
}

export type PricingField = 'discount' | 'rounding' | 'vat' | 'deposit' | 'validity';
export type PricingErrors = Partial<Record<PricingField, string>>;

// ---------------------------------------------------------------------------
// Exact arithmetic
// ---------------------------------------------------------------------------

const PCT_SCALE = 10_000n; // 4 decimals

/** Percentage as an exact integer of 1/10000 %, or null when not representable. */
function pctUnits(pct: number): bigint | null {
  if (!Number.isFinite(pct)) return null;
  const scaled = Math.round(pct * 10_000);
  if (!Number.isSafeInteger(scaled) || Math.abs(pct * 10_000 - scaled) > 1e-6) return null;
  return BigInt(scaled);
}

/** round_half_up(amountCents × pct / 100), half away from zero, exact. */
export function percentOf(amountCents: number, pct: number): number {
  const units = pctUnits(pct);
  if (units === null || !Number.isSafeInteger(amountCents)) return 0;
  const numerator = BigInt(amountCents) * units;
  const denominator = 100n * PCT_SCALE;
  const magnitude = numerator < 0n ? -numerator : numerator;
  const rounded = (2n * magnitude + denominator) / (2n * denominator);
  const result = Number(numerator < 0n ? -rounded : rounded);
  return Number.isSafeInteger(result) ? result : 0;
}

const isCents = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const isPct = (value: unknown, { min = 0, max = 100, exclusiveMin = false } = {}): value is number =>
  typeof value === 'number' && pctUnits(value) !== null && (exclusiveMin ? value > min : value >= min) && value <= max;

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** UTC midnight of a document date (`dd/mm/yyyy`, the stored format, or ISO), or null. */
export function documentDay(date: string | undefined): number | null {
  if (!date) return null;
  const it = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date.trim());
  if (it) {
    const time = Date.UTC(+it[3], +it[2] - 1, +it[1]);
    const back = new Date(time);
    return back.getUTCDate() === +it[1] && back.getUTCMonth() === +it[2] - 1 ? time : null;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(date.trim());
  return iso ? Date.UTC(+iso[1], +iso[2] - 1, +iso[3]) : null;
}

/** Last valid day (ISO) = document day + validity days. */
export function validUntilDate(date: string | undefined, validityDays: number | undefined): string | null {
  const day = documentDay(date);
  if (day === null || !Number.isSafeInteger(validityDays) || (validityDays as number) < 1) return null;
  return new Date(day + (validityDays as number) * 86_400_000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Computation
// ---------------------------------------------------------------------------

function discountCentsOf(discount: PricingDiscount | undefined, subtotalCents: number): { cents: number; pct: number | null } {
  if (!discount) return { cents: 0, pct: null };
  if (discount.kind === 'percent') {
    const pct = isPct(discount.pct) ? discount.pct : 0;
    return { cents: percentOf(subtotalCents, pct), pct };
  }
  return { cents: isCents(discount.cents) ? Math.max(0, discount.cents) : 0, pct: null };
}

function vatOf(vat: VatSetting | undefined): { mode: VatMode; ratePct: number | null } {
  if (vat?.mode === 'rate') return { mode: 'rate', ratePct: isPct(vat.ratePct, { exclusiveMin: true }) ? vat.ratePct : null };
  if (vat?.mode === 'forfettario') return { mode: 'forfettario', ratePct: null };
  return { mode: 'esclusa', ratePct: null };
}

function depositOf(payment: PaymentPlan | undefined, grossCents: number): { cents: number | null; pct: number | null } {
  if (!payment) return { cents: null, pct: null };
  if (payment.depositCents !== undefined) {
    return { cents: isCents(payment.depositCents) ? Math.min(Math.max(0, payment.depositCents), grossCents) : 0, pct: null };
  }
  if (payment.depositPct !== undefined) {
    const pct = isPct(payment.depositPct) ? payment.depositPct : 0;
    return { cents: percentOf(grossCents, pct), pct };
  }
  return { cents: null, pct: null };
}

/**
 * Totals of a document. Invalid inputs never produce NaN: they are bounded so a provisional
 * total can be displayed, and `pricingErrors` blocks the PDF and the send until fixed.
 */
export function computePricing(input: PricingInput): PricingBreakdown {
  const subtotalCents = isCents(input.subtotalCents) ? input.subtotalCents : 0;
  const optionalCents = isCents(input.optionalCents) ? input.optionalCents : 0;
  const pricing = input.pricing;

  if (!pricing) {
    // 0.0.3 behaviour, unchanged: legacy euro discount, VAT excluded, no conditions.
    const raw = Number.isFinite(input.legacyDiscount) ? Math.max(0, input.legacyDiscount ?? 0) : 0;
    const scaled = raw * 100;
    const legacy = scaled > Number.MAX_SAFE_INTEGER ? 0 : Math.round(scaled + scaled * Number.EPSILON);
    const discountCents = Math.min(Math.max(0, subtotalCents), legacy);
    const netCents = Math.max(0, subtotalCents - discountCents);
    return {
      explicit: false, vatMode: 'esclusa', vatRatePct: null, subtotalCents, optionalCents, discountCents, discountPct: null,
      roundingCents: 0, netCents, vatCents: null, grossCents: netCents, depositCents: null, depositPct: null,
      balanceCents: null, validityDays: null, validUntil: null,
    };
  }

  const discount = discountCentsOf(pricing.discount, subtotalCents);
  const discountCents = Math.min(Math.max(0, subtotalCents), discount.cents);
  const afterDiscount = Math.max(0, subtotalCents - discountCents);
  const target = isCents(pricing.roundTo) && pricing.roundTo >= 0 ? pricing.roundTo : afterDiscount;
  // «Arrotonda a» only lowers the taxable amount; a target above it is reported by pricingErrors.
  const netCents = Math.min(afterDiscount, target);
  const roundingCents = netCents - afterDiscount;
  const vat = vatOf(pricing.vat);
  const vatCents = vat.mode === 'rate' ? percentOf(netCents, vat.ratePct ?? 0) : null;
  const grossCents = netCents + (vatCents ?? 0);
  const deposit = depositOf(pricing.payment, grossCents);
  const depositCents = deposit.cents === null ? null : Math.min(deposit.cents, grossCents);
  const validityDays = Number.isSafeInteger(pricing.validityDays) && (pricing.validityDays as number) >= 1
    ? Math.min(pricing.validityDays as number, MAX_VALIDITY_DAYS) : null;
  return {
    explicit: true,
    vatMode: vat.mode,
    vatRatePct: vat.ratePct,
    subtotalCents,
    optionalCents,
    discountCents,
    discountPct: discount.pct,
    roundingCents,
    netCents,
    vatCents,
    grossCents,
    depositCents,
    depositPct: deposit.pct,
    balanceCents: depositCents === null ? null : grossCents - depositCents,
    validityDays,
    validUntil: validityDays === null ? null : validUntilDate(input.date, validityDays),
  };
}

const euro = (amountCents: number) =>
  (amountCents / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

/** Field-level problems of `pricing` that block the PDF and the send. Empty object when valid. */
export function pricingErrors(input: PricingInput): PricingErrors {
  const pricing = input.pricing;
  if (!pricing) return {};
  const errors: PricingErrors = {};
  const subtotal = isCents(input.subtotalCents) ? input.subtotalCents : 0;
  const d = pricing.discount;
  if (d) {
    if (d.kind === 'percent') {
      if (!isPct(d.pct)) errors.discount = 'Lo sconto in percentuale va da 0 a 100.';
    } else if (d.kind === 'amount') {
      if (!isCents(d.cents)) errors.discount = 'Inserisci uno sconto valido in euro.';
      else if (d.cents < 0) errors.discount = 'Lo sconto non può essere negativo.';
      else if (d.cents > subtotal) errors.discount = `Lo sconto non può superare il subtotale (${euro(subtotal)}).`;
    } else {
      errors.discount = 'Scegli uno sconto in euro o in percentuale.';
    }
  }
  if (pricing.roundTo !== undefined) {
    const breakdown = computePricing({ ...input, pricing: { ...pricing, roundTo: undefined } });
    if (!isCents(pricing.roundTo) || pricing.roundTo < 0) errors.rounding = 'Inserisci un importo valido per «Arrotonda a».';
    else if (pricing.roundTo > breakdown.netCents) {
      errors.rounding = `«Arrotonda a» non può superare l’imponibile (${euro(breakdown.netCents)}): arrotonda solo per difetto.`;
    }
  }
  const vat = pricing.vat;
  if (!vat || !['rate', 'esclusa', 'forfettario'].includes(vat.mode)) errors.vat = 'Scegli come trattare l’IVA.';
  else if (vat.mode === 'rate' && !isPct(vat.ratePct, { exclusiveMin: true })) errors.vat = 'Inserisci un’aliquota IVA maggiore di 0 e fino a 100.';
  else if (vat.mode === 'forfettario' && vat.note !== undefined && !vat.note.trim()) errors.vat = 'Scrivi la dicitura del regime forfettario.';
  const payment = pricing.payment;
  if (payment?.depositCents !== undefined) {
    const gross = computePricing(input).grossCents;
    if (!isCents(payment.depositCents) || payment.depositCents < 0) errors.deposit = 'Inserisci un acconto valido in euro.';
    else if (payment.depositCents > gross) errors.deposit = `L’acconto non può superare il totale (${euro(gross)}).`;
  } else if (payment?.depositPct !== undefined && !isPct(payment.depositPct)) {
    errors.deposit = 'L’acconto in percentuale va da 0 a 100.';
  }
  if (pricing.validityDays !== undefined
    && !(Number.isSafeInteger(pricing.validityDays) && pricing.validityDays >= 1 && pricing.validityDays <= MAX_VALIDITY_DAYS)) {
    errors.validity = `La validità va da 1 a ${MAX_VALIDITY_DAYS} giorni.`;
  }
  return errors;
}

export const firstPricingError = (input: PricingInput): string | null => {
  const errors = pricingErrors(input);
  const order: PricingField[] = ['discount', 'rounding', 'vat', 'deposit', 'validity'];
  for (const field of order) if (errors[field]) return errors[field] as string;
  return null;
};

// ---------------------------------------------------------------------------
// Labels: one wording for editor, PDF, email and customer page
// ---------------------------------------------------------------------------

const formatPct = (pct: number, lang: string) =>
  pct.toLocaleString(lang === 'it' ? 'it-IT' : lang, { maximumFractionDigits: 4 });

export interface PricingLabels {
  /** Label of the document total: «Totale netto» (excluded/0.0.3), «Totale IVA inclusa», «Totale». */
  total: string;
  /** «IVA 22%», or null when no VAT is computed. */
  vat: string | null;
  /** Note under the total: «Importi IVA esclusa», the forfettario wording, or null. */
  vatNote: string | null;
  /** One-line VAT summary for lists and the customer page: «IVA 10% inclusa», «IVA esclusa», «Senza IVA (forfettario)». */
  vatShort: string;
}

/**
 * Labels of a breakdown in a PDF language (`it`, `en`, …). The forfettario wording is a legal text
 * and is printed as written, in every language.
 */
export function pricingLabels(breakdown: PricingBreakdown, lang = 'it', pricing?: Pricing): PricingLabels {
  const l = (key: string, replacements?: Record<string, string>) => translateLabel(lang, key, replacements);
  if (breakdown.vatMode === 'rate' && breakdown.vatRatePct !== null) {
    const rate = formatPct(breakdown.vatRatePct, lang);
    return { total: l('GROSS_TOTAL'), vat: l('VAT_RATE', { rate }), vatNote: null, vatShort: l('VAT_INCLUDED_SHORT', { rate }) };
  }
  if (breakdown.vatMode === 'forfettario') {
    const note = pricing?.vat.mode === 'forfettario' && pricing.vat.note?.trim() ? pricing.vat.note.trim() : FORFETTARIO_DEFAULT_NOTE;
    return { total: l('TOTAL'), vat: null, vatNote: note, vatShort: l('VAT_FORFETTARIO_SHORT') };
  }
  return { total: l('NET_TOTAL'), vat: null, vatNote: l('VAT_EXCLUDED'), vatShort: l('VAT_EXCLUDED_SHORT') };
}

/** Pricing to start from when the panel opens on a document without one (moves the legacy discount in). */
export function initialPricing(legacyDiscount: number | undefined, defaults?: Partial<Pricing>): Pricing {
  const raw = Number.isFinite(legacyDiscount) ? Math.max(0, legacyDiscount ?? 0) : 0;
  const discountCents = Math.round(raw * 100);
  return {
    vat: defaults?.vat ?? { mode: 'esclusa' },
    ...(discountCents > 0 ? { discount: { kind: 'amount', cents: discountCents } as PricingDiscount } : defaults?.discount ? { discount: defaults.discount } : {}),
    ...(defaults?.validityDays !== undefined ? { validityDays: defaults.validityDays } : {}),
    ...(defaults?.payment ? { payment: defaults.payment } : {}),
  };
}

/** View of a breakdown for the editor panel and the total bar (docs/UI-SLOTS-004.md, `quote-pricing`). */
export interface PricingTotals {
  explicit: boolean;
  vatMode: VatMode;
  subtotalCents: number;
  optionalCents: number;
  discountCents: number;
  roundingCents: number;
  netCents: number;
  vatCents: number | null;
  grossCents: number;
  depositCents: number | null;
  balanceCents: number | null;
  validUntil: string | null;
  /** «Totale IVA inclusa», «Totale netto», «Totale». */
  totalLabel: string;
  /** «IVA 10%», or null. */
  vatRowLabel: string | null;
  /** «IVA 10% inclusa», «IVA esclusa», «Senza IVA (regime forfettario)». */
  vatLabel: string;
  /** «Importi IVA esclusa» or the forfettario wording, or null. */
  vatNote: string | null;
  depositLabel: string;
  balanceLabel: string;
}

/** Italian view used by the editor: same labels as the Italian PDF (pricingLabels). */
export function pricingTotals(breakdown: PricingBreakdown, pricing?: Pricing): PricingTotals {
  const labels = pricingLabels(breakdown, 'it', pricing);
  const pct = breakdown.depositPct;
  return {
    explicit: breakdown.explicit,
    vatMode: breakdown.vatMode,
    subtotalCents: breakdown.subtotalCents,
    optionalCents: breakdown.optionalCents,
    discountCents: breakdown.discountCents,
    roundingCents: breakdown.roundingCents,
    netCents: breakdown.netCents,
    vatCents: breakdown.vatCents,
    grossCents: breakdown.grossCents,
    depositCents: breakdown.depositCents,
    balanceCents: breakdown.balanceCents,
    validUntil: breakdown.validUntil,
    totalLabel: labels.total,
    vatRowLabel: labels.vat,
    vatLabel: labels.vatShort,
    vatNote: labels.vatNote,
    depositLabel: pricing?.payment?.depositLabel?.trim()
      || (pct !== null ? translateLabel('it', 'DEPOSIT_PCT', { pct: formatPct(pct, 'it') }) : translateLabel('it', 'DEPOSIT')),
    balanceLabel: pricing?.payment?.balanceLabel?.trim() || translateLabel('it', 'BALANCE'),
  };
}

/** «19 gen 2027» style date of an ISO day, for the editor. */
export const formatValidUntil = (iso: string | null) => iso
  ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('it-IT', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
  : '';
