import test from 'node:test';
import assert from 'node:assert/strict';
import { memberView, logoRows } from '../assets/members.mjs';

test('confirmed total is independent of the consent-filtered public list', () => {
  const view = memberView([
    { Name: 'Citi', Logo: 'https://example.test/citi.png', Membership: { Name: 'Premier Member' } },
    { Name: 'No Logo Bank' },
  ]);
  assert.equal(view.count, 9);
  assert.equal(view.withLogo.length, 1);
  assert.equal(view.withoutLogo.length, 1);
  assert.equal(view.withLogo[0].Name, 'Citi');
});

test('empty or unusable public lists retain the confirmed total without inventing names', () => {
  assert.equal(memberView(null).count, 9);
  assert.deepEqual(memberView([]), { count: 9, withLogo: [], withoutLogo: [] });
  assert.equal(memberView([{ Logo: 'https://example.test/x.png' }]).withLogo.length, 0);
});

test('up to five logos stay on a single line', () => {
  assert.deepEqual(logoRows(1), [1]);
  assert.deepEqual(logoRows(3), [3]);
  assert.deepEqual(logoRows(5), [5]);
});

test('even counts spread equally across lines, maximising size per logo', () => {
  assert.deepEqual(logoRows(6), [3, 3]);
  assert.deepEqual(logoRows(8), [4, 4]);
  assert.deepEqual(logoRows(10), [5, 5]);
  assert.deepEqual(logoRows(12), [3, 3, 3, 3]);
});

test('odd counts put one fewer logo on the bottom line', () => {
  assert.deepEqual(logoRows(7), [4, 3]);
  assert.deepEqual(logoRows(9), [5, 4]);
  assert.deepEqual(logoRows(11), [4, 4, 3]);
  assert.deepEqual(logoRows(13), [5, 4, 4]);
});

test('every row stays between three and five logos', () => {
  for (let n = 6; n <= 40; n++) {
    const rows = logoRows(n);
    assert.equal(rows.reduce((a, b) => a + b, 0), n, `total for ${n}`);
    for (const size of rows) assert.ok(size >= 3 && size <= 5, `row of ${size} for ${n}`);
  }
});
