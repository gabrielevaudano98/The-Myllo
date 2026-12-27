import test from 'node:test';
import assert from 'node:assert/strict';
import { clientStory } from '../src/domain/clientStory.ts';
import { mailtoMessage, readyMessages } from '../src/domain/clientMessages.ts';
import { cardFileName, clientCard } from '../src/domain/clientCard.ts';
import { nextTasks } from '../src/domain/clientNotes.ts';
import { activeFilterCount, clientFilterSummary, filterClients, NO_CLIENT_FILTERS } from '../src/domain/clientFilters.ts';

const now = new Date('2026-12-26T10:00:00Z');
const info = { id: 'c1', name: 'Anna Esempio', createdAt: '2026-06-01T08:00:00Z' };
const quote = (id, date, subject) => ({ id, date, subject, type: 'INTERNI', rooms: [], discount: 0, totalCost: 100, quoteNumber: id });
const client = { info, quotes: [quote('q1', '10/12/2026', 'Salotto'), quote('q2', '05/07/2026', 'Bagno'), quote('q3', '20/12/2026', '')] };
const task = (id, extra = {}) => ({ id, clientId: 'c1', kind: 'task', text: id, position: 1, ...extra });

test('story: newest first, only recorded facts', () => {
  const records = new Map([
    ['q1', { quoteId: 'q1', status: 'sent', lastSentAt: '2026-12-10T09:00:00Z', lastSentRevisionNo: 2 }],
    ['q2', { quoteId: 'q2', status: 'rejected', lastSentAt: '2026-07-06T09:00:00Z', statusChangedAt: '2026-07-20T09:00:00Z', rejectReason: 'price', statusBy: 'client' }],
  ]);
  const deliveries = [
    { id: 'e1', quote_id: 'q1', status: 'bounced', created_at: '2026-12-10T09:00:00Z' },
    { id: 'e2', quote_id: 'q1', status: 'delivered', created_at: '2026-12-10T09:00:00Z' },
    { id: 'e3', quote_id: 'other', status: 'bounced', created_at: '2026-12-10T09:00:00Z' },
  ];
  const story = clientStory(client, { records, deliveries }, [task('Misure', { doneAt: '2026-12-22T09:00:00Z' }), task('Aperta')]);
  assert.deepEqual(story.map(event => [event.on, event.text]), [
    ['2026-12-22', 'Attività fatta'], ['2026-12-20', 'Preventivo creato'], ['2026-12-10', 'Email non arrivata'], ['2026-12-10', 'Preventivo inviato di nuovo'],
    ['2026-12-10', 'Preventivo creato'], ['2026-07-20', 'Rifiutato dal cliente: prezzo'], ['2026-07-06', 'Preventivo inviato'], ['2026-07-05', 'Preventivo creato'], ['2026-06-01', 'Cliente aggiunto'],
  ]);
  assert.equal(story[1].about, 'Preventivo q3', 'a quote without a title is named by its number');
});

test('story: states hidden or unknown leave the documents; bad dates are left out', () => {
  assert.deepEqual(clientStory(client, null).map(event => event.kind), ['quote', 'quote', 'quote', 'client']);
  assert.deepEqual(clientStory({ info: { ...info, createdAt: '' }, quotes: [quote('x', 'boh', 'X')] }, null), []);
});

test('ready messages: the one that fits first, a free one last, nothing invented', () => {
  const ids = input => readyMessages(input, now).map(message => message.id);
  assert.deepEqual(ids({ state: 'waiting' }), ['answer', 'visit', 'arriving', 'free']);
  assert.deepEqual(ids({ state: 'accepted' }), ['start', 'arriving', 'thanks', 'free']);
  assert.deepEqual(ids({ state: 'none' }), ['visit', 'arriving', 'free']);
  assert.deepEqual(ids({}), ['visit', 'arriving', 'thanks', 'free']);
  const [answer] = readyMessages({ state: 'call', quoteTitle: 'Salotto', sentAt: '2026-12-10T09:00:00Z', companyName: ' Rossi ' }, now);
  assert.equal(answer.text, 'Buongiorno, le scrivo per il preventivo «Salotto» che le ho inviato il 10 dic. Ha avuto modo di guardarlo? Se ha domande sono a disposizione.\n\nRossi');
  assert.equal(readyMessages({ state: 'none' }, now).at(-1).text, '');
  assert.equal(mailtoMessage('a@b.it', 'Sopralluogo', 'Ciao & via'), 'mailto:a@b.it?subject=Sopralluogo&body=Ciao%20%26%20via');
  assert.equal(mailtoMessage('a@b.it', '', ' '), 'mailto:a@b.it');
});

test('contact card: separators and line breaks cannot add fields', () => {
  const card = clientCard({ ...info, name: 'Rossi; Bianchi, snc\nTEL:1', phone: '+39 011 000', email: '', address: 'Via A, 1', city: 'Torino', zip: '10100', province: 'TO', taxId: '' });
  assert.match(card, /\r\nFN:Rossi\\; Bianchi\\, snc\\nTEL:1\r\n/);
  assert.match(card, /\r\nTEL;TYPE=CELL:\+39011000\r\n/);
  assert.match(card, /ADR;TYPE=HOME:;;Via A\\, 1;Torino;TO;10100;Italia/);
  assert.doesNotMatch(card, /EMAIL/);
  assert.equal(cardFileName('Società Rossi / Figli'), 'Societa-Rossi-Figli.vcf');
  assert.equal(cardFileName('///'), 'cliente.vcf');
});

test('list: the first task of each client, and the filter on it', () => {
  const notes = [task('dopo', { dueOn: '2027-01-10' }), task('tardi', { dueOn: '2026-12-20' }), task('senza', { clientId: 'c2' }), task('fatta', { clientId: 'c3', doneAt: '2026-12-01T00:00:00Z' })];
  const next = nextTasks(notes, now);
  assert.deepEqual([...next].map(([id, { task: first, due }]) => [id, first.id, due]), [['c1', 'tardi', true], ['c2', 'senza', false]]);
  const clients = ['c1', 'c2', 'c3'].map(id => ({ info: { id }, quotes: [] }));
  const ids = task => filterClients(clients, { ...NO_CLIENT_FILTERS, task }, now, next).map(item => item.info.id);
  assert.deepEqual(ids('all'), ['c1', 'c2', 'c3']);
  assert.deepEqual(ids('open'), ['c1', 'c2']);
  assert.deepEqual(ids('due'), ['c1']);
  assert.equal(activeFilterCount({ city: '', type: 'all', last: 'all' }), 0, 'a view saved before the filter existed');
  assert.equal(clientFilterSummary({ ...NO_CLIENT_FILTERS, task: 'due' }, []), 'attività di oggi o scadute');
});
