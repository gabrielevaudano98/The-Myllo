// In-memory stand-in for the Neon Data API (PostgREST-style builder), for repository contract tests.
// Tables are arrays of rows; every call is recorded in `calls`. No network, synthetic data only.
export function createFakeDataApi(seed = {}) {
  const tables = Object.fromEntries(Object.entries(seed).map(([name, rows]) => [name, rows.map(row => structuredClone(row))]));
  const calls = [];
  const failures = new Map(); // `${table}.${op}` -> { error, status }
  const unique = { clients: ['id'], quotes: ['id'], company_settings: ['user_id'] };

  function from(table) {
    const rows = (tables[table] ||= []);
    const state = { op: 'select', filters: [], payload: undefined, columns: '*', single: false, range: null, order: null, onConflict: null, returning: false };
    const builder = {
      select(columns = '*') { state.columns = columns; if (state.op !== 'select') state.returning = true; return builder; },
      insert(payload) { state.op = 'insert'; state.payload = payload; return builder; },
      update(payload) { state.op = 'update'; state.payload = payload; return builder; },
      upsert(payload, options = {}) { state.op = 'upsert'; state.payload = payload; state.onConflict = options.onConflict; return builder; },
      delete() { state.op = 'delete'; return builder; },
      eq(column, value) { state.filters.push([column, value]); return builder; },
      match(filter) { for (const [column, value] of Object.entries(filter)) state.filters.push([column, value]); return builder; },
      order(column, options = {}) { state.order = [column, options.ascending !== false]; return builder; },
      range(from, to) { state.range = [from, to]; return builder; },
      single() { state.single = true; return builder; },
      maybeSingle() { state.single = 'maybe'; return builder; },
      then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
    };
    const matches = row => state.filters.every(([column, value]) => row[column] === value);
    function pick(row) {
      if (state.columns !== '*') {
        const names = state.columns.split(',').map(name => name.trim());
        return Object.fromEntries(names.map(name => [name, row[name]]));
      }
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
    function run() {
      calls.push({ table, op: state.op, filters: state.filters.map(f => [...f]), payload: structuredClone(state.payload), columns: state.columns, range: state.range });
      const failure = failures.get(`${table}.${state.op}`);
      if (failure) return { data: null, ...failure };
      if (state.op === 'insert') {
        const row = structuredClone(state.payload);
        const keys = unique[table] || ['id'];
        if (rows.some(existing => keys.every(key => existing[key] === row[key]))) {
          return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' }, status: 409 };
        }
        if (table === 'quotes' && row.quote_number === undefined) row.quote_number = rows.filter(r => r.user_id === row.user_id).length + 1;
        row.created_at ??= '2026-01-01T00:00:00.000Z';
        rows.push(row);
        return finish([pick(row)]);
      }
      if (state.op === 'upsert') {
        const row = structuredClone(state.payload);
        const key = state.onConflict || 'id';
        const index = rows.findIndex(existing => existing[key] === row[key]);
        if (index >= 0) rows[index] = { ...rows[index], ...row }; else rows.push(row);
        return finish([pick(index >= 0 ? rows[index] : row)]);
      }
      if (state.op === 'update') {
        const hit = rows.filter(matches);
        for (const row of hit) Object.assign(row, structuredClone(state.payload));
        return finish(hit.map(pick));
      }
      if (state.op === 'delete') {
        const hit = rows.filter(matches);
        for (const row of hit) rows.splice(rows.indexOf(row), 1);
        return finish(hit.map(pick));
      }
      let hit = rows.filter(matches);
      if (state.order) {
        const [column, ascending] = state.order;
        hit = [...hit].sort((a, b) => (a[column] > b[column] ? 1 : a[column] < b[column] ? -1 : 0) * (ascending ? 1 : -1));
      }
      const total = hit.length;
      if (state.range) hit = hit.slice(state.range[0], state.range[1] + 1);
      return finish(hit.map(pick), total);
    }
    return builder;
  }
  return { from, tables, calls, failures };
}
