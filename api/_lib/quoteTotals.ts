// Authoritative server-side recomputation of a stored quote's totals (#28).
//
// The quote JSON read from Neon (`quotes.quote_data`) is untrusted: it was written by a client.
// This module validates its shape at runtime, rebuilds a clean Quote with only the fields the
// pricing domain reads (dropping anything else, prototype-pollution keys included) and then calls
// exactly the same domain functions the editor, the archive and the PDF use. No formula lives here.
//
// Network-free and browser-free: it imports only pure domain modules (no fetch, no DOM, no Neon).
import { QuoteType, SurfaceType, type CalculatedRoom, type ExtraItem, type Quote, type WorkItem } from '../../types.ts';
import { cents, totals } from '../../src/domain/quote.ts';
import { isSupportedBilling } from '../../src/domain/roomLines.ts';
import { deliveryChecks } from '../../src/domain/deliveryChecks.ts';
import { qtyError } from '../../src/domain/workItemUnit.ts';

/** Same hint vocabulary as `Retry` in api/send-quote.ts: every refusal here needs a review first. */
export type QuoteTotalsRetry = 'after-review';

export type QuoteTotalsCode =
  | 'QUOTE_DATA_INVALID'
  | 'QUOTE_NOT_FINALIZABLE'
  | 'QUOTE_TOTAL_INVALID'
  | 'QUOTE_TOTAL_MISMATCH';

export interface QuoteTotalsCents {
  subtotalCents: number;
  discountCents: number;
  /** The domain has no VAT: the PDF total is the net total ("Totale netto"). */
  totalCents: number;
}

export type QuoteTotalsFailure = {
  ok: false;
  code: QuoteTotalsCode;
  /** Technical, non-sensitive reason for logs (never contains customer data values). */
  reason: string;
  /** Short Italian message for the user. */
  error: string;
  retry: QuoteTotalsRetry;
  /** HTTP status the endpoint should answer with. */
  status: 400 | 409;
};

export type QuoteTotalsResult = { ok: true; totals: QuoteTotalsCents } | QuoteTotalsFailure;

export const QUOTE_TOTALS_MESSAGES: Record<QuoteTotalsCode, string> = {
  QUOTE_DATA_INVALID: 'I dati sincronizzati del preventivo non sono leggibili: riaprilo, salvalo di nuovo e rigenera il PDF. Nessun messaggio è stato inviato.',
  QUOTE_NOT_FINALIZABLE: 'Il preventivo sincronizzato contiene prezzi o quantità da correggere: controllalo e rigenera il PDF. Nessun messaggio è stato inviato.',
  QUOTE_TOTAL_INVALID: 'Il totale del documento non è valido: rigenera il PDF. Nessun messaggio è stato inviato.',
  QUOTE_TOTAL_MISMATCH: 'Il totale del documento non corrisponde ai dati sincronizzati: rigenera il PDF. Nessun messaggio è stato inviato.',
};

const STATUS: Record<QuoteTotalsCode, 400 | 409> = {
  QUOTE_DATA_INVALID: 409,
  QUOTE_NOT_FINALIZABLE: 409,
  QUOTE_TOTAL_INVALID: 400,
  QUOTE_TOTAL_MISMATCH: 409,
};

/** Size and magnitude limits for untrusted stored JSON. Far above any real painter's quote. */
export const QUOTE_LIMITS = {
  rooms: 200,
  extrasPerRoom: 100,
  workItems: 500,
  /** Absolute bound for any number the pricing reads (euros, m², hours, pieces). */
  magnitude: 1e9,
  /** Bound for strings the pricing reads (names, enums). */
  stringLength: 2000,
} as const;

/**
 * Newest quote_data schema this server understands. Mirrors SUPPORTED_QUOTE_SCHEMA_VERSION in
 * src/services/db.ts, which cannot be imported here (it pulls the Neon client).
 */
export const SERVER_QUOTE_SCHEMA_VERSION = 1;

const fail = (code: QuoteTotalsCode, reason: string): QuoteTotalsFailure =>
  ({ ok: false, code, reason, error: QUOTE_TOTALS_MESSAGES[code], retry: 'after-review', status: STATUS[code] });

class Invalid extends Error {}

const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];
const QUOTE_TYPES: readonly string[] = Object.values(QuoteType);
const SURFACE_TYPES: readonly string[] = Object.values(SurfaceType);
const PRICE_MODES: readonly string[] = ['unified', 'split'];
const APPLIED_SURFACES: readonly string[] = ['all', 'walls', 'ceiling', 'custom'];

function record(value: unknown, where: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Invalid(`${where}: not an object`);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new Invalid(`${where}: not a plain object`);
  for (const key of FORBIDDEN_KEYS) {
    if (Object.prototype.hasOwnProperty.call(value, key)) throw new Invalid(`${where}: forbidden key ${key}`);
  }
  return value as Record<string, unknown>;
}

function list(value: unknown, where: string, max: number): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Invalid(`${where}: not a list`);
  if (value.length > max) throw new Invalid(`${where}: more than ${max} entries`);
  return value;
}

function num(value: unknown, where: string, { optional = false, min = -QUOTE_LIMITS.magnitude } = {}): number | undefined {
  if (value === undefined || (optional && value === null)) {
    if (optional) return undefined;
    throw new Invalid(`${where}: missing number`);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Invalid(`${where}: not a finite number`);
  if (value < min || Math.abs(value) > QUOTE_LIMITS.magnitude) throw new Invalid(`${where}: out of range`);
  return value;
}

function str(value: unknown, where: string, { optional = false, allowed }: { optional?: boolean; allowed?: readonly string[] } = {}): string | undefined {
  if (value === undefined || (optional && value === null)) {
    if (optional) return undefined;
    throw new Invalid(`${where}: missing text`);
  }
  if (typeof value !== 'string' || value.length > QUOTE_LIMITS.stringLength) throw new Invalid(`${where}: not a valid text`);
  if (allowed && !allowed.includes(value)) throw new Invalid(`${where}: unsupported value`);
  return value;
}

// Billing is kept as any short string here: an unsupported mode is a pricing issue the domain
// reports (extraIssue), so it surfaces as QUOTE_NOT_FINALIZABLE, exactly as in the editor.
function extra(value: unknown, where: string): ExtraItem {
  const e = record(value, where);
  return {
    id: str(e.id, `${where}.id`, { optional: true }) ?? '',
    name: str(e.name, `${where}.name`, { optional: true }) ?? '',
    kind: str(e.kind, `${where}.kind`, { optional: true }) as ExtraItem['kind'],
    price: num(e.price, `${where}.price`, { optional: true }) as number,
    type: str(e.type, `${where}.type`) as ExtraItem['type'],
    appliedSurface: str(e.appliedSurface, `${where}.appliedSurface`, { optional: true, allowed: APPLIED_SURFACES }) as ExtraItem['appliedSurface'],
    manualArea: num(e.manualArea, `${where}.manualArea`, { optional: true }),
    quantity: num(e.quantity, `${where}.quantity`, { optional: true }),
  };
}

function room(value: unknown, where: string): CalculatedRoom {
  const r = record(value, where);
  return {
    id: str(r.id, `${where}.id`, { optional: true }) ?? '',
    name: str(r.name, `${where}.name`, { optional: true }) ?? '',
    surfaceType: str(r.surfaceType, `${where}.surfaceType`, { allowed: SURFACE_TYPES }) as SurfaceType,
    priceMode: (str(r.priceMode, `${where}.priceMode`, { optional: true, allowed: PRICE_MODES }) ?? 'unified') as CalculatedRoom['priceMode'],
    paintType: '',
    paintCostPerSqm: num(r.paintCostPerSqm, `${where}.paintCostPerSqm`, { optional: true }) as number,
    ceilingPaintCost: num(r.ceilingPaintCost, `${where}.ceilingPaintCost`, { optional: true }),
    dimensions: { length: 0, width: 0, height: 0 },
    // Areas are derived measures: never negative.
    areaWalls: num(r.areaWalls, `${where}.areaWalls`, { min: 0 }) as number,
    areaCeiling: num(r.areaCeiling, `${where}.areaCeiling`, { min: 0 }) as number,
    totalArea: num(r.totalArea, `${where}.totalArea`, { min: 0 }) as number,
    extras: list(r.extras, `${where}.extras`, QUOTE_LIMITS.extrasPerRoom).map((x, i) => extra(x, `${where}.extras[${i}]`)),
    roomTotalCost: num(r.roomTotalCost, `${where}.roomTotalCost`, { optional: true }) as number,
  };
}

function workItem(value: unknown, where: string): WorkItem {
  const w = record(value, where);
  return {
    id: str(w.id, `${where}.id`, { optional: true }) ?? '',
    name: str(w.name, `${where}.name`, { optional: true }) ?? '',
    price: num(w.price, `${where}.price`, { optional: true }) as number,
    billing: str(w.billing, `${where}.billing`) as WorkItem['billing'],
    qty: num(w.qty, `${where}.qty`, { optional: true }),
  };
}

/** Parse untrusted stored JSON into the minimal Quote the pricing domain reads, or throw Invalid. */
function parseQuote(quoteData: unknown): Quote {
  const q = record(quoteData, 'quote');
  const version = num(q.schemaVersion, 'quote.schemaVersion', { optional: true });
  if (version !== undefined && version > SERVER_QUOTE_SCHEMA_VERSION) throw new Invalid('quote.schemaVersion: unsupported future version');
  const type = str(q.type, 'quote.type', { allowed: QUOTE_TYPES }) as QuoteType;
  return {
    id: str(q.id, 'quote.id', { optional: true }) ?? '',
    date: '',
    type,
    // Only the list the domain prices for this type is read; the other one is ignored, as in the UI.
    rooms: type === QuoteType.INTERNI ? list(q.rooms, 'quote.rooms', QUOTE_LIMITS.rooms).map((r, i) => room(r, `quote.rooms[${i}]`)) : [],
    workItems: type === QuoteType.INTERNI ? [] : list(q.workItems, 'quote.workItems', QUOTE_LIMITS.workItems).map((w, i) => workItem(w, `quote.workItems[${i}]`)),
    discount: num(q.discount, 'quote.discount', { optional: true }) as number,
    totalCost: num(q.totalCost, 'quote.totalCost', { optional: true }) as number,
  };
}

/**
 * First issue that blocks finalisation, with the same rules as the editor's delivery checks
 * (empty document, room pricing issues, discount) plus the work-row rules the editor enforces
 * (negative quantity via `qtyError`, unsupported billing). A negative row price is
 * allowed, as in the editor and PDF (a deduction line), while the discount rule keeps the
 * total non-negative.
 */
function finalizationIssue(quote: Quote): string | null {
  const [blocking] = deliveryChecks({ quote, client: { email: '' }, company: {} }).errors;
  if (blocking) return `${blocking.id}: ${blocking.message}`;
  for (const [index, item] of (quote.workItems ?? []).entries()) {
    if (!isSupportedBilling(item.billing)) return `workItems[${index}]: unsupported billing`;
    const qty = qtyError(item);
    if (qty) return `workItems[${index}]: ${qty}`;
  }
  return null;
}

/** Authoritative totals of a stored quote, in integer cents, from the shared pricing domain. */
export function recomputeStoredQuote(quoteData: unknown): QuoteTotalsResult {
  let quote: Quote;
  try {
    quote = parseQuote(quoteData);
  } catch (error) {
    if (error instanceof Invalid) return fail('QUOTE_DATA_INVALID', error.message);
    throw error;
  }
  const issue = finalizationIssue(quote);
  if (issue) return fail('QUOTE_NOT_FINALIZABLE', issue);

  const { subtotal, discount, totalCost } = totals(quote);
  const result = { subtotalCents: cents(subtotal), discountCents: cents(discount), totalCents: cents(totalCost) };
  if (!Object.values(result).every(value => Number.isSafeInteger(value) && value >= 0)) {
    return fail('QUOTE_DATA_INVALID', 'totals: out of safe range');
  }
  return { ok: true, totals: result };
}

/**
 * Compare the total the client declares (the one printed on the PDF, integer cents) with the
 * authoritative recomputation. Exact comparison: any difference refuses the send.
 */
export function verifyClientTotal(quoteData: unknown, expectedTotalCents: unknown): QuoteTotalsResult {
  if (typeof expectedTotalCents !== 'number' || !Number.isSafeInteger(expectedTotalCents) || expectedTotalCents < 0) {
    return fail('QUOTE_TOTAL_INVALID', 'expectedTotalCents: not a non-negative integer');
  }
  const recomputed = recomputeStoredQuote(quoteData);
  if (!recomputed.ok) return recomputed;
  if (recomputed.totals.totalCents !== expectedTotalCents) {
    return fail('QUOTE_TOTAL_MISMATCH', `expected ${expectedTotalCents} cents, recomputed ${recomputed.totals.totalCents} cents`);
  }
  return recomputed;
}
