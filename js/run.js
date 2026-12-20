/* The run so far: live numbers, your own box, starred friends and everyone's weeks.
   Data: the public Google Sheet (Summary, People, Posts) and, for "You", the Apps Script API with the link saved on this device. */
(function () {
  'use strict';
  var CFG = window.PRETEXT || {}, R = window.Ribbons;
  var $ = function (id) { return document.getElementById(id); };

  /* Someone who has opened their personal link on this device has signed up: swap "Sign the pact" for their page. */
  (function () {
    var id = ''; try { id = localStorage.getItem('pretext_id') || ''; } catch (e) {}
    if (!id) return;
    var href = 'me?id=' + encodeURIComponent(id);
    document.body.classList.add('is-member');   // straight to the numbers and their own box, no pitch
    Array.prototype.forEach.call(document.querySelectorAll('a[href="pact.html"]'), function (a) {
      a.href = href;
      if (a.hasAttribute('data-join')) {   // the big "Join us now" box becomes their way in
        a.querySelector('.cta-t').textContent = 'Your Pretext page';
        a.querySelector('.cta-s').textContent = 'Check in for today, book rest days and see how your week is going.';
        a.querySelector('.cta-go').textContent = 'Open your page';
        return;
      }
      a.textContent = a.closest('nav') && !a.closest('.foot-links') ? 'Your page' : a.closest('.foot-links') ? 'Your page' : 'Open your page';
    });
  })();
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var safeUrl = function (u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; };
  var section = $('run');
  if (!section || !CFG.PUBLIC_SHEET_ID) return;

  // ---------- data ----------
  function parseCSV(text) {
    var rows = [], row = [], f = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    if (!rows.length) return [];
    var h = rows[0];
    return rows.slice(1).filter(function (r) { return r.some(function (x) { return x !== ''; }); })
      .map(function (r) { var o = {}; h.forEach(function (k, i) { o[k] = r[i] == null ? '' : r[i]; }); return o; });
  }
  function sheet(name) {
    return fetch('https://docs.google.com/spreadsheets/d/' + CFG.PUBLIC_SHEET_ID + '/gviz/tq?tqx=out:csv&sheet=' + encodeURIComponent(name) + '&_=' + Date.now())
      .then(function (r) { if (!r.ok) throw new Error(name); return r.text(); }).then(parseCSV);
  }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  var START = '2026-12-21', WEEKS = 4, DAY = 0, CUR = -1;
  var PEOPLE = [], POSTS = {}, ME = null;
  var stars = {};
  try { (JSON.parse(localStorage.getItem('pretext_stars') || '[]')).forEach(function (n) { stars[n] = 1; }); } catch (e) {}
  function saveStars() { try { localStorage.setItem('pretext_stars', JSON.stringify(Object.keys(stars))); } catch (e) {} }

  // ---------- dates ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function parts(s) { var m = s.split('-'); return [+m[0], +m[1] - 1, +m[2]]; }
  function addDays(s, n) { var p = parts(s), d = new Date(Date.UTC(p[0], p[1], p[2] + n)); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function diffDays(a, b) { var x = parts(a), y = parts(b); return Math.round((Date.UTC(x[0], x[1], x[2]) - Date.UTC(y[0], y[1], y[2])) / 864e5); }
  function localToday() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  // ---------- badges: a closed brush-stroke ring; the inside tells the tier ----------
  function ribbonRing(a0, a1, r, wMax) {
    var N = 140, outer = [], inner = [];
    for (var i = 0; i <= N; i++) {
      var k = i / N, a = (a0 + (a1 - a0) * k) * Math.PI / 180, w = wMax * Math.pow(Math.sin(Math.PI * k), .55) + .25, rr = r + .35 * Math.sin(k * Math.PI * 3);
      outer.push([(rr + w / 2) * Math.cos(a), (rr + w / 2) * Math.sin(a)]); inner.push([(rr - w / 2) * Math.cos(a), (rr - w / 2) * Math.sin(a)]);
    }
    return 'M' + outer.concat(inner.reverse()).map(function (p) { return p[0].toFixed(2) + ' ' + p[1].toFixed(2); }).join('L') + 'Z';
  }
  document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
    '<linearGradient id="ring-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--p1)"/><stop offset=".55" stop-color="var(--p2)"/><stop offset="1" stop-color="var(--p3)"/></linearGradient>' +
    '<radialGradient id="fill-asp" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="var(--p3)"/><stop offset=".5" stop-color="var(--p2)"/><stop offset="1" stop-color="var(--p1)"/></radialGradient>' +
    '<g id="ring-none"><circle r="11.6" fill="none" stroke="var(--k-faint)" stroke-width=".9" stroke-dasharray="1.4 2.2"/></g>' +
    '<g id="ring-flr"><circle r="9.6" fill="var(--blank)"/><path d="' + ribbonRing(-95, 300, 11.6, 3.6) + '" fill="url(#ring-grad)"/></g>' +
    '<g id="ring-tgt"><circle r="9.6" fill="var(--wash)"/><path d="' + ribbonRing(-95, 300, 11.6, 3.6) + '" fill="url(#ring-grad)"/></g>' +
    '<g id="ring-asp"><circle r="10.4" fill="url(#fill-asp)"/><path d="' + ribbonRing(-95, 300, 11.6, 3.8) + '" fill="url(#ring-grad)"/></g></defs></svg>');
  var tierName = { asp: 'Aspirational', tgt: 'Target', flr: 'Floor', none: 'Below floor' };
  function tier(n, g) { return n >= g[2] ? 'asp' : n >= g[1] ? 'tgt' : n >= g[0] ? 'flr' : 'none'; }
  function badge(t, n, title, now) {
    if (t === 'fut') return '<span class="bd t-fut" aria-hidden="true"></span>';
    return '<span class="bd t-' + t + (now ? ' now' : '') + '" title="' + esc(title || '') + '"><svg viewBox="-16 -16 32 32"><use href="#ring-' + t + '"/></svg><b>' + (n == null ? '' : n) + '</b></span>';
  }
  function weeksHtml(w, g, big) {
    var h = '';
    for (var i = 0; i < WEEKS; i++) {
      if (i > CUR) { h += badge('fut'); continue; }
      var t = tier(w[i], g);
      h += badge(t, w[i], 'Week ' + (i + 1) + ': ' + w[i] + (w[i] === 1 ? ' post, ' : ' posts, ') + tierName[t].toLowerCase(), i === CUR);
    }
    return '<div class="weeks' + (big ? ' big' : '') + '">' + h + '</div>';
  }
  function prettyLink(u) { return String(u).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); }
  function weekDetail(p) {
    if (CUR < 0) return '<p class="more" style="margin:6px 0 14px">Weeks appear here once writing starts on 21 December.</p>';
    var out = '';
    for (var k = 0; k <= CUR; k++) {
      var n = p.weeks[k], t = tier(n, p.goals), list = (POSTS[p.name] || []).filter(function (x) { return x.week === k; });
      out += '<div class="dw"><div class="dwt">' + badge(t, n) + '<div><p class="dwh">Week ' + (k + 1) + '</p><p class="dwn">' + tierName[t] + '</p></div></div><p class="goals3">' +
        p.goals.map(function (v, j) { var nm = ['flr', 'tgt', 'asp'][j]; return '<span class="' + (t === nm ? 'on ' + nm : '') + '">' + ['Floor', 'Target', 'Aspirational'][j] + ' ' + v + '</span>'; }).join('') +
        '</p><ul>' + list.slice(0, 4).map(function (x) { var u = safeUrl(x.url); return '<li>' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(x.title && x.title !== x.url ? x.title : prettyLink(u)) + '</a>' : esc(x.title)) + '</li>'; }).join('') +
        (list.length > 4 ? '<li class="mute">and ' + (list.length - 4) + ' more</li>' : '') + (!list.length ? '<li class="mute">Nothing published</li>' : '') + '</ul></div>';
    }
    return out;
  }

  // ---------- render ----------
  var filter = 'all', q = '', openFriend = null, showAll = false;
  function nameHtml(p) { var u = safeUrl(p.blog); return u ? '<a class="pname" href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(p.name) + '</a>' : '<span class="pname">' + esc(p.name) + '</span>'; }
  function streakHtml(n) { return n ? '<span class="flame">&#x1F525;</span>' + n : '<span class="mute">&ndash;</span>'; }

  function row(p) {
    var on = !!stars[p.name];
    return '<details class="prow' + (on ? ' starred' : '') + '"><summary>' +
      '<button class="star' + (on ? ' on' : '') + '" data-n="' + esc(p.name) + '" aria-pressed="' + on + '" aria-label="' + (on ? 'Unstar ' : 'Star ') + esc(p.name) + '">' + (on ? '&#9733;' : '&#9734;') + '</button>' +
      '<span class="pn">' + nameHtml(p) + '</span>' +
      '<span class="pstreak">' + streakHtml(p.streak) + '</span>' + weeksHtml(p.weeks, p.goals) +
      '<span class="plast">' + (safeUrl(p.latestUrl) ? '<a href="' + esc(p.latestUrl) + '" target="_blank" rel="noopener">' + esc(p.latestTitle && p.latestTitle !== p.latestUrl ? p.latestTitle : prettyLink(p.latestUrl)) + '</a>' : '<span class="mute">Nothing published yet</span>') + '</span>' +
      '<span class="chev">&#8250;</span></summary><div class="pdet">' + weekDetail(p) + '</div></details>';
  }

  function friendCard(p) {
    var n = CUR >= 0 ? p.weeks[CUR] : 0, t = tier(n, p.goals), max = Math.max(p.goals[2] * 1.1, n + .5), pct = Math.min(100, n / max * 100);
    return '<div class="fcard' + (openFriend === p.name ? ' open' : '') + '" data-f="' + esc(p.name) + '" tabindex="0" role="button" aria-expanded="' + (openFriend === p.name) + '">' +
      '<button class="star on" data-n="' + esc(p.name) + '" aria-pressed="true" aria-label="Unstar ' + esc(p.name) + '">&#9733;</button>' +
      '<span class="fname">' + esc(p.name) + '</span>' +
      '<p class="fstreak">' + (p.streak ? '<span class="flame">&#x1F525;</span> ' + p.streak + (p.streak === 1 ? ' day' : ' days') : 'No streak yet') + '</p>' +
      '<div class="rmeter sm" data-p="' + pct + '"><div class="rb-host rm-art" aria-hidden="true"></div>' +
      p.goals.map(function (v) { return '<i class="mk' + (n >= v ? ' hit' : '') + '" style="left:' + Math.min(100, v / max * 100) + '%"></i>'; }).join('') + '</div>' +
      '<p class="fline"><b>' + n + (n === 1 ? ' post' : ' posts') + '</b> this week' + (CUR >= 0 && t !== 'none' ? ', ' + tierName[t].toLowerCase() : '') + '</p>' +
      weeksHtml(p.weeks, p.goals) + '<span class="fmore">' + (openFriend === p.name ? 'Hide weeks' : 'See their weeks') + '</span></div>';
  }

  function draw() {
    // friends
    var fr = PEOPLE.filter(function (p) { return stars[p.name]; });
    $('friends').innerHTML = fr.map(friendCard).join('') +
      '<div class="fcard add"><p>Add friends</p><span>Star anyone in the list below and they&rsquo;ll show up here on this device.</span></div>';
    var of = fr.filter(function (p) { return p.name === openFriend; })[0], dr = $('fdrawer');
    dr.hidden = !of;
    if (of) dr.innerHTML = '<div class="fd-head"><div><h4>' + nameHtml(of) + '</h4></div><button class="fd-x" aria-label="Close">&times;</button></div><div class="pdet">' + weekDetail(of) + '</div>';
    // everyone
    var list = PEOPLE.filter(function (p) {
      if (q && p.name.toLowerCase().indexOf(q) < 0) return false;
      if (filter === 'star') return !!stars[p.name];
      if (filter === 'like') return ME && Math.abs(p.goals[2] - ME.goals[2]) <= 1;
      return true;
    });
    var LIMIT = 30, shown = showAll || q || filter !== 'all' ? list : list.slice(0, LIMIT);
    $('list').innerHTML = shown.map(row).join('') || '<p class="more">No one matches that.</p>';
    $('more').innerHTML = shown.length < list.length ? '<button class="btn ghost" id="showAll">Show all ' + list.length + ' writers</button>' : 'Everyone is listed in alphabetical order, so there&rsquo;s no leaderboard.';
    var sa = $('showAll'); if (sa) sa.onclick = function () { showAll = true; draw(); };
    // wiring
    Array.prototype.forEach.call(section.querySelectorAll('.star'), function (b) {
      b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); var n = b.getAttribute('data-n'); if (stars[n]) { delete stars[n]; if (openFriend === n) openFriend = null; } else stars[n] = 1; saveStars(); draw(); };
    });
    Array.prototype.forEach.call(section.querySelectorAll('.fcard[data-f]'), function (c) {
      c.onclick = function (e) { if (e.target.closest('.star') || e.target.closest('a')) return; openFriend = openFriend === c.getAttribute('data-f') ? null : c.getAttribute('data-f'); draw(); };
      c.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.click(); } };
    });
    var x = dr.querySelector('.fd-x'); if (x) x.onclick = function () { openFriend = null; draw(); };
    ribbonMeters();
  }

  function drawYou() {
    var box = $('you');
    if (!ME) { box.hidden = true; return; }
    box.hidden = false;
    var n = CUR >= 0 ? ME.weeks[CUR] : 0, g = ME.goals, max = Math.max(g[2] * 1.14, n + .6), t = tier(n, g);
    $('youName').textContent = ME.name;
    $('youStreak').innerHTML = ME.streak ? '<span class="flame">&#x1F525;</span> ' + ME.streak + (ME.streak === 1 ? ' day in a row' : ' days in a row') : (new Date() < localStart() ? 'Your streak starts on 21 December' : 'Check in today to start a streak');
    $('youMeter').setAttribute('data-p', Math.min(100, n / max * 100));
    $('youMeter').innerHTML = '<div class="rb-host rm-art" aria-hidden="true"></div>' + g.map(function (v) { return '<i class="mk' + (n >= v && CUR >= 0 ? ' hit' : '') + '" style="left:' + Math.min(100, v / max * 100) + '%"><span>' + v + '</span></i>'; }).join('');
    var more = function (k, w) { return k + ' more for your ' + w + '.'; };
    $('youLine').innerHTML = CUR < 0 ? 'Writing starts on <b>21 December</b>.'
      : '<b>' + n + (n === 1 ? ' post.' : ' posts.') + '</b> ' + (t === 'asp' ? 'Aspirational goal hit.' : t === 'tgt' ? 'Target hit' + (g[2] > n ? ', ' + more(g[2] - n, 'aspirational goal') : '.') : t === 'flr' ? 'Floor hit, ' + more(g[1] - n, 'target') : more(g[0] - n, 'floor'));
    $('youWeeks').innerHTML = weeksHtml(ME.weeks, g, true).replace(/^<div class="weeks big">|<\/div>$/g, '');
    $('youOpen').href = 'me?id=' + encodeURIComponent(ME.id);
  }

  // ---------- ribbons ----------
  function ribbonMeters() {
    if (!R) return;
    Array.prototype.forEach.call(section.querySelectorAll('.rmeter'), function (m) {
      var host = m.querySelector('.rm-art'); if (!host || host.dataset.done) return; host.dataset.done = 1;
      var pct = +m.getAttribute('data-p') / 100, small = m.classList.contains('sm');
      if (pct <= 0) return;
      var pal = R.SILK;
      var sc = new R.Scene(host, {
        glow: { duration: 2600, halfWidth: .14, strength: 1, step: 1, gapMin: 1800, gapRand: 3000 },
        make: function (Wd, H) {
          var L = Math.max(6, Wd * pct), mid = H / 2, amp = small ? 7 : 13;
          return [R.customRibbon({ n: small ? 40 : 70, w: .7, colors: pal, glowGain: 2,
            alpha: function (k) { return .55 * Math.pow(Math.sin(Math.PI * k), .5) + .15; },
            path: function (i, k) {
              var u = k - .5, pts = [];
              for (var X = 0; X <= L; X += 1) {
                var s = X / Math.max(L, 1), w = amp * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, s * 1.05)));
                pts.push([X, mid + u * w * Math.cos(s * Math.PI * 2.2 + u * .8) + 1.2 * Math.sin(X / 18)]);
              }
              return pts;
            } })];
        }
      });
      sc.drawIn(small ? 1200 : 1800, 250).then(function () { sc.startGlow(); });
    });
  }
  function frameRibbons() {
    if (!R) return;
    var sc = new R.Scene($('pulseArt'), {
      glow: { duration: 7000, halfWidth: .07, strength: .9, step: 2, gapMin: 1500, gapRand: 3000 },
      make: function (Wd, H) {
        function band(y0, flip) {
          return R.customRibbon({ n: 120, w: .7, colors: R.SILK, glowGain: 2.2,
            alpha: function (k) { return .5 * Math.pow(Math.sin(Math.PI * k), .5) + .1; },
            path: function (i, k) {
              var u = k - .5, pts = [];
              for (var X = -20; X <= Wd + 20; X += 2) {
                var t = X / Wd, tt = flip ? 1 - t : t, w = 9 + 13 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, tt))), 1.5);
                pts.push([X, y0 + (flip ? -1 : 1) * 11 * Math.sin(tt * Math.PI * 2.7 - .6) + u * w * Math.cos(tt * Math.PI * 3.2 + u * .7)]);
              }
              return pts;
            } });
        }
        return [band(34, true), band(H - 36, false)];
      }
    });
    var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); sc.drawIn(2400, 100).then(function () { sc.startGlow(); }); countUps(); } }, { threshold: .25 });
    io.observe($('pulse'));
    var u = $('youU');
    if (u && ME) {
      var us = new R.Scene(u, {
        glow: { crisp: true, halo: 2.5, duration: 2400, halfWidth: .16, strength: 1, step: 1, gapMin: 5000, gapRand: 6000 },
        make: function (Wd, H) {
          return [R.customRibbon({ n: 120, w: .6, colors: R.SILK, glowGain: 1.9,
            alpha: function (k) { return .5 * Math.pow(Math.sin(Math.PI * k), .45); },
            path: function (i, k) {
              var uu = k - .5, pts = [];
              for (var X = 0; X <= Wd; X += .75) { var s = X / Wd, w = 2 + 11 * Math.pow(s, 1.2); pts.push([X, H * .4 + 2 * Math.sin(s * Math.PI * 1.6 - .4) + uu * w * Math.cos(s * Math.PI * .8 + uu * .5)]); }
              return pts;
            } })];
        }
      });
      us.drawIn(1600, 300).then(function () { us.startGlow(); });
    }
  }
  /* Pretext starts at midnight on each person's own clock. Before that: a live countdown. After: Day N of 28. */
  function localStart() { var p = START.split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 0, 0, 0); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function startClock() {
    var el = $('statC'), lab = $('statCl'), line = $('startLine');
    el.setAttribute('data-clock', '');
    el.removeAttribute('data-count');
    function tick() {
      var now = new Date(), st = localStart(), ms = st - now;
      if (ms > 0) {
        var s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
        el.classList.add('clock');
        el.textContent = d > 0 ? d + 'd ' + h + 'h' : two(h) + ':' + two(m) + ':' + two(sec);
        lab.textContent = 'until we start, at midnight your time';
        if (line) { line.innerHTML = '<i></i><span>Starts in <b>' + (d > 0 ? d + 'd ' + h + 'h ' + two(m) + 'm' : two(h) + ':' + two(m) + ':' + two(sec)) + '</b>, at midnight your time</span>'; line.classList.remove('live'); }
      } else {
        var day = Math.min(WEEKS * 7, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - st) / 86400000) + 1);
        el.classList.remove('clock');
        if (el.textContent !== String(day)) el.textContent = day;
        lab.textContent = 'days in, of ' + WEEKS * 7;
        if (line) { line.innerHTML = '<i></i>' + (day === 1 ? 'Pretext has begun. Today is day 1.' : 'Pretext is live. Today is day ' + day + ' of ' + WEEKS * 7 + '.'); line.classList.add('live'); }
        if (ms > -2000 && line) { line.classList.add('flash'); }
      }
    }
    tick(); setInterval(tick, 1000);
  }

  /* One silk ribbon each for the join box and the closing band, drawn on ink. */
  function silk(host, shape, delay) {
    if (!R || !host) return;
    var sc = new R.Scene(host, {
      glow: { duration: 7000, halfWidth: .08, strength: .9, step: 2, gapMin: 2500, gapRand: 4000 },
      make: function (W, H) {
        return [R.customRibbon({ n: shape.n || 150, w: .7, colors: R.SILK, glowGain: 1.6,
          alpha: function (k) { return (shape.alpha || .5) * Math.pow(Math.sin(Math.PI * k), .5); },
          path: function (i, k) {
            var u = k - .5, pts = [];
            for (var X = -20; X <= W + 20; X += 1.5) {
              var t = X / W, y = shape.y(t, H), w = shape.w(t, H);
              pts.push([X, y + u * w * Math.cos(t * Math.PI * (shape.twist || 2.4) + u * .9 + (shape.phase || 0))]);
            }
            return pts;
          } })];
      }
    });
    var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); sc.drawIn(2200, delay || 0).then(function () { sc.startGlow(); }); } }, { threshold: .15 });
    io.observe(host);
  }
  silk($('joinArt'), { n: 130, alpha: .6, twist: 2.2, phase: .4,
    y: function (t, H) { return H * (1.06 - .80 * Math.pow(t, H > 230 ? 3.4 : 2.3)); },
    w: function (t, H) { return H * (.04 + .62 * Math.pow(t, 2)); } }, 300);
  silk($('dashFootArt'), { n: 190, alpha: .5, twist: 2.8, phase: 1.1,
    y: function (t, H) { return H * (.16 + .10 * Math.sin(t * Math.PI * 2.1 + .3) + .30 * Math.pow(t, 2.2)); },
    w: function (t, H) { return H * (.05 + .50 * Math.pow(t, 1.7)); } }, 0);

  function countUps() {
    Array.prototype.forEach.call(section.querySelectorAll('[data-count]'), function (el) {
      if (el.hasAttribute('data-clock')) return;
      var to = +el.getAttribute('data-count'), t0 = performance.now();
      (function step(t) { var k = Math.min(1, (t - t0) / 1600), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(to * e).toLocaleString('en-US'); if (k < 1) requestAnimationFrame(step); })(t0);
    });
  }

  // ---------- load ----------
  function loadMe() {
    var id = ''; try { id = localStorage.getItem('pretext_id') || ''; } catch (e) {}
    if (!id || !CFG.APPS_SCRIPT_URL) return Promise.resolve(null);
    return fetch(CFG.APPS_SCRIPT_URL + '?me=' + encodeURIComponent(id)).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.ok) return null;
      var w = [0, 0, 0, 0], days = d.days || {};
      Object.keys(days).forEach(function (date) {
        var x = days[date], wk = Math.floor(diffDays(date, d.start) / 7);
        if (x.s !== 'writing' || wk < 0 || wk >= WEEKS) return;
        var nl = (x.links || []).length; w[wk] += nl + Math.min(x.long || 0, nl);
      });
      var today = localToday(), s = 0, dd = days[today] ? today : addDays(today, -1);
      while (dd >= d.start) { var x = days[dd]; if ((x && (x.s === 'writing' || x.s === 'rest')) || ((d.freeDays || []).indexOf(dd) > -1 && !(x && x.s === 'on'))) { s++; dd = addDays(dd, -1); } else break; }
      return { id: id, name: d.name, goals: [d.floor, d.target, d.stretch], weeks: w, streak: s };
    }).catch(function () { return null; });
  }

  Promise.all([sheet('Summary'), sheet('People'), sheet('Posts').catch(function () { return []; }), loadMe()]).then(function (res) {
    var sum = {}; res[0].forEach(function (r) { sum[r.Key] = r.Value; });
    START = sum.start || START; WEEKS = num(sum.weeks) || WEEKS; DAY = num(sum.day);
    CUR = DAY > 0 ? Math.min(WEEKS - 1, Math.floor((DAY - 1) / 7)) : -1;
    var hide = (CFG.HIDE_NAMES || []).map(function (n) { return n.toLowerCase(); });
    PEOPLE = res[1].filter(function (p) { return p.Name && hide.indexOf(String(p.Name).trim().toLowerCase()) < 0; }).map(function (p) {
      var w = []; for (var i = 1; i <= WEEKS; i++) w.push(num(p['W' + i]));
      return { name: String(p.Name).trim(), blog: p.Blog, goals: [num(p.Floor) || 1, num(p.Target) || 1, num(p.Stretch) || 1], streak: num(p.Streak),
        weeks: w, latestTitle: p.LatestTitle, latestUrl: p.LatestUrl };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    res[2].forEach(function (x) {
      var wk = x.Date ? Math.floor(diffDays(String(x.Date).slice(0, 10), START) / 7) : -1;
      (POSTS[x.Name] = POSTS[x.Name] || []).push({ week: wk, title: x.Title, url: x.URL });
    });
    ME = res[3];
    if (ME && ME.name && $('hiMe')) {
      var started = new Date() >= localStart();
      var dn = '';
      $('hiMe').innerHTML = 'Welcome back, <em>' + esc(String(ME.name).trim().split(/\s+/)[0]) + '</em>.';
      $('hiSub').textContent = started ? 'Here\u2019s how everyone is doing, you included.' : 'Here\u2019s everyone you\u2019re about to write alongside.';
    }
    var hidden = res[1].length - PEOPLE.length;
    var pieces = num(sum.pieces), writers = Math.max(0, num(sum.writers) - hidden);
    $('statA').setAttribute('data-count', pieces);
    $('statB').setAttribute('data-count', DAY > 0 ? num(sum.checked_in_today) : writers);
    $('statBl').textContent = DAY > 0 ? 'writers checked in today' : 'writers signed up';
    startClock();
    $('count').textContent = PEOPLE.length + ' listed publicly';
    if (ME) $('chips').insertAdjacentHTML('beforeend', '<button data-f="like">Goals like yours</button>');
    Array.prototype.forEach.call($('chips').querySelectorAll('button'), function (b) {
      b.onclick = function () { filter = b.getAttribute('data-f'); Array.prototype.forEach.call($('chips').querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); }); draw(); };
    });
    $('q').oninput = function () { q = this.value.trim().toLowerCase(); draw(); };
    $('legend').innerHTML = '<span>' + badge('none', '') + 'Below floor</span><span>' + badge('flr', '') + 'Floor</span><span>' + badge('tgt', '') + 'Target</span><span>' + badge('asp', '') + 'Aspirational</span><span>The number is posts that week</span>';
    section.hidden = false;
    drawYou(); draw(); frameRibbons();
  }).catch(function (e) { console.warn('The run so far: data unavailable', e); });
})();
