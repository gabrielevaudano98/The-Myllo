import test from 'node:test';
import assert from 'node:assert/strict';

// Fake browser history: entries with state, async traversal that fires popstate like Chrome.
const win = new EventTarget();
const tab = { entries: [{ state: { myllo: 1, idx: 0 }, url: 'https://app.test/#/' }], index: 0 };
const flush = () => new Promise(resolve => setTimeout(resolve, 5));
globalThis.window = win;
globalThis.location = { get href() { return tab.entries[tab.index].url; } };
globalThis.history = {
  get state() { return tab.entries[tab.index].state; },
  get length() { return tab.entries.length; },
  pushState(state, _title, url) { tab.entries.splice(tab.index + 1); tab.entries.push({ state: structuredClone(state), url: url ?? location.href }); tab.index += 1; },
  replaceState(state, _title, url) { tab.entries[tab.index] = { state: structuredClone(state), url: url ?? location.href }; },
  back() { this.go(-1); },
  go(delta) {
    setTimeout(() => {
      const next = Math.max(0, Math.min(tab.entries.length - 1, tab.index + delta));
      if (next === tab.index) return;
      tab.index = next;
      const event = new Event('popstate');
      event.state = history.state;
      win.dispatchEvent(event);
    }, 0);
  },
};

const { openDialogLayer, afterDialogsUnwound, claimDialogPop, openDialogMarkers } = await import('../src/navigation/dialogHistory.ts');

// What the router sees: pops that no dialog claimed.
const routerPops = [];
win.addEventListener('popstate', event => { if (!claimDialogPop(event)) routerPops.push(location.href); });
const reset = () => { tab.entries = [{ state: { myllo: 1, idx: 0 }, url: 'https://app.test/#/' }]; tab.index = 0; routerPops.length = 0; };

test('Back closes the open dialog and keeps the screen', async () => {
  reset();
  let closed = 0;
  const release = openDialogLayer(() => { closed += 1; return true; });
  assert.equal(tab.entries.length, 2);
  assert.equal(history.state.myllo, 1, 'the marker keeps the router state');
  history.back();
  await flush();
  assert.equal(closed, 1);
  assert.deepEqual(routerPops, []);
  release();
  await flush();
  assert.equal(tab.index, 0);
  assert.equal(openDialogMarkers(), 0);
});

test('closing a dialog any other way consumes its marker without a screen change', async () => {
  reset();
  const release = openDialogLayer(() => true);
  release();
  await flush();
  assert.equal(tab.index, 0);
  assert.deepEqual(routerPops, []);
  // Close then reopen in the same tick: the second marker waits for the first to be consumed.
  const again = openDialogLayer(() => true);
  again();
  const third = openDialogLayer(() => true);
  await flush();
  assert.equal(tab.index, 1);
  assert.ok(history.state.mylloDialog);
  third();
  await flush();
  assert.equal(tab.index, 0);
  assert.deepEqual(routerPops, []);
});

test('a navigation started with a dialog open lands on the screen entry, no marker left behind', async () => {
  reset();
  const release = openDialogLayer(() => true);
  let ran = false;
  afterDialogsUnwound(() => {
    ran = true;
    history.pushState({ myllo: 1, idx: 1 }, '', 'https://app.test/#/preventivi/q1');
  });
  assert.equal(ran, false, 'waits for the marker to be popped');
  release();
  await flush();
  assert.equal(ran, true);
  assert.deepEqual(tab.entries.map(entry => entry.url), ['https://app.test/#/', 'https://app.test/#/preventivi/q1']);
  assert.ok(!tab.entries.some(entry => entry.state.mylloDialog));
  assert.deepEqual(routerPops, []);
  history.back();
  await flush();
  assert.deepEqual(routerPops, ['https://app.test/#/']);
});

test('without dialogs history changes run at once and pops reach the router', async () => {
  reset();
  let ran = false;
  afterDialogsUnwound(() => { ran = true; });
  assert.equal(ran, true);
  history.pushState({ myllo: 1, idx: 1 }, '', 'https://app.test/#/clienti');
  history.back();
  await flush();
  assert.deepEqual(routerPops, ['https://app.test/#/']);
});

test('a dialog that cannot close keeps its marker; nested dialogs close from the top', async () => {
  reset();
  const order = [];
  let canClose = false;
  const bottom = openDialogLayer(() => { order.push('bottom'); return true; });
  const top = openDialogLayer(() => { if (!canClose) return false; order.push('top'); return true; });
  assert.equal(tab.entries.length, 3);
  history.back();
  await flush();
  assert.deepEqual(order, []);
  assert.equal(tab.entries.length, 3, 'marker put back');
  assert.equal(history.state.mylloDialog !== undefined, true);
  canClose = true;
  history.back();
  await flush();
  assert.deepEqual(order, ['top']);
  top();
  history.back();
  await flush();
  assert.deepEqual(order, ['top', 'bottom']);
  bottom();
  await flush();
  assert.equal(tab.index, 0);
  assert.deepEqual(routerPops, []);
});
