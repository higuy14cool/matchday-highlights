'use strict';

/**
 * Builds the static data files used by the GitHub Pages build. Pages cannot run
 * server.js, so the same libraries are used here to write JSON snapshots that
 * the browser reads directly.
 */

const fs = require('node:fs');
const path = require('node:path');
const { LEAGUES, fetchLeague } = require('../lib/youtube');
const { fetchStandings } = require('../lib/standings');

const OUT_DIR = path.join(__dirname, '..', 'public', 'data');
const IDS = Object.keys(LEAGUES);

function readExisting(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(OUT_DIR, name), 'utf8'));
  } catch {
    return null;
  }
}

/** An empty result usually means YouTube throttled us: keep the previous clips. */
function keepPrevious(entries, previous, key) {
  for (const id of IDS) {
    const fresh = entries[id];
    const old = previous?.[key]?.[id];
    if (!fresh) continue;
    if (!fresh.items?.length && old?.items?.length) {
      entries[id] = { ...old, stale: true, updatedAt: new Date().toISOString() };
    }
  }
  return entries;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const previousHighlights = readExisting('highlights.json');
  const previousStandings = readExisting('standings.json');
  const generatedAt = new Date().toISOString();

  const leagues = {};
  const standings = {};

  await Promise.all(
    IDS.map(async (id) => {
      try {
        const result = await fetchLeague(id);
        leagues[id] = {
          name: LEAGUES[id].name,
          short: LEAGUES[id].short,
          ...result,
          errors: result.errors || [],
        };
      } catch (err) {
        leagues[id] = {
          name: LEAGUES[id].name,
          short: LEAGUES[id].short,
          items: [],
          updatedAt: null,
          stale: false,
          error: err.message,
        };
      }
    })
  );

  await Promise.all(
    IDS.map(async (id) => {
      try {
        standings[id] = await fetchStandings(id);
      } catch (err) {
        standings[id] = { league: id, name: LEAGUES[id].name, items: [], error: err.message };
      }
    })
  );

  keepPrevious(leagues, previousHighlights, 'leagues');
  keepPrevious(standings, previousStandings, 'standings');

  fs.writeFileSync(
    path.join(OUT_DIR, 'highlights.json'),
    JSON.stringify({ generatedAt, leagues })
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'standings.json'),
    JSON.stringify({ generatedAt, standings })
  );

  for (const id of IDS) {
    console.log(`${id}: ${leagues[id].items.length} clips, ${standings[id].items?.length || 0} table rows`);
  }
  const total = IDS.reduce((sum, id) => sum + leagues[id].items.length, 0);
  if (!total) {
    console.error('No clips at all: leaving the previous snapshot in place instead.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
