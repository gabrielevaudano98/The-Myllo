// Local storage classification (#107). Pure: no IndexedDB, no browser globals.
//
// Reference photos are stripped before upload (see sanitizeQuoteForDb), so
// their bytes exist only on this device. Rendering photos travel with the quote
// and can be re-downloaded once the quote is confirmed (no pending operation).
// A blob nothing references is garbage. Anything reachable from a pending
// operation, or from a quote with pending operations, is never reclaimable.

export interface BlobInfo { hash: string; size: number }
export interface StorageInput {
  blobs: BlobInfo[];
  quotes: { id: string; quote_data: any }[];
  queue: { payload: any }[];
  /** True when the queue holds an entry this build cannot read: nothing is then reclaimable. */
  queueUnreadable?: boolean;
}
export interface Bucket { count: number; bytes: number; hashes: string[] }
export interface StorageClassification {
  /** Never deleted: reference photos, and anything tied to unsynced work. */
  localOnly: Bucket;
  /** Re-downloadable rendering photos of synced quotes. */
  rebuildable: Bucket;
  /** Blobs no record references. */
  orphan: Bucket;
  blocked: boolean;
  sizes: Record<string, number>;
}
export type CleanupCategory = 'orphan' | 'rebuildable';

const bucket = (hashes: string[], sizes: Map<string, number>): Bucket =>
  ({ count: hashes.length, bytes: hashes.reduce((sum, h) => sum + (sizes.get(h) ?? 0), 0), hashes });

function collect(value: unknown, into: Set<string>) {
  if (Array.isArray(value)) value.forEach(item => collect(item, into));
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'blobRef' && typeof item === 'string') into.add(item);
      else if (item && typeof item === 'object') collect(item, into);
    }
  }
}

export function classifyBlobs(input: StorageInput): StorageClassification {
  const sizes = new Map(input.blobs.map(b => [b.hash, Number.isFinite(b.size) ? b.size : 0]));
  const localOnly = new Set<string>();
  const rebuildable = new Set<string>();
  const pendingQuotes = new Set<string>();
  for (const entry of input.queue) {
    collect(entry.payload, localOnly);
    const id = entry.payload?.quote?.id ?? entry.payload?.quoteId;
    if (typeof id === 'string') pendingQuotes.add(id);
  }
  for (const row of input.quotes) {
    const data = row.quote_data;
    const pending = pendingQuotes.has(row.id);
    const rendering = new Set<string>();
    collect(data?.renderingPhotos, rendering);
    const all = new Set<string>();
    collect(data, all);
    for (const hash of all) {
      if (rendering.has(hash) && !pending) rebuildable.add(hash); else localOnly.add(hash);
    }
  }
  const blocked = !!input.queueUnreadable;
  const local: string[] = [], reb: string[] = [], orph: string[] = [];
  for (const hash of sizes.keys()) {
    if (blocked || localOnly.has(hash)) local.push(hash);
    else if (rebuildable.has(hash)) reb.push(hash);
    else orph.push(hash);
  }
  return { localOnly: bucket(local, sizes), rebuildable: bucket(reb, sizes), orphan: bucket(orph, sizes), blocked, sizes: Object.fromEntries(sizes) };
}

/** Hashes a cleanup of the chosen categories may delete. Local-only data is never included. */
export function cleanupPlan(c: StorageClassification, categories: CleanupCategory[]): { hashes: string[]; bytes: number; count: number } {
  if (c.blocked) return { hashes: [], bytes: 0, count: 0 };
  const local = new Set(c.localOnly.hashes);
  const hashes = new Set<string>();
  let bytes = 0;
  for (const key of new Set(categories)) {
    const b = c[key];
    for (const h of b.hashes) if (!local.has(h) && !hashes.has(h)) { hashes.add(h); bytes += c.sizes[h] ?? 0; }
  }
  return { hashes: [...hashes], count: hashes.size, bytes: Math.round(bytes) };
}

export interface StorageEstimateLike { usage?: number; quota?: number }
export interface EstimateSummary { available: boolean; usage: number; quota: number; ratio: number; level: 'unknown' | 'ok' | 'warning' | 'critical' }

export function summarizeEstimate(estimate: StorageEstimateLike | null | undefined): EstimateSummary {
  const usage = estimate?.usage, quota = estimate?.quota;
  if (typeof usage !== 'number' || typeof quota !== 'number' || !(quota > 0) || usage < 0 || !Number.isFinite(usage) || !Number.isFinite(quota)) {
    return { available: false, usage: 0, quota: 0, ratio: 0, level: 'unknown' };
  }
  const ratio = Math.min(1, usage / quota);
  return { available: true, usage, quota, ratio, level: ratio >= 0.95 ? 'critical' : ratio >= 0.8 ? 'warning' : 'ok' };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
}

export function isQuotaError(error: unknown): boolean {
  const e = error as { name?: string; code?: number; message?: string } | null;
  return !!e && (e.name === 'QuotaExceededError' || e.code === 22 || /quota/i.test(String(e.message ?? '')));
}

export const QUOTA_MESSAGE = 'Spazio sul dispositivo esaurito: la modifica non è stata salvata. Libera spazio da Impostazioni > Spazio sul dispositivo (le foto non ancora caricate non vengono mai eliminate).';
