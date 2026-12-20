import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSettings, sectionErrors, sectionEdits } from '../src/domain/settingsValidation.ts';

test('empty optional fields are valid, name is required once edited', () => {
  assert.deepEqual(validateSettings({ email: '', vat: '', website: '' }), {});
  assert.match(validateSettings({ name: '  ' }).name, /ragione sociale/);
  assert.equal(validateSettings({}).name, undefined);
});
test('email, vat, cf, phone, website are checked with specific messages', () => {
  const errors = validateSettings({ email: 'a@b', vat: '123', cf: 'x', phone: 'abc', website: 'ftp://x.it' });
  for (const key of ['email', 'vat', 'cf', 'phone', 'website']) assert.ok(errors[key], key);
  assert.deepEqual(validateSettings({ email: 'info@example.it', vat: 'IT 01234567890', cf: 'RSSMRA80A01H501U', phone: '+39 333 1234567', website: 'example.it' }), {});
});
test('section helpers isolate keys', () => {
  assert.deepEqual(sectionEdits('pdf', { name: 'a', website: 'b' }), { website: 'b' });
  assert.equal(sectionErrors('pdf', { vat: '1', website: 'x y' }).vat, undefined);
  assert.ok(sectionErrors('pdf', { website: 'x y' }).website);
});
test('logo edit is validated, belongs to the company section, null (removal) is valid', async () => {
  const { COMPANY_KEYS } = await import('../src/domain/settingsValidation.ts');
  assert.ok(COMPANY_KEYS.includes('logo'));
  assert.equal(validateSettings({ logo: null }).logo, undefined);
  assert.ok(validateSettings({ logo: { dataUrl: 'data:image/svg+xml;base64,AAAA', width: 10, height: 10, mime: 'image/png' } }).logo);
  assert.ok(sectionErrors('company', { logo: { dataUrl: 'x', width: 1, height: 1, mime: 'image/png' } }).logo);
  assert.equal(sectionErrors('pdf', { logo: { dataUrl: 'x', width: 1, height: 1, mime: 'image/png' } }).logo, undefined);
  assert.deepEqual(sectionEdits('company', { logo: null, website: 'b' }), { logo: null });
});
