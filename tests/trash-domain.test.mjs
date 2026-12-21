// #50: pure helpers of "Eliminati" and the 0003 migration text. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyTrashConfirmation, purgeClientConfirmation, purgeQuoteConfirmation, trashDaysLeft, trashExpiryLabel, TRASH_RETENTION_DAYS } from '../src/domain/trash.ts';
import { deleteClientConfirmation, deleteQuoteConfirmation } from '../src/domain/deleteConfirmation.ts';

const DAY = 86_400_000;
const quote = (id, extra = {}) => ({ id, date: '01/01/2026', rooms: [], discount: 0, totalCost: 1, quoteNumber: '7', subject: 'Facciata', ...extra });

test('retention countdown', () => {
  const now = Date.parse('2026-06-30T12:00:00Z');
  assert.equal(TRASH_RETENTION_DAYS, 30);
  assert.equal(trashDaysLeft(new Date(now).toISOString(), now), 30);
  assert.equal(trashDaysLeft(new Date(now - 29.5 * DAY).toISOString(), now), 1);
  assert.equal(trashDaysLeft(new Date(now - 40 * DAY).toISOString(), now), 0);
  assert.equal(trashExpiryLabel(new Date(now - 29.5 * DAY).toISOString(), now), 'Resta 1 giorno');
  assert.equal(trashExpiryLabel(new Date(now - 10 * DAY).toISOString(), now), 'Restano 20 giorni');
  assert.equal(trashDaysLeft('not a date', now), 30);
});

test('permanent deletion names the object and its impact, and says it cannot be undone', () => {
  const c = purgeClientConfirmation('Maria Sintetica', [quote('a'), quote('b', { quoteNumber: undefined, subject: undefined })]);
  assert.match(c.title, /Maria Sintetica/);
  assert.match(c.message, /i suoi 2 preventivi/);
  assert.match(c.message, /Non si potrà annullare/);
  assert.equal(c.details.length, 2);
  assert.match(purgeQuoteConfirmation(quote('a'), 'Maria Sintetica').message, /Facciata · Cliente: Maria Sintetica/);
  assert.match(emptyTrashConfirmation(2, 1).message, /2 clienti con i loro preventivi e 1 preventivo/);
});

test('delete confirmations: recoverable wording only when the server keeps a trash', () => {
  const client = { info: { id: 'c', name: 'Cliente' }, quotes: [quote('a')] };
  assert.match(deleteClientConfirmation(client).message, /definitiva/);
  assert.match(deleteClientConfirmation(client, true).message, /Eliminati: potrai ripristinarli per 30 giorni/);
  assert.match(deleteClientConfirmation({ ...client, quotes: [] }, true).message, /potrai ripristinarlo/);
  assert.equal(deleteQuoteConfirmation(quote('a'), 'Cliente').confirmLabel, 'Elimina definitivamente');
  assert.equal(deleteQuoteConfirmation(quote('a'), 'Cliente', true).confirmLabel, 'Elimina');
});

const up = readFileSync(new URL('../database/migrations/0003_trash_and_revisions.sql', import.meta.url), 'utf8');
const down = readFileSync(new URL('../database/migrations/0003_trash_and_revisions.down.sql', import.meta.url), 'utf8');
const code = sql => sql.replace(/--.*$/gm, '');

test('0003 is additive, idempotent, transactional and keeps RLS', () => {
  assert.match(up, /^BEGIN;$/m);
  assert.match(up, /^COMMIT;$/m);
  for (const stmt of code(up).match(/ALTER TABLE[^;]+;/g)) assert.match(stmt, /ADD COLUMN IF NOT EXISTS/, stmt);
  assert.match(up, /revision bigint NOT NULL DEFAULT 1/);
  assert.ok(!/\b(DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE|DISABLE ROW LEVEL|DROP POLICY|GRANT|REVOKE)\b/i.test(code(up)), 'no destructive or permission change');
  assert.ok(!/SECURITY DEFINER/i.test(code(up)), 'triggers run as the caller: RLS applies');
  for (const m of code(up).matchAll(/CREATE TRIGGER (\w+)/g)) assert.match(up, new RegExp(`DROP TRIGGER IF EXISTS ${m[1]} `));
  assert.ok(!/CREATE INDEX(?! IF NOT EXISTS)/.test(code(up)));
});

test('0003 down reverses every object and keeps trashed rows', () => {
  for (const m of code(up).matchAll(/CREATE TRIGGER (\w+)/g)) assert.match(down, new RegExp(`DROP TRIGGER IF EXISTS ${m[1]} `));
  for (const m of code(up).matchAll(/CREATE OR REPLACE FUNCTION (public\.\w+)/g)) assert.match(down, new RegExp(`DROP FUNCTION IF EXISTS ${m[1].replace('.', '\\.')}\\(\\)`));
  for (const m of code(up).matchAll(/ADD COLUMN IF NOT EXISTS (\w+)/g)) assert.match(down, new RegExp(`DROP COLUMN IF EXISTS ${m[1]}`));
  assert.ok(!/DELETE FROM/i.test(code(down)), 'documents in the trash are not deleted by a rollback');
});
