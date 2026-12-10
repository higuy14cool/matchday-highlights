# MatchDay Highlights

One feed for Premier League, La Liga, UEFA Champions League and AFC Asian Cup match highlights, plus the 2019 and latest UEFA Super Cup finals and the extended highlights of the 2026 FIFA World Cup.

MatchDay collects recent highlights posted on YouTube by the competitions, the
clubs and the broadcasters, then plays them in the official YouTube embed
player. Nothing is downloaded or re-hosted.

## Run it

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # same, restarts on file changes
npm test           # unit + API tests (no network needed)
```

Node 18 or newer (uses the built-in `fetch`). No API key, no configuration.

## Deploy it

Two shapes, same UI:

- **GitHub Pages** (public URL, no server): `npm run build:pages` runs
  `scripts/snapshot.js`, writes `public/data/{highlights,standings}.json` and
  copies the site to `docs/`, which Pages publishes from `main`. The browser
  tries `/api/*` first and falls back to those snapshots, so the same files
  also work opened from disk. Clips and tables are as fresh as the last build:
  re-run the command and push to refresh them.
- **Node server** (live refresh on demand): `server.js` fetches at request time
  and caches for 10/30 minutes.

- **GitHub Pages**: *Settings → Pages → Source: Deploy from a branch, `main` /
  `/docs`*. Rebuild with `npm run build:pages` and push when you want fresher
  clips.
- **Render**: *New → Blueprint*, pick this repository and apply. `render.yaml`
  sets the free plan, `npm ci --omit=dev`, `npm start` and a `/api/health`
  check; the first build takes a couple of minutes and free instances sleep
  after a while idle.
- **Docker** (anywhere with a daemon):
  ```bash
  docker build -t matchday .
  docker run -p 3000:3000 matchday
  ```
- **Any Node host**: `npm ci --omit=dev && PORT=3000 npm start`. The server
  reads `PORT` from the environment.

## What you get

- **Four competitions**: Premier League, La Liga, Champions League and the AFC
  Asian Cup, plus an "All" tab sorted by recency. The Asian Cup feed mixes the
  qualifiers with the finals: it is a knockout cup played every few years, so
  the latest edition stays until the next one, and it has no league table.
- **World Cup 2026 tab**: the extended (~10-minute) highlights of the 2026
  FIFA World Cup finals matches, searched stage by stage and group by group
  (the ~2-minute short cuts, other editions, youth tournaments, qualifiers and
  goal compilations are left out). Only FIFA's own uploads are kept — regional
  broadcasters' extended cuts are usually blocked outside their home country;
  the tab also links to FIFA's own World Cup 2026 page on fifa.com. It is a
  tournament played once every four years, so it has no table and stays out of
  the "All" feed.
- **Installable app (PWA)**: tap **Install app** (or your browser's
  "Add to Home screen") to put MatchDay on the home screen with its own icon.
  It opens full-screen like a native app and keeps working offline from the
  last loaded clips and tables (`sw.js` + `manifest.webmanifest`).
- **UEFA Super Cup tab**: the two finals you asked for — Istanbul 2019
  (Liverpool 2-2 Chelsea, 5-4 on penalties) and the most recent edition. A single
  match each August, so it has no table and stays out of the "All" feed; the
  latest edition is picked automatically once August passes.
- **Search** by team, competition or channel.
- **Official channels only** toggle to hide fan re-uploads and foreign-language
  broadcaster cuts.
- **Watch inside the app**: clicking a card opens an in-page theatre at the top
  of the feed with the official YouTube embed, "Next clip" and a close button
  (Esc works too). You never leave for YouTube unless you press "Open on
  YouTube"; a compact card stays highlighted as "now playing".
- **League stats**: tables for all three competitions (position, played, W/D/L,
  goals, goal difference, points, European/relegation zones) with a short
  summary per league, collapsible and capped in height.
- **Fresh clips and new badges**: the feed checks YouTube again every 3 minutes
  while the tab is visible, marks unseen clips "NEW" (tracked in
  `localStorage`), and shows "Updated 2m ago". Stats re-check every 30 minutes.

## How it works

`lib/youtube.js` requests YouTube's public search results page for two queries
per competition and reads the `ytInitialData` JSON embedded in the HTML. It
keeps only entries that look like highlights (title keywords, 90 s – 30 min
duration, published within 60 days, relevant to the league, not a press
conference/preview/full match), merges the same match when several channels
upload it, and caches each league for 10 minutes.

`server.js` exposes a tiny JSON API and serves the static UI in `public/`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Liveness plus supported league ids |
| `GET /api/highlights?league=all\|pl\|laliga\|ucl` | Cached clips per league |
| `GET /api/highlights?...&refresh=1` | Bypass the 10-minute cache |
| `GET /api/standings?league=all\|pl\|laliga\|ucl` | League tables (30-minute cache) |

Each clip: `id`, `title`, `channel`, `channelId`, `duration`,
`durationSeconds`, `published`, `publishedMinutesAgo`, `thumbnail`, `url`,
`official`.

Standings come from the current-season Wikipedia pages via the MediaWiki
`action=parse` API, parsed into rows by `lib/standings.js` and cached for 30
minutes with a stale copy kept for when the page is unreachable.

## Good to know

- YouTube's page markup changes from time to time; if a league suddenly returns
  no clips, `collectVideoRenderers` / `parseInitialData` in `lib/youtube.js` are
  the parts to check.
- Scraping public search pages is a grey area under YouTube's Terms of Service.
  For anything beyond personal use, switch to the official YouTube Data API
  (`search.list`) — same data, different plumbing — or ask each rights holder.
- Highlights are geo-restricted by the uploader in some countries, and the
  embed player honours that. Only clips with embedding enabled will play.
- Embedding does not bypass rights: if the rights holder disables the embed or
  geo-blocks your country, the player shows YouTube's message instead. The
  "Open on YouTube" link is the fallback.
- Nothing is stored: no accounts, no database, no analytics. Only the ids of
  clips you have already seen are kept in your browser's `localStorage`. The cache is a `Map`
  in memory and disappears when the server stops.
