// Data API adapter for the codes of the quotes (migration 0019). Read by the members, written by the Titolare.
import { dataApi } from '../../integrations/neon/client';
import type { NumberingLayout, NumberingRestart, NumberingSeparator, QuoteNumbering } from '../../domain/quoteNumbering';

interface Result { data: unknown; error: unknown }
export interface NumberingClient { rpc(fn: string, args: Record<string, unknown>): PromiseLike<Result> }

/** The starting number belongs to another quote; `free` is the first one that does not. */
export class NumberTakenError extends Error {
  constructor(readonly free: number) { super('MYLLO_QUOTE_NUMBER_TAKEN'); this.name = 'NumberTakenError'; }
}

const codeOf = (error: unknown) => String((error as { code?: unknown } | null)?.code);
export const isNumberingUnavailable = (error: unknown) => ['PGRST202', '42883'].includes(codeOf(error));
/** Refused: not a member, or a new account whose impresa is not on the server yet. */
export const isNumberingForbidden = (error: unknown) => codeOf(error) === '42501';

function parse(data: unknown): QuoteNumbering {
  const row = (data ?? {}) as Record<string, unknown>;
  const next = Number(row.next);
  if (typeof row.layout !== 'string' || !Number.isSafeInteger(next)) throw new Error('NUMBERING_INVALID_ANSWER');
  return { prefix: String(row.prefix ?? ''), layout: row.layout as NumberingLayout, separator: row.separator as NumberingSeparator,
    digits: Number(row.digits), restart: row.restart as NumberingRestart, next };
}

export function createNumberingApi(client: NumberingClient) {
  return {
    async read(workspaceId: string): Promise<QuoteNumbering> {
      const { data, error } = await client.rpc('myllo_quote_numbering', { p_workspace_id: workspaceId });
      if (error) throw error;
      return parse(data);
    },
    /** `setNext` only when the person chose the number: otherwise the count goes on from the server's own. */
    async save(workspaceId: string, value: QuoteNumbering, setNext: boolean): Promise<QuoteNumbering> {
      const { data, error } = await client.rpc('myllo_set_quote_numbering', {
        p_workspace_id: workspaceId, p_prefix: value.prefix, p_layout: value.layout, p_separator: value.separator,
        p_digits: value.digits, p_restart: value.restart, p_next: setNext ? value.next : null,
      });
      if (error) {
        const free = Number((error as { details?: unknown }).details);
        throw codeOf(error) === 'MY409' && Number.isSafeInteger(free) && free > 0 ? new NumberTakenError(free) : error;
      }
      return parse(data);
    },
  };
}
export type NumberingApi = ReturnType<typeof createNumberingApi>;

export const numberingApi = createNumberingApi(dataApi as unknown as NumberingClient);
