import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const up = readFileSync(new URL('../database/migrations/0002_quote_deliveries.sql', import.meta.url), 'utf8');
const down = readFileSync(new URL('../database/migrations/0002_quote_deliveries.down.sql', import.meta.url), 'utf8');
const code = (sql) => sql.replace(/--.*$/gm, '');

test('table has RLS enabled and owner policies only for select/insert', () => {
  assert.match(up, /ALTER TABLE public\.quote_deliveries ENABLE ROW LEVEL SECURITY/);
  assert.match(up, /FOR SELECT TO authenticated/);
  assert.match(up, /FOR INSERT TO authenticated/);
  assert.match(up, /GRANT SELECT, INSERT ON public\.quote_deliveries TO authenticated/);
  assert.ok(!/TO authenticated[^;]*\b(UPDATE|DELETE)\b/i.test(code(up)));
});
test('no recipient address or name column', () => {
  const table = up.match(/CREATE TABLE IF NOT EXISTS public\.quote_deliveries \(([\s\S]*?)\n\);/)[1];
  assert.ok(!/mail|recipient|\bname\b|\bto\b/i.test(table));
  assert.match(table, /provider_message_id text UNIQUE/);
  assert.match(table, /CHECK \(status IN \('accepted', 'delivered', 'delayed', 'bounced', 'complained', 'failed'\)\)/);
});
test('statements are idempotent and existing tables are not altered', () => {
  assert.ok(!/CREATE TABLE(?! IF NOT EXISTS)/.test(code(up)));
  assert.ok(!/CREATE INDEX(?! IF NOT EXISTS)/.test(code(up)));
  for (const m of code(up).matchAll(/CREATE POLICY (\w+)/g)) assert.match(up, new RegExp(`DROP POLICY IF EXISTS ${m[1]} `));
  assert.match(up, /IF NOT EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'myllo_webhook'\)/);
  const alters = [...code(up).matchAll(/ALTER TABLE (\S+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(alters)], ['public.quote_deliveries']);
});
test('webhook role is NOLOGIN with column-level grants only', () => {
  assert.match(up, /CREATE ROLE myllo_webhook NOLOGIN/);
  assert.match(up, /GRANT SELECT \(provider_message_id, status\) ON public\.quote_deliveries TO myllo_webhook/);
  assert.match(up, /GRANT UPDATE \(status, last_event_at, updated_at\) ON public\.quote_deliveries TO myllo_webhook/);
  assert.ok(!/PASSWORD/i.test(code(up)));
});
test('down migration reverses the up migration', () => {
  for (const m of code(up).matchAll(/CREATE POLICY (\w+)/g)) assert.match(down, new RegExp(`DROP POLICY IF EXISTS ${m[1]} `));
  assert.match(down, /DROP TABLE IF EXISTS public\.quote_deliveries/);
  assert.match(down, /DROP ROLE myllo_webhook/);
});
