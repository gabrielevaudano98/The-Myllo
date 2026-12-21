// Types for the in-memory Data API fake (fakeDataApi.mjs), used by TypeScript browser specs.
export interface FakeCall { table: string; op: string; filters: [string, unknown][]; payload: unknown; columns: string; range: [number, number] | null }
export interface FakeDataApi {
  from(table: string): any;
  tables: Record<string, any[]>;
  calls: FakeCall[];
  failures: Map<string, unknown>;
}
export function createFakeDataApi(seed?: Record<string, any[]>, options?: { migrated?: boolean; now?: () => string; beforeRun?: (call: FakeCall, tables: Record<string, any[]>) => void }): FakeDataApi;
