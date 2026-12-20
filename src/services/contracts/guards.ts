// Tiny runtime guards for the data boundaries (#37, ADR 0009). No dependency:
// these are the only primitives the record contracts are built from.

export type PlainObject = Record<string, unknown>;

export const isPlainObject = (value: unknown): value is PlainObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

/** Optional-field check: absent (undefined/null) passes, present must satisfy `guard`. */
export const optional = (value: unknown, guard: (v: unknown) => boolean): boolean =>
  value === undefined || value === null || guard(value);
