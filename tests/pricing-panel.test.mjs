// #59 slot quote-pricing: PricingPanel / PricingSummary render the states the mounting package needs
// (0.0.3 default, 10% with deposit, forfettario with an optional row, error, read-only) with the
// amounts and labels computed by the shared domain, never by the component.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const out = await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { PricingPanel, PricingSummary, pricingSummaryLine } from '../src/components/PricingPanel.tsx';
      import { quotePricing } from '../src/domain/quote.ts';
      import { pricingTotals } from '../src/domain/pricing.ts';
      export const render = (quote, props = {}) => {
        const totals = pricingTotals(quotePricing(quote), quote.pricing);
        const value = quote.pricing ?? { vat: { mode: 'esclusa' } };
        return {
          totals, line: pricingSummaryLine(value, totals),
          panel: renderToStaticMarkup(createElement(PricingPanel, { value, totals, defaults: { vat: { mode: 'esclusa' } }, onChange: () => {}, defaultOpen: true, ...props })),
          summary: renderToStaticMarkup(createElement(PricingSummary, { totals, onOpen: () => {} })),
        };
      };
      export const empty = () => renderToStaticMarkup(createElement(PricingSummary, { totals: null }));
    `,
    resolveDir: new URL('.', import.meta.url).pathname, loader: 'tsx',
  },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.css': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime', 'lucide-react'],
});
// Written next to the sources so bare imports (react) resolve from node_modules.
const { writeFileSync, rmSync } = await import('node:fs');
const file = new URL('./.pricing-panel.bundle.mjs', import.meta.url);
writeFileSync(file, out.outputFiles[0].text);
const { render, empty } = await import(file.href).finally(() => rmSync(file, { force: true }));
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, '’').replace(/\s+/g, ' ').replace(/[\u00a0\u202f]/g, ' ');

const items = [
  { id: 'a', name: 'Rasatura', price: 11.35, qty: 61.4, billing: 'per_sqm' },
  { id: 'o', name: 'Effetto cemento', price: 18, qty: 20, billing: 'per_sqm', optional: true },
];
const quote = (patch = {}) => ({ id: 'q', type: 'GENERICA', date: '20/12/2026', discount: 0, totalCost: 0, workItems: items.slice(0, 1), ...patch });

test('0.0.3 default: «Totale netto», «Importi IVA esclusa», nothing else', () => {
  const r = render(quote());
  assert.match(text(r.panel), /Totale netto 696,89 €/);
  assert.match(text(r.panel), /Importi IVA esclusa/);
  assert.doesNotMatch(text(r.panel), /Totale IVA|Acconto alla conferma \(\d|Saldo a fine lavori \d/);
  assert.equal(r.line, 'IVA esclusa');
  assert.match(text(r.summary), /Totale netto 696,89 € IVA esclusa/);
});

test('10% with 30% deposit: imponibile, IVA, total, acconto and saldo from the domain', () => {
  const r = render(quote({ pricing: { vat: { mode: 'rate', ratePct: 10 }, payment: { depositPct: 30 }, validityDays: 30 } }));
  const t = text(r.panel);
  assert.match(t, /Imponibile 696,89 € IVA 10% 69,69 € Totale IVA inclusa 766,58 €/);
  assert.match(t, /Acconto alla conferma \(30%\) 229,97 € Saldo a fine lavori 536,61 €/);
  assert.equal(r.totals.depositCents + r.totals.balanceCents, r.totals.grossCents);
  assert.match(t, /Valido fino al 19 gennaio 2027/);
  assert.equal(r.line.replace(/[\u00a0\u202f]/g, ' '), 'IVA 10% inclusa · acconto 229,97 € · validità 30 giorni');
  assert.match(t, /229,97 € subito, 536,61 € a fine lavori/);
});

test('forfettario with an optional row: legal wording, commercialista hint, optional amount apart', () => {
  const r = render(quote({ workItems: items, pricing: { vat: { mode: 'forfettario' } } }));
  const t = text(r.panel);
  assert.match(t, /Totale 696,89 €/);
  assert.match(t, /regime forfettario/);
  assert.match(t, /Verifica la dicitura con il tuo commercialista/);
  assert.match(t, /Lavorazioni facoltative: 360,00 €, non comprese nel totale/);
});

test('VAT, discount, deposit and validity are always in view; an error on the rounding opens it; read-only disables every block', () => {
  const closed = render(quote({ pricing: { vat: { mode: 'esclusa' } } }), { defaultOpen: false });
  assert.match(closed.panel, /aria-expanded="false"/);
  for (const label of ['IVA', 'Sconto', 'Acconto alla conferma', 'Validità dell’offerta', 'Arrotondamento e rate']) assert.ok(text(closed.panel).includes(label), label);
  assert.match(closed.panel, /<div id="[^"]*" hidden="" class="pricing__body"/, 'the other options stay hidden');
  const r = render(quote({ pricing: { vat: { mode: 'rate', ratePct: 0 } } }), { defaultOpen: false, errors: { vat: 'Inserisci un’aliquota IVA maggiore di 0 e fino a 100.' } });
  const rounding = render(quote({ pricing: { vat: { mode: 'esclusa' } } }), { defaultOpen: false, errors: { rounding: 'Cifra troppo alta.' } });
  assert.match(rounding.panel, /aria-expanded="true"/);
  assert.match(text(rounding.panel), /Cifra troppo alta/);
  const deposit = render(quote({ pricing: { vat: { mode: 'esclusa' } } }), { defaultOpen: false, errors: { deposit: 'Acconto troppo alto.' } });
  assert.match(deposit.panel, /aria-expanded="false"/);
  assert.match(text(deposit.panel), /Acconto troppo alto/);
  assert.match(text(r.panel), /Inserisci un’aliquota IVA maggiore di 0/);
  const ro = render(quote({ pricing: { vat: { mode: 'esclusa' } } }), { readOnly: true });
  assert.equal((ro.panel.match(/<fieldset[^>]*disabled/g) ?? []).length, 6);
  assert.equal(empty(), '');
});
