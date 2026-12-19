/* Your Pretext: weekly calendar, daily check-in, rest days. Data lives in the Apps Script backend. */
(function () {
  'use strict';
  var CFG = window.PRETEXT || {};
  var API = CFG.APPS_SCRIPT_URL;
  var token = (new URLSearchParams(location.search).get('id') || '').trim();
  var $ = function (id) { return document.getElementById(id); };

  // ---------- dates (all as YYYY-MM-DD strings in the person's local time) ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function localToday() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parts(s) { var m = s.split('-'); return [+m[0], +m[1] - 1, +m[2]]; }
  function addDays(s, n) { var p = parts(s); var d = new Date(Date.UTC(p[0], p[1], p[2] + n)); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function diffDays(a, b) { var x = parts(a), y = parts(b); return Math.round((Date.UTC(x[0], x[1], x[2]) - Date.UTC(y[0], y[1], y[2])) / 864e5); }
  function dow(s) { var p = parts(s); return new Date(Date.UTC(p[0], p[1], p[2])).getUTCDay(); } // 0 = Sunday
  function monday(s) { return addDays(s, -((dow(s) + 6) % 7)); }
  var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function dayNum(s) { return parts(s)[2]; }
  function longDate(s) { var p = parts(s); return WDL[dow(s)] + ' ' + p[2] + ' ' + MONL[p[1]]; }
  function shortDate(s) { var p = parts(s); return p[2] + ' ' + MON[p[1]]; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // ---------- state ----------
  var D = null;               // payload from the backend
  var today = localToday();
  var yesterday = addDays(today, -1);
  var START, END, weekAnchor, selected, mode = null, editing = false, longPick = 0;

  function day(d) { return (D.days && D.days[d]) || null; }
  function isFree(d) { return (D.freeDays || []).indexOf(d) > -1; }
  function inProgram(d) { return d >= START && d <= END; }
  function canCheckIn(d) { return d === today || d === yesterday; }
  function canRest(d) { return d >= yesterday && d <= END; }
  function status(d) {
    var x = day(d);
    if (x && x.s === 'writing') return 'done';
    if (x && x.s === 'rest') return 'rest';
    if (isFree(d)) return 'rest';
    if (inProgram(d) && d < today) return 'missed';
    return 'empty';
  }
  function postsOn(d) { var x = day(d); if (!x || x.s !== 'writing') return 0; var n = (x.links || []).length; return n + Math.min(x.long || 0, n); }
  function weekPosts(mon) { var t = 0; for (var i = 0; i < 7; i++) t += postsOn(addDays(mon, i)); return t; }
  function weekNo(mon) { return Math.floor(diffDays(mon, START) / 7) + 1; }
  function streak() {
    var s = 0, d = status(today) === 'done' || status(today) === 'rest' ? today : yesterday;
    while (d >= START) { var st = status(d); if (st === 'done' || st === 'rest') { s++; d = addDays(d, -1); } else break; }
    return s;
  }

  // ---------- network ----------
  function load() {
    if (!token || !API) return fail();
    fetch(API + '?me=' + encodeURIComponent(token))
      .then(function (r) { return r.json(); })
      .then(function (d) { if (!d || !d.ok) return fail(); D = d; init(); })
      .catch(fail);
  }
  function fail() { $('loading').hidden = true; $('error').hidden = false; }

  function save(date, payload, before) {
    var body = new URLSearchParams(Object.assign({ action: 'save', id: token, date: date }, payload));
    return fetch(API, { method: 'POST', body: body })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) throw new Error(res && res.error || 'save');
        return res;
      })
      .catch(function (e) {
        if (before === undefined) delete D.days[date]; else if (before === null) delete D.days[date]; else D.days[date] = before;
        render();
        toast(e && e.message === 'note' ? 'Add a line on what you did first.' : e && e.message === 'locked' ? 'That day is locked now.' : 'Couldn\u2019t save. Check your connection and try again.');
        throw e;
      });
  }

  var tt;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(function () { t.classList.remove('show'); }, 2600); }

  // ---------- init ----------
  function init() {
    START = D.start; END = addDays(START, D.weeks * 7 - 1);
    D.days = D.days || {};
    selected = today > END ? END : today;
    weekAnchor = monday(selected < START && diffDays(START, today) > 6 ? START : selected);
    $('loading').hidden = true; $('main').hidden = false;
    var first = String(D.name || '').trim().split(/\s+/)[0] || 'there';
    $('hello').textContent = 'Hi ' + first + '.';
    $('prev').onclick = function () { weekAnchor = addDays(weekAnchor, -7); render(); };
    $('next').onclick = function () { weekAnchor = addDays(weekAnchor, 7); render(); };
    render();
  }

  // ---------- render ----------
  function render() {
    var dn = diffDays(today, START) + 1;
    $('sub').textContent = today < START
      ? (diffDays(START, today) === 1 ? 'Pretext starts tomorrow. ' : 'Pretext starts ' + longDate(START) + '. ') + 'You can book rest days now.'
      : today > END ? 'Pretext is over. Look at everything you wrote.' : 'Day ' + dn + ' of ' + D.weeks * 7 + '.';
    var s = streak();
    $('streak').hidden = s < 1;
    $('streak').textContent = '\uD83D\uDD25 ' + s + (s === 1 ? ' day' : ' days');
    renderWeek(); renderCard(); renderGoals(); renderPast();
  }

  function renderWeek() {
    var firstMon = monday(today < START ? today : START), lastMon = monday(END);
    $('prev').disabled = weekAnchor <= firstMon;
    $('next').disabled = weekAnchor >= lastMon;
    var wn = weekNo(weekAnchor);
    $('wkName').textContent = weekAnchor < START ? 'Before we start' : 'Week ' + wn;
    $('wkDates').textContent = shortDate(weekAnchor) + ' \u2013 ' + shortDate(addDays(weekAnchor, 6));
    var html = '';
    for (var i = 0; i < 7; i++) {
      var d = addDays(weekAnchor, i), st = status(d);
      var cls = ['day', st];
      if (d === today) cls.push('today');
      if (d === selected) cls.push('sel');
      if (!inProgram(d) && !canCheckIn(d)) cls.push('out');
      var mark = st === 'done' ? '\u2713' : st === 'rest' ? (isFree(d) && !day(d) ? '\u2605' : 'R') : st === 'missed' ? '\u2013' : '';
      var label = longDate(d) + ': ' + (st === 'done' ? 'checked in' : st === 'rest' ? 'rest day' : st === 'missed' ? 'missed' : 'nothing yet');
      html += '<button class="' + cls.join(' ') + '" data-d="' + d + '" role="listitem" aria-label="' + label + '">' +
        '<span class="dw">' + WD[dow(d)] + '</span><span class="dn">' + dayNum(d) + '</span><span class="dot">' + mark + '</span></button>';
    }
    $('strip').innerHTML = html;
    Array.prototype.forEach.call($('strip').children, function (b) { b.onclick = function () { tap(b.getAttribute('data-d')); }; });
  }

  function tap(d) {
    var future = d > today;
    if (future && canRest(d) && !(isFree(d) && !day(d))) { toggleRest(d); }
    selected = d; editing = false; mode = null;
    render();
  }

  function toggleRest(d) {
    var before = day(d) ? JSON.parse(JSON.stringify(day(d))) : null;
    if (before && before.s === 'rest') {
      delete D.days[d];
      render(); toast(shortDate(d) + ' is back on.');
      save(d, { status: 'clear' }, before).catch(function () {});
    } else if (!before) {
      D.days[d] = { s: 'rest' };
      render(); toast(shortDate(d) + ' booked as a rest day.');
      save(d, { status: 'rest' }, null).catch(function () {});
    }
  }

  function renderCard() {
    var d = selected, x = day(d), st = status(d), c = $('card'), h = '';
    h += '<h2>' + (d === today ? 'Today' : d === yesterday ? 'Yesterday' : longDate(d)) + '</h2>';
    h += '<p class="when">' + longDate(d) + (inProgram(d) ? ' \u00B7 Week ' + weekNo(monday(d)) : '') + '</p>';

    if (canCheckIn(d)) {
      var m = mode || (x && x.s === 'rest' ? 'rest' : 'writing');
      if (x && x.s === 'writing' && !editing) {
        h += '<div class="done-note"><span class="tick">\u2713</span>' + esc(x.note) + '</div>';
        h += linksHtml(x.links, x.long);
        h += '<div class="row"><button class="btn ghost" id="edit">Edit</button></div>';
      } else if (m === 'rest' && x && x.s === 'rest' && !editing) {
        h += '<div class="rest-box">Rest day logged. Enjoy it.</div>';
        h += '<div class="row"><button class="btn ghost" id="toWriting">Actually, I wrote today</button></div>';
      } else {
        h += '<div class="seg"><button id="segW" class="' + (m === 'writing' ? 'on' : '') + '">Writing day</button><button id="segR" class="r ' + (m === 'rest' ? 'on' : '') + '">Rest day</button></div>';
        if (m === 'writing') {
          h += '<label for="note">What did you do?</label><p class="help">One line is plenty: drafting, editing and reading for a piece all count.</p>';
          h += '<textarea id="note" rows="2" maxlength="1000" placeholder="e.g. Drafted the intro of my piece on evals">' + esc(x && x.note || '') + '</textarea>';
          h += '<label for="links">Published anything?</label><p class="help">Optional. Paste each link on its own line. A piece counts if it\u2019s 500+ words and written by you.</p>';
          h += '<textarea id="links" rows="2" placeholder="https://...">' + esc((x && x.links || []).join('\n')) + '</textarea>';
          longPick = x && x.long || 0;
          h += '<div id="longWrap"' + ((x && x.links && x.links.length) ? '' : ' hidden') + '><label>How many are 2,000+ words?</label><p class="help">Each long piece counts as two posts.</p><div class="longs" id="longs">' +
            [0, 1, 2, 3].map(function (n) { return '<button data-n="' + n + '" class="' + (n === longPick ? 'on' : '') + '">' + (n === 0 ? 'None' : n) + '</button>'; }).join('') + '</div></div>';
          h += '<div class="row"><button class="btn" id="saveW">' + (x && x.s === 'writing' ? 'Save changes' : 'Check in') + '</button>' + (editing ? '<button class="btn ghost" id="cancel">Cancel</button>' : '') + '</div>';
        } else {
          h += '<p class="muted">No need to explain. Rest is part of the plan.</p>';
          h += '<div class="row"><button class="btn rest" id="saveR">Log rest day</button></div>';
        }
      }
    } else if (d > today) {
      if (!canRest(d)) h += '<p class="muted">Pretext has finished by then.</p>';
      else if (st === 'rest') {
        h += '<div class="rest-box">' + (isFree(d) && !x ? 'Day off for everyone. Nothing to do.' : 'Booked as a rest day. You won\u2019t need to check in.') + '</div>';
        if (x) h += '<div class="row"><button class="btn ghost" id="unrest">Switch it back on</button></div>';
      } else {
        h += '<p class="muted">Nothing booked. Going to be away or busy?</p>';
        h += '<div class="row"><button class="btn rest" id="rest">Book as a rest day</button></div>';
      }
    } else {
      if (x && x.s === 'writing') { h += '<div class="done-note"><span class="tick">\u2713</span>' + esc(x.note) + '</div>' + linksHtml(x.links, x.long); }
      else if (st === 'rest') h += '<div class="rest-box">Rest day.</div>';
      else if (st === 'missed') h += '<p class="muted">No check-in this day. That\u2019s OK: today is what counts.</p>';
      else h += '<p class="muted">Before Pretext started.</p>';
    }
    c.innerHTML = h;
    bindCard(d);
  }

  function linksHtml(links, long) {
    if (!links || !links.length) return '';
    return '<ul class="links">' + links.map(function (u) { return '<li><a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(u.replace(/^https?:\/\//, '')) + '</a></li>'; }).join('') + '</ul>' +
      (long ? '<p class="muted">' + long + ' long piece' + (long > 1 ? 's' : '') + ' (counts double)</p>' : '');
  }

  function bindCard(d) {
    var on = function (id, f) { var el = $(id); if (el) el.onclick = f; };
    on('edit', function () { editing = true; mode = 'writing'; renderCard(); });
    on('cancel', function () { editing = false; mode = null; renderCard(); });
    on('toWriting', function () { editing = true; mode = 'writing'; renderCard(); });
    on('segW', function () { mode = 'writing'; renderCard(); });
    on('segR', function () { mode = 'rest'; renderCard(); });
    on('rest', function () { toggleRest(d); });
    on('unrest', function () { toggleRest(d); });
    var links = $('links');
    if (links) links.oninput = function () { $('longWrap').hidden = !/https?:\/\//.test(links.value); };
    var longs = $('longs');
    if (longs) Array.prototype.forEach.call(longs.children, function (b) {
      b.onclick = function () { longPick = +b.getAttribute('data-n'); Array.prototype.forEach.call(longs.children, function (x) { x.classList.toggle('on', x === b); }); };
    });
    on('saveW', function () {
      var note = $('note').value.trim();
      if (!note) { toast('Add a line on what you did.'); $('note').focus(); return; }
      var raw = $('links').value;
      var urls = (raw.match(/https?:\/\/[^\s<>"]+/g) || []);
      var before = day(d) ? JSON.parse(JSON.stringify(day(d))) : null;
      D.days[d] = { s: 'writing', note: note, links: urls, long: Math.min(longPick, urls.length) };
      editing = false; mode = null;
      render(); toast(before && before.s === 'writing' ? 'Saved.' : 'Checked in. Nice work.');
      save(d, { status: 'writing', note: note, links: urls.join('\n'), long: Math.min(longPick, urls.length) }, before).catch(function () {});
    });
    on('saveR', function () {
      var before = day(d) ? JSON.parse(JSON.stringify(day(d))) : null;
      D.days[d] = { s: 'rest' }; editing = false; mode = null;
      render(); toast('Rest day logged.');
      save(d, { status: 'rest' }, before).catch(function () {});
    });
  }

  function tierFor(n) { return n >= D.stretch ? 'aspirational' : n >= D.target ? 'target' : n >= D.floor ? 'floor' : ''; }

  function renderGoals() {
    var mon = monday(selected < START ? START : selected > END ? END : selected);
    var n = weekPosts(mon), t = tierFor(n);
    var max = Math.max(D.stretch, n) + 1;
    var tick = function (v, name) { return '<div class="tick' + (n >= v ? ' hit' : '') + '" style="left:' + (v / max * 100) + '%"><span>' + name + ' ' + v + '</span></div>'; };
    var line = t === 'aspirational' ? 'Aspirational goal reached. What a week.' : t === 'target' ? 'Target hit.' : t === 'floor' ? 'Floor reached. ' + (D.target - n) + ' more for your target.' : n === 0 ? 'No posts yet this week.' : (D.floor - n) + ' more to reach your floor.';
    $('goals').innerHTML = '<h3>Week ' + weekNo(mon) + ' posts</h3><div class="big">' + n + (n === 1 ? ' post' : ' posts') + '</div>' +
      '<div class="bar"><div class="fill" style="width:' + Math.min(100, n / max * 100) + '%"></div>' + tick(D.floor, 'Floor') + tick(D.target, 'Target') + tick(D.stretch, 'Aspirational') + '</div>' +
      '<p class="muted" style="margin:0">' + line + '</p>';
  }

  function renderPast() {
    var html = '', w;
    for (w = D.weeks - 1; w >= 0; w--) {
      var mon = addDays(START, w * 7);
      if (mon > today) continue;
      var n = weekPosts(mon), t = tierFor(n), rows = '';
      for (var i = 0; i < 7; i++) {
        var d = addDays(mon, i); if (d > today) break;
        var x = day(d), st = status(d);
        var body = x && x.s === 'writing' ? esc(x.note) + (x.links && x.links.length ? '<br>' + x.links.map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(u.replace(/^https?:\/\//, '')) + '</a>'; }).join('<br>') : '')
          : st === 'rest' ? '<span class="muted">Rest</span>' : '<span class="muted">\u2013</span>';
        rows += '<div class="pd-row"><span class="d">' + WD[dow(d)] + ' ' + dayNum(d) + '</span><span class="n">' + body + '</span></div>';
      }
      var tiers = '<span class="' + (t === 'floor' ? 'hit' : '') + '">' + D.floor + '</span><span class="' + (t === 'target' ? 'hit' : '') + '">' + D.target + '</span><span class="' + (t === 'aspirational' ? 'hit' : '') + '">' + D.stretch + '</span>';
      html += '<details class="pw"' + (mon === monday(today) ? ' open' : '') + '><summary><b>Week ' + (w + 1) + ' \u00B7 ' + n + (n === 1 ? ' post' : ' posts') + '</b><span class="tiers">' + tiers + '</span></summary><div class="pd">' + rows + '</div></details>';
    }
    $('pastWrap').hidden = !html;
    $('past').innerHTML = html;
  }

  load();
})();
