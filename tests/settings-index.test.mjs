import test from 'node:test';
import assert from 'node:assert/strict';
import { missingCompanyData, searchSettings, settingsIndex, termsSummary } from '../src/components/SettingsPageEntries.ts';
import { formatRoute, parseHash } from '../src/navigation/routes.ts';

const company = { name: 'Bottega sintetica', vat: '00000000000', cf: '', address: 'Via Esempio 1', city: '', email: 'info@example.invalid', phone: '', website: '', disclaimer: '', footnote: '' };
const index = (settings = company, extra = {}) => settingsIndex({ settings, theme: 'light', collaborators: { count: 1, invites: 0, owner: true }, ...extra });
const entries = groups => groups.flatMap(group => group.entries);
const entry = (groups, id) => entries(groups).find(item => item.id === id);
const titles = query => searchSettings(index(), query).map(match => match.title);

test('every entry opens a real address, once', () => {
  const hashes = entries(index()).map(item => formatRoute(item.route));
  assert.equal(new Set(hashes).size, hashes.length);
  for (const item of entries(index())) assert.deepEqual(parseHash(formatRoute(item.route)), item.route);
});

test('company: names what is missing, then shows the name', () => {
  assert.deepEqual(missingCompanyData(company), []);
  assert.equal(entry(index(), 'azienda').summary, 'Bottega sintetica');
  const empty = { ...company, vat: '', address: ' ' };
  assert.equal(entry(index(empty), 'azienda').summary, 'Mancano partita IVA e indirizzo');
  assert.equal(entry(index(empty), 'azienda').incomplete, true);
  assert.deepEqual(missingCompanyData({ ...empty, cf: 'X', address: 'Via' }), []);
});

test('terms and replies are told in one line', () => {
  assert.equal(termsSummary(undefined), 'Non impostate: prezzi IVA esclusa');
  assert.equal(termsSummary({ vat: { mode: 'rate', ratePct: 10 }, validityDays: 30, payment: { depositPct: 40 } }), 'IVA 10% · valido 30 giorni · acconto 40%');
  assert.equal(entry(index(), 'email').summary, 'Arrivano a info@example.invalid');
  assert.equal(entry(index({ ...company, replyTo: 'ufficio@example.invalid' }), 'email').summary, 'Arrivano a ufficio@example.invalid');
});

test('collaborators: always listed, found by everyday words, with people and pending invitations', () => {
  const summary = collaborators => entry(index(company, { collaborators }), 'collaboratori').summary;
  assert.equal(summary({ count: 1, invites: 0, owner: true }), 'Invita chi lavora con te');
  assert.equal(summary({ count: 3, invites: 1, owner: true }), '3 persone · 1 invito in attesa');
  for (const word of ['dipendenti', 'invita', 'ruoli']) assert.equal(titles(word)[0], 'Collaboratori');
});

test('what a person cannot use is neither asked nor found', () => {
  assert.equal(entry(index({ ...company, vat: '' }, { readOnly: true }), 'azienda').incomplete, false);
  assert.deepEqual(titles('cambia impresa'), []);
  assert.equal(searchSettings(index(company, { severalWorkspaces: true }), 'cambia impresa')[0].title, 'Cambia impresa');
});

test('search: accents, everyday words, several words; names before synonyms', () => {
  assert.deepEqual(titles('  '), []);
  assert.deepEqual(titles('zzz'), []);
  assert.equal(titles('listino')[0], 'I miei prezzi');
  assert.equal(titles('logout')[0], 'Esci dall’account');
  assert.equal(titles('cestino')[0], 'Eliminati');
  assert.equal(titles('PARTITA iva')[0], 'Partita IVA');
  assert.equal(titles('validita')[0], titles('validità')[0]);
  assert.equal(searchSettings(index(), 'logo')[0].target, 'settings-logo');
  assert.equal(titles('iva')[0], 'IVA, validità e acconto');
});

test('look of the PDF: tells the current choices and is found by everyday words', () => {
  const summary = pdfStyle => entry(index({ ...company, pdfStyle }), 'aspetto-pdf').summary;
  assert.equal(summary(undefined), 'Template Classico · Petrolio');
  assert.equal(summary({ template: 'fascia', color: '#123456', font: 'moderno', logoSize: 'm' }), 'Template Moderno · Il tuo colore');
  assert.equal(titles('grafica')[0], 'Aspetto del PDF');
  assert.equal(searchSettings(index(), 'font')[0].entry.id, 'aspetto-pdf');
});

test('every field reached by the search has its own target', () => {
  assert.equal(searchSettings(index(), 'caparra')[0].target, 'settings-depositPct');
  assert.equal(searchSettings(index(), 'scadenza')[0].target, 'settings-validityDays');
});
