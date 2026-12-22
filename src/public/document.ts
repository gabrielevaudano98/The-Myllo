// View model of the customer page (#57): what the PDF prints, computed with the same money domain
// (rows, quantities, discount, VAT, deposit) so the page and the PDF never disagree. Pure: no DOM.
import { QuoteType, type CalculatedRoom, type Pricing, type Quote, type WorkItem } from '../../types.ts';
import { quotePricing, workLine, isOptionalRow } from '../domain/quote.ts';
import { roomRows, type RoomRow } from '../domain/roomLines.ts';
import { pricingLabels } from '../domain/pricing.ts';
import { publicRoomNote } from '../domain/roomNotes.ts';
import { formatMoney, formatNumber } from '../domain/format.ts';
import { pricingLabel } from '../i18n/pricingLabels.ts';
import { whatsappNumber } from '../services/shareLinks.ts';
import { label, publicLang } from './i18n.ts';
import type { PublicLang } from './consent.ts';

/** Payload of GET /api/public-quote (myllo_public_api.get_quote, status ok). */
export interface PublicQuotePayload {
  status: 'ok';
  lang?: string;
  company: { name?: string; address?: string; city?: string; vat?: string; cf?: string; email?: string; phone?: string;
    website?: string; disclaimer?: string; footnote?: string; bankInfo?: string; logo?: string };
  client: { name?: string };
  quote: Partial<Quote> & { customModules?: { title?: string; content?: string }[] };
  revision: { no: number; printedRef: string; sentAt: string; validUntil: string | null };
  totals: Record<string, number | null>;
  state: { status: 'sent' | 'accepted' | 'rejected'; at: string | null };
  response: { kind: 'accept' | 'reject'; at: string } | null;
  expiresAt: string;
}

export interface ViewRow { name: string; detail?: string; quantity: string; amount: string }
export interface ViewSection { title?: string; amount?: string; rows: ViewRow[]; note?: string }
export interface ViewTotal { label: string; amount: string; strong?: boolean }

export interface QuoteView {
  lang: PublicLang;
  locale: string;
  company: { name: string; lines: string[]; logo?: string; phone?: string; email?: string; website?: string };
  clientName: string;
  ref: string;
  revisionNo: number;
  date?: string;
  validUntil?: string;
  subject?: string;
  modules: { title?: string; html: string }[];
  sections: ViewSection[];
  optional: ViewRow[];
  totals: ViewTotal[];
  headline: ViewTotal;
  vatNote?: string;
  payment: ViewTotal[];
  notes?: string;
  conditions?: string;
  bankInfo?: string;
  state: PublicQuotePayload['state'];
  response: PublicQuotePayload['response'];
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const SAFE_LOGO = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

/** «15 gennaio 2027» / «15 January 2027» for an ISO day, read as a calendar day (no time zone shift). */
export function formatDay(iso: string | null | undefined, lang: PublicLang): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
}

/** «14 dic 2026, 18:32» in Italian time for an instant. */
export function formatInstant(iso: string | null | undefined, lang: PublicLang): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(lang === 'it' ? 'it-IT' : 'en-GB', { timeZone: 'Europe/Rome', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function buildQuoteView(payload: PublicQuotePayload): QuoteView {
  const lang = publicLang(payload.lang);
  const locale = lang === 'it' ? 'it-IT' : 'en-GB';
  const money = (cents: number) => formatMoney(cents / 100, locale);
  const pl = (key: string, values?: Record<string, string>) => pricingLabel(lang, key, values);
  const unitLabel = (billing: string) => billing === 'per_sqm' ? label(lang, 'unitSqm') : billing === 'per_hour' ? 'h' : billing === 'per_m' ? pl('UOM_M')
    : billing === 'per_piece' ? pl('UOM_PIECE') : lang === 'it' ? 'a corpo' : 'lump sum';
  const quantity = (line: { qty: number; billing: string; price: number }) =>
    label(lang, 'qtyAt', { qty: formatNumber(line.qty, locale), unit: unitLabel(line.billing), price: formatMoney(line.price, locale, 4) });

  const quote = { rooms: [], workItems: [], discount: 0, ...payload.quote } as Quote;
  const sections: ViewSection[] = [];
  const optional: ViewRow[] = [];

  if (quote.type === QuoteType.INTERNI) {
    for (const room of (quote.rooms ?? []) as CalculatedRoom[]) {
      const { rows, totalCents } = roomRows(room);
      const section: ViewSection = { title: text(room.name), amount: money(totalCents), rows: [] };
      for (const row of rows as RoomRow[]) {
        let name = text(row.name);
        let detail: string | undefined;
        if (row.kind === 'paint') {
          if (row.surface) name += ' · ' + label(lang, row.surface === 'walls' ? 'walls' : 'ceiling');
          detail = text(row.surface === 'ceiling' ? room.ceilingPaintType || room.paintType : room.paintType) || undefined;
        }
        const item = { name, detail, quantity: quantity(row), amount: money(row.amountCents) };
        if (isOptionalRow(row)) optional.push({ ...item, name: section.title ? `${section.title} · ${name}` : name });
        else section.rows.push(item);
      }
      const note = publicRoomNote(room);
      if (note) section.note = note;
      sections.push(section);
    }
  } else {
    const section: ViewSection = { rows: [] };
    for (const item of (quote.workItems ?? []) as WorkItem[]) {
      const line = workLine(item);
      const row = { name: text(item.name) || (lang === 'it' ? 'Lavorazione' : 'Work item'), detail: text(item.title) || undefined, quantity: quantity(line), amount: money(line.amountCents) };
      if (isOptionalRow(item)) optional.push(row); else section.rows.push(row);
    }
    sections.push(section);
  }

  const breakdown = quotePricing(quote);
  const labels = pricingLabels(breakdown, lang, quote.pricing as Pricing | undefined);
  const discountLabel = lang === 'it' ? 'Sconto' : 'Discount';
  const totals: ViewTotal[] = [{ label: pl('LINES_SUBTOTAL'), amount: money(breakdown.subtotalCents) }];
  if (breakdown.discountCents > 0) {
    const pct = breakdown.discountPct !== null ? ` ${formatNumber(breakdown.discountPct, locale, 4)}%` : '';
    totals.push({ label: discountLabel + pct, amount: `− ${money(breakdown.discountCents)}` });
  }
  if (breakdown.roundingCents !== 0) totals.push({ label: pl('ROUNDING'), amount: `− ${money(-breakdown.roundingCents)}` });
  if (breakdown.vatCents !== null && labels.vat) {
    totals.push({ label: pl('TAXABLE'), amount: money(breakdown.netCents) });
    totals.push({ label: labels.vat, amount: money(breakdown.vatCents) });
  }
  const headline = { label: labels.total, amount: money(breakdown.grossCents), strong: true };
  totals.push(headline);

  const payment: ViewTotal[] = [];
  if (breakdown.depositCents !== null) {
    const pricing = quote.pricing;
    payment.push({ label: pricing?.payment?.depositLabel?.trim() || (breakdown.depositPct !== null ? pl('DEPOSIT_PCT', { pct: formatNumber(breakdown.depositPct, locale) }) : pl('DEPOSIT')), amount: money(breakdown.depositCents) });
    if (breakdown.balanceCents !== null) payment.push({ label: pricing?.payment?.balanceLabel?.trim() || pl('BALANCE'), amount: money(breakdown.balanceCents) });
  }

  const company = payload.company ?? {};
  const fiscal = [text(company.vat) && `${label(lang, 'vatNo')} ${text(company.vat)}`, text(company.cf) && text(company.cf) !== text(company.vat) && `${label(lang, 'taxCode')} ${text(company.cf)}`].filter(Boolean).join(' · ');
  const validUntil = payload.revision.validUntil ?? breakdown.validUntil;

  return {
    lang,
    locale,
    company: {
      name: text(company.name),
      lines: [text(company.address), text(company.city), fiscal].filter(Boolean),
      // SECURITY-REVIEW-004 S-07: the database already accepts only PNG/JPEG data URLs; the page checks again,
      // so a future change upstream can never turn the logo into a remote or scriptable image source.
      ...(typeof company.logo === 'string' && SAFE_LOGO.test(company.logo) ? { logo: company.logo } : {}),
      ...(text(company.phone) ? { phone: text(company.phone) } : {}),
      ...(text(company.email) ? { email: text(company.email) } : {}),
      ...(text(company.website) ? { website: text(company.website) } : {}),
    },
    clientName: text(payload.client?.name),
    ref: text(payload.revision.printedRef) || text(quote.quoteNumber),
    revisionNo: payload.revision.no,
    date: text(quote.date) || undefined,
    validUntil: formatDay(validUntil, lang) || undefined,
    subject: text(quote.subject) || undefined,
    modules: (payload.quote.customModules ?? []).map(module => ({ title: text(module.title) || undefined, html: typeof module.content === 'string' ? module.content : '' }))
      .filter(module => module.title || module.html.trim()),
    sections: sections.filter(section => section.rows.length || section.note || section.title),
    optional,
    totals,
    headline,
    vatNote: labels.vatNote ?? undefined,
    payment,
    notes: text(quote.notes) || undefined,
    conditions: [text(company.disclaimer), text(company.footnote)].filter(Boolean).join('\n\n') || undefined,
    bankInfo: text(company.bankInfo) || undefined,
    state: payload.state,
    response: payload.response,
  };
}

/** «Ho una domanda» links to the company, with the quote reference prefilled. */
export function questionLinks(view: QuoteView, message: string) {
  const ref = view.ref ? `n. ${view.ref}` : '';
  const body = [label(view.lang, 'questionRef', { ref }).trim(), view.subject ? `(${view.subject})` : '', message.trim()].filter(Boolean).join(' ').replace(/\s+\n/g, '\n');
  const digits = whatsappNumber(view.company.phone);
  return {
    whatsapp: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(body)}` : null,
    phone: digits ? `tel:+${digits}` : null,
    email: view.company.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(view.company.email)
      ? `mailto:${view.company.email}?subject=${encodeURIComponent(`${label(view.lang, 'quote')} ${ref}`.trim())}&body=${encodeURIComponent(body)}`
      : null,
  };
}
