const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { parseStandings, seasonLabel } = require('../lib/standings');

const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'standings.html'), 'utf8');

test('parseStandings picks the points table, not the stadium list', () => {
  const table = parseStandings(html);
  assert.equal(table.length, 4);
  assert.equal(table[0].team, 'Arsenal');
  assert.equal(table[0].points, 30);
  assert.equal(table[2].goalDifference, 2);
});

test('parseStandings keeps the row order and all columns aligned', () => {
  const table = parseStandings(html);
  assert.deepEqual(table.map((r) => r.position), [1, 2, 3, 4]);
  assert.deepEqual(table.map((r) => r.points), [30, 26, 22, 19]);
  assert.equal(table[3].played, 13);
  assert.equal(table[3].goalsFor, 18);
  assert.equal(table[3].goalDifference, -2, 'HTML minus sign entity must not leak digits');
});

test('parseStandings strips qualification markers and CSS noise from names', () => {
  const table = parseStandings(html);
  assert.ok(!table.some((r) => /mw-parser-output|\(C\)/.test(r.team)));
});

test('parseStandings returns null when the article has no league table', () => {
  assert.equal(parseStandings('<table class="wikitable"><tr><td>1</td></tr></table>'), null);
});

test('seasonLabel switches over in July', () => {
  assert.equal(seasonLabel(new Date('2026-12-04T00:00:00Z')), '2026–27');
  assert.equal(seasonLabel(new Date('2026-03-01T00:00:00Z')), '2025–26');
  assert.equal(seasonLabel(new Date('2026-07-15T00:00:00Z')), '2026–27');
});
