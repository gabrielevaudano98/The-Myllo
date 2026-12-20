import { Client } from '../../types';
import { hasRecordId } from './contracts/records';

// Completeness contract for the remote archive (#110).
//
// The local IndexedDB archive may delete a row only on a *confirmed absence*:
// the row is missing from a snapshot whose every page was read successfully
// and whose end is proven. A failed, aborted or short-circuited page is a
// *missing page*, never an absence: the whole read fails and the last valid
// local copy is kept. Proof of the end of a list is:
//   - the exact row count (Content-Range) when the Data API returns it: the
//     unique rows read must equal it, and it must not change between pages;
//   - otherwise a page shorter than the requested size.
// Rows are paged in a stable order (created_at, id) and de-duplicated by id;
// an id repeated across pages means the list moved under the read, so the
// snapshot is discarded and the next resume restarts a full read.

export const ARCHIVE_PAGE_SIZE = 50;

export class IncompleteArchiveError extends Error {
  constructor(reason: string) {
    super(`ARCHIVE_SNAPSHOT_INCOMPLETE:${reason}`);
    this.name = 'IncompleteArchiveError';
  }
}

export interface ArchivePage<T> { data: T[] | null; error: unknown; count?: number | null }
export type ArchivePageReader<T> = (from: number, to: number) => PromiseLike<ArchivePage<T>>;

export async function readCompleteList<T extends { id: string }>(readPage: ArchivePageReader<T>, pageSize = ARCHIVE_PAGE_SIZE): Promise<T[]> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new RangeError('pageSize');
  const rows = new Map<string, T>();
  let expected: number | null | undefined;
  for (let offset = 0; ;) {
    const { data, error, count } = await readPage(offset, offset + pageSize - 1);
    if (error) throw error;
    if (!Array.isArray(data)) throw new IncompleteArchiveError('page');
    const total = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : null;
    if (expected === undefined) expected = total;
    else if (expected !== total) throw new IncompleteArchiveError('count-changed');
    if (data.length > pageSize) throw new IncompleteArchiveError('page-size');
    for (const row of data) {
      if (!hasRecordId(row)) throw new IncompleteArchiveError('row');
      if (rows.has(row.id)) throw new IncompleteArchiveError('moved');
      rows.set(row.id, row);
    }
    offset += data.length;
    if (expected !== null) {
      if (offset >= expected) break;
      if (data.length === 0) throw new IncompleteArchiveError('short');
    } else if (data.length < pageSize) break;
  }
  if (expected !== null && rows.size !== expected) throw new IncompleteArchiveError('count');
  return [...rows.values()];
}

/** A remote archive that satisfies the completeness contract. */
export interface CompleteArchive {
  readonly complete: true;
  readonly clients: Client[];
  readonly counts: { readonly clients: number; readonly quotes: number };
}

export function isCompleteArchive(value: unknown): value is CompleteArchive {
  const archive = value as CompleteArchive | null;
  return !!archive && archive.complete === true && Array.isArray(archive.clients) &&
    archive.counts?.clients === archive.clients.length && Number.isSafeInteger(archive.counts?.quotes) &&
    new Set(archive.clients.map(client => client.info?.id)).size === archive.clients.length;
}
