// Dictation against a fake recogniser that behaves like the real ones: Chrome, Chrome on Android, Safari, an iPhone web app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recogniserClass, startDictation, understandsLocally } from '../src/services/dictation.ts';

function setup(options = {}) {
  const made = [];
  class Fake {
    constructor() { made.push(this); this.calls = []; }
    start() { this.calls.push('start'); }
    stop() { this.calls.push('stop'); }
    abort() { this.calls.push('abort'); }
    say(resultIndex, ...results) { this.onresult({ resultIndex, results: results.map(([transcript, isFinal]) => ({ isFinal, 0: { transcript } })) }); }
  }
  const log = { text: [], interim: '', end: undefined };
  const dictation = startDictation(Fake, { onInterim: text => { log.interim = text; }, onText: text => log.text.push(text), onEnd: problem => { log.end = problem; } }, options);
  return { made, log, dictation };
}
const ANDROID = { userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile' };
const DESKTOP = { userAgent: 'Mozilla/5.0 (Windows NT 10.0)' };

test('Italian, provisional words first, each confirmed phrase once', () => {
  const { made: [mic], log, dictation } = setup(DESKTOP);
  assert.deepEqual([mic.lang, mic.continuous, mic.interimResults, mic.processLocally], ['it-IT', true, true, undefined]);
  mic.onstart();
  mic.say(0, ['ha un', false]);
  assert.equal(log.interim, 'ha un');
  mic.say(0, ['ha un cane', true]);
  mic.say(0, ['ha un cane', true], [' vuole il', false]);
  assert.deepEqual(log.text, ['ha un cane']);
  assert.equal(log.interim, 'vuole il');
  mic.say(1, ['ha un cane', true], [' vuole il bianco', true]);
  dictation.stop();
  assert.deepEqual(mic.calls, ['start', 'stop']);
  mic.onend();
  assert.deepEqual(log, { text: ['ha un cane', 'vuole il bianco'], interim: '', end: null });
});
test('Safari stops without confirming: the last words are kept', () => {
  const { made: [mic], log, dictation } = setup(DESKTOP);
  mic.onstart(); mic.say(0, ['chiavi dal portiere', false]); dictation.stop(); mic.onend();
  assert.deepEqual(log.text, ['chiavi dal portiere']);
});
test('Android listens a phrase at a time until «Ferma» or silence', () => {
  const { made, log, dictation } = setup(ANDROID);
  assert.equal(made[0].continuous, false);
  made[0].onstart(); made[0].say(0, ['prima', true]); made[0].onend();
  assert.equal(made.length, 2);
  assert.equal(log.end, undefined);
  made[1].onstart(); made[1].say(0, ['seconda', true]); dictation.stop(); made[1].onend();
  assert.deepEqual([made.length, log.text, log.end], [2, ['prima', 'seconda'], null]);

  const quiet = setup(ANDROID);
  quiet.made[0].onstart(); quiet.made[0].onerror({ error: 'no-speech' }); quiet.made[0].onend();
  assert.deepEqual([quiet.made.length, quiet.log.end], [1, null]);
});
test('each failure has its own reason', () => {
  for (const [error, problem] of [['not-allowed', 'denied'], ['audio-capture', 'no-microphone'], ['network', 'network'], ['service-not-allowed', 'unavailable'], ['language-not-supported', 'unavailable'], ['other', 'failed']]) {
    const { made: [mic], log } = setup(ANDROID);
    mic.onerror({ error }); mic.onend();
    assert.equal(log.end, problem, error);
  }
  // A web app on the iPhone: exposed, but it ends before it starts.
  for (const aborted of [true, false]) {
    const { made: [mic], log } = setup(DESKTOP);
    if (aborted) mic.onerror({ error: 'aborted' });
    mic.onend();
    assert.equal(log.end, 'unavailable');
  }
});
test('leaving the page closes the microphone and writes nothing more', () => {
  const { made: [mic], log, dictation } = setup(DESKTOP);
  mic.onstart(); mic.say(0, ['a metà', false]); dictation.cancel(); mic.onend();
  assert.deepEqual([mic.calls, log.text, log.end], [['start', 'abort'], [], undefined]);
});
test('the device is used when Italian is already there', async () => {
  assert.equal(recogniserClass({}), null);
  const Prefixed = class {};
  assert.equal(recogniserClass({ webkitSpeechRecognition: Prefixed }), Prefixed);
  assert.equal(await understandsLocally(Prefixed), false);
  for (const [state, expected] of [['available', true], ['downloadable', false], ['unavailable', false]]) assert.equal(await understandsLocally({ available: async () => state }), expected);
  assert.equal(await understandsLocally({ available: async () => { throw new Error('no'); } }), false);
  assert.equal(setup({ ...DESKTOP, local: true }).made[0].processLocally, true);
});
