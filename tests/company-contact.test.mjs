import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeContactLine, companyFooterLines, companyHeaderLines, missingCompanyProfile } from '../src/domain/companyContact.ts';

const all = { name: 'Acme Test', website: 'https://acme.test', email: 'a@acme.test', phone: '+39 000', address: 'Via Test 1', city: 'Torino', vat: '123' };

test('only email / only phone / no data / all data', () => {
  assert.equal(composeContactLine({ email: 'a@acme.test' }), 'a@acme.test');
  assert.equal(composeContactLine({ phone: '+39 000' }), '+39 000');
  assert.equal(composeContactLine({ email: '  ', phone: '' }), '');
  assert.equal(composeContactLine({}), '');
  assert.equal(composeContactLine(all), 'a@acme.test  ·  +39 000');
  for (const s of [{ email: 'a@x.t' }, { phone: '1' }, {}, all]) {
    const line = composeContactLine(s);
    assert.ok(!/^\s*·|·\s*$/.test(line));
    assert.ok(!/Tel\./.test(line));
  }
});

test('footer and header lines omit empty values', () => {
  assert.deepEqual(companyFooterLines({}), { name: '', website: '', contacts: '' });
  assert.equal(companyFooterLines(all).website, 'acme.test');
  assert.deepEqual(companyHeaderLines({}), []);
  assert.deepEqual(companyHeaderLines(all), ['Via Test 1', 'Torino', 'P.IVA: 123']);
  assert.deepEqual(companyHeaderLines({ vat: '  ' }), []);
});

test('missing profile detection drives the Completa profilo action', () => {
  assert.deepEqual(missingCompanyProfile({}), ['nome azienda', 'email o telefono']);
  assert.deepEqual(missingCompanyProfile({ name: 'A', phone: '1' }), []);
  assert.deepEqual(missingCompanyProfile(all), []);
});
