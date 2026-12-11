// Gumheads SOTY 2026. Reads manifest.json (built from rounds/ by build.mjs),
// then each pool's JSON as it is opened. Routes look like #/round-1/12.
const LABEL = { tidal: 'Tidal', spotify: 'Spotify' };
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const service = () => document.body.dataset.service;
const href = (round, pool) => `#/${round.slug}/${pool.pool}`;
let manifest;

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

function setService(name) {
  document.body.dataset.service = name;
  document.querySelectorAll('#service button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.service === name));
  try { localStorage.setItem('gumsoty.service', name); } catch { /* private mode */ }
  if (manifest) render();
}

// Unknown or missing route parts fall back to the active round (else the latest) and its first pool.
function current() {
  const [, slug, num] = /^#\/([^/]+)\/(\d+)/.exec(location.hash) || [];
  const rounds = manifest.rounds;
  const round = rounds.find((r) => r.slug === slug) || rounds.findLast((r) => r.active) || rounds.at(-1);
  const pool = round && (round.pools.find((p) => p.pool === Number(num)) || round.pools[0]);
  return { round, pool };
}

// A Bandcamp share block in the data, or a YouTube video from the link.
function player(alt) {
  const bc = /src="(https:\/\/bandcamp\.com\/EmbeddedPlayer\/[^"]+)"/.exec(alt.bandcamp_embed || '');
  if (bc) return `<iframe class="bandcamp" src="${esc(bc[1])}" title="Bandcamp player" loading="lazy"></iframe>`;
  const yt = /(?:youtube\.com\/watch\?.*\bv=|youtu\.be\/)([\w-]{11})/.exec(alt.link || '');
  if (yt) {
    // Carry a start time over from the link: t=2037s, t=2037 or t=33m57s becomes ?start=2037.
    const t = /[?&#](?:t|start)=([\dhms]+)/.exec(alt.link)?.[1] || '';
    const [, h = 0, m = 0, sec = 0] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t) || [];
    const start = h * 3600 + m * 60 + Number(sec);
    return `<iframe class="youtube" src="https://www.youtube.com/embed/${yt[1]}${start ? `?start=${start}` : ''}" title="YouTube player" loading="lazy"
      allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
  }
  return '';
}

// A song with no title in the data borrows the closest match a service found.
function titleOf(track, pool) {
  const guess = Object.keys(LABEL).map((s) => pool[`${s}_missing`]?.find((m) => m.row === track.row)?.closest_match)
    .find(Boolean) || '';
  // closest_match reads "Song - Artist"; the artist is shown next to it anyway.
  return track.Song || guess.replace(` - ${track.Artist}`, '') || 'Untitled';
}

function trackRow(track, pool, svc) {
  const miss = pool[`${svc}_missing`]?.find((m) => m.row === track.row);
  const title = titleOf(track, pool);
  const meta = [track['Song Language'], track['Main Artist Country']].filter(Boolean).join(' · ');
  const alt = pool[`${svc}_replacement`]?.[`row ${track.row}`] || {};

  return `<li${miss ? ' class="gap"' : ''}><b>${esc(title)}</b> ${esc(track.Artist)}`
    + (meta ? `<br><small class="dim">${esc(meta)}</small>` : '')
    + (miss ? `<div><span class="missing">Not on ${LABEL[svc]}</span>`
      + (alt.link ? ` <a href="${esc(alt.link)}" target="_blank" rel="noopener">Listen</a>` : '')
      + player(alt) + '</div>' : '')
    + '</li>';
}

/* --- voting simulator ---
   A ranking is a pool's track rows from favourite to least favourite, saved in
   this browser. One Google Form covers several pools; forms.mjs saved its
   question IDs in each pool file, so the form can open already filled in. */

const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};
const rankKey = (round, entry) => `gumsoty.rank.${round.slug}.${entry.pool}`;
const formPools = (round, entry) => round.pools.filter((p) => p.vote && p.vote === entry.vote);
let ranking = false; // true while the current pool's list is being dragged into order

// The saved order, if it still matches the pool's songs; else null.
function savedOrder(round, entry, pool) {
  const order = store.get(rankKey(round, entry));
  const rows = pool ? pool.tracks.map((t) => t.row) : null;
  if (!Array.isArray(order)) return null;
  return !rows || (order.length === rows.length && rows.every((r) => order.includes(r))) ? order : null;
}

function ballot(round, entry, pool) {
  if (!pool.vote_entries) {
    return /^https:\/\//.test(pool.vote_url)
      ? `<p><a class="vote" href="${esc(pool.vote_url)}" target="_blank" rel="noopener">Vote on Pool ${entry.pool}</a></p>` : '';
  }
  const mine = savedOrder(round, entry, pool);
  const group = formPools(round, entry);
  const done = group.filter((p) => savedOrder(round, p));
  return `<p><button data-act="rank">${mine ? 'Change my ranking' : 'Rank this pool'}</button></p>
    <p class="dim">The voting form for this pool covers pools
      ${group.map((p) => `<a href="${href(round, p)}">${p.pool}${savedOrder(round, p) ? '✓' : ''}</a>`).join(', ')}.</p>
    <p><button class="vote" data-act="form">Open voting form · ${done.length} of ${group.length} ranked</button></p>`;
}

function rankList(pool, order) {
  const byRow = new Map(pool.tracks.map((t) => [t.row, t]));
  return '<p class="dim">Drag each song by its ☰ into order, favourite at the top.</p><ol id="rank">'
    + order.map((row) => {
      const t = byRow.get(row);
      return `<li data-row="${row}"><span class="handle">☰</span> <b>${esc(titleOf(t, pool))}</b> ${esc(t.Artist)}</li>`;
    }).join('')
    + '</ol><p><button class="vote" data-act="save">Save ranking</button> <button data-act="cancel">Cancel</button></p>';
}

// Builds the pre-filled form link from every ranked pool on the form, then opens it.
async function openForm(round, entry) {
  const win = window.open('', '_blank'); // opened now, inside the click, so pop-up blockers allow it
  const url = new URL(entry.vote);
  url.search = 'usp=pp_url';
  for (const p of formPools(round, entry)) {
    const order = savedOrder(round, p);
    if (!order) continue;
    const data = await getJSON(p.file);
    data.tracks.forEach((t, i) => url.searchParams.set(`entry.${data.vote_entries[i]}`, order.indexOf(t.row) + 1));
  }
  if (win) { win.opener = null; win.location = url.href; } else location.href = url.href;
}

/* --- round results ---
   A finished round shows its round_results.json above the pools, folded away:
   the final ranking, then song counts per country and language at the round's
   start and end. Only an eliminated song lowers a count. */

const parts = (v) => String(v || '').split('/').map((x) => x.trim()).filter(Boolean);

function tally(songs, field) {
  const counts = new Map();
  for (const s of songs) {
    for (const k of new Set(parts(s[field]).length ? parts(s[field]) : ['Unknown'])) {
      const c = counts.get(k) || [0, 0];
      c[0]++;
      if (!s.eliminated) c[1]++;
      counts.set(k, c);
    }
  }
  return '<table><tr><th></th><th>Start</th><th>End</th></tr>'
    + [...counts].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1] || a[0].localeCompare(b[0]))
      .map(([k, [start, end]]) => `<tr><td>${esc(k)}</td><td>${start}</td><td${end < start ? ' class="missing"' : ''}>${end}</td></tr>`)
      .join('') + '</table>';
}

function resultsHTML(songs) {
  const byArtist = (a, b) => a.artist.localeCompare(b.artist, undefined, { sensitivity: 'base' });
  const left = songs.filter((s) => !s.eliminated);
  const list = [
    ...left.filter((s) => s.advancing_as === 'winner').sort(byArtist).map((s) => ['Winner', s]),
    ...left.filter((s) => s.advancing_as === 'wildcard').sort(byArtist).map((s) => ['Wildcard', s]),
    ...left.filter((s) => !['winner', 'wildcard'].includes(s.advancing_as)).sort(byArtist).map((s) => ['–', s]),
    ...songs.filter((s) => s.eliminated).sort((a, b) => a.final_rank - b.final_rank).map((s) => [`#${s.final_rank}`, s]),
  ];
  return `<details><summary>Ranking</summary><p class="dim">Pool in brackets. <span class="solo">Solo submissions</span> in this colour.</p><ul class="results">`
    + list.map(([tag, s]) => `<li${s.solo_submission ? ' class="solo"' : ''}><span class="tag">${tag}</span>`
      + `<b>${esc(s.title)}</b> ${esc(s.artist)} <span class="dim">(${s.pool})</span>`
      + (s.solo_submission && s.solo_submitter ? ` · ${esc(s.solo_submitter)}` : '') + '</li>').join('')
    + '</ul></details>'
    + `<details><summary>Nationality</summary>${tally(songs, 'main_artist_country')}</details>`
    + `<details><summary>Language</summary>${tally(songs, 'language')}</details>`;
}

// Redrawn only when the round changes, so open sections stay open while moving between pools.
async function renderResults(round) {
  const box = $('results');
  const want = !round.active && round.results ? round.slug : '';
  if (box.dataset.round === want) return;
  box.dataset.round = want;
  box.innerHTML = '';
  if (!want) return;
  try {
    const { songs = [] } = await getJSON(round.results);
    if (box.dataset.round === want) box.innerHTML = resultsHTML(songs);
  } catch (err) {
    box.innerHTML = `<p class="dim">Could not load the results (${esc(err.message)}).</p>`;
  }
}

function renderPool(round, entry, pool) {
  const svc = service();
  const name = LABEL[svc];
  const url = pool[`${svc}_playlist_url`];
  const id = encodeURIComponent(pool[`${svc}_playlist_id`]);
  const embed = svc === 'spotify' ? `https://open.spotify.com/embed/playlist/${id}` : `https://embed.tidal.com/playlists/${id}`;
  const tracks = pool.tracks || [];
  const missing = pool[`${svc}_missing`]?.length || 0;
  const rankingNow = ranking && pool.vote_entries;
  const i = round.pools.indexOf(entry);
  const [prev, next] = [round.pools[i - 1], round.pools[i + 1]];

  const ranked = pool.vote_entries && savedOrder(round, entry, pool);
  $('pool').innerHTML = `<h1>${esc(round.title)} · Pool ${entry.pool}${ranked ? ' <span class="done" title="Ranked">✓</span>' : ''}</h1>`
    + ballot(round, entry, pool)
    // While ranking, the list sits right under the buttons; the player stays below it for listening.
    + (rankingNow ? rankList(pool, savedOrder(round, entry, pool) || tracks.map((t) => t.row)) : '')
    + (round.note ? `<p class="dim">${esc(round.note)}</p>` : '')
    + (url
      ? `<p${missing ? ' class="missing"' : ''}>${tracks.length - missing} of ${tracks.length} songs on ${name} ·
          <a href="${esc(url)}" target="_blank" rel="noopener">Open in ${name}</a></p>
        <iframe class="playlist" src="${esc(embed)}" title="${name} playlist" loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>`
      : `<p class="dim">No ${name} playlist for this pool yet.</p>`)
    + (rankingNow ? '' : `<ol>${tracks.map((t) => trackRow(t, pool, svc)).join('')}</ol>`)
    + `<p class="pager">${prev ? `<a href="${href(round, prev)}">&larr; Pool ${prev.pool}</a>` : '<span></span>'}`
    + `${next ? `<a href="${href(round, next)}">Pool ${next.pool} &rarr;</a>` : ''}</p>`;
}

async function render() {
  const at = current();
  const svc = service();
  const link = (r, p, active, extra = '') => `<a href="${href(r, p)}"${active ? ' aria-current="page"' : ''}${extra}>`;

  $('rounds').innerHTML = manifest.rounds
    .filter((r) => r.pools.length)
    .map((r) => `${link(r, r.pools[0], r === at.round)}${r.active ? '☆ ' : ''}${esc(r.name)}</a>`).join('');
  if (at.round) renderResults(at.round);

  if (!at.pool) {
    $('pools').innerHTML = '';
    $('pool').innerHTML = '<p class="dim">No pools published yet.</p>';
    return;
  }

  $('pools').innerHTML = at.round.pools.map((p) => {
    const gap = p.gaps[svc] ? ` class="gap" title="${p.gaps[svc]} not on ${LABEL[svc]}"` : '';
    return `${link(at.round, p, p === at.pool, gap)}${p.pool}</a>`;
  }).join('');

  try {
    const pool = await getJSON(at.pool.file);
    // Skip if the reader moved on while this pool was loading.
    if (current().pool === at.pool && service() === svc) renderPool(at.round, at.pool, pool);
  } catch (err) {
    $('pool').innerHTML = `<p class="dim">Could not load pool ${at.pool.pool} (${esc(err.message)}).</p>`;
  }
}

$('service').addEventListener('click', (e) => e.target.dataset.service && setService(e.target.dataset.service));
window.addEventListener('hashchange', () => { ranking = false; if (manifest) render(); });

$('pool').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  const { round, pool: entry } = current();
  if (act === 'form') return openForm(round, entry);
  if (act === 'save') store.set(rankKey(round, entry), [...document.querySelectorAll('#rank li')].map((li) => Number(li.dataset.row)));
  ranking = act === 'rank';
  render();
});

// Dragging by the ☰ handle; pointer events cover mouse and touch alike.
$('pool').addEventListener('pointerdown', (e) => {
  const li = e.target.closest('.handle')?.closest('li');
  if (!li) return;
  e.preventDefault();
  li.classList.add('dragging');
  // Listen on the document: moving the row in the list would end a pointer capture on it.
  const move = (ev) => {
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#rank li');
    if (!over || over === li) return;
    const { top, height } = over.getBoundingClientRect();
    if (ev.clientY < top + height / 2) over.before(li); else over.after(li);
  };
  const end = () => {
    li.classList.remove('dragging');
    for (const [type, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) document.removeEventListener(type, fn);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
});

let saved = null;
try { saved = localStorage.getItem('gumsoty.service'); } catch { /* private mode */ }
setService(LABEL[saved] ? saved : 'tidal');

getJSON('manifest.json').then((data) => {
  manifest = data;
  if (data.updated) $('updated').textContent = `Playlists updated ${data.updated}`;
  render();
}).catch((err) => {
  $('pool').innerHTML = `<p class="dim">Could not load manifest.json (${esc(err.message)}). Run <code>node build.mjs</code> first.</p>`;
});
