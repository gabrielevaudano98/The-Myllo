// Who makes a call (migration 0018): the device copy, and servers that do not know about it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { todoItems, todoRows } from '../src/domain/commercialStats.ts';

const now = new Date('2026-12-26T09:00:00Z');
const quote = record => ({ quoteId: 'q1', clientName: 'Maria Prova', title: 'Lavoro', amount: null, record: { quoteId: 'q1', status: 'sent', lastSentAt: '2026-12-20T09:00:00Z', ...record } });

test('«Da fare» carries the person of the call, also when the quote is there for two reasons', () => {
  const rows = todoRows(todoItems([quote({ followUpOn: '2026-12-26', followUpAssignee: 'u2', validUntil: '2026-12-27' })], [], now), now);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].assignee, 'u2');
});

test('without a due call there is no person', () => {
  const [row] = todoRows(todoItems([quote({ followUpOn: '2027-01-10', followUpAssignee: 'u2', validUntil: '2026-12-27' })], [], now), now);
  assert.equal('assignee' in row, false);
});
