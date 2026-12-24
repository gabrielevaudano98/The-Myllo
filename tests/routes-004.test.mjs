import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  backTarget, defaultSection, destinationLabel, documentTitle, formatRoute, isSectionRoot, nextSection, parseHash,
} from '../src/navigation/routes.ts';

const catalog = { name: 'catalog' };
const pdfStyle = { name: 'pdf-style' };
const importExport = { name: 'import-export' };
const invite = { name: 'invite', token: 'aB-_9/é' };

test('0.0.4 routes round-trip through their hash', () => {
  for (const route of [catalog, pdfStyle, importExport, invite]) assert.deepEqual(parseHash(formatRoute(route)), route);
  assert.equal(formatRoute(catalog), '#/impostazioni/catalogo');
  assert.equal(formatRoute(pdfStyle), '#/impostazioni/aspetto-pdf');
  assert.equal(formatRoute(importExport), '#/impostazioni/importa-esporta');
});

test('the invite address without its token is still the invite screen; extra segments are not a screen', () => {
  assert.deepEqual(parseHash('#/invito'), { name: 'invite', token: '' });
  assert.equal(formatRoute({ name: 'invite', token: '' }), '#/invito');
  for (const hash of ['#/invito/a/b', '#/impostazioni/catalogo/x', '#/impostazioni/importa-esporta/x']) {
    assert.deepEqual(parseHash(hash), { name: 'not-found' }, hash);
  }
});

test('settings children live under the settings tab and go back to it on a direct link', () => {
  for (const route of [catalog, pdfStyle, importExport]) {
    assert.equal(defaultSection(route), 'settings');
    assert.equal(nextSection(route, 'home'), 'settings');
    assert.equal(isSectionRoot(route), false);
    assert.deepEqual(backTarget(route, null), { route: { name: 'settings' }, viaHistory: false });
  }
  assert.equal(defaultSection(invite), 'home');
  assert.deepEqual(backTarget(invite, null), { route: { name: 'home' }, viaHistory: false });
});

test('labels and titles are Italian and never contain the invite token', () => {
  assert.equal(destinationLabel(catalog), 'I miei prezzi');
  assert.equal(documentTitle(importExport), 'Importa, esporta e privacy · Myllo');
  assert.equal(documentTitle(invite), 'Invito · Myllo');
});

test('placeholder screens have one H1 and are not linked from navigation', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  for (const page of ['CatalogScreen', 'InviteScreen', 'ImportExportScreen']) {
    assert.equal(read(`src/pages/${page}.tsx`).match(/<h1[\s>]/g)?.length, 1, page);
  }
  for (const file of ['src/components/AppNav.tsx', 'src/components/Header.tsx']) {
    assert.doesNotMatch(read(file), /catalog|invite|import-export/, file);
  }
});
