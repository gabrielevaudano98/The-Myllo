import test from 'node:test';
import assert from 'node:assert/strict';
import { safeReturn, takeReturn, withReturn } from '../src/navigation/returnTo.ts';
import { recoveryVerdict } from '../src/domain/quoteRecovery.ts';
import { quoteRevision } from '../src/domain/quoteRevision.ts';
import { initialModuleEditor, moduleEditorReducer } from '../src/domain/moduleEditor.ts';
import { discardSessionDraft, loadSessionDraft, saveSessionDraft, sessionDraftKey } from '../src/services/sessionDrafts.ts';
import { roomDraftKey } from '../src/services/roomDrafts.ts';

const origin = 'https://myllo.example.invalid';

test('return destination: only screens the workspace recognises are accepted', () => {
  assert.equal(safeReturn('/preventivi/q-1'), '#/preventivi/q-1');
  assert.equal(safeReturn('/preventivi/q-1/stanze/nuova'), '#/preventivi/q-1/stanze/nuova');
  assert.equal(safeReturn('/clienti/c%201/modifica'), '#/clienti/c%201/modifica');
  assert.equal(safeReturn('/impostazioni'), '#/impostazioni');
  for (const refused of [
    undefined, null, 42, '', '/', '#/preventivi', 'preventivi', 'https://evil.example', '//evil.example', '/\\evil.example',
    'javascript:alert(1)', '/https://evil.example/x', '/sconosciuta', '/preventivi/a/b', '/preventivi/%E0%A4%A', '/preventivi/' + 'x'.repeat(300),
  ]) assert.equal(safeReturn(refused), null, String(refused));
});

test('return destination: round trip through a callback URL, same origin, no leftovers', () => {
  const callback = withReturn(origin + '/?auth=callback', '#/preventivi/q-1');
  assert.equal(new URL(callback).origin, origin);
  assert.equal(new URL(callback).searchParams.get('auth'), 'callback');
  assert.equal(new URL(callback).hash, '');
  assert.equal(takeReturn(callback), '/?auth=callback#/preventivi/q-1');
  // Some providers decode the callback once more: a plain id survives it.
  assert.equal(takeReturn(decodeURIComponent(callback)), '/?auth=callback#/preventivi/q-1');
  for (const hash of ['', '#', '#/', '#workspace-main', '#/sconosciuta']) assert.equal(withReturn(origin + '/?auth=callback', hash), origin + '/?auth=callback');
  assert.equal(takeReturn(origin + '/?auth=callback#/clienti'), null);
  assert.equal(takeReturn(origin + '/?auth=callback&error=access_denied&return=https%3A%2F%2Fevil.example'), '/?auth=callback&error=access_denied');
});

const quote = subject => ({ id: 'q', type: 'INTERNI', rooms: [], discount: 0, totalCost: 0, subject });

test('recovered quote: applied on its own base, never over a copy changed meanwhile', () => {
  const recovery = { quote: quote('nuovo'), bases: [quoteRevision(quote('base')), quoteRevision(quote('in volo'))] };
  assert.equal(recoveryVerdict(recovery, quote('base')), 'apply');
  assert.equal(recoveryVerdict(recovery, quote('in volo')), 'apply');
  assert.equal(recoveryVerdict(recovery, quote('nuovo')), 'stored');
  assert.equal(recoveryVerdict(recovery, quote('altrove')), 'conflict');
  assert.equal(recoveryVerdict(recovery, { ...quote('base'), id: 'altro' }), 'none');
  assert.equal(recoveryVerdict({}, quote('base')), 'none');
});

test('session draft: given back only to the account that wrote it', async () => {
  const map = new Map();
  const store = { get: async key => map.get(key), put: async draft => { map.set(draft.key, draft); }, delete: async key => { map.delete(key); } };
  await saveSessionDraft('alfa', 'quote', 'q', { text: 'solo alfa' }, store);
  assert.deepEqual(await loadSessionDraft('alfa', 'quote', 'q', store), { text: 'solo alfa' });
  assert.equal(await loadSessionDraft('beta', 'quote', 'q', store), null);
  assert.equal(await loadSessionDraft('alfa', 'client', 'q', store), null);
  // A record filed under another account's key is refused as well.
  map.set(sessionDraftKey('beta', 'quote', 'q'), map.get(sessionDraftKey('alfa', 'quote', 'q')));
  assert.equal(await loadSessionDraft('beta', 'quote', 'q', store), null);
  assert.notEqual(sessionDraftKey('alfa', 'quote', 'q'), roomDraftKey('alfa', 'session', 'quote'));
  await discardSessionDraft('alfa', 'quote', 'q', store);
  assert.equal(await loadSessionDraft('alfa', 'quote', 'q', store), null);
});

test('resumed module: same instance if it still exists, a new one otherwise', () => {
  const draft = { instanceId: 'm', isNew: false, initialTitle: 'A', initialContent: '', title: 'B', content: '<p>x</p>' };
  const kept = moduleEditorReducer(initialModuleEditor([{ id: 'm', title: 'A', content: '' }]), { type: 'resume', draft });
  assert.equal(kept.draft.isNew, false);
  assert.equal(moduleEditorReducer(kept, { type: 'confirm' }).items[0].title, 'B');
  const gone = moduleEditorReducer(initialModuleEditor([]), { type: 'resume', draft });
  assert.equal(gone.draft.isNew, true);
  assert.equal(moduleEditorReducer(gone, { type: 'confirm' }).items.length, 1);
});
