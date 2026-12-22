// In-memory stand-in for the Neon Data API (PostgREST-style builder), for repository contract tests.
// Tables are arrays of rows; every call is recorded in `calls`. No network, synthetic data only.
//
// `options.migrated` emulates database/migrations/0003_trash_and_revisions.sql:
//   - false (default, today's production schema): any reference to `revision`, `deleted_at` or
//     `deleted_with_client` fails like PostgREST does (42703 in select/filter, PGRST204 in a payload);
//   - true: revision bumped on every write, server trash stamp, customer -> quotes trash cascade,
//     quote restore refused while its customer is in the trash, FK cascade on hard delete.
const MIGRATION_COLUMNS = new Set(['revision', 'deleted_at', 'deleted_with_client']);
class Op { constructor(op, value) { this.op = op; this.value = value; } }

export function createFakeDataApi(seed = {}, options = {}) {
  const migrated = !!options.migrated;
  const now = () => options.now?.() ?? new Date().toISOString();
  const tables = Object.fromEntries(Object.entries(seed).map(([name, rows]) => [name, rows.map(row => structuredClone(row))]));
  const calls = [];
  const failures = new Map(); // `${table}.${op}` -> { error, status }
  const unique = { clients: ['id'], quotes: ['id'], company_settings: ['user_id'] };
  if (migrated) {
    for (const [name, rows] of Object.entries(tables)) for (const row of rows) {
      row.revision ??= 1;
      if (name !== 'company_settings') row.deleted_at ??= null;
      if (name === 'quotes') row.deleted_with_client ??= false;
    }
  }

  function bumpOnUpdate(table, row, patch) {
    const before = { ...row };
    Object.assign(row, structuredClone(patch));
    if (!migrated) return;
    row.revision = (before.revision ?? 1) + 1;
    if (table === 'clients' || table === 'quotes') {
      if (row.deleted_at && !before.deleted_at) row.deleted_at = now();
      else if (row.deleted_at) row.deleted_at = before.deleted_at;
    }
    if (table === 'quotes' && !row.deleted_at && before.deleted_at) {
      const client = (tables.clients || []).find(c => c.id === row.client_id && c.user_id === row.user_id);
      if (client?.deleted_at) { Object.assign(row, before); throw { code: '23503', message: 'myllo: restore the customer before its quote' }; }
      row.deleted_with_client = false;
    }
    if (table === 'clients' && 'deleted_at' in patch) {
      const quotes = (tables.quotes || []).filter(q => q.client_id === row.id && q.user_id === row.user_id);
      if (row.deleted_at && !before.deleted_at) {
        for (const q of quotes) if (!q.deleted_at) Object.assign(q, { deleted_at: row.deleted_at, deleted_with_client: true, revision: (q.revision ?? 1) + 1 });
      } else if (!row.deleted_at && before.deleted_at) {
        for (const q of quotes) if (q.deleted_at && q.deleted_with_client) Object.assign(q, { deleted_at: null, deleted_with_client: false, revision: (q.revision ?? 1) + 1 });
      }
    }
  }

  function from(table) {
    const rows = (tables[table] ||= []);
    const state = { op: 'select', filters: [], payload: undefined, columns: '*', single: false, range: null, order: null, onConflict: null, returning: false, limit: null };
    const builder = {
      select(columns = '*') { state.columns = columns; if (state.op !== 'select') state.returning = true; return builder; },
      insert(payload) { state.op = 'insert'; state.payload = payload; return builder; },
      update(payload) { state.op = 'update'; state.payload = payload; return builder; },
      upsert(payload, options = {}) { state.op = 'upsert'; state.payload = payload; state.onConflict = options.onConflict; return builder; },
      delete() { state.op = 'delete'; return builder; },
      eq(column, value) { state.filters.push([column, value]); return builder; },
      is(column, value) { state.filters.push([column, new Op('is', value)]); return builder; },
      not(column, operator, value) { state.filters.push([column, new Op(`not.${operator}`, value)]); return builder; },
      lt(column, value) { state.filters.push([column, new Op('lt', value)]); return builder; },
      gte(column, value) { state.filters.push([column, new Op('gte', value)]); return builder; },
      match(filter) { for (const [column, value] of Object.entries(filter)) state.filters.push([column, value]); return builder; },
      order(column, options = {}) { state.order = [column, options.ascending !== false]; return builder; },
      range(from, to) { state.range = [from, to]; return builder; },
      limit(count) { state.limit = count; return builder; },
      single() { state.single = true; return builder; },
      maybeSingle() { state.single = 'maybe'; return builder; },
      then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
    };
    const test = (row, column, value) => {
      const actual = row[column] ?? null;
      if (!(value instanceof Op)) return row[column] === value;
      if (value.op === 'is') return actual === value.value;
      if (value.op === 'not.is') return actual !== value.value;
      if (value.op === 'lt') return actual !== null && actual < value.value;
      if (value.op === 'gte') return actual !== null && actual >= value.value;
      throw new Error(`fake: unsupported filter ${value.op}`);
    };
    const matches = row => state.filters.every(([column, value]) => test(row, column, value));
    const selected = () => state.columns === '*' ? [] : state.columns.split(',').map(name => name.trim());
    function pick(row) {
      if (state.columns !== '*') return Object.fromEntries(selected().map(name => [name, row[name]]));
      return structuredClone(row);
    }
    function finish(data, count) {
      if (state.single === 'maybe' && data.length === 0) return { data: null, error: null, status: 200, count };
      if (state.single) {
        if (data.length === 1) return { data: data[0], error: null, status: 200, count };
        return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, status: 406 };
      }
      return { data, error: null, status: 200, count };
    }
    function schemaError() {
      if (migrated) return null;
      const missing = [...selected(), ...state.filters.map(([column]) => column)].find(name => MIGRATION_COLUMNS.has(name));
      if (missing) return { data: null, error: { code: '42703', message: `column ${table}.${missing} does not exist` }, status: 400 };
      const payloadKey = state.payload && typeof state.payload === 'object' && Object.keys(state.payload).find(name => MIGRATION_COLUMNS.has(name));
      if (payloadKey) return { data: null, error: { code: 'PGRST204', message: `Could not find the '${payloadKey}' column of '${table}' in the schema cache` }, status: 400 };
      return null;
    }
    function run() {
      calls.push({ table, op: state.op, filters: state.filters.map(([column, value]) => [column, value instanceof Op ? { op: value.op, value: value.value } : value]), payload: structuredClone(state.payload), columns: state.columns, range: state.range });
      // Test hook: act as another device between two requests (e.g. a concurrent write).
      options.beforeRun?.(calls[calls.length - 1], tables);
      const failure = failures.get(`${table}.${state.op}`);
      if (failure) return { data: null, ...(typeof failure === 'function' ? failure() : failure) };
      // Migration 0004 (workspaces) is applied only when the test seeds its table.
      if (table === 'workspace_members' && !seed.workspace_members) return { data: null, error: { code: '42P01', message: 'relation "public.workspace_members" does not exist' }, status: 404 };
      const invalid = schemaError();
      if (invalid) return invalid;
      if (state.op === 'insert') {
        const row = structuredClone(state.payload);
        const keys = unique[table] || ['id'];
        if (rows.some(existing => keys.every(key => existing[key] === row[key]))) {
          return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' }, status: 409 };
        }
        if (table === 'quotes' && row.quote_number === undefined) row.quote_number = rows.filter(r => r.user_id === row.user_id).length + 1;
        row.created_at ??= '2026-01-01T00:00:00.000Z';
        if (migrated) {
          row.revision = 1;
          if (table !== 'company_settings') row.deleted_at ??= null;
          if (table === 'quotes') row.deleted_with_client ??= false;
        }
        rows.push(row);
        return finish([pick(row)]);
      }
      if (state.op === 'upsert') {
        const row = structuredClone(state.payload);
        const key = state.onConflict || 'id';
        const index = rows.findIndex(existing => existing[key] === row[key]);
        if (index >= 0) bumpOnUpdate(table, rows[index], row);
        else { if (migrated) row.revision = 1; rows.push(row); }
        return finish([pick(index >= 0 ? rows[index] : row)]);
      }
      if (state.op === 'update') {
        const hit = rows.filter(matches);
        try { for (const row of hit) bumpOnUpdate(table, row, state.payload); }
        catch (error) { return { data: null, error, status: 409 }; }
        return finish(hit.map(pick));
      }
      if (state.op === 'delete') {
        const hit = rows.filter(matches);
        for (const row of hit) rows.splice(rows.indexOf(row), 1);
        if (migrated && table === 'clients' && tables.quotes) {
          tables.quotes = tables.quotes.filter(q => !hit.some(c => c.id === q.client_id && c.user_id === q.user_id));
        }
        return finish(hit.map(pick));
      }
      let hit = rows.filter(matches);
      if (state.order) {
        const [column, ascending] = state.order;
        hit = [...hit].sort((a, b) => (a[column] > b[column] ? 1 : a[column] < b[column] ? -1 : 0) * (ascending ? 1 : -1));
      }
      const total = hit.length;
      if (state.range) hit = hit.slice(state.range[0], state.range[1] + 1);
      if (state.limit != null) hit = hit.slice(0, state.limit);
      return finish(hit.map(pick), total);
    }
    return builder;
  }
  return { from, tables, calls, failures };
}
