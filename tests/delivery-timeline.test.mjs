// #60 slot quote-delivery: the unmounted DeliveryTimeline renders the trade words, never provider jargon.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { writeFileSync, rmSync } from 'node:fs';

const out = await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { DeliveryTimeline } from '../src/components/DeliveryTimeline.tsx';
      export const render = props => renderToStaticMarkup(createElement(DeliveryTimeline, props));
    `,
    resolveDir: new URL('.', import.meta.url).pathname, loader: 'tsx',
  },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.css': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react'],
});
const file = new URL('./.delivery-timeline.bundle.mjs', import.meta.url);
writeFileSync(file, out.outputFiles[0].text);
const { render } = await import(file.href).finally(() => rmSync(file, { force: true }));
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const event = (id, state, extra) => ({ id, to: 'mario@…', at: '2026-12-12T09:14:00Z', state, ...extra });

test('nothing without sends', () => {
  assert.equal(render({ events: null }), '');
  assert.equal(render({ events: [] }), '');
});

test('each state with its time in Italian, actions only when the last send failed', () => {
  const failed = text(render({ events: [event('1', 'bounced', { reason: 'indirizzo inesistente', outcomeAt: '2026-12-12T09:15:00Z' }), event('2', 'delivered'), event('3', 'sending'), event('4', 'failed')], onFixEmail() {}, onResend() {} }));
  for (const word of ['A mario@…', '10:14', '10:15', 'Tornata indietro : indirizzo inesistente', 'Consegnata', 'In consegna', 'Non consegnata', 'Correggi email', 'Invia di nuovo']) {
    assert.ok(failed.replace(/ +:/g, ' :').includes(word) || failed.includes(word.replace(' :', ':')), word);
  }
  assert.doesNotMatch(failed, /bounce|webhook|delivered/i);
  assert.doesNotMatch(text(render({ events: [event('2', 'delivered'), event('1', 'bounced')], onResend() {} })), /Invia di nuovo/);
});
