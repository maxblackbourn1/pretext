/* The sprint page. Data: the public Google Sheet (Summary, People, Posts, Highlights) and, for "you", the Apps Script API with the link saved on this device. */
(() => {
  const { $, still, esc, badge, tier, TN, id: MYID, mine, add, up, live, frame, redo } = PX, CFG = window.PRETEXT || {};
  const num = v => { const n = Number(v); return isFinite(n) ? n : 0 }, safe = u => { u = String(u || ''); if (!/^https?:\/\//i.test(u) || /\/editPost/.test(u)) return ''; return /\/publish\/post/.test(u) ? u.replace(/^(https?:\/\/[^/]+).*$/, '$1') : u };
  const words = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  // ---------- reading the sheet
  function csv(text) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false } else f += c } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = '' } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = '' } else if (c !== '\r') f += c }
    if (f !== '' || row.length) { row.push(f); rows.push(row) }
    const h = rows[0] || []; return rows.slice(1).filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] == null ? '' : r[i]])));
  }
  const sheet = name => fetch(`https://docs.google.com/spreadsheets/d/${CFG.PUBLIC_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(name)}&_=${Date.now()}`).then(r => { if (!r.ok) throw new Error(name); return r.text() }).then(csv);

  // ---------- dates
  let START = CFG.START_DATE || '2026-12-21', WEEKS = 4;
  const parts = s => { const m = String(s).slice(0, 10).split('-'); return [+m[0], +m[1] - 1, +m[2]] }, utc = s => { const p = parts(s); return Date.UTC(p[0], p[1], p[2]) };
  const diff = (a, b) => Math.round((utc(a) - utc(b)) / 864e5), iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const plus = (s, n) => new Date(utc(s) + n * 864e5).toISOString().slice(0, 10), today = () => iso(new Date());
  const date = k => { const p = parts(plus(START, k)); return new Date(p[0], p[1], p[2]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) };
  const raw = () => diff(today(), START) + 1, TOTAL = () => WEEKS * 7;
  let day = Math.max(1, Math.min(28, raw())), sel = day;
  const cur = () => (day - 1) / 7 | 0;

  // ---------- a readable title from a link (people paste links, not titles)
  const FIX = { ai: 'AI', agi: 'AGI', asi: 'ASI', llm: 'LLM', llms: 'LLMs', rl: 'RL', rlhf: 'RLHF', rsp: 'RSP', fdt: 'FDT', us: 'US', uk: 'UK', eu: 'EU', un: 'UN', i: 'I', im: 'I’m', ive: 'I’ve', ill: 'I’ll', dont: 'don’t', cant: 'can’t', wont: 'won’t', isnt: 'isn’t', doesnt: 'doesn’t', didnt: 'didn’t', arent: 'aren’t', whos: 'who’s', whats: 'what’s', thats: 'that’s', todays: 'today’s', claude: 'Claude', claudes: 'Claude’s', gpt: 'GPT', openai: 'OpenAI', anthropic: 'Anthropic', deepmind: 'DeepMind', pretext: 'Pretext', december: 'December', january: 'January', californians: 'Californians', french: 'French', poland: 'Poland', mom: 'Mom', dad: 'Dad', youre: 'you’re', theyre: 'they’re', were: 'were' };
  const TAIL = new Set('a an the of and or to for in on with from by is are whos what when how why about into that this explain at as'.split(' '));
  function title(t, u, who) {
    if (t && !/^https?:/i.test(t)) return t;
    let p; try { p = new URL(u) } catch (e) { return 'A new post' }
    const h = p.hostname.replace(/^www\./, ''), seg = p.pathname.split('/').filter(Boolean);
    const generic = h.includes('linkedin') || h === 'lnkd.in' ? 'A post on LinkedIn' : h.includes('youtu') ? 'A video on YouTube' : h.includes('tiktok') ? 'A video on TikTok' : /\/note\//.test(p.pathname) ? 'A note on Substack' : h.includes('substack') ? 'A post on Substack' : h.includes('google.com') ? 'A shared document' : h.includes('lesswrong') ? 'A post on LessWrong' : h.includes('medium') ? 'A post on Medium' : 'A post on ' + h;
    if (/\/(note|home|publish|status|editPost)(\/|$)/.test(p.pathname) || h === 'lnkd.in' || h.includes('youtu') || h.includes('tiktok') || h.includes('google.com')) return generic;
    let s = seg[seg.length - 1] || ''; if (/^index\.\w+$/.test(s)) s = seg[seg.length - 2] || '';
    if (h.includes('linkedin') && /^posts$/.test(seg[0] || '')) s = (s.split('_')[1] || '').replace(/-(ugcPost|activity|share)-.*$/, '');
    if (h.includes('linkedin') && seg[0] === 'pulse') { s = s.replace(/-[a-z0-9]{5,6}$/, ''); const last = String(who || '').toLowerCase().split(/\s+/).pop(); if (last) s = s.replace(new RegExp('-[a-z]+-' + last.replace(/[^a-z]/g, '') + '$', 'i'), '') }   // LinkedIn adds the author's name
    try { s = decodeURIComponent(s) } catch (e) {}
    s = s.replace(/\.(html?|md|php)$/, '').replace(/-?[0-9a-f]{12,}$/i, '');
    if (!/[a-z]{3}/i.test(s) || (!/[-_]/.test(s) && s.length > 24)) return generic;
    s = s.replace(/\b(we|you|they)[-_](re|ve|ll)(?=[-_])/gi, '$1’$2');
    const w = s.split(/[-_]+/).filter(Boolean); if (!w.length) return generic;
    const cut = w.length > 3 && TAIL.has(w[w.length - 1].toLowerCase());
    let out = w.map((x, i) => { const l = x.toLowerCase(); if (l === 'us' && /^(of|let|for|with|to|all|between|among|about|tells?|makes?|gives?|helps?|lets)$/i.test(w[i - 1] || '')) return l; return FIX[l] || (i ? l : l[0].toUpperCase() + l.slice(1)) }).join(' ');
    return (out[0].toUpperCase() + out.slice(1)).slice(0, 110) + (cut ? '…' : '');
  }
  // a link into someone's private editor is no use to a reader, so it goes to their blog instead
  const link = (u, blog) => /\/editPost|\/publish\/post/.test(u) ? safe(blog) || safe(u) : safe(u);

  // ---------- state
  let PEOPLE = [], POSTS = [], PER = Array(28).fill(0), ME = null, FAV = [], STATS = null, q = '', filter = 'all', showAll = false;
  const stars = new Set(); try { JSON.parse(localStorage.getItem('pretext_stars') || '[]').forEach(n => stars.add(n)) } catch (e) {}
  const saveStars = () => { try { localStorage.setItem('pretext_stars', JSON.stringify([...stars])) } catch (e) {} };
  const open = new Set();

  // ---------- the three numbers
  function say() {
    const n = v => Number(v).toLocaleString('en-GB'), d = raw(), S = STATS;
    const T = d < 1 ? [['Day 0', 'We start on 21 December']] : [['Day ' + day, 'of ' + TOTAL()]];
    T.push(S ? d > TOTAL() ? [n(S.writers), 'writers signed the pact'] : [n(S.today), `of ${n(S.writers)} writers checked in today`] : ['–', 'writers checked in today'], S ? [n(S.pieces), S.pieces === 1 ? 'piece has been published so far' : d > TOTAL() ? 'pieces published' : 'pieces have been published so far'] : ['–', 'pieces have been published so far']);
    const C = [['#4a1cb8', '#fff'], ['#ffb98f', '#130d1c'], ['#ffd3e2', '#3b0f35']];
    $('say').innerHTML = T.map((t, i) => `<div style="--c:${C[i][0]};--k:${C[i][1]}"><b>${t[0]}</b><span>${t[1]}</span></div>`).join('');
  }
  const count = () => $('say').querySelectorAll('b').forEach(b => { const x = b.textContent, n = +x.replace(/\D/g, ''); if (!n) return; const pre = x.startsWith('Day') ? 'Day ' : '', a = performance.now(), f = t => { const k = Math.min(1, Math.max(0, (t - a) / 1700)), e = 1 - Math.pow(1 - k, 4); b.textContent = pre + Math.round(n * e).toLocaleString('en-GB'); if (k < 1 && b.isConnected) requestAnimationFrame(f) }; requestAnimationFrame(f) });

  // ---------- covers
  const rnd = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };
  const hash = s => { let h = 7; for (const c of s) h = Math.imul(h ^ c.charCodeAt(), 16777619); return h >>> 0 };
  let snapS = null, snapC = null, snapW = 0, snapH = 0;
  function snap(cv, def, w, h) {
    if (!w || !h) return false;
    if (!snapC) { snapC = document.createElement('canvas'); snapC.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none'; document.body.append(snapC); snapS = Silk(snapC, { keep: 1, seg: 220, still: 1, ...def }) }
    if (!snapS) return true;
    snapS.use({ still: 1, ...def });
    if (w !== snapW || h !== snapH) { snapC.style.width = w + 'px'; snapC.style.height = h + 'px'; snapS.size(); snapC.style.width = snapC.style.height = '1px'; snapW = w; snapH = h }   // resizing is slow, so only when it changes
    snapS.draw(2); cv.width = snapC.width; cv.height = snapC.height; cv.getContext('2d').drawImage(snapC, 0, 0); return true;
  }
  const G = [['#4a1cb8', '#fff', 'ice', 0], ['#ffb98f', '#130d1c', 'silk', 0], ['#0f0a18', '#fff', 'night', 1], ['#f4503f', '#fff', 'ember', 0], ['#c9f0e4', '#0b2a5a', 'sea', 0], ['#ffffff', '#130d1c', 'silk', 0], ['#ffd9e6', '#3b0f35', 'dusk', 0], ['#12307f', '#fff', 'sea', 1], ['#ffcf5c', '#2b1138', 'ink', 0], ['#d3c6ff', '#130d1c', 'ember', 0]];
  // shape, colour, direction and light all come from the link, and neighbours never match
  const SK = Object.keys(SHAPES);
  const pick = (L, n, gap, salt) => { const o = []; L.forEach(u => { let i = hash(salt + u) % n; while (o.slice(-gap).includes(i)) i = (i + 1) % n; o.push(i) }); return o };
  function def(u, g, k) { const r = rnd(hash(u)), s = SHAPES[k], f = r() < .5, dt = (r() - .5) * .35, dw = .93 + r() * .16, dy = (r() - .5) * .05; return { fil: 0, sway: 0, breathe: 0, pts: s.p.map(p => [f ? 1 - p[0] : p[0], p[1] + dy + .03]), w: s.w.map(v => v * dw), tw: s.t.map(v => f ? dt - v : v + dt), pal: SILK_PAL[g[2]], dark: g[3], veil: 2.1 + r() * .7, fea: .55 + r() * .15, shade: .32, at: W => [0, 0, W] } }
  // Covers are painted once and kept. Ones on screen go first, one a frame, and never while a finger is moving the ribbon.
  const KEEP = innerWidth < 700 ? 40 : 60, want = new Set(), soon = [], kept = []; let pumping = false, moved = 0, scrolled = 0;
  addEventListener('scroll', () => { scrolled = performance.now() }, { passive: true });
  function paint(e) {
    want.delete(e); if (e._ok) return;
    const w = e.offsetWidth || e._w || 0, h = e.offsetHeight || e._h || 0;
    if (!snap(e.firstChild, e._d, w, h)) return;
    e._ok = true; e.classList.add('on'); kept.push(e);
    while (kept.length > KEEP) { const i = kept.findIndex(x => !x.isConnected); if (i < 0) break; const x = kept.splice(i, 1)[0]; x._ok = false; x.classList.remove('on'); x.firstChild.width = x.firstChild.height = 0 }
  }
  function pump() {
    if (pumping) return; pumping = true;
    const f = () => {
      const n = performance.now(); let busy = n - moved < 90;
      if (!busy) for (const e of want) { if (e.isConnected) { paint(e); break } want.delete(e) }
      if (want.size) requestAnimationFrame(f); else { pumping = false; idle() }
    }; requestAnimationFrame(f);
  }
  // when nothing else is going on, get the nearest days ready
  let idling = 0;
  function idle() {
    clearTimeout(idling); while (soon.length && soon[0]._ok) soon.shift(); if (!soon.length || (kept.length >= KEEP - 6 && !soon[0].isConnected)) return;
    idling = setTimeout(() => { const n = performance.now(); if (want.size || n - moved < 500 || n - scrolled < 300 || document.hidden) return idle(); const e = soon.shift(); if (e && !e._ok) paint(e); idle() }, 70);
  }
  const ink = new IntersectionObserver(es => { es.forEach(e => { if (e.isIntersecting && !e.target._ok) want.add(e.target); else if (!e.isIntersecting) want.delete(e.target) }); if (want.size) pump() }, { rootMargin: '300px 500px' });
  function make(P) {
    const S = pick(P.map(p => p.u), SK.length, 4, ''), C = pick(P.map(p => p.u), G.length, 3, 'c'), box = document.createElement('div');
    box.innerHTML = P.map((p, i) => { const g = G[C[i]], l = p.t.length; return `<a class="cv${l > 62 ? ' xs' : l > 38 ? ' s' : ''}" ${p.h ? `href="${esc(p.h)}" target="_blank" rel="noopener"` : 'tabindex="0"'} style="background:${g[0]};color:${g[1]}"><canvas aria-hidden="true"></canvas><b>${esc(p.t)}</b><span>${esc(p.a)}</span></a>` }).join('');
    return [...box.children].map((e, i) => { e._d = def(P[i].u, G[C[i]], SK[S[i]]); ink.observe(e); return e });
  }
  const covers = (el, P) => { el.replaceChildren(...make(P)); el.scrollLeft = 0 };
  let DAYS = [];   // each day's covers, made the first time they're needed
  const on = k => DAYS[k] || (DAYS[k] = make(POSTS.filter(p => p.k === k)));
  function shelf() {
    const L = on(sel - 1), n = L.length, when = sel === raw() ? 'today' : sel === raw() - 1 ? 'yesterday' : 'on ' + date(sel - 1);
    $('ph').textContent = n ? n + ' published ' + when : 'Nothing published ' + (when === 'today' ? 'yet today' : when);
    $('ph').classList.toggle('nil', !n); $('shelf').replaceChildren(...L); $('shelf').scrollLeft = 0; $('sl').hidden = $('sn').hidden = n < 2;
  }
  // the rest of the row that's showing, so it's there before anyone scrolls along it
  function next() { const L = [...$('shelf').children].filter(e => !e._ok).slice(0, 12); soon.unshift(...L); idle() }
  function ready() {
    const c = $('shelf').firstElementChild; soon.length = 0; if (!c) return;
    const w = c.offsetWidth, h = c.offsetHeight, fit = Math.ceil(innerWidth / w) + 1;
    Array.from({ length: day }, (_, k) => k).sort((a, b) => Math.abs(a - sel + 1) - Math.abs(b - sel + 1)).forEach(k => on(k).slice(0, fit).forEach(e => { e._w = w; e._h = h; soon.push(e) })); next();
  }
  function favs() { $('pk').hidden = !FAV.length; $('gal').classList.toggle('wkly', !!FAV.length); if (FAV.length) covers($('pks'), FAV) }

  // ---------- dragging through the days
  const pad = () => parseFloat(getComputedStyle(document.querySelector('.gal .wrap')).paddingLeft) + Math.max(0, (document.documentElement.clientWidth - 1520) / 2), wide = () => document.documentElement.clientWidth;
  let GEO = { g: 0, w: 1, all: 1 }, pos = 1, goal = 1, cut = -2, K = null, HL = null;
  // the labels are only laid out when the page changes size; moving the handle is just a transform
  function marks() {
    const g = pad(), w = wide() - 2 * g, X = k => g + w * k / 28; GEO = { g, w, all: wide() };
    $('tl').querySelectorAll('i,.k,.hl').forEach(e => e.remove());
    let h = ''; for (let k = 0; k < 28; k += 7) h += `<i style="left:${X(k + 1)}px">${wide() < 500 ? date(k).split(' ')[0] : date(k)}</i>`;
    h += `<i style="right:${g}px">${date(27)}</i><span class="hl" style="left:${g}px;width:${w}px"></span><span class="k"></span>`;
    $('tl').insertAdjacentHTML('beforeend', h); K = $('tl').querySelector('.k'); HL = $('tl').querySelector('.hl');
    document.documentElement.style.setProperty('--pg', g + 'px'); said(); place(); mask(still || cut === pos ? pos : cut);
  }
  const said = () => { $('day').value = sel; $('day').setAttribute('aria-valuetext', date(sel - 1)) };
  function place() { if (!K) return; K.style.transform = `translate3d(${GEO.g + GEO.w * pos / 28}px,0,0)`; HL.style.transform = `scaleX(${Math.max(0, 1 - pos / 28)})` }
  // the ribbon is drawn whole and masked at the handle, so dragging never has to redraw it
  function mask(p) { const v = `inset(0 ${Math.max(0, GEO.all - GEO.g - GEO.w * p / 28)}px 0 0)`, c = $('r2'); c.style.clipPath = c.style.webkitClipPath = v }
  // the handle and the ribbon move together: they follow the finger closely, then settle on the day when it lets go
  let held = false, run = 0, past = 0;
  function step(n) {
    const dt = Math.min(64, n - past || 16), r = live.r2; past = n;
    pos = still ? goal : pos + (goal - pos) * (1 - Math.exp(-dt / (held ? 22 : 75)));
    if (Math.abs(goal - pos) < .004) pos = goal;
    place(); mask(pos);
    const v = Math.max(1, Math.min(day, Math.round(pos))); if (v !== sel) { sel = v; said(); shelf() }
    if (held || pos !== goal) run = requestAnimationFrame(step); else { run = 0; cut = pos; next(); if (r) { r.busy = false; r.off = (r.off || 0) + (n - r.since) / 1000 } }
  }
  function move(v) { goal = Math.max(1, Math.min(day, v)); moved = performance.now(); if (run) return; const r = live.r2; past = moved; if (r && !r.busy) { r.busy = true; r.since = moved } run = requestAnimationFrame(step) }
  function drag() {
    const inp = $('day'), tl = $('tl'), at = e => (e.clientX - GEO.g) / GEO.w * 28; let from = null;
    inp.max = day; inp.value = sel;
    tl.addEventListener('pointerdown', e => {
      if (e.button || !e.isPrimary) return;
      from = { x: e.clientX, id: e.pointerId };
      if (e.pointerType === 'mouse') { e.preventDefault(); inp.focus({ focusVisible: false, preventScroll: true }); tl.setPointerCapture(e.pointerId); held = true; move(at(e)) }   // a finger has to move sideways first, so scrolling past doesn't change the day
    });
    tl.addEventListener('pointermove', e => {
      if (!from || e.pointerId !== from.id) return;
      if (!held) { if (Math.abs(e.clientX - from.x) < 5) return; held = true; tl.setPointerCapture(e.pointerId) }
      move(at(e));
    });
    const drop = e => { if (!from || e.pointerId !== from.id) return; const tap = !held && e.type === 'pointerup'; from = null; if (held) { held = false; move(Math.round(goal)) } else if (tap) move(Math.round(at(e))) };
    tl.addEventListener('pointerup', drop); tl.addEventListener('pointercancel', drop);
    inp.addEventListener('input', e => move(+e.target.value));
    const sc = d => $('shelf').scrollBy({ left: d * innerWidth * .6, behavior: still ? 'auto' : 'smooth' }); $('sl').onclick = () => sc(-1); $('sn').onclick = () => sc(1);
  }

  // ---------- everyone
  const weeks = p => `<div class="rs">${Array.from({ length: WEEKS }, (_, k) => { if (k > cur() || raw() < 1) return badge('fut'); const n = p.w[k] || 0, t = tier(n, p.g); return badge(t, n, k === cur() ? 'cur' : '', `Week ${k + 1}: ${words(n, 'post')}, ${TN[t].toLowerCase()}`) }).join('')}</div>`;
  const streak = n => n > 0 ? words(n, 'day') + ' in a row' : 'No streak right now';
  function detail(p) {
    let h = `<p class="dg">${streak(p.s)}, ${words(p.c, 'check-in')} in total. Weekly goals: floor ${p.g[0]}, target ${p.g[1]}, aspirational ${p.g[2]}.</p><div class="dws">`;
    for (let k = 0; k <= cur(); k++) { const n = p.w[k] || 0, t = tier(n, p.g), L = POSTS.filter(x => x.a === p.n && (x.k / 7 | 0) === k); h += `<div class="dw"><p><b>Week ${k + 1}</b> ${words(n, 'post')}, ${TN[t].toLowerCase()}</p><ul>${L.map(x => `<li>${x.h ? `<a href="${esc(x.h)}" target="_blank" rel="noopener">${esc(x.t)}</a>` : esc(x.t)}</li>`).join('') || '<li class="soft">Nothing published</li>'}</ul></div>` }
    return h + '</div>';
  }
  function row(p, me) {
    const on = stars.has(p.n), b = safe(p.b), l = p.lu && link(p.lu, p.b);
    return `<details class="pr" data-n="${esc(p.n)}"${open.has(p.n) ? ' open' : ''}><summary class="w"><button class="st" data-s="${esc(p.n)}" aria-pressed="${on}" aria-label="${on ? 'Unstar' : 'Star'} ${esc(p.n)}"><svg viewBox="0 0 20 20"><path d="M10 2.200l2.300 5 5.500.6-4.100 3.700 1.200 5.400L10 14.100l-4.900 2.800 1.200-5.400L2.200 7.800l5.500-.6z" stroke-linejoin="round"/></svg></button><div class="n">${b ? `<a href="${esc(b)}" target="_blank" rel="noopener">${esc(p.n)}</a>` : esc(p.n)}${me ? ' <span class="soft">you</span>' : ''}</div><div class="p">${l ? `<a href="${esc(l)}" target="_blank" rel="noopener">${esc(p.lt)}</a>` : p.lt ? esc(p.lt) : 'Nothing published yet'}</div>${weeks(p)}<div class="s" title="${words(p.s, 'day')} in a row, ${words(p.c, 'check-in')} in total">${p.s ? `<span class="fl" aria-hidden="true">🔥</span>${p.s}` : '<span class="soft">–</span>'}</div></summary><div class="pd">${open.has(p.n) ? detail(p) : ''}</div></details>`;
  }
  const isMe = p => ME && p.n === ME.name;
  function list() {
    const hit = p => (!q || p.n.toLowerCase().includes(q)) && (filter !== 'star' || stars.has(p.n)) && (filter !== 'like' || !ME || Math.abs(p.g[2] - ME.g[2]) <= 1);
    // you, then anyone you've starred, then whoever has checked in the most
    const P = PEOPLE.filter(p => p.c > 0 || (stars.has(p.n) || isMe(p))).filter(hit).sort((a, b) => !!isMe(b) - !!isMe(a) || stars.has(b.n) - stars.has(a.n) || b.c - a.c || b.s - a.s || a.n.localeCompare(b.n));
    const Z = filter === 'star' ? [] : PEOPLE.filter(p => !(p.c > 0) && !stars.has(p.n) && !isMe(p)).filter(hit).sort((a, b) => a.n.localeCompare(b.n));
    const cap = 40, S = showAll || q || filter !== 'all' ? P : P.slice(0, cap);
    $('list').innerHTML = S.map(p => row(p, isMe(p))).join('') || (Z.length ? '' : `<p class="none">${filter === 'star' && !q ? 'Star anyone in the list and they’ll show up here on this device.' : 'Nobody by that name. Try fewer letters.'}</p>`);
    $('more').innerHTML = S.length < P.length ? `<button class="btn" id="sa">Show all ${P.length} writers</button>` : ''; if ($('sa')) $('sa').onclick = () => { showAll = true; list() };
  }
  function wire() {
    $('list').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; e.preventDefault(); const n = b.dataset.s; stars.has(n) ? stars.delete(n) : stars.add(n); saveStars(); list(); const again = [...$('list').querySelectorAll('[data-s]')].find(x => x.dataset.s === n); if (again) again.focus({ preventScroll: true }) });
    $('list').addEventListener('toggle', e => { const d = e.target, n = d.dataset.n, p = PEOPLE.find(x => x.n === n); if (!p) return; if (d.open) { open.add(n); d.querySelector('.pd').innerHTML = detail(p) } else open.delete(n) }, true);
    $('find').oninput = () => { q = $('find').value.trim().toLowerCase(); list() };
    const T = { ta: 'all', ts: 'star', tl2: 'like' }; Object.keys(T).forEach(i => $(i).onclick = () => { filter = T[i]; Object.keys(T).forEach(j => $(j).setAttribute('aria-pressed', i === j)); list() });
    $('tl2').hidden = !ME;
    $('ky').innerHTML = ['none', 'flr', 'tgt', 'asp'].map(t => `<span>${badge(t, '', 'sm2')}${TN[t]}</span>`).join('') + '<span>The number is posts that week</span>';
  }

  // ---------- you
  function you() {
    if (!ME) return;
    const n = ME.w[cur()] || 0, g = ME.g, t = tier(n, g), more = (k, w) => `${k} more for your ${w}.`;
    $('you').hidden = false;
    $('yb').innerHTML = badge(t, n, 'lg');
    $('yt').innerHTML = `<h3>${esc(ME.name)}</h3><p class="yl">${words(n, 'post')} this week.<br><span class="soft">${t === 'asp' ? 'Aspirational goal hit.' : t === 'tgt' ? 'Target hit, ' + more(g[2] - n, 'aspirational goal') : t === 'flr' ? 'Floor hit, ' + more(g[1] - n, 'target') : more(g[0] - n, 'floor')}</span></p>`;
    $('yw').innerHTML = weeks({ w: ME.w, g }) + `<p class="soft sm">${ME.s ? `<span class="fl" aria-hidden="true">🔥</span> ${streak(ME.s)}` : 'Check in today to start a streak'}</p>`;
    $('yo').href = mine;
  }
  function loadMe() {
    if (!MYID || !CFG.APPS_SCRIPT_URL) return Promise.resolve(null);
    return fetch(CFG.APPS_SCRIPT_URL + '?me=' + encodeURIComponent(MYID)).then(r => r.json()).then(d => {
      if (!d || !d.ok) return null;
      const w = [0, 0, 0, 0], days = d.days || {}, free = d.freeDays || [];
      Object.keys(days).forEach(k => { const x = days[k], wk = Math.floor(diff(k, d.start) / 7); if (x.s !== 'writing' || wk < 0 || wk >= WEEKS) return; const n = (x.links || []).length; w[wk] += n + Math.min(x.long || 0, n) });
      const ok = k => { const x = days[k]; return (x && (x.s === 'writing' || x.s === 'rest')) || (free.includes(k) && !(x && x.s === 'on')) };
      let s = 0, k = ok(today()) ? today() : plus(today(), -1); while (k >= d.start && ok(k)) { s++; k = plus(k, -1) }
      return { name: String(d.name || '').trim(), g: [d.floor, d.target, d.stretch], w, s };
    }).catch(() => null);
  }

  // ---------- ribbons
  function first() {
    add({
      // one ribbon falls down the right-hand side, turns, and runs through all three numbers
      r1: () => { const c = $('r1').getBoundingClientRect(), Q = $('say').getBoundingClientRect(), w = c.width, T = (Q.top - c.top) / w, H = Q.height / w;
        if (w <= 600) { const a = T + 200 / w * .80, b = T + (208 + 200 * .93) / w; return { fil: 0, veil: 2.8, fea: .75, shade: .2, pts: [[1.5, a - .16], [1.15, a - .07], [.80, a], [.40, a + .01], [.02, a + .05], [-.20, (a + b) / 2], [.0, b - .06], [.52, b], [.85, b - .02], [1.2, b - .08], [1.5, b - .1]], w: [.06, .07, .085, .09, .08, .075, .08, .085, .085, .08, .07], tw: [.3, .2, .0, -.4, -1.1, -1.7, -2.4, -2.9, -3.1, -3.3, -3.5], at: () => [0, 0, w] } }
        const k = (T + H * .93) / .375; return { fil: 0, veil: 2.8, fea: .75, shade: .2, pts: [[1.28, -.09], [1.12, -.035], [.96, .01], [.82, .05], [.715, .10], [.70, .165], [.80, .215], [.925, .255], [.97, .315], [.89, .372], [.71, .372], [.50, .358], [.28, .366], [.06, .390], [-.16, .385]].map(p => [p[0], p[1] * k]), w: [.040, .045, .052, .057, .053, .05, .056, .058, .050, .048, .052, .054, .051, .046, .04], tw: [.5, .4, .25, -.05, -.8, -1.8, -2.7, -3.3, -4.4, -5.4, -6.0, -6.4, -6.8, -7.2, -7.4], at: () => [0, 0, w] } }
    });
    if (!still && live.r1) { const a = performance.now(), f = t => { const k = Math.min(1, Math.max(0, (t - a) / 2600)), e = 1 - Math.pow(1 - k, 3); live.r1.cut(k < 1 ? e * 1.02 : 2); if (k < 1) requestAnimationFrame(f) }; requestAnimationFrame(f) }
  }
  function second() {
    const mx = Math.max(1, ...PER), Q = Array.from({ length: 34 }, (_, k) => k - 3);
    add({ r2: () => ({ dark: 1, pal: SILK_PAL.night, veil: 2, fea: .45, sway: .003, breathe: .1, pts: Q.map(k => [k / 28, Math.sin(k * .62) * .02]), w: Q.map(k => { if (k < 0) return .0015; const n = Math.sqrt(PER[Math.min(27, k)] / mx); return .014 + .056 * n }), tw: Q.map(k => .5 + k * .42), at: (w, h) => { const g = pad(); return [g, h * .47, w - 2 * g] } }) });
    frame.push(() => { const r = live.r2; if (r && !r.busy && cut !== pos) { cut += (pos - cut) * .09; if (Math.abs(pos - cut) < .01) cut = pos; mask(cut) } });
    if (still) mask(pos);
  }

  // ---------- go
  document.fonts.ready.then(() => { say(); first(); PretextBrand.init(); PretextBrand.form(250) });
  redo.push(() => { if (!STATS) return; DAYS.concat([[...$('pks').children]]).forEach(L => L && L.forEach(e => ink.unobserve(e))); DAYS = []; kept.length = soon.length = 0; want.clear(); marks(); shelf(); favs(); ready() });
  setInterval(() => { const d = Math.max(1, Math.min(28, raw())); if (d !== day) location.reload() }, 60000);   // the page rolls over at midnight
  if (mine) $('acts').innerHTML = `<a class="btn" href="${esc(mine)}">Your page</a><a class="lk" href="about.html">What is Pretext?</a>`;

  Promise.all([sheet('Summary'), sheet('People'), sheet('Posts').catch(() => []), sheet('Highlights').catch(() => []), loadMe(), document.fonts.ready]).then(([S, P, X, H, me]) => {
    const sum = Object.fromEntries(S.map(r => [r.Key, r.Value])); START = sum.start || START; WEEKS = num(sum.weeks) || WEEKS; day = Math.max(1, Math.min(28, raw())); ME = me;
    const hide = (CFG.HIDE_NAMES || []).map(n => n.toLowerCase()), keep = P.filter(p => p.Name && !hide.includes(String(p.Name).trim().toLowerCase())), blog = {};
    PEOPLE = keep.map(p => { const n = String(p.Name).trim(); blog[n] = p.Blog; return { n, b: p.Blog, g: [num(p.Floor) || 1, num(p.Target) || 1, num(p.Stretch) || 1], s: num(p.Streak), c: num(p.CheckinDays), w: Array.from({ length: WEEKS }, (_, i) => num(p['W' + (i + 1)])), lu: p.LatestUrl, lt: p.LatestUrl ? title(p.LatestTitle, p.LatestUrl, n) : '' } });
    POSTS = X.filter(x => x.URL && x.Date && !hide.includes(String(x.Name).trim().toLowerCase())).map(x => { const a = String(x.Name).trim(); return { a, u: x.URL, h: link(x.URL, blog[a]), t: title(x.Title, x.URL, a), k: Math.max(0, Math.min(day - 1, diff(x.Date, START))) } });
    POSTS.forEach(p => PER[p.k]++);
    if (H[0] && 'Why' in H[0]) { const w = Math.max(...H.map(h => num(h.Week))); FAV = H.filter(h => num(h.Week) === w && h.URL).map(h => ({ a: String(h.Name).trim(), u: h.URL, h: safe(h.URL), t: title(h.Title, h.URL) })) }
    STATS = { writers: Math.max(0, num(sum.writers) - (P.length - keep.length)), pieces: num(sum.pieces), today: num(sum.checked_in_today) };
    sel = day; while (sel > 1 && !PER[sel - 1]) sel--; if (!PER[sel - 1]) sel = day; pos = goal = sel;   // open on the latest day with something to read
    say(); if (!still) count();
    if (ME && ME.name) $('sub').textContent = `Welcome back, ${ME.name.split(/\s+/)[0]}. Here’s how everyone is doing, you included.`;
    $('gal').hidden = $('ev').hidden = false; $('cnt').textContent = PEOPLE.length + ' listed publicly';
    drag(); marks(); favs(); shelf(); you(); wire(); list(); second(); up('r1'); setTimeout(ready, 1200);
  }).catch(e => { console.warn('Live progress unavailable', e); $('oops').hidden = false });
})();
