// «Indirizzo del lavoro» (#62, reduced): one optional address inside the quote. Pure.
//
// - No `workSite`, or `sameAsClient`, means the work is at the customer's address.
// - Practical notes (piano, citofono, chiavi, parcheggio) are internal: they are printed and kept in
//   a sent revision only when `notesInPdf` is true.
// - schemaVersion stays 1: the field changes no amount, and a 0.0.3 build writes unknown top-level
//   fields back (#27, tests/work-site.test.mjs).
import type { ClientInfo, WorkSite } from '../../types.ts';

const ADDRESS_KEYS = ['address', 'zip', 'city', 'province'] as const;
type AddressParts = Partial<Pick<ClientInfo, (typeof ADDRESS_KEYS)[number]>>;

const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** Trimmed copy without empty optional fields; undefined when there is nothing to remember. */
export function normalizeWorkSite(value: unknown): WorkSite | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const site: WorkSite = { ...(raw as Partial<WorkSite>), address: text(raw.address) };
  for (const key of ['zip', 'city', 'province'] as const) {
    const clean = key === 'province' ? text(raw[key]).toUpperCase() : text(raw[key]);
    if (clean) site[key] = clean; else delete site[key];
  }
  const notes = typeof raw.notes === 'string' ? raw.notes.trim() : '';
  if (notes) site.notes = notes; else delete site.notes;
  if (raw.sameAsClient === true) site.sameAsClient = true; else delete site.sameAsClient;
  if (raw.notesInPdf === true) site.notesInPdf = true; else delete site.notesInPdf;
  const empty = !site.address && !site.zip && !site.city && !site.province && !site.notes;
  return empty && !site.sameAsClient ? undefined : site;
}

/** «Via Roma 1, 10100 Torino (TO)»; empty parts are left out. */
export function addressLine(parts: AddressParts | null | undefined): string {
  if (!parts) return '';
  const province = text(parts.province);
  const town = [text(parts.zip), text(parts.city), province && `(${province})`].filter(Boolean).join(' ');
  return [text(parts.address), town].filter(Boolean).join(', ');
}

const comparable = (value: unknown) => text(value).toLocaleLowerCase('it').replace(/[^\p{L}\p{N}]+/gu, '');

/** True when the work site names a place that is not the customer's address. */
export function differsFromClient(value: unknown, client: AddressParts | null | undefined): boolean {
  const site = normalizeWorkSite(value);
  if (!site || site.sameAsClient) return false;
  return ADDRESS_KEYS.some(key => comparable(site[key]) !== '' && comparable(site[key]) !== comparable(client?.[key]));
}

/** The only two things about the work site that may leave the app on a document. */
export function printedWorkSite(value: unknown, client: AddressParts | null | undefined): { address: string; notes: string } {
  const site = normalizeWorkSite(value);
  return {
    address: site && differsFromClient(site, client) ? addressLine(site) : '',
    notes: site && notesArePublic(site) ? site.notes ?? '' : '',
  };
}

/** Same rule as public.myllo_quote_content (0005): marked for the document and not «uguale al cliente». */
const notesArePublic = (site: { notesInPdf?: unknown; sameAsClient?: unknown }) =>
  site.notesInPdf === true && site.sameAsClient !== true;

/** For what leaves the app as a record (revision snapshot): internal notes removed, the rest untouched. */
export function withoutInternalSiteNotes<T>(value: T): T {
  if (!value || typeof value !== 'object' || Array.isArray(value) || notesArePublic(value)) return value;
  const { notes: _internal, ...rest } = value as T & { notes?: unknown };
  return rest as T;
}

export type MapsPlatform = 'apple' | 'android' | 'web';

export function mapsPlatform(userAgent: string, touchPoints = 0): MapsPlatform {
  if (/Android/i.test(userAgent)) return 'android';
  // iPadOS announces itself as a Mac with a touch screen.
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && touchPoints > 1)) return 'apple';
  return 'web';
}

/** «Apri in Mappe»: public links, no API key. Null without an address. */
export function mapsUrl(value: AddressParts | string | null | undefined, platform: MapsPlatform = 'web'): string | null {
  const query = typeof value === 'string' ? text(value) : addressLine(value);
  if (!query) return null;
  const q = encodeURIComponent(query);
  if (platform === 'apple') return `https://maps.apple.com/?q=${q}`;
  if (platform === 'android') return `geo:0,0?q=${q}`;
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}
