import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commonWorkRow, EXTERNAL_WORKS, OTHER_WORKS, worksToOffer } from '../src/domain/commonWorks.ts';
import { addOneOpening, openingCount, removeOneOpening } from '../src/domain/openingCounts.ts';

test('a frequent work never carries a price and takes the surface only when per m²', () => {
  for (const work of [...EXTERNAL_WORKS, ...OTHER_WORKS]) assert.equal(commonWorkRow(work, 40).price, 0);
  assert.equal(commonWorkRow({ name: 'Rasatura', billing: 'per_sqm' }, 40).qty, 40);
  assert.equal(commonWorkRow({ name: 'Ponteggio', billing: 'fixed' }, 40).qty, 1);
  assert.equal(commonWorkRow({ name: 'Rasatura', billing: 'per_sqm' }, 0).qty, 1);
});

test('works already in the quote are not offered again', () => {
  const offered = worksToOffer(EXTERNAL_WORKS, [{ name: ' ponteggio ' }]).map(work => work.name);
  assert.equal(offered.includes('Ponteggio'), false);
  assert.equal(offered.length, EXTERNAL_WORKS.length - 1);
});

test('door and window counters add to the usual size and remove one at a time', () => {
  let openings = addOneOpening([], 'door', 'a');
  openings = addOneOpening(openings, 'door', 'b');
  assert.equal(openings.length, 1);
  assert.equal(openingCount(openings, 'door'), 2);
  const custom = [{ ...openings[0], id: 'c', width: 2, count: 1 }];
  assert.equal(addOneOpening(custom, 'door', 'd').length, 2);
  openings = removeOneOpening(openings, 'door');
  assert.equal(openingCount(openings, 'door'), 1);
  assert.deepEqual(removeOneOpening(openings, 'door'), []);
});
