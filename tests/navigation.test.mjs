import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHash, formatRoute, backTarget, destinationLabel, documentTitle, nextSection, defaultSection,
  readEntryState, findFocusIndex, isSectionRoot, roomRouteFallback,
} from '../src/navigation/routes.ts';
import {
  greeting, homeHeadline, recentQuotes, recentClients, pickResume,
  readLastQuote, rememberLastQuote, readOnboardingHidden, firstSteps, persistOnboardingHidden,
} from '../src/domain/home.ts';

const routes = [
  { name: 'home' }, { name: 'clients' }, { name: 'quotes' }, { name: 'client-new' },
  { name: 'client', clientId: 'c-1' }, { name: 'client-edit', clientId: 'c-1' },
  { name: 'quote', quoteId: 'q 1/é' }, { name: 'room', quoteId: 'q1', roomId: null }, { name: 'room', quoteId: 'q1', roomId: 'r1' },
  { name: 'settings' }, { name: 'settings', page: 'azienda' }, { name: 'settings', page: 'app' }, { name: 'modules' }, { name: 'trash' },
];

test('every route round-trips through its hash, ids are encoded', () => {
  for (const route of routes) assert.deepEqual(parseHash(formatRoute(route)), route);
  assert.equal(formatRoute({ name: 'quote', quoteId: 'q 1/é' }), '#/preventivi/q%201%2F%C3%A9');
});

test('empty and root hashes are home; non-route anchors are ignored; unknown paths are not-found', () => {
  for (const hash of ['', '#', '#/', '#//']) assert.deepEqual(parseHash(hash), { name: 'home' });
  assert.equal(parseHash('#workspace-main'), null);
  for (const hash of ['#/foo', '#/clienti/a/b', '#/preventivi/q/stanze', '#/impostazioni/x', '#/clienti/%E0%A4%A']) {
    assert.deepEqual(parseHash(hash), { name: 'not-found' }, hash);
  }
  assert.deepEqual(parseHash('#/preventivi/'), { name: 'quotes' });
});

test('back goes to the origin via history, else to the archive', () => {
  const quote = { name: 'quote', quoteId: 'q1' };
  const fromClient = { myllo: 1, idx: 2, section: 'clients', from: '#/clienti/c1' };
  assert.deepEqual(backTarget(quote, fromClient), { route: { name: 'client', clientId: 'c1' }, viaHistory: true });
  // Direct link: no previous in-app entry, fall back to the archive.
  assert.deepEqual(backTarget(quote, { myllo: 1, idx: 0, section: 'quotes' }), { route: { name: 'quotes' }, viaHistory: false });
  assert.deepEqual(backTarget(quote, null), { route: { name: 'quotes' }, viaHistory: false });
  assert.deepEqual(backTarget({ name: 'room', quoteId: 'q1', roomId: null }, null), { route: quote, viaHistory: false });
  assert.deepEqual(backTarget({ name: 'client-edit', clientId: 'c1' }, null), { route: { name: 'client', clientId: 'c1' }, viaHistory: false });
  assert.equal(backTarget({ name: 'clients' }, null), null);
});

test('back labels name the destination, never a generic placeholder when known', () => {
  const lookup = { clientName: id => id === 'c1' ? 'Maria Rossi' : undefined, quoteLabel: () => 'Tinteggiatura' };
  assert.equal(destinationLabel({ name: 'client', clientId: 'c1' }, lookup), 'Maria Rossi');
  assert.equal(destinationLabel({ name: 'client', clientId: 'zz' }, lookup), 'Cliente');
  assert.equal(destinationLabel({ name: 'quotes' }), 'Preventivi');
  assert.equal(destinationLabel({ name: 'quote', quoteId: 'q' }, lookup), 'Tinteggiatura');
  assert.equal(documentTitle({ name: 'quotes' }), 'Preventivi · Myllo');
  assert.equal(documentTitle({ name: 'client-new' }), 'Nuovo cliente · Myllo');
});

test('drilling down keeps the current tab, section roots select their own', () => {
  assert.equal(nextSection({ name: 'client', clientId: 'c' }, 'home'), 'home');
  assert.equal(nextSection({ name: 'quote', quoteId: 'q' }, 'clients'), 'clients');
  assert.equal(nextSection({ name: 'quotes' }, 'home'), 'quotes');
  assert.equal(nextSection({ name: 'quote', quoteId: 'q' }, 'settings'), 'quotes');
  assert.equal(nextSection({ name: 'modules' }, 'home'), 'settings');
  assert.equal(defaultSection({ name: 'room', quoteId: 'q', roomId: null }), 'quotes');
  assert.ok(isSectionRoot({ name: 'home' }) && !isSectionRoot({ name: 'client', clientId: 'c' }));
});

test('entry state is validated before use', () => {
  assert.equal(readEntryState(null), null);
  assert.equal(readEntryState({ idx: 1 }), null);
  assert.deepEqual(readEntryState({ myllo: 1, idx: 2.7, section: 'bogus', scrollY: -5 }), { myllo: 1, idx: 2, section: 'home', from: undefined, scrollY: 0, focus: undefined });
});

test('focus returns to the same row: id, then nearest same name, then position', () => {
  const rows = [{ label: 'Apri A' }, { id: 'x', label: 'Apri B' }, { label: 'Apri A' }, { label: 'Apri C' }];
  assert.equal(findFocusIndex({ id: 'x' }, rows), 1);
  assert.equal(findFocusIndex({ label: 'Apri A', index: 3 }, rows), 2);
  assert.equal(findFocusIndex({ label: 'Nessuno', index: 3 }, rows), 3);
  assert.equal(findFocusIndex({ label: 'Nessuno', index: 9 }, rows), -1);
  assert.equal(findFocusIndex(undefined, rows), -1);
});

const client = (id, name, createdAt, quotes = []) => ({ info: { id, name, createdAt, city: '', phone: '', email: '', address: '', zip: '', province: '', taxId: '' }, quotes });
const quote = (id, date, createdAt) => ({ id, date, createdAt, type: 'INTERNI', rooms: [], discount: 0, totalCost: 10 });

test('greeting follows the local hour and uses only the profile name', () => {
  assert.equal(greeting(new Date(2026, 0, 1, 8)), 'Buongiorno');
  assert.equal(greeting(new Date(2026, 0, 1, 15)), 'Buon pomeriggio');
  assert.equal(greeting(new Date(2026, 0, 1, 22)), 'Buonasera');
  assert.equal(homeHeadline('  Bottega Esempio ', new Date(2026, 0, 1, 8)), 'Buongiorno, Bottega Esempio');
  assert.equal(homeHeadline('', new Date(2026, 0, 1, 8)), 'Buongiorno');
});

test('recent quotes and clients, resume prefers the last opened quote', () => {
  const clients = [
    client('a', 'Anna', '2025-01-01T00:00:00Z', [quote('q1', '01/02/2025', '2025-02-01T00:00:00Z')]),
    client('b', 'Bruno', '2025-03-01T00:00:00Z', [quote('q2', '05/03/2025', '2025-03-05T00:00:00Z'), quote('q3', '01/01/2025', '2025-01-01T00:00:00Z')]),
    client('c', 'Carla', '2025-04-01T00:00:00Z'),
  ];
  assert.deepEqual(recentQuotes(clients, 2).map(e => e.quote.id), ['q2', 'q1']);
  assert.deepEqual(recentClients(clients).map(c => c.info.id), ['c', 'b', 'a']);
  assert.equal(pickResume(clients, 'q3').quote.id, 'q3');
  assert.equal(pickResume(clients, 'deleted').quote.id, 'q2');
  assert.equal(pickResume([client('x', 'X', '')], null), null);
});

test('first steps are ticked from the account data and leave when learned (#220)', () => {
  const done = (clients, state) => firstSteps(clients, state)?.map(step => step.done) ?? null;
  const q = (id, totalCost = 0) => ({ id, totalCost, rooms: [] });
  const none = { profileDone: false, sent: false };
  assert.deepEqual(done([], none), [false, false, false, false]);
  assert.deepEqual(done([{ info: {}, quotes: [q('a')] }], none), [true, false, false, false]);
  assert.deepEqual(done([{ info: {}, quotes: [q('a', 120)] }], { profileDone: true, sent: false }), [true, true, true, false]);
  assert.equal(done([{ info: {}, quotes: [q('a', 120)] }], { profileDone: true, sent: true }), null);
  assert.equal(done([{ info: {}, quotes: [q('a'), q('b'), q('c')] }], none), null);
});

test('device preferences are per account and hold only ids/flags', () => {
  const map = new Map();
  const store = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  rememberLastQuote('u1', 'q9', store);
  assert.equal(readLastQuote('u1', store), 'q9');
  assert.equal(readLastQuote('u2', store), null);
  assert.equal(readLastQuote(null, store), null);
  persistOnboardingHidden('u1', true, store);
  assert.equal(readOnboardingHidden('u1', store), true);
  assert.equal(readOnboardingHidden('u2', store), false);
  persistOnboardingHidden('u1', false, store);
  assert.equal(readOnboardingHidden('u1', store), false);
  assert.deepEqual([...map.values()], ['q9']);
});

test('missing resources get a "non trovato" title only once the archive is loaded', () => {
  const none = { clientName: () => undefined, quoteLabel: () => undefined };
  assert.equal(documentTitle({ name: 'quote', quoteId: 'x' }, none), 'Preventivo · Myllo');
  assert.equal(documentTitle({ name: 'quote', quoteId: 'x' }, { ...none, ready: true }), 'Preventivo non trovato · Myllo');
  assert.equal(documentTitle({ name: 'client', clientId: 'x' }, { ...none, ready: true }), 'Cliente non trovato · Myllo');
  assert.equal(documentTitle({ name: 'client', clientId: 'x' }, { ready: true, clientName: () => 'Anna Esempio' }), 'Anna Esempio · Myllo');
});

test('a room URL the quote cannot show falls back to the quote; only «nuova» opens an empty room', () => {
  const interni = { acceptsRooms: true, rooms: [{ id: 'r1' }] };
  assert.equal(roomRouteFallback({ name: 'room', quoteId: 'q1', roomId: 'r1' }, interni), null);
  assert.equal(roomRouteFallback(parseHash('#/preventivi/q1/stanze/nuova'), interni), null);
  assert.deepEqual(roomRouteFallback(parseHash('#/preventivi/q1/stanze/ignota'), interni), { name: 'quote', quoteId: 'q1' });
  assert.deepEqual(roomRouteFallback({ name: 'room', quoteId: 'q1', roomId: null }, { acceptsRooms: false, rooms: [] }), { name: 'quote', quoteId: 'q1' });
  assert.deepEqual(roomRouteFallback({ name: 'room', quoteId: 'q1', roomId: 'r1' }, { acceptsRooms: false, rooms: [{ id: 'r1' }] }), { name: 'quote', quoteId: 'q1' });
  for (const route of [{ name: 'quote', quoteId: 'q1' }, { name: 'home' }, { name: 'quotes' }]) assert.equal(roomRouteFallback(route, interni), null);
});

test('#50 Eliminati lives under Impostazioni', () => {
  assert.deepEqual(parseHash('#/impostazioni/eliminati'), { name: 'trash' });
  assert.equal(formatRoute({ name: 'trash' }), '#/impostazioni/eliminati');
  assert.equal(defaultSection({ name: 'trash' }), 'settings');
  assert.equal(nextSection({ name: 'trash' }, 'clients'), 'settings');
  assert.equal(documentTitle({ name: 'trash' }), 'Eliminati · Myllo');
  assert.deepEqual(backTarget({ name: 'trash' }, null), { route: { name: 'settings' }, viaHistory: false });
});
