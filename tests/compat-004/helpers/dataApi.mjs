// PostgREST stand-in over the local cluster: the query-builder subset the app uses, executed as role
// `authenticated` so triggers, constraints and RLS are the real ones. Error codes follow PostgREST
// for a missing table (PGRST205), column in a payload (PGRST204) and function (PGRST202).
// It does not emulate the Data API itself (JWT, schema cache, grants of the REST layer).
const ident = name => { if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`unsupported identifier: ${name}`); return name; };
const literal = value => value === null || value === undefined ? 'NULL'
  : typeof value === 'number' || typeof value === 'boolean' ? String(value)
  : `'${(typeof value === 'object' ? JSON.stringify(value) : String(value)).replaceAll("'", "''")}'`;
const OPERATORS = { eq: '=', neq: '<>', lt: '<', lte: '<=', gt: '>', gte: '>=' };

export function makeDataApi(cluster, currentUser) {
  const run = sql => cluster.as(currentUser(), sql);
  const fail = (error, write) => {
    let { code } = error;
    if (!code) throw error;
    if (code === '42P01') code = 'PGRST205';
    else if (code === '42883') code = 'PGRST202';
    else if (code === '42703' && write) code = 'PGRST204';
    const status = code === '23505' || code === '23503' ? 409 : code === '42501' ? 403 : code.startsWith('PGRST2') ? 404 : 400;
    return { data: null, error: { code, message: error.message, details: error.detail }, status, count: null };
  };

  function from(table) {
    const state = { action: 'select', columns: '*', where: [], order: [], returning: null, count: false, single: null };
    const builder = {
      select(columns = '*', options) {
        if (state.action === 'select') { state.columns = columns; state.count = options?.count === 'exact'; }
        else state.returning = columns;
        return builder;
      },
      insert(value) { state.action = 'insert'; state.value = value; return builder; },
      upsert(value, options) { state.action = 'upsert'; state.value = value; state.conflict = options?.onConflict; return builder; },
      update(value) { state.action = 'update'; state.value = value; return builder; },
      delete() { state.action = 'delete'; return builder; },
      match(object) { for (const [k, v] of Object.entries(object)) builder.eq(k, v); return builder; },
      is(column, value) { if (value !== null) throw new Error('unsupported is()'); state.where.push(`${ident(column)} IS NULL`); return builder; },
      not(column, operator, value) { if (operator !== 'is' || value !== null) throw new Error('unsupported not()'); state.where.push(`${ident(column)} IS NOT NULL`); return builder; },
      in(column, values) { state.where.push(values.length ? `${ident(column)} IN (${values.map(literal).join(',')})` : 'false'); return builder; },
      order(column, options) { state.order.push(`${ident(column)} ${options?.ascending === false ? 'DESC' : 'ASC'}`); return builder; },
      limit(n) { state.limit = n; return builder; },
      range(start, end) { state.offset = start; state.limit = end - start + 1; return builder; },
      single() { state.single = 'one'; return builder; },
      maybeSingle() { state.single = 'maybe'; return builder; },
      then(resolve, reject) { return new Promise(done => done(execute())).then(resolve, reject); },
    };
    for (const [name, operator] of Object.entries(OPERATORS)) {
      builder[name] = (column, value) => { state.where.push(`${ident(column)} ${operator} ${literal(value)}`); return builder; };
    }

    function statement() {
      const target = `public.${ident(table)}`;
      const where = state.where.length ? ` WHERE ${state.where.join(' AND ')}` : '';
      const list = columns => columns === '*' || !columns ? '*' : columns.split(',').map(c => ident(c.trim())).join(', ');
      if (state.action === 'select') {
        return `SELECT ${list(state.columns)} FROM ${target}${where}${state.order.length ? ` ORDER BY ${state.order.join(', ')}` : ''}`
          + (state.limit !== undefined ? ` LIMIT ${state.limit}` : '') + (state.offset ? ` OFFSET ${state.offset}` : '');
      }
      const returning = ` RETURNING ${list(state.returning)}`;
      if (state.action === 'delete') return `DELETE FROM ${target}${where}${returning}`;
      const rows = Array.isArray(state.value) ? state.value : [state.value];
      const entries = row => Object.entries(row).filter(([, v]) => v !== undefined);
      if (state.action === 'update') return `UPDATE ${target} SET ${entries(rows[0]).map(([k, v]) => `${ident(k)} = ${literal(v)}`).join(', ')}${where}${returning}`;
      const columns = entries(rows[0]).map(([k]) => ident(k));
      const values = rows.map(row => `(${columns.map(k => literal(row[k])).join(', ')})`).join(', ');
      const merge = state.action === 'upsert'
        ? ` ON CONFLICT (${ident(state.conflict)}) DO UPDATE SET ${columns.map(c => `${c} = EXCLUDED.${c}`).join(', ')}` : '';
      return `INSERT INTO ${target} (${columns.join(', ')}) VALUES ${values}${merge}${returning}`;
    }

    function execute() {
      const write = state.action !== 'select';
      let rows, count = null;
      try {
        const sql = statement();
        const wrapped = write ? `WITH m AS (${sql}) SELECT coalesce(json_agg(m), '[]') FROM m;` : `SELECT coalesce(json_agg(m), '[]') FROM (${sql}) m;`;
        rows = JSON.parse(run(wrapped) || '[]');
        if (state.count) count = Number(run(`SELECT count(*) FROM public.${ident(table)}${state.where.length ? ` WHERE ${state.where.join(' AND ')}` : ''};`));
      } catch (error) { return fail(error, write); }
      if (state.single) {
        if (rows.length > 1 || (!rows.length && state.single === 'one')) return { data: null, error: { code: 'PGRST116', message: `${rows.length} rows` }, status: 406, count };
        return { data: rows[0] ?? null, error: null, status: 200, count };
      }
      return { data: write && state.returning === null ? null : rows, error: null, status: 200, count };
    }
    return builder;
  }

  function rpc(name, args = {}) {
    return new Promise(done => {
      try {
        const list = Object.entries(args).filter(([, v]) => v !== undefined).map(([k, v]) => `${ident(k)} => ${literal(v)}`).join(', ');
        const out = run(`SELECT to_json(public.${ident(name)}(${list}));`);
        done({ data: out ? JSON.parse(out) : null, error: null, status: 200 });
      } catch (error) { done(fail(error, false)); }
    });
  }
  return { from, rpc };
}
