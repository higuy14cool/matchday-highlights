'use strict';

const SEEN_KEY = 'matchday:seen';
// On a static host (GitHub Pages) there is no /api: the same shapes are read
// from snapshots written by scripts/snapshot.js.
const SNAPSHOT = { highlights: 'data/highlights.json', standings: 'data/standings.json' };

async function fetchJSON(apiPath, snapshotPath) {
  try {
    const res = await fetch(apiPath, { headers: { Accept: 'application/json' } });
    if (res.ok) return res.json();
  } catch {
    /* no server here: fall through to the snapshot */
  }
  const res = await fetch(`${snapshotPath}?v=${Date.now()}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`data unavailable (${res.status})`);
  return res.json();
}
const AUTO_REFRESH_MS = 3 * 60 * 1000;

const state = {
  data: null,
  standings: null,
  league: 'all',
  query: '',
  officialOnly: false,
  loading: false,
  statsLoading: false,
  statsOpen: true,
  playing: null,
  newIds: new Set(),
};

const el = {
  tabs: document.getElementById('tabs'),
  grid: document.getElementById('grid'),
  status: document.getElementById('status'),
  empty: document.getElementById('empty'),
  emptyText: document.getElementById('emptyText'),
  count: document.getElementById('count'),
  search: document.getElementById('search'),
  officialOnly: document.getElementById('officialOnly'),
  refresh: document.getElementById('refresh'),
  updated: document.getElementById('updated'),
  stage: document.getElementById('stage'),
  frame: document.getElementById('stageFrame'),
  stageTitle: document.getElementById('stageTitle'),
  stageSub: document.getElementById('stageSub'),
  stageLink: document.getElementById('stageLink'),
  stageClose: document.getElementById('stageClose'),
  stageNext: document.getElementById('stageNext'),
  stats: document.getElementById('stats'),
  statsTitle: document.getElementById('statsTitle'),
  statsSource: document.getElementById('statsSource'),
  statsToggle: document.getElementById('statsToggle'),
  statChips: document.getElementById('statChips'),
  statsBody: document.getElementById('statsBody'),
  install: document.getElementById('install'),
  installTip: document.getElementById('installTip'),
  installTipText: document.getElementById('installTipText'),
  installTipClose: document.getElementById('installTipClose'),
};

const LEAGUE_ORDER = ['pl', 'laliga', 'ucl', 'wc2026', 'afc', 'supercup'];
const LEAGUE_SHORT = {
  pl: 'Premier League', laliga: 'La Liga', ucl: 'Champions League',
  afc: 'AFC Asian Cup', supercup: 'UEFA Super Cup', wc2026: 'World Cup 2026',
};
const LEAGUE_BADGE = { pl: 'PL', laliga: 'LaLiga', ucl: 'UCL', afc: 'AFC', supercup: 'SC', wc2026: 'WC' };
// Knockout competitions and single finals have no league table to show.
const CUP_LEAGUES = new Set(['afc', 'supercup', 'wc2026']);
const CUP_LABEL = { afc: 'Knockout cup · qualifiers and finals', supercup: 'Two finals · 2019 and the latest', wc2026: 'Every match · extended highlights' };
const CUP_NOTE = {
  afc: 'The AFC Asian Cup is a knockout tournament, so there is no league table — the highlights above run from the qualifiers to the finals.',
  supercup: 'The UEFA Super Cup is a single match each August, so there is no table — this tab carries the 2019 final in Istanbul and the most recent one.',
  wc2026: 'The 2026 World Cup is a tournament, not a league, so there is no table — this tab carries only FIFA\'s own extended highlights (regional broadcasters\' clips are often blocked in other countries). FIFA\'s site itself: <a href="https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026" target="_blank" rel="noopener">fifa.com World Cup 2026</a>.',
};
// Single finals (and the one-off World Cup) stay out of the "All" feed,
// which is for the weekly competitions.
const STANDALONE_LEAGUES = new Set(['supercup', 'wc2026']);

const normalize = (text) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function relativeTime(minutes) {
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${Math.round(minutes)}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / (60 * 24))}d ago`;
}

function clock(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function skeletons(n = 8) {
  return Array.from({ length: n }, () =>
    '<div class="skeleton"><div class="sk-thumb"></div><div class="sk-line"></div><div class="sk-line short"></div></div>'
  ).join('');
}

function allClips() {
  if (!state.data) return [];
  return LEAGUE_ORDER.flatMap((id) =>
    (state.data.leagues[id]?.items || []).map((video) => ({ ...video, leagueId: id, leagueShort: LEAGUE_SHORT[id], leagueBadge: LEAGUE_BADGE[id] }))
  );
}

function visibleItems() {
  let items = allClips();
  if (state.league !== 'all') items = items.filter((video) => video.leagueId === state.league);
  else items = items.filter((video) => !STANDALONE_LEAGUES.has(video.leagueId));
  if (state.officialOnly) items = items.filter((video) => video.official);
  const query = normalize(state.query.trim());
  if (query) {
    items = items.filter((video) =>
      normalize(`${video.title} ${video.channel || ''} ${video.leagueShort}`).includes(query));
  }
  return items;
}

function card(video) {
  const official = video.official ? '<span class="badge-official">Official</span>' : '';
  const duration = video.duration ? `<span class="badge-duration">${video.duration}</span>` : '';
  const isNew = state.newIds.has(video.id) ? '<span class="badge-new">New</span>' : '';

  const node = document.createElement('article');
  node.className = 'card';
  node.dataset.id = video.id;
  node.tabIndex = 0;
  node.setAttribute('role', 'button');
  node.setAttribute('aria-label', `Play highlight: ${video.title}`);
  node.innerHTML = `
    <div class="thumb">
      <img src="${video.thumbnail}" alt="" loading="lazy" decoding="async" />
      ${isNew}
      ${official}
      ${duration}
      <span class="play" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>
      </span>
    </div>
    <div class="card-body">
      <h3 class="card-title"></h3>
      <div class="card-meta">
        <span class="league-pill league-${video.leagueId}">${video.leagueBadge}</span>
        <span class="card-channel"></span>
        <span class="sep">·</span>
        <span>${relativeTime(video.publishedMinutesAgo) || video.published || ''}</span>
      </div>
    </div>`;

  node.querySelector('.card-title').textContent = video.title;
  node.querySelector('.card-channel').textContent = video.channel || 'YouTube';
  const img = node.querySelector('img');
  img.addEventListener('error', () => {
    img.src = `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`;
  }, { once: true });

  const open = () => play(video);
  node.addEventListener('click', open);
  node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  });
  return node;
}

function render() {
  const items = visibleItems();
  el.grid.replaceChildren(...items.map(card));
  el.empty.hidden = items.length > 0;
  el.count.textContent = items.length ? `${items.length} clips` : '';

  if (state.playing) {
    const playing = el.grid.querySelector(`.card[data-id="${CSS.escape(state.playing.id)}"]`);
    playing?.classList.add('is-playing');
  }

  const group = state.data?.leagues?.[state.league];
  if (state.league !== 'all' && group?.error && !items.length) {
    el.emptyText.textContent = `Could not load ${group.name} right now: ${group.error}`;
  } else if (state.query) {
    el.emptyText.textContent = `Nothing matches “${state.query}” in ${state.league === 'all' ? 'these competitions' : group?.name}.`;
  } else if (state.officialOnly) {
    el.emptyText.textContent = 'No official-channel clips found. Turn off the filter to see all sources.';
  } else {
    el.emptyText.textContent = 'No highlights published yet. Check back after the next matchday.';
  }
  renderStats();
}

function setStatus(text, isError = false) {
  el.status.textContent = text || '';
  el.status.classList.toggle('error', Boolean(isError));
}

function setUpdated() {
  if (!state.data) return;
  const stamps = LEAGUE_ORDER
    .map((id) => state.data.leagues[id]?.updatedAt)
    .filter(Boolean)
    .map((iso) => new Date(iso).getTime());
  if (!stamps.length) return;
  const minutes = (Date.now() - Math.min(...stamps)) / 60000;
  const stale = LEAGUE_ORDER.some((id) => state.data.leagues[id]?.stale);
  el.updated.textContent = `Updated ${relativeTime(minutes)}${stale ? ' · showing saved results' : ''}`;
}

function loadSeen() {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function trackNew(clips) {
  const seen = loadSeen();
  const firstRun = !localStorage.getItem(SEEN_KEY);
  const fresh = clips.filter((video) => !seen.has(video.id));
  if (!firstRun) for (const video of fresh) state.newIds.add(video.id);
  for (const video of clips) seen.add(video.id);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-800)));
  } catch {
    /* storage full or blocked: the badge simply won't persist */
  }
  return firstRun ? 0 : fresh.length;
}

async function load({ force = false, silent = false } = {}) {
  if (state.loading) return;
  state.loading = true;
  el.refresh.disabled = true;
  el.refresh.classList.add('spinning');

  if (!silent && !state.data) {
    el.grid.innerHTML = skeletons(8);
    setStatus('Loading the latest highlights…');
  } else if (force) {
    setStatus('Checking YouTube for new clips…');
  }

  try {
    const payload = await fetchJSON(
      `api/highlights?league=all${force ? '&refresh=1' : ''}`,
      SNAPSHOT.highlights
    );
    state.data = payload;
    const added = trackNew(allClips());
    render();
    setUpdated();
    setStatus(added ? `${added} new clip${added === 1 ? '' : 's'} since your last visit` : '');
    if (force || !state.standings) loadStandings({ force });
  } catch (err) {
    setStatus(`Could not reach the highlights service (${err.message}).`, true);
    if (!state.data) {
      el.grid.replaceChildren();
      el.empty.hidden = false;
      el.emptyText.textContent = 'The service is unavailable. Try Refresh in a moment.';
    }
  } finally {
    state.loading = false;
    el.refresh.disabled = false;
    el.refresh.classList.remove('spinning');
  }
}

function play(video) {
  const params = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    iv_load_policy: '3',
  });
  el.frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?${params}`;
  el.stageTitle.textContent = video.title;
  const age = relativeTime(video.publishedMinutesAgo) || video.published || '';
  const parts = [LEAGUE_SHORT[video.leagueId] || video.leagueShort];
  if (video.channel && video.channel !== parts[0]) parts.push(video.channel);
  if (age) parts.push(age);
  el.stageSub.textContent = parts.join(' · ');
  el.stageLink.href = video.url;
  state.playing = video;
  el.stage.hidden = false;
  document.body.classList.add('has-stage');
  state.newIds.delete(video.id);
  el.grid.querySelector(`.card[data-id="${CSS.escape(video.id)}"]`)?.querySelector('.badge-new')?.remove();
  el.grid.querySelectorAll('.card.is-playing').forEach((node) => node.classList.remove('is-playing'));
  el.grid.querySelector(`.card[data-id="${CSS.escape(video.id)}"]`)?.classList.add('is-playing');
  el.stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeStage() {
  el.frame.src = 'about:blank';
  el.stage.hidden = true;
  el.stageTitle.textContent = '—';
  state.playing = null;
  document.body.classList.remove('has-stage');
  el.grid.querySelectorAll('.card.is-playing').forEach((node) => node.classList.remove('is-playing'));
}

function playNext() {
  const items = visibleItems();
  if (!items.length) return;
  const index = state.playing ? items.findIndex((video) => video.id === state.playing.id) : -1;
  play(items[(index + 1) % items.length]);
}

function chip(label, value) {
  return `<div class="chip"><span class="chip-label">${label}</span><span class="chip-value">${value}</span></div>`;
}

function zoneClass(leagueId, position) {
  if (leagueId === 'ucl') {
    if (position <= 8) return 'is-up';
    if (position >= 25) return 'is-down';
    return '';
  }
  if (position <= 4) return 'is-up';
  if (position >= 18) return 'is-down';
  return '';
}

function tableMarkup(leagueId, group) {
  if (CUP_LEAGUES.has(leagueId)) {
    return `<p class="stats-empty">${CUP_NOTE[leagueId]}</p>`;
  }
  if (!group) return '<p class="stats-empty">Loading table…</p>';
  if (group.error && !group.items?.length) {
    return `<p class="stats-empty">Table unavailable right now (${group.error}). Highlights still work.</p>`;
  }
  const rows = (group.items || []).map((row) => `
    <tr class="${zoneClass(leagueId, row.position)}">
      <td class="col-pos">${row.position}</td>
      <td class="col-team">${row.team}</td>
      <td>${row.played}</td>
      <td>${row.win}</td>
      <td>${row.draw}</td>
      <td>${row.loss}</td>
      <td>${row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}</td>
      <td class="col-pts">${row.points}</td>
    </tr>`).join('');

  return `
    <div class="table-scroll">
      <table class="standings">
        <thead>
          <tr><th>#</th><th>Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function leagueCard(leagueId) {
  const group = state.standings?.standings?.[leagueId];
  const clips = allClips().filter((video) => video.leagueId === leagueId);
  const leader = group?.items?.[0];
  const top = (group?.items || []).slice(0, 3).map((row) => `
    <li><span class="mini-pos">${row.position}</span><span class="mini-team">${row.team}</span><span class="mini-pts">${row.points}</span></li>`
  ).join('');

  return `
    <article class="league-summary">
      <header>
        <h3><span class="dot dot-${leagueId}"></span>${LEAGUE_SHORT[leagueId]}</h3>
        <span class="summary-count">${clips.length} clips</span>
      </header>
      ${CUP_LEAGUES.has(leagueId)
        ? `<p class="summary-leader muted">${CUP_LABEL[leagueId]}</p><ol class="mini-table"></ol>`
        : `${leader ? `<p class="summary-leader">${leader.team} lead on ${leader.points} pts after ${leader.played} games</p>` : '<p class="summary-leader muted">Table loading…</p>'}
      <ol class="mini-table">${top}</ol>
      <button class="btn btn-ghost btn-sm" type="button" data-goto="${leagueId}">Full table</button>`}
    </article>`;
}

function renderStats() {
  if (!state.data) {
    el.stats.hidden = true;
    return;
  }
  el.stats.hidden = false;
  const ids = state.league === 'all'
    ? LEAGUE_ORDER.filter((id) => !STANDALONE_LEAGUES.has(id))
    : [state.league];
  el.statsTitle.textContent = state.league === 'all' ? 'League stats' : LEAGUE_SHORT[state.league];

  const clips = allClips().filter((video) => ids.includes(video.leagueId));
  const official = clips.filter((video) => video.official).length;
  const newest = clips.reduce((min, video) => (
    Number.isFinite(video.publishedMinutesAgo) ? Math.min(min, video.publishedMinutesAgo) : min
  ), Infinity);

  const group = state.standings?.standings?.[state.league];
  el.statsSource.textContent = CUP_LEAGUES.has(state.league)
    ? (state.league === 'afc' ? 'Cup competition · no table'
      : state.league === 'wc2026' ? 'Tournament · no table' : 'Single match · no table')
    : state.standings
      ? `${group?.season || state.standings.standings?.pl?.season || ''} table · Wikipedia${group?.stale ? ' · saved copy' : ''}`
      : 'Loading tables…';

  const chips = [
    chip('Clips', String(clips.length)),
    chip('Official channels', clips.length ? `${Math.round((official / clips.length) * 100)}%` : '—'),
    chip('Newest clip', Number.isFinite(newest) ? relativeTime(newest) : '—'),
  ];
  if (state.standings?.at) chips.push(chip('Table updated', clock(new Date(state.standings.at).toISOString())));
  el.statChips.innerHTML = chips.join('');

  el.statsBody.hidden = !state.statsOpen;
  el.statsToggle.textContent = state.statsOpen ? 'Hide table' : 'Show table';
  el.statsToggle.setAttribute('aria-expanded', String(state.statsOpen));

  if (state.league === 'all') {
    const summaries = LEAGUE_ORDER.filter((id) => !STANDALONE_LEAGUES.has(id));
    el.statsBody.innerHTML = `<div class="summary-grid">${summaries.map(leagueCard).join('')}</div>`;
  } else {
    el.statsBody.innerHTML = tableMarkup(state.league, group);
  }
}

async function loadStandings({ force = false } = {}) {
  if (state.statsLoading) return;
  state.statsLoading = true;
  try {
    const payload = await fetchJSON(
      `api/standings?league=all${force ? '&refresh=1' : ''}`,
      SNAPSHOT.standings
    );
    state.standings = { ...payload, at: Date.now() };
  } catch (err) {
    el.statsSource.textContent = `Tables unavailable (${err.message})`;
  } finally {
    state.statsLoading = false;
    renderStats();
  }
}

el.tabs.addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (!tab) return;
  state.league = tab.dataset.league;
  for (const t of el.tabs.querySelectorAll('.tab')) {
    t.classList.toggle('is-active', t === tab);
  }
  render();
});

el.search.addEventListener('input', () => {
  state.query = el.search.value;
  render();
});

el.officialOnly.addEventListener('change', () => {
  state.officialOnly = el.officialOnly.checked;
  render();
});

el.refresh.addEventListener('click', () => load({ force: true }));
el.statsToggle.addEventListener('click', () => {
  state.statsOpen = !state.statsOpen;
  renderStats();
});
el.statsBody.addEventListener('click', (event) => {
  const button = event.target.closest('[data-goto]');
  if (!button) return;
  const tab = el.tabs.querySelector(`.tab[data-league="${button.dataset.goto}"]`);
  tab?.click();
  el.stats.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

el.stageClose.addEventListener('click', closeStage);
el.stageNext.addEventListener('click', playNext);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !el.stage.hidden) closeStage();
});

setInterval(() => {
  setUpdated();
  if (document.visibilityState === 'visible') load({ silent: true });
}, AUTO_REFRESH_MS);

setInterval(() => {
  setUpdated();
  if (document.visibilityState === 'visible' && Date.now() - (state.standings?.at || 0) > 30 * 60 * 1000) {
    loadStandings();
  }
}, 60 * 1000);

// --- Installable app (PWA) -------------------------------------------------
if ('serviceWorker' in navigator && /^https?:\/\//.test(location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline cache is a bonus */ });
  });
}

let deferredInstall = null;
const isStandalone = window.matchMedia('(display-mode: standalone)').matches
  || window.navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstall = event;
  if (!isStandalone) el.install.hidden = false;
});
window.addEventListener('appinstalled', () => { el.install.hidden = true; });

if (el.install) {
  el.install.addEventListener('click', async () => {
    if (deferredInstall) {
      deferredInstall.prompt();
      await deferredInstall.userChoice.catch(() => null);
      deferredInstall = null;
      el.install.hidden = true;
      return;
    }
    el.installTipText.textContent = isIOS
      ? 'Install MatchDay: tap Share, then “Add to Home Screen”.'
      : 'Install MatchDay: open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.';
    el.installTip.hidden = false;
  });
  el.installTipClose?.addEventListener('click', () => { el.installTip.hidden = true; });
  if (!isStandalone && isIOS) el.install.hidden = false;
}

load();
