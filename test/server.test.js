const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'search.html'), 'utf8');
const standingsFixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'standings.html'), 'utf8');

// The server never talks to YouTube in tests: every upstream call gets the
// same recorded search page.
const realFetch = globalThis.fetch;
// Upstream calls get the recorded page; test requests keep using the real one.
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
  if (url.includes('wikipedia.org')) {
    return Response.json({ parse: { text: standingsFixture } });
  }
  return new Response(fixture, { status: 200, headers: { 'content-type': 'text/html' } });
};

const app = require('../server');

let base;
const server = app.listen(0);

test.before(async () => {
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
  globalThis.fetch = realFetch;
});

test('GET /api/health reports the supported leagues', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.deepEqual(body.leagues.sort(), ['afc', 'laliga', 'pl', 'supercup', 'ucl', 'wc2026']);
});

test('GET /api/highlights returns parsed, de-duplicated clips', async () => {
  const res = await fetch(`${base}/api/highlights?league=pl&refresh=1`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  const group = body.leagues.pl;

  assert.equal(group.name, 'Premier League');
  assert.equal(group.error, undefined);
  // The press conference is filtered out and the two uploads of Arsenal 2-1
  // Chelsea collapse into one card.
  assert.equal(group.items.length, 1);
  const [clip] = group.items;
  assert.equal(clip.id, 'aaaaaaaaaaa');
  assert.equal(clip.official, true);
  assert.equal(clip.durationSeconds, 195);
  assert.match(clip.thumbnail, /^https:\/\/i\.ytimg\.com\//);
  assert.equal(typeof clip.publishedMinutesAgo, 'number');
  assert.ok(group.updatedAt);
});

test('GET /api/highlights rejects an unknown league', async () => {
  const res = await fetch(`${base}/api/highlights?league=seriea`);
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'unknown_league');
});

test('unknown /api routes 404 as JSON', async () => {
  const res = await fetch(`${base}/api/nope`);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'not_found');
});

test('GET /api/standings returns the parsed league table', async () => {
  const res = await fetch(`${base}/api/standings?league=pl&refresh=1`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  const group = body.standings.pl;

  assert.equal(group.name, 'Premier League');
  assert.equal(group.error, undefined);
  assert.equal(group.source, 'Wikipedia');
  assert.equal(group.items.length, 4);
  assert.deepEqual(group.items[0], {
    position: 1,
    team: 'Arsenal',
    played: 13,
    win: 9,
    draw: 3,
    loss: 1,
    goalsFor: 20,
    goalsAgainst: 10,
    goalDifference: 10,
    points: 30,
  });
  assert.equal(group.items[3].team, 'Newcastle United');
});

test('GET /api/standings rejects an unknown league', async () => {
  const res = await fetch(`${base}/api/standings?league=seriea`);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'unknown_league');
});

test('the installable app assets are served', async () => {
  const manifestRes = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);
  const manifest = await manifestRes.json();
  assert.equal(manifest.name, 'MatchDay Highlights');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'));

  const swRes = await fetch(`${base}/sw.js`);
  assert.equal(swRes.status, 200);
  assert.match(swRes.headers.get('content-type') || '', /javascript/);

  const iconRes = await fetch(`${base}/icons/icon-192.png`);
  assert.equal(iconRes.status, 200);
  assert.match(iconRes.headers.get('content-type') || '', /image\/png/);

  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /rel="manifest"/);
  assert.match(home, /name="theme-color"/);
});
