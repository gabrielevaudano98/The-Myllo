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
