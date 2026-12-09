/*
 * Gumheads SOTY 2026
 * Static, data-driven: reads data/manifest.json, then pulls each pool's JSON
 * from rounds/ on demand. The Tidal/Spotify choice is remembered forever.
 */
(function () {
  'use strict';

  var SERVICES = ['tidal', 'spotify'];
  var LABEL = { tidal: 'Tidal', spotify: 'Spotify' };
  var STORAGE_KEY = 'gumsoty.service';

  var BASE = new URL('./', window.location.href);
  var dom = {
    toggle: document.getElementById('service-toggle'),
    rounds: document.getElementById('round-nav'),
    pools: document.getElementById('pool-nav'),
    detail: document.getElementById('pool-detail'),
    meta: document.getElementById('site-meta')
  };

  var manifest = null;
  var poolCache = new Map();
  var renderToken = 0;

  /* ---------------- small helpers ---------------- */

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function clean(value) {
    return String(value == null ? '' : value).trim();
  }

  function toNumber(value) {
    var n = parseInt(value, 10);
    return Number.isFinite(n) ? n : null;
  }

  function plural(n, one, many) {
    return n === 1 ? one : many;
  }

  function prettyDate(iso) {
    var text = clean(iso);
    if (!text) return '';
    var d = new Date(text);
    if (Number.isNaN(d.getTime())) return text;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  /* ---------------- service choice ---------------- */

  function currentService() {
    var stored = null;
    try { stored = window.localStorage.getItem(STORAGE_KEY); } catch (err) { /* private mode */ }
    if (SERVICES.indexOf(stored) !== -1) return stored;
    var fromHash = new RegExp('#/s/(' + SERVICES.join('|') + ')\\b').exec(window.location.hash);
    if (fromHash) return fromHash[1];
    return 'tidal';
  }

  function applyService(service) {
    document.body.dataset.service = service;
    document.querySelectorAll('#service-toggle button').forEach(function (button) {
      var on = button.dataset.service === service;
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    try { window.localStorage.setItem(STORAGE_KEY, service); } catch (err) { /* private mode */ }
    if (manifest) render();
  }

  function setService(service) {
    if (SERVICES.indexOf(service) === -1) return;
    if (service === document.body.dataset.service) return;
    applyService(service);
  }

  /* ---------------- routing ---------------- */

  function readRoute() {
    var match = /^#\/r\/([^/]+)(?:\/p\/([^/]+))?/.exec(window.location.hash);
    if (!match) return { round: null, pool: null };
    return { round: decodeURIComponent(match[1]), pool: toNumber(match[2]) };
  }

  function routeFor(round, pool) {
    return '#/r/' + encodeURIComponent(round) + '/p/' + pool;
  }

  /* ---------------- data ---------------- */

  /*
   * Opened straight from disk (index.html in a browser tab), the page cannot
   * fetch() its JSON, so the build step also writes data/site.js, which puts
   * every file in window.SOTY_DATA. Served over http the pool files are still
   * fetched one at a time.
   */
  var BUNDLE = window.SOTY_DATA && window.SOTY_DATA.files ? window.SOTY_DATA.files : null;

  function fetchJSON(url) {
    return window.fetch(url).then(function (response) {
      if (!response.ok) {
        var error = new Error(response.status + ' ' + response.statusText);
        error.notFound = response.status === 404;
        throw error;
      }
      return response.json();
    });
  }

  function loadJSON(relativePath) {
    if (BUNDLE) {
      var packed = BUNDLE[relativePath];
      if (packed) return Promise.resolve(packed);
      var miss = new Error('404 ' + relativePath);
      miss.notFound = true;
      return Promise.reject(miss);
    }
    return fetchJSON(new URL(relativePath, BASE));
  }

  function loadPool(entry) {
    if (poolCache.has(entry.file)) return poolCache.get(entry.file);
    var promise = loadJSON(entry.file).catch(function (error) {
      poolCache.delete(entry.file);
      throw error;
    });
    poolCache.set(entry.file, promise);
    return promise;
  }

  function serviceData(pool, service) {
    var prefix = service + '_';
    var present = Object.keys(pool).some(function (key) { return key.indexOf(prefix) === 0; });
    var replacement = pool[prefix + 'replacement'];
    return {
      service: service,
      present: present,
      url: clean(pool[prefix + 'playlist_url']),
      id: clean(pool[prefix + 'playlist_id']),
      total: toNumber(pool[prefix + 'tracks_total']),
      found: toNumber(pool[prefix + 'tracks_found']),
      missing: Array.isArray(pool[prefix + 'missing']) ? pool[prefix + 'missing'] : [],
      replacement: replacement && typeof replacement === 'object' ? replacement : null,
      lastRun: clean(pool[prefix + 'last_run']),
      updatedAt: clean(pool[prefix + 'updated_at'])
    };
  }

  function playlistHref(data) {
    if (data.url) return data.url;
    if (!data.id) return '';
    return data.service === 'spotify'
      ? 'https://open.spotify.com/playlist/' + encodeURIComponent(data.id)
      : 'https://www.tidal.com/playlist/' + encodeURIComponent(data.id);
  }

  function embedHref(data) {
    if (!data.id) return '';
    return data.service === 'spotify'
      ? 'https://open.spotify.com/embed/playlist/' + encodeURIComponent(data.id)
      : 'https://embed.tidal.com/playlists/' + encodeURIComponent(data.id);
  }

  /* Link + search fallbacks for songs a service cannot play. */

  function linkKind(href) {
    var host = '';
    try { host = new URL(href).hostname.toLowerCase(); } catch (err) { return 'Listen'; }
    if (host.indexOf('bandcamp.com') !== -1) return 'Bandcamp';
    if (host.indexOf('youtube.com') !== -1 || host.indexOf('youtu.be') !== -1) return 'YouTube';
    if (host.indexOf('soundcloud.com') !== -1) return 'SoundCloud';
    if (host.indexOf('bandmate') !== -1) return 'Bandcamp';
    return 'Listen';
  }

  function searchHref(site, query) {
    var base = site === 'bandcamp'
      ? 'https://bandcamp.com/search?q='
      : 'https://www.youtube.com/results?search_query=';
    return base + encodeURIComponent(query);
  }

  function queryFor(entry) {
    var artist = clean(entry.artist);
    var song = clean(entry.song) || clean(entry.closest_match);
    return [artist, song].filter(Boolean).join(' ');
  }

  function linksFor(entry, replacementEntry) {
    var sources = [entry, replacementEntry];
    var links = [];
    var seen = new Set();
    sources.forEach(function (source) {
      if (!source || typeof source !== 'object') return;
      ['link', 'bandcamp', 'youtube', 'bandcamp_link', 'youtube_link'].forEach(function (key) {
        var href = clean(source[key]);
        if (!href || seen.has(href)) return;
        seen.add(href);
        links.push({ href: href, label: linkKind(href) });
      });
    });
    return links;
  }

  function replacementIndex(data) {
    var map = new Map();
    if (!data.replacement) return map;
    Object.keys(data.replacement).forEach(function (key) {
      var row = toNumber(String(key).replace(/row/i, ''));
      if (row !== null) map.set(row, data.replacement[key]);
    });
    return map;
  }

  /* ---------------- rendering ---------------- */

  function renderRoundNav(activeSlug) {
    dom.rounds.innerHTML = manifest.rounds.map(function (round) {
      var count = round.pools.length;
      var current = round.slug === activeSlug ? ' aria-current="page"' : '';
      return '<a class="round-link" href="' + routeFor(round.slug, count ? round.pools[0].pool : 1) + '"' + current + '>'
        + esc(round.label)
        + '<span class="round-count">' + count + ' ' + plural(count, 'pool', 'pools') + '</span>'
        + '</a>';
    }).join('');
  }

  function renderPoolNav(round, activePool, service) {
    if (!round.pools.length) {
      dom.pools.innerHTML = '<span class="chip is-muted">No pools published for this round yet</span>';
      return;
    }
    dom.pools.innerHTML = round.pools.map(function (entry) {
      var current = entry.pool === activePool ? ' aria-current="true"' : '';
      var gap = (entry.gaps && entry.gaps[service]) ? '<span class="gap-dot" title="Songs missing on ' + esc(LABEL[service]) + '"></span>' : '';
      return '<button type="button" class="pool-chip" data-round="' + esc(round.slug) + '" data-pool="' + entry.pool + '"' + current + '>'
        + 'Pool ' + entry.pool + gap + '</button>';
    }).join('');
  }

  function renderStatus(data, service) {
    var chips = [];
    if (data.url || data.id) {
      chips.push('<span class="chip is-ok">' + esc(LABEL[service]) + ' playlist ready</span>');
    } else if (data.present) {
      chips.push('<span class="chip is-warn">' + esc(LABEL[service]) + ' playlist not created'
        + (data.lastRun ? ' (' + esc(data.lastRun) + ')' : '') + '</span>');
    } else {
      chips.push('<span class="chip is-muted">No ' + esc(LABEL[service]) + ' run for this pool yet</span>');
    }
    if (data.total !== null) {
      var label = data.found === null ? data.total + ' tracks' : data.found + ' of ' + data.total + ' matched';
      var cls = data.found !== null && data.found < data.total ? 'chip is-warn' : 'chip';
      chips.push('<span class="' + cls + '">' + esc(label) + '</span>');
    }
    if (data.updatedAt) {
      chips.push('<span class="chip is-muted">' + esc(LABEL[service]) + ' ' + esc(prettyDate(data.updatedAt)) + '</span>');
    }
    return chips.join('');
  }

  function renderPlaylistBlock(data, service) {
    var href = playlistHref(data);
    var actions = [];
    if (href) {
      actions.push('<a class="btn btn-primary" href="' + esc(href) + '" target="_blank" rel="noopener">Open on '
        + esc(LABEL[service]) + '</a>');
    } else {
      actions.push('<span class="btn btn-disabled">No ' + esc(LABEL[service]) + ' playlist yet'
        + (data.lastRun ? ' &middot; last run: ' + esc(data.lastRun) : '') + '</span>');
    }
    if (data.present && data.missing.length) {
      actions.push('<span class="btn">' + data.missing.length + ' song' + plural(data.missing.length, '', 's')
        + ' not on ' + esc(LABEL[service]) + '</span>');
    }

    var embed = embedHref(data);
    var player = embed
      ? '<div class="embed"><iframe title="' + esc(LABEL[service]) + ' playlist" src="' + esc(embed)
        + '" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe></div>'
      : '';

    return '<div class="actions">' + actions.join('') + '</div>' + player;
  }

  /* ctx: { service, otherService, otherHasData, missingRows, otherMissingRows,
            replacementMap, knownMatches } — knownMatches is every service's
            best guess for a row, so a title survives a service switch. */
  function renderTrack(track, index, ctx) {
    var row = toNumber(track.row);
    var isMissing = row !== null && ctx.missingRows.has(row);
    var artist = clean(track.Artist);
    var song = clean(track.Song);
    var match = row !== null ? ctx.missingRows.get(row) : null;
    var known = (match && clean(match.closest_match))
      || (row !== null ? clean(ctx.knownMatches.get(row) || '') : '');
    var title = song || known;

    var flags = [];
    var order = clean(track['Original Order']);
    if (order) flags.push('nomination #' + esc(order));
    var country = clean(track['Main Artist Country']);
    if (country) flags.push(esc(country));
    var language = clean(track['Song Language']);
    if (language && language !== 'English') flags.push(esc(language));

    var side = [];
    if (isMissing) {
      side.push('<span class="tag-missing">Not on ' + esc(LABEL[ctx.service]) + '</span>');
      var replacement = row !== null ? ctx.replacementMap.get(row) : null;
      var direct = linksFor(match, replacement);
      direct.forEach(function (link) {
        side.push('<a class="track-link" href="' + esc(link.href) + '" target="_blank" rel="noopener">' + esc(link.label) + '</a>');
      });
      if (!direct.length) {
        var query = queryFor(match || { artist: artist, song: song });
        if (query) {
          side.push('<a class="track-link" href="' + esc(searchHref('youtube', query)) + '" target="_blank" rel="noopener">Search YouTube</a>');
          side.push('<a class="track-link" href="' + esc(searchHref('bandcamp', query)) + '" target="_blank" rel="noopener">Search Bandcamp</a>');
        }
      }
      if (ctx.otherHasData && row !== null && !ctx.otherMissingRows.has(row) && song) {
        side.push('<span class="tag-elsewhere">On ' + esc(LABEL[ctx.otherService]) + '</span>');
      }
    }

    return '<li class="track' + (isMissing ? ' is-missing' : '') + '">'
      + '<span class="track-num">' + String(index + 1).padStart(2, '0') + '</span>'
      + '<div class="track-main">'
      + '<span class="track-title">' + esc(title || 'No title in the pool data') + '</span>'
      + (artist ? '<span class="track-artist">' + esc(artist) + '</span>' : '')
      + (flags.length ? '<div class="track-flags">' + flags.join('<span>&middot;</span>') + '</div>' : '')
      + '</div>'
      + (side.length ? '<div class="track-side">' + side.join('') + '</div>' : '<div class="track-side"></div>')
      + '</li>';
  }

  /* ---------------------------------------------------------------- players */

  var BANDCAMP_BASE = 'https://bandcamp.com/EmbeddedPlayer/';

  function youTubeId(href) {
    if (!href) return '';
    var patterns = [
      /youtube\.com\/watch\?[^"]*\bv=([\w-]{6,})/,
      /youtu\.be\/([\w-]{6,})/,
      /youtube\.com\/shorts\/([\w-]{6,})/,
      /youtube\.com\/embed\/([\w-]{6,})/
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = patterns[i].exec(href);
      if (m) return m[1];
    }
    return '';
  }

  function bandcampId(source) {
    if (!source || typeof source !== 'object') return '';
    var candidates = [source.bandcamp_track_id, source.track_id, source.bandcamp_id];
    for (var i = 0; i < candidates.length; i++) {
      var value = String(candidates[i] === 0 || candidates[i] ? candidates[i] : '');
      if (/^\d{4,}$/.test(value)) return value;
    }
    return '';
  }

  function playerKind(src) {
    if (/bandcamp\.com\/EmbeddedPlayer/.test(src)) return 'bandcamp';
    if (/youtube\.com\/embed/.test(src)) return 'youtube';
    if (/open\.spotify\.com\/embed/.test(src)) return 'spotify';
    if (/embed\.tidal\.com/.test(src)) return 'tidal';
    return 'other';
  }

  /**
   * Decide whether a missing song can be played inline, and from where.
   * Order of preference: an explicit embed URL in the data, a Bandcamp player
   * built from a track id, then a YouTube video taken from any link on the row.
   * @returns {{src: string, kind: string, note: string}|null}
   */
  function embedFor(entry, replacement) {
    var sources = [entry, replacement];
    for (var i = 0; i < sources.length; i++) {
      var src = clean(sources[i] && (sources[i].embed || sources[i].embed_url));
      if (src && /^https?:\/\//.test(src)) {
        return { src: src, kind: playerKind(src), note: 'embedded from the pool data' };
      }
    }
    for (var j = 0; j < sources.length; j++) {
      var id = bandcampId(sources[j]);
      if (id) {
        return {
          src: BANDCAMP_BASE + 'track=' + id + '/size=large/bgcol=1a1e25/linkcol=ffffff/artwork=small/transparent=true/',
          kind: 'bandcamp',
          note: 'Bandcamp'
        };
      }
    }
    for (var k = 0; k < sources.length; k++) {
      var video = youTubeId(clean(sources[k] && (sources[k].link || sources[k].youtube || sources[k].url)));
      if (video) {
        return { src: 'https://www.youtube.com/embed/' + video, kind: 'youtube', note: 'YouTube' };
      }
    }
    return null;
  }

  function iframeTag(embed, label) {
    return '<iframe title="' + esc('Play ' + label) + '" src="' + esc(embed.src) + '" loading="lazy" '
      + 'allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" '
      + (embed.kind === 'youtube' ? 'allowfullscreen ' : '')
      + 'referrerpolicy="strict-origin-when-cross-origin"></iframe>';
  }

  function renderMissingPanel(data, service) {
    if (!data.present || !data.missing.length) return '';
    var replacementMap = replacementIndex(data);
    var items = data.missing.map(function (entry) {
      var row = toNumber(entry.row);
      var replacement = row !== null ? replacementMap.get(row) : null;
      var name = clean(entry.song) || clean(entry.closest_match) || 'No title in the pool data';
      var artist = clean(entry.artist);
      var links = linksFor(entry, replacement);
      var query = queryFor(entry);
      if (!links.length && query) {
        links.push({ href: searchHref('bandcamp', query), label: 'Search Bandcamp' });
        links.push({ href: searchHref('youtube', query), label: 'Search YouTube' });
      }
      var embed = embedFor(entry, replacement);
      var label = [artist, name].filter(Boolean).join(' — ') || 'this song';

      return '<li class="missing-item' + (embed ? ' has-player' : '') + '">'
        + '<div class="missing-row">'
        + '<span class="missing-what">'
        + '<span class="missing-name">' + esc(name) + '</span>'
        + (artist ? '<span class="missing-artist">' + esc(artist) + '</span>' : '')
        + (clean(entry.closest_match) && clean(entry.closest_match) !== name
          ? '<span class="missing-hint">closest match: ' + esc(entry.closest_match) + '</span>' : '')
        + '</span>'
        + '<span class="missing-links">'
        + links.map(function (link) {
            return '<a class="track-link" href="' + esc(link.href) + '" target="_blank" rel="noopener">' + esc(link.label) + '</a>';
          }).join('')
        + '</span>'
        + '</div>'
        + (embed
          ? '<div class="missing-player missing-player--' + embed.kind + '">'
            + iframeTag(embed, label)
            + '<span class="player-note">' + esc(embed.note) + '</span>'
            + '</div>'
          : '')
        + '</li>';
    }).join('');

    return '<div class="missing">'
      + '<p>' + data.missing.length + ' song' + plural(data.missing.length, '', 's') + ' in this pool could not be matched on '
      + esc(LABEL[service]) + '. Listen to them here instead:</p>'
      + '<ul class="missing-list">' + items + '</ul>'
      + '</div>';
  }

  function renderPool(round, entry, pool) {
    var service = document.body.dataset.service;
    var otherService = service === 'tidal' ? 'spotify' : 'tidal';
    var data = serviceData(pool, service);
    var other = serviceData(pool, otherService);

    var missingRows = new Map();
    data.missing.forEach(function (item) {
      var row = toNumber(item.row);
      if (row !== null) missingRows.set(row, item);
    });
    var otherMissingRows = new Set(other.missing.map(function (item) { return toNumber(item.row); }));
    var replacementMap = replacementIndex(data);
    var knownMatches = new Map();
    SERVICES.forEach(function (name) {
      serviceData(pool, name).missing.forEach(function (item) {
        var row = toNumber(item.row);
        if (row !== null && clean(item.closest_match)) knownMatches.set(row, clean(item.closest_match));
      });
    });
    var context = {
      service: service,
      otherService: otherService,
      otherHasData: other.present,
      missingRows: missingRows,
      otherMissingRows: otherMissingRows,
      replacementMap: replacementMap,
      knownMatches: knownMatches
    };

    var tracks = Array.isArray(pool.tracks) ? pool.tracks : [];
    var html = [];

    html.push('<div class="pool-head">'
      + '<div><h1 class="pool-title">' + esc(clean(pool.title) || (round.label + ' Pool ' + entry.pool)) + '</h1>'
      + '<p class="pool-sub">Pool ' + entry.pool + ' of ' + round.label
      + (tracks.length ? ' &middot; ' + tracks.length + ' ' + plural(tracks.length, 'song', 'songs') : '')
      + (clean(pool.source_csv) ? ' &middot; from ' + esc(pool.source_csv) : '')
      + (round.note ? ' &middot; ' + esc(round.note) : '') + '</p></div>'
      + '<div class="chips">' + renderStatus(data, service) + '</div>'
      + '</div>');

    html.push(renderPlaylistBlock(data, service));

    if (!data.present) {
      html.push('<div class="empty" style="margin-top:16px">No ' + esc(LABEL[service])
        + ' playlist has been generated for this pool yet. Switch services, or check back after the next run.</div>');
    }

    if (tracks.length) {
      html.push('<h2 class="section-title">Track order <span>as it appears in the playlist</span></h2>');
      html.push('<ul class="tracks">' + tracks.map(function (track, index) {
        return renderTrack(track, index, context);
      }).join('') + '</ul>');
    }

    html.push(renderMissingPanel(data, service));

    var index = round.pools.indexOf(entry);
    var prev = index > 0 ? round.pools[index - 1] : null;
    var next = index >= 0 && index < round.pools.length - 1 ? round.pools[index + 1] : null;
    html.push('<div class="pool-pager">'
      + (prev ? '<a href="' + routeFor(round.slug, prev.pool) + '">&larr; Pool ' + prev.pool + '</a>' : '<span></span>')
      + (next ? '<a href="' + routeFor(round.slug, next.pool) + '">Pool ' + next.pool + ' &rarr;</a>' : '<span></span>')
      + '</div>');

    dom.detail.innerHTML = html.join('');
  }

  function renderEmpty(message) {
    dom.detail.innerHTML = '<p class="placeholder">' + esc(message) + '</p>';
  }

  /* ---------------- top level ---------------- */

  function render() {
    var token = ++renderToken;
    var route = readRoute();
    var round = manifest.rounds.find(function (item) { return item.slug === route.round; }) || manifest.rounds[0];

    if (!round) {
      renderRoundNav(null);
      renderEmpty('No rounds have been published yet.');
      return;
    }

    renderRoundNav(round.slug);

    var entry = round.pools.find(function (item) { return item.pool === route.pool; }) || round.pools[0];
    if (!entry) {
      renderPoolNav(round, null, document.body.dataset.service);
      renderEmpty(round.label + ' has no pools published yet.');
      return;
    }

    renderPoolNav(round, entry.pool, document.body.dataset.service);
    renderEmpty('Loading pool ' + entry.pool + '…');

    loadPool(entry).then(function (pool) {
      if (token !== renderToken) return;
      var latest = readRoute();
      if (latest.round !== round.slug || latest.pool !== entry.pool) return;
      renderPool(round, entry, pool);
    }).catch(function (error) {
      if (token !== renderToken) return;
      if (error && error.notFound) {
        renderEmpty('Pool ' + entry.pool + ' is in the bracket, but its data file has not been published yet.');
      } else {
        renderEmpty('Could not load pool ' + entry.pool + ': ' + (error && error.message ? error.message : error));
      }
    });
  }

  function boot() {
    dom.toggle.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-service]');
      if (button) setService(button.dataset.service);
    });

    dom.pools.addEventListener('click', function (event) {
      var chip = event.target.closest('button[data-pool]');
      if (chip) window.location.hash = routeFor(chip.dataset.round, chip.dataset.pool);
    });

    document.addEventListener('keydown', function (event) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      var route = readRoute();
      var round = manifest && (manifest.rounds.find(function (item) { return item.slug === route.round; }) || manifest.rounds[0]);
      if (!round || !round.pools.length) return;
      var index = round.pools.findIndex(function (item) { return item.pool === route.pool; });
      if (index === -1) index = 0;
      var next = event.key === 'ArrowLeft' ? index - 1 : index + 1;
      if (next < 0 || next >= round.pools.length) return;
      window.location.hash = routeFor(round.slug, round.pools[next].pool);
    });

    window.addEventListener('hashchange', function () { if (manifest) render(); });

    applyService(currentService());

    loadJSON('data/manifest.json').then(function (data) {
      manifest = data;
      dom.meta.textContent = 'Bracket data updated ' + prettyDate(data.generated_at);
      if (Array.isArray(data.services) && data.services.length) {
        SERVICES = data.services.filter(function (s) { return LABEL[s]; });
      }
      if (!readRoute().round && manifest.rounds.length) {
        var first = manifest.rounds[0];
        window.location.hash = routeFor(first.slug, first.pools.length ? first.pools[0].pool : 1);
        return;
      }
      render();
    }).catch(function (error) {
      renderEmpty('Missing data/manifest.json (' + (error && error.message ? error.message : error)
        + '). Run the build step, then refresh.');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
