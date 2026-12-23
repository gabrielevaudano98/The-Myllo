// Legal phase 1: what a customer link requires, the data agreement and the right of withdrawal in the PDF.
// The database side is proven by database/tests/0013_client_link_requirements.sql. Synthetic data only.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { build } from 'esbuild';
import { AGREEMENT_VERSION, linkCompany, linkRequirements, missingLinkProfile } from '../src/domain/clientLinkRules.ts';
import { AGREEMENT_CLAUSES_URL, agreementCopy, agreementHash } from '../src/legal/dataAgreement.ts';
import { withdrawalText } from '../src/legal/withdrawal.ts';
import { quoteSnapshot } from '../src/domain/revisionSnapshot.ts';
import { renderQuoteEmail } from '../api/_lib/emailTemplates.ts';
import { disposePdfHarness, normalize, popplerAvailable, renderPdf } from './helpers/pdfContent.mjs';

after(disposePdfHarness);
const skip = popplerAvailable ? false : 'pdftotext unavailable';
const company = { name: 'Ditta Colori', address: 'Via Roma 1', city: 'Torino', vat: '01234567890', email: 'info@ditta.example' };

test('customer link: complete profile, accepted agreement and private/company choice, or no link', () => {
  assert.equal(linkRequirements(company, { clientKind: 'consumer' }, true), null);
  assert.equal(linkRequirements(company, { clientKind: 'business' }, true), null);
  assert.deepEqual(linkRequirements(company, {}, true), { profile: [], clientKind: true, agreement: false });
  assert.deepEqual(linkRequirements(company, { clientKind: 'consumer' }, false), { profile: [], clientKind: false, agreement: true });
  assert.deepEqual(missingLinkProfile({ name: ' ', email: 'no' }), ['nome', 'indirizzo', 'partita IVA', 'email']);
  assert.deepEqual(linkCompany(company), { name: 'Ditta Colori', address: 'Via Roma 1, Torino', vat: '01234567890', email: 'info@ditta.example' });
  assert.equal(quoteSnapshot({ id: 'q', type: 'GENERICA', clientKind: 'consumer' }).clientKind, 'consumer', 'the sent revision keeps the choice');
});

test('data agreement: stable fingerprint, copy with who, when, version and text', async () => {
  const hash = await agreementHash();
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(await agreementHash(), hash);
  // The wording changed? Give it a new AGREEMENT_VERSION, then update this line: acceptances refer to it.
  assert.equal(`${AGREEMENT_VERSION} ${hash.slice(0, 16)}`, 'dpa-2026-12-bozza-1 62207aa948c4cce9');
  const copy = agreementCopy({ version: AGREEMENT_VERSION, acceptedAt: '2026-12-22T21:30:00Z', acceptedBy: 'user-1', textSha256: hash, controller: linkCompany(company) });
  for (const part of ['BOZZA PER PROVE INTERNE', AGREEMENT_CLAUSES_URL, 'Ditta Colori, Via Roma 1, Torino', '22 dicembre 2026', '22:30', 'user-1', AGREEMENT_VERSION, hash]) assert.ok(copy.includes(part), part);
});

test('agreements adapter: current version only, owner RPC arguments, missing migration recognised', async () => {
  const built = await build({
    stdin: { contents: "export * from '../src/services/remote/agreements.ts';", resolveDir: new URL('.', import.meta.url).pathname, loader: 'ts' },
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stub-neon', setup(b) {
      b.onResolve({ filter: /integrations\/neon\/client$/ }, () => ({ path: 'stub', namespace: 'test' }));
      b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const dataApi = {};', loader: 'js' }));
    } }],
  });
  const { createAgreementsApi, isAgreementsUnavailable } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
  const row = { version: AGREEMENT_VERSION, accepted_at: '2026-12-22T21:30:00Z', accepted_by: 'u', text_sha256: 'a'.repeat(64), controller: linkCompany(company) };
  const filters = []; const calls = [];
  let answer = { data: [row], error: null };
  const query = { eq(column, value) { filters.push([column, value]); return this; }, then(resolve) { resolve(answer); } };
  const api = createAgreementsApi({ from: () => ({ select: () => query }), rpc: async (fn, args) => { calls.push([fn, args]); return { data: row, error: null }; } });
  assert.equal((await api.current('w')).controller.name, 'Ditta Colori');
  assert.deepEqual(filters, [['workspace_id', 'w'], ['version', AGREEMENT_VERSION]]);
  answer = { data: [], error: null };
  assert.equal(await api.current('w'), null);
  answer = { data: null, error: { code: 'PGRST205' }, status: 404 };
  await assert.rejects(api.current('w'), error => isAgreementsUnavailable(error));
  await api.accept('w', linkCompany(company), 'b'.repeat(64));
  assert.deepEqual(calls, [['myllo_accept_agreement', { p_workspace_id: 'w', p_version: AGREEMENT_VERSION, p_text_sha256: 'b'.repeat(64), p_controller: linkCompany(company) }]]);
});

test('email with the link: view only, says where the privacy notice is', () => {
  const mail = renderQuoteEmail({ brand: { name: 'Ditta Colori' }, quoteNumber: '45', shareUrl: 'https://myllo.example/c/#t' });
  for (const body of [mail.text, mail.html]) {
    assert.match(body, /informativa sulla privacy/);
    assert.doesNotMatch(body, /rispondere da qui/);
  }
});

const doc = patch => ({ id: 'legal', quoteNumber: '45', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 0, subject: 'Prova', customModules: [],
  workItems: [{ id: 'w', name: 'Tinteggiatura', price: 100, qty: 1, billing: 'fixed' }], ...patch });
const pages = async (t, patch) => {
  const pdf = await renderPdf({ quote: doc(patch), client: { name: 'Cliente Sintetico' }, settings: company, options: { translate: false } });
  t.after(pdf.dispose);
  return { count: pdf.pageCount, text: normalize(pdf.text), last: normalize(pdf.pages.at(-1)), first: normalize(pdf.pages[0]) };
};

test('PDF: withdrawal page only for a private customer; older documents unchanged', { skip }, async t => {
  const before = await pages(t, {});
  assert.doesNotMatch(before.text, /recesso|informativa/i);
  const business = await pages(t, { clientKind: 'business' });
  assert.equal(business.count, before.count);
  assert.match(business.text, /informativa sulla privacy/);
  assert.doesNotMatch(business.text, /recesso/i);
  const consumer = await pages(t, { clientKind: 'consumer' });
  assert.equal(consumer.count, before.count + 1, 'the withdrawal information fits one page');
  assert.match(consumer.first, /Prima di firmare leggi le informazioni sul diritto di recesso/);
  for (const part of ['Diritto di recesso', 'entro 14 giorni', 'Modulo di recesso', 'preventivo n. 45', 'Ditta Colori, Via Roma 1, Torino, info@ditta.example', 'Chiedo espressamente che i lavori inizino']) {
    assert.ok(consumer.last.includes(part), part);
  }
});

test('PDF: English withdrawal text for every language other than Italian', { skip }, async t => {
  for (const pdfLanguage of ['en', 'de']) {
    const { last } = await pages(t, { clientKind: 'consumer', pdfLanguage });
    assert.match(last, /Right of withdrawal/);
    assert.match(last, /Withdrawal form/);
  }
  const it = withdrawalText('it', company, '1'); const en = withdrawalText('en', company, '1');
  assert.equal(it.paragraphs.length, en.paragraphs.length);
  assert.equal(it.formFields.length, en.formFields.length);
});
