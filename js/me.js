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
  var TEST = new URLSearchParams(location.search).get('test') === '1';
  var today = localToday();
  var yesterday = addDays(today, -1);
  var START, END, weekAnchor, selected, mode = null, editing = false, longPick = 0, popDay = null;

  // 'on' only means something on a day that's off for everyone; anywhere else it's a leftover, so treat the day as empty.
  function day(d) { var x = (D.days && D.days[d]) || null; return x && x.s === 'on' && !isFree(d) ? null : x; }
  function isFree(d) { return (D.freeDays || []).indexOf(d) > -1; }
  function inProgram(d) { return d >= START && d <= END; }
  // The rule on the site: check in by midnight, with twelve hours' grace. So yesterday stays open until noon, then locks.
  function inGrace() { return new Date().getHours() < 12; }
  function canCheckIn(d) { return d === today || (d === yesterday && inGrace()); }
  function canRest(d) { return (d >= today || (d === yesterday && inGrace())) && d <= END; }
  function status(d) {
    var x = day(d);
    if (x && x.s === 'writing') return 'done';
    if (x && x.s === 'rest') return 'rest';
    if (isFree(d) && !(x && x.s === 'on')) return 'rest';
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

  /* Ask the server to update the public site now. Nobody waits for it; the 15-minute update is the backup. */
  function refreshSite() {
    if (TEST) return;
    try { fetch(API, { method: 'POST', keepalive: true, body: new URLSearchParams({ action: 'refresh', id: token }) }).catch(function () {}); } catch (e) {}
  }

  function save(date, payload, before) {
    if (TEST) return Promise.resolve({ ok: true });   // test mode: nothing leaves the page
    var body = new URLSearchParams(Object.assign({ action: 'save', id: token, date: date }, payload));
    return fetch(API, { method: 'POST', body: body })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) throw new Error(res && res.error || 'save');
        refreshSite();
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
    try { localStorage.setItem('pretext_id', token); } catch (e) {}
    if (Date.now() < Date.UTC(2026, 11, 28, 12)) { $('matchGo').href = 'match?id=' + encodeURIComponent(token); $('matchCard').hidden = false; }
    $('prev').onclick = function () { weekAnchor = addDays(weekAnchor, -7); render(); };
    $('next').onclick = function () { weekAnchor = addDays(weekAnchor, 7); render(); };
    render();
    listing(); blogLink();
    if (TEST) testPanel();
    if (location.hash === '#listing') setTimeout(function () { var l = $('listing'); l.scrollIntoView({ behavior: 'smooth', block: 'center' }); l.classList.add('glow'); }, 600);
  }

  /* ---------- public or private on the homepage ---------- */
  function blogLink() {
    if (D.blog === undefined) return;
    var i = $('blog'), b = $('blogSave');
    i.value = D.blog; $('blogBox').hidden = false;
    $('blogBox').onsubmit = function (e) {
      e.preventDefault();
      var v = i.value.trim();
      if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v;
      if (v && !/^https?:\/\/[^\s.]+\.[^\s]{2,}$/i.test(v)) { toast('That link doesn\u2019t look quite right.'); i.focus(); return; }
      if (v === D.blog) { i.value = v; toast(v ? 'Already saved.' : 'Paste your link first.'); return; }
      if (TEST) { D.blog = i.value = v; toast('Saved.'); return; }
      b.disabled = true; b.textContent = 'Saving...';
      fetch(API, { method: 'POST', body: new URLSearchParams({ action: 'blog', id: token, blog: v }) })
        .then(function (r) { return r.json(); })
        .then(function (res) {
          if (!res || !res.ok) throw new Error('blog');
          D.blog = i.value = v; refreshSite();
          toast(!v ? 'Blog link removed.' : D.isPublic ? 'Saved. Your name on the homepage will link there in a minute or so.' : 'Saved. It\u2019ll show if you make your listing public.');
        })
        .catch(function () { toast('That didn\u2019t save. Check your connection and try again.'); })
        .then(function () { b.disabled = false; b.textContent = 'Save'; });
    };
  }

  function listing() {
    var box = $('listing'), btns = box.querySelectorAll('.ls-seg button'), busy = false;
    function show(pub) {
      Array.prototype.forEach.call(btns, function (b) { var on = (b.getAttribute('data-v') === 'yes') === pub; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      Array.prototype.forEach.call($('lsWhat').children, function (li) { li.classList.toggle('on', (li.getAttribute('data-v') === 'yes') === pub); });
    }
    show(!!D.isPublic);
    Array.prototype.forEach.call(btns, function (b) {
      b.onclick = function () {
        var pub = b.getAttribute('data-v') === 'yes';
        if (busy || pub === !!D.isPublic) return;
        busy = true; var before = !!D.isPublic; D.isPublic = pub; show(pub);
        var done = function () { busy = false; toast(pub ? 'You\u2019re public. The homepage updates in a minute or so.' : 'You\u2019re private. The homepage updates in a minute or so.'); };
        if (TEST) return done();
        fetch(API, { method: 'POST', body: new URLSearchParams({ action: 'listing', id: token, public: pub ? 'yes' : 'no' }) })
          .then(function (r) { return r.json(); })
          .then(function (res) { if (!res || !res.ok) throw new Error('listing'); refreshSite(); done(); })
          .catch(function () { busy = false; D.isPublic = before; show(before); toast('That didn\u2019t save. Check your connection and try again.'); });
      };
    });
  }

  /* ---------- test mode (&test=1): try goals, posts and dates without saving anything ---------- */
  function testPanel() {
    var fake = 0;
    var box = document.createElement('div');
    box.className = 'testbox';
    box.innerHTML =
      '<b>Test mode</b><span class="tb-note">Nothing is saved. Reload to reset.</span>' +
      '<label>Goals <input id="tg" value="' + D.floor + ' ' + D.target + ' ' + D.stretch + '" placeholder="1 3 5"></label>' +
      '<div class="tb-row"><button data-g="1 3 5">1 3 5</button><button data-g="2 2 2">2 2 2</button><button data-g="1 1 3">1 1 3</button><button data-g="1 5 5">1 5 5</button><button data-g="2 3 10">2 3 10</button><button data-g="7 14 21">7 14 21</button></div>' +
      '<label>Pretend today is <input id="tday" type="date" value="' + today + '"></label>' +
      '<div class="tb-row"><button id="tp1">+1 post today</button><button id="tpl">+1 long post</button><button id="tclr">Clear this week</button></div>';
    document.body.appendChild(box);
    var setGoals = function (str) {
      var n = String(str).trim().split(/[\s,\/]+/).map(Number).filter(function (x) { return x > 0; });
      if (n.length !== 3) { toast('Type three numbers, e.g. 1 3 5'); return; }
      D.floor = n[0]; D.target = n[1]; D.stretch = n[2];
      document.getElementById('tg').value = n.join(' ');
      prevCounts = null; shownWeek = null; render();
    };
    document.getElementById('tg').addEventListener('keydown', function (e) { if (e.key === 'Enter') setGoals(this.value); });
    document.getElementById('tg').addEventListener('change', function () { setGoals(this.value); });
    Array.prototype.forEach.call(box.querySelectorAll('[data-g]'), function (b) { b.onclick = function () { setGoals(b.getAttribute('data-g')); }; });
    document.getElementById('tday').onchange = function () {
      if (!this.value) return;
      today = this.value; yesterday = addDays(today, -1); selected = today; weekAnchor = monday(today);
      prevCounts = null; shownWeek = null; render();
    };
    var addPost = function (long) {
      var x = D.days[today];
      if (!x || x.s !== 'writing') x = D.days[today] = { s: 'writing', note: 'Test check-in', links: [], long: 0 };
      fake++; x.links = x.links.concat('https://example.com/test-post-' + fake);
      if (long) x.long = (x.long || 0) + 1;
      selected = today; weekAnchor = monday(today); render();
    };
    document.getElementById('tp1').onclick = function () { addPost(false); };
    document.getElementById('tpl').onclick = function () { addPost(true); };
    document.getElementById('tclr').onclick = function () {
      var mon = goalWeek();
      for (var i = 0; i < 7; i++) delete D.days[addDays(mon, i)];
      prevCounts = null; shownWeek = null; render();
    };
  }

  // ---------- render ----------
  function render() {
    var dn = diffDays(today, START) + 1;
    $('sub').textContent = today < START
      ? ''
      : today > END ? 'Pretext is over. Look at everything you wrote.' : 'Day ' + dn + ' of ' + D.weeks * 7 + '. ' + (status(today) === 'done' ? 'You\u2019ve checked in today. See you tomorrow.' : status(today) === 'rest' ? 'Rest day today. Enjoy it.' : 'One check-in a day. Tell us how today went below.');
    var s = streak();
    $('streak').hidden = s < 1;
    $('streak').innerHTML = '<span class="fl">\uD83D\uDD25</span>' + s + (s === 1 ? ' day' : ' days');
    renderWeek(); renderCard(); renderGoals(); renderPast();
    checkMilestones();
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
      if (d === popDay) cls.push('pop');
      if (!inProgram(d) && !canCheckIn(d)) cls.push('out');
      var mark = st === 'done' ? '\u2713' : st === 'rest' ? (isFree(d) && !day(d) ? '\u2605' : 'off') : st === 'missed' ? '\u2013' : '';
      var label = longDate(d) + ': ' + (st === 'done' ? 'checked in' : st === 'rest' ? 'rest day' : st === 'missed' ? 'missed' : 'nothing yet');
      html += '<button class="' + cls.join(' ') + '" data-d="' + d + '" role="listitem" aria-label="' + label + '">' +
        '<span class="dw">' + WD[dow(d)] + '</span><span class="dn">' + dayNum(d) + '</span><span class="dot">' + mark + '</span></button>';
    }
    $('strip').innerHTML = html; popDay = null;
    Array.prototype.forEach.call($('strip').children, function (b) { b.onclick = function () { tap(b.getAttribute('data-d')); }; });
  }

  function tap(d) {
    var future = d > today;
    if (future && canRest(d)) { toggleRest(d); popDay = d; }
    selected = d; editing = false; mode = null;
    render();
  }

  function toggleRest(d) {
    var before = day(d) ? JSON.parse(JSON.stringify(day(d))) : null;
    if (isFree(d) && (!before || before.s === 'rest')) {        // everyone's day off: switch it on for you
      D.days[d] = { s: 'on' };
      render(); toast(shortDate(d) + ' is switched on for you.');
      save(d, { status: 'on' }, before).catch(function () {});
    } else if (isFree(d) && before && before.s === 'on') {      // back to the default day off
      delete D.days[d];
      render(); toast(shortDate(d) + ' is a day off again.');
      save(d, { status: 'clear' }, before).catch(function () {});
    } else if (before && before.s === 'rest') {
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
    var named = '';
    var whenBits = [];
    if (d === today || d === yesterday) whenBits.push(longDate(d));
    if (named) whenBits.push(named);
    h += '<p class="when">' + whenBits.join(', ') + '</p>';

    if (canCheckIn(d)) {
      var m = mode || (x && x.s === 'rest' ? 'rest' : 'writing');
      if (x && x.s === 'writing' && !editing) {
        h += '<div class="done-note"><span class="tick">\u2713</span>' + esc(x.note) + '</div>';
        h += linksHtml(x.links, x.long);
        h += '<div class="row"><button class="btn ghost" id="edit">Edit</button></div>';
      } else if (!editing && !mode && !x && isFree(d)) {
        h += '<div class="rest-box"><b>Day off for everyone.</b> Nothing to do today.</div>';
        h += '<div class="row"><button class="btn ghost" id="toWriting">Actually, I wrote today</button></div>';
      } else if (m === 'rest' && x && x.s === 'rest' && !editing) {
        h += '<div class="rest-box">Rest day logged. Enjoy it.</div>';
        h += '<div class="row"><button class="btn ghost" id="toWriting">Actually, I wrote today</button></div>';
      } else {
        h += '<div class="seg"><button id="segW" class="' + (m === 'writing' ? 'on' : '') + '">Writing day</button><button id="segR" class="r ' + (m === 'rest' ? 'on' : '') + '">Rest day</button></div>';
        if (m === 'writing') {
          h += '<label for="note">What did you do?</label><p class="help">E.g. drafting, editing, reading for a piece. One sentence is plenty.</p>';
          h += '<textarea id="note" rows="2" maxlength="1000" placeholder="e.g. Drafted the intro of my piece on evals">' + esc(x && x.note || '') + '</textarea>';
          h += '<label for="links">Published anything?</label><p class="help">Submitting here is what counts toward your posts. Paste each link on a new line. A piece counts if it is over 500 words.</p>';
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
        var free = isFree(d) && !x;
        h += '<div class="rest-box">' + (free ? '<b>Day off for everyone.</b> You won\u2019t need to check in.' : '<b>Rest day booked.</b> You won\u2019t need to check in.') + '</div>';
        h += '<div class="row"><button class="btn ghost" id="unrest">' + (free ? 'I\u2019d rather write that day' : 'Switch it back on') + '</button></div>';
      } else if (isFree(d) && x && x.s === 'on') {
        h += '<p class="muted">Usually a day off for everyone, but you\u2019ve switched it on.</p>';
        h += '<div class="row"><button class="btn rest" id="rest">Make it a day off again</button></div>';
      } else {
        h += '<p class="muted">Nothing booked. Going to be away or busy?</p>';
        h += '<div class="row"><button class="btn rest" id="rest">Book as a rest day</button></div>';
      }
    } else {
      if (x && x.s === 'writing') { h += '<div class="done-note"><span class="tick">\u2713</span>' + esc(x.note) + '</div>' + linksHtml(x.links, x.long); }
      else if (st === 'rest') h += '<div class="rest-box">Rest day.</div>';
      else if (st === 'missed') h += '<p class="muted">No check-in this day, and it\u2019s locked now. If you made progress or published something, add it to today\u2019s check-in.</p>' +
        (canCheckIn(today) ? '<div class="row"><button class="btn ghost" id="goToday">Go to today</button></div>' : '');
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
    on('goToday', function () { selected = today; weekAnchor = monday(today); render(); });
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

  /* ---------- badges: the homepage's closed brush-stroke rings; the inside tells the tier ---------- */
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
    '<g id="ring-none"><circle r="10.6" fill="var(--blank)" stroke="var(--faint)" stroke-width="1" stroke-dasharray="1.6 2.2"/></g>' +
    '<g id="ring-floor"><circle r="9.6" fill="var(--blank)"/><path d="' + ribbonRing(-95, 300, 11.6, 3.6) + '" fill="url(#ring-grad)"/></g>' +
    '<g id="ring-target"><circle r="9.6" fill="var(--wash)"/><path d="' + ribbonRing(-95, 300, 11.6, 3.6) + '" fill="url(#ring-grad)"/></g>' +
    '<g id="ring-aspirational"><circle r="10.4" fill="url(#fill-asp)"/><path d="' + ribbonRing(-95, 300, 11.6, 3.8) + '" fill="url(#ring-grad)"/></g></defs></svg>');
  function ring(t) { return '<svg viewBox="-16 -16 32 32"><use href="#ring-' + (t || 'none') + '"/></svg>'; }


  /* ---------- the weekly meter ---------- */
  var shownWeek = null, shownN = 0, prevCounts = null;
  function goalWeek() { var m = weekAnchor, last = monday(END); return m < START ? START : m > last ? last : m; }

  function renderGoals() {
    var mon = goalWeek(), n = weekPosts(mon), t = tierFor(n);
    var max = Math.max(D.stretch * 1.14, n + .6);
    var pct = function (v) { return Math.min(100, v / max * 100); };
    // Goals at the same number share one marker; a label too close to the previous one moves above the bar.
    var groups = [];
    [['floor', 'Floor', D.floor], ['target', 'Target', D.target], ['aspirational', 'Aspirational', D.stretch]].forEach(function (g) {
      var last = groups[groups.length - 1];
      if (last && last.v === g[2]) { last.keys.push(g[0]); last.names.push(g[1]); }
      else groups.push({ v: g[2], keys: [g[0]], names: [g[1]] });
    });
    var lastBelow = -100;
    var markers = groups.map(function (g) {
      var p = pct(g.v), up = p - lastBelow < 22;
      if (!up) lastBelow = p;
      var label = g.names.length === 1 ? g.names[0] : g.names.length === 2 ? g.names[0] + ' and ' + g.names[1].toLowerCase() : 'All three goals';
      var top = g.keys[g.keys.length - 1], hit = n >= g.v;
      return '<div class="ms t-' + (hit ? top : 'none') + (hit ? ' hit' : '') + (up ? ' up' : '') + '" data-k="' + g.keys.join(' ') + '" data-t="' + top + '" style="left:' + p + '%">' + ring(hit ? top : 'none') + '<i>\u2713</i><span><b>' + g.v + '</b>' + label + '</span></div>';
    }).join('');
    var more = function (k, what) { return k + ' more for your ' + what + '.'; };
    var line = mon > today && n === 0 ? 'This week hasn\u2019t started yet.'
      : t === 'aspirational' ? '<b>Aspirational goal hit.</b> That\u2019s a big week.'
      : t === 'target' ? '<b>Target hit.</b> ' + (D.stretch > n ? more(D.stretch - n, 'aspirational goal') : '')
      : t === 'floor' ? '<b>Floor hit.</b> ' + more(D.target - n, 'target')
      : n === 0 ? 'No posts yet this week. A post is 500+ words, published anywhere public.'
      : more(D.floor - n, 'floor');
    var fromN = shownWeek === mon ? Math.min(shownN, n) : 0;
    $('goals').innerHTML = '<h2>Week ' + weekNo(mon) + '</h2><p class="gd">' + shortDate(mon) + ' to ' + shortDate(addDays(mon, 6)) + '</p>' +
      '<div class="big"><em id="cnt">' + fromN + '</em><small>' + (n === 1 ? 'post' : 'posts') + ' this week</small></div>' +
      '<div class="meter' + (markers.indexOf(' up"') > -1 ? ' roomy' : '') + '"><div class="track"></div><div class="fill" id="fill" style="width:' + pct(fromN) + '%"></div>' +
      markers + '</div>' +
      '<p class="line">' + line + '</p><div class="cheer" id="cheer"></div>';
    var fill = $('fill');
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      var p = pct(n);
      fill.style.backgroundSize = (p > 0 ? 10000 / p : 100) + '% 100%';
      fill.style.width = p + '%';
      countUp($('cnt'), fromN, n);
    }); });
    shownWeek = mon; shownN = n;
  }

  function countUp(el, from, to) {
    if (from === to) { el.textContent = to; return; }
    var t0 = performance.now(), dur = 900;
    (function step(t) {
      var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  /* Celebrate when a check-in carries a week past one of the goals. */
  function checkMilestones() {
    var counts = {}, w;
    for (w = 0; w < D.weeks; w++) { var m = addDays(START, w * 7); counts[m] = weekPosts(m); }
    if (prevCounts) {
      Object.keys(counts).forEach(function (m) {
        var a = prevCounts[m] || 0, b = counts[m], hit = null;
        [['floor', D.floor], ['target', D.target], ['aspirational', D.stretch]].forEach(function (g) { if (a < g[1] && b >= g[1]) hit = g[0]; });
        if (hit) celebrate(hit, m);
      });
    }
    prevCounts = counts;
  }

  function celebrate(tier, mon) {
    if (goalWeek() !== mon) { weekAnchor = mon; renderWeek(); renderGoals(); }
    var words = { floor: 'Floor hit!', target: 'Target hit!', aspirational: 'Aspirational goal hit!' }[tier];
    setTimeout(function () {
      var el = $('goals').querySelector('.ms[data-k~="' + tier + '"]');
      var cheer = $('cheer');
      if (cheer) { cheer.textContent = words; cheer.classList.add('show'); }
      toast(words);
      if (!el) return;
      el.classList.add('boom');
      var r = el.getBoundingClientRect();
      confetti(r.left + r.width / 2, r.top + r.height / 2, tier === 'aspirational' ? 220 : tier === 'target' ? 150 : 90);
    }, 950);
  }

  function confetti(x0, y0, count) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var c = $('confetti'), dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    var g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var cols = ['#3a1d8f', '#7d44c9', '#a12d79', '#d6337f', '#ff6b4a', '#ffb35c', '#c2a6ff'], P = [];
    for (var i = 0; i < count; i++) {
      var a = -Math.PI / 2 + (Math.random() - .5) * 2.2, v = 6 + Math.random() * 9;
      P.push({ x: x0, y: y0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6, vr: (Math.random() - .5) * .4,
        w: 3 + Math.random() * 3, h: 9 + Math.random() * 10, c: cols[i % cols.length], f: Math.random() * 6 });
    }
    var t0 = performance.now();
    (function frame(t) {
      var k = (t - t0) / 2600;
      g.clearRect(0, 0, innerWidth, innerHeight);
      P.forEach(function (p) {
        p.vy += .28; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.f += .15;
        g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.scale(Math.cos(p.f), 1);
        g.globalAlpha = Math.max(0, 1 - k * k); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
      });
      if (k < 1) requestAnimationFrame(frame); else g.clearRect(0, 0, innerWidth, innerHeight);
    })(t0);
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
      var tname = { floor: 'Floor hit', target: 'Target hit', aspirational: 'Aspirational goal hit' }[t] || 'Below floor';
      var tiers = '<span class="bd t-' + (t || 'none') + '" title="' + tname + '">' + ring(t) + '<b>' + n + '</b></span><span class="tn">' + tname + '</span>';
      html += '<details class="pw"' + (mon === monday(today) ? ' open' : '') + '><summary><span><b>Week ' + (w + 1) + '</b><small>' + n + (n === 1 ? ' post' : ' posts') + '</small></span><span class="tiers">' + tiers + '</span></summary><div class="pd">' + rows + '</div></details>';
    }
    $('pastWrap').hidden = !html;
    $('past').innerHTML = html;
  }

  /* ---------- the page's ribbons, as on the pact ---------- */
  function ribbons() {
    var R = window.Ribbons; if (!R) return;
    var scene = new R.Scene($('pageArt'), {
      glow: { duration: 8000, halfWidth: .06, strength: .9, step: 2, gapMin: 2000, gapRand: 4000 },
      make: function (W, H) {
        var left = { n: 260, alpha: .22, w: .75, colors: R.SILK, join: 1,
          pts: [[-W * .06, H * .05], [W * .17, H * .12], [W * -.05, H * .3], [W * .07, H * .46], [0, 0], [W * .17, H * .82], [-W * .06, H * .95]],
          tx: [20, 120, -120, 90, 0, -90, 20], ty: [0, -40, 50, -30, 0, 30, 0] };
        var right = Object.assign({}, left, { pts: left.pts.map(function (p) { return [W - p[0], H - p[1]]; }), tx: left.tx.map(function (v) { return -v; }), ty: left.ty.map(function (v) { return -v; }) });
        return [R.bezierRibbon(left), R.bezierRibbon(right)];
      }
    });
    scene.drawIn(2600, 100).then(function () { scene.startGlow(); });
    if (window.PretextBrand) window.PretextBrand.form(400);
    var nav = $('nav');
    window.addEventListener('scroll', function () { nav.classList.toggle('scrolled', window.scrollY > 10); }, { passive: true });
  }

  /* Join the Slack: stays on the page until they've clicked through or said they've joined. */
  (function () {
    var url = (window.PRETEXT || {}).SLACK_URL, card = $('slackCard');
    var seen = false; try { seen = localStorage.getItem('pretext_slack') === '1'; } catch (e) {}
    if (!url || !card || seen) return;
    $('slackGo').href = url;
    card.hidden = false;
    var done = function () { try { localStorage.setItem('pretext_slack', '1'); } catch (e) {} };
    $('slackGo').addEventListener('click', function () { done(); setTimeout(function () { card.hidden = true; }, 800); });
    $('slackHide').addEventListener('click', function () { done(); card.hidden = true; });
  })();

  ribbons();
  load();
})();
