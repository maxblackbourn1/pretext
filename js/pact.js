/* The Pretext pact: fill in the blanks, sign, seal, celebrate. */
(function () {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const R = window.Ribbons, CFG = window.PRETEXT || {}, DPR = R.DPR;
  const form = $('#pact');

  /* ---------- dates ---------- */
  const parseDate = s => { const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const longDate = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const dayMonth = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const START = parseDate(CFG.START_DATE) || new Date(2026, 11, 21), END = parseDate(CFG.END_DATE) || new Date(2027, 0, 17);
  $('#dates').textContent = `Winter run, ${longDate(START)} to ${longDate(END)}`;
  $('#today').textContent = longDate(new Date());
  if (!CFG.APPS_SCRIPT_URL) $('#preview').hidden = false;

  /* ---------- nav ---------- */
  const nav = $('#nav'); const onScroll = () => nav.classList.toggle('scrolled', scrollY > 24);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  /* ---------- typewriter imperfection: each character slightly off-line, tilted and unevenly inked ---------- */
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  /* (the per-letter typewriter jitter is switched off now the pact is handwritten: it breaks the script's joins) */
  false && (function typeset() {
    const skip = 'input,button,.sig,.seal,.hp,.err,.preview,#pl';
    const walker = document.createTreeWalker(form.querySelector('.frame'), NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : (n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
    });
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(n => {
      const f = document.createDocumentFragment();
      n.nodeValue.split(/(\s+)/).forEach(tok => {
        if (!tok) return;
        if (/^\s+$/.test(tok)) { f.appendChild(document.createTextNode(tok)); return; }
        const w = document.createElement('span'); w.className = 'wd';
        [...tok].forEach(ch => {
          const sp = document.createElement('span'); sp.className = 'ch'; sp.textContent = ch;
          sp.style.opacity = (.72 + rnd() * .28).toFixed(2);
          sp.style.transform = `translateY(${((rnd() - .5) * 1.4).toFixed(2)}px) rotate(${((rnd() - .5) * 2.4).toFixed(2)}deg)`;
          sp.style.textShadow = `0 0 ${(.3 + rnd() * .5).toFixed(2)}px rgba(35,29,25,${(.35 + rnd() * .3).toFixed(2)})`;
          w.appendChild(sp);
        });
        f.appendChild(w);
      });
      n.parentNode.replaceChild(f, n);
    });
  })();

  /* ---------- paper: faint grain, fibres and a fold ---------- */
  function paper() {
    const c = $('#paper'), r = c.getBoundingClientRect(); c.width = r.width * DPR; c.height = r.height * DPR;
    const x = c.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0); const W = r.width, H = r.height; let s = 11;
    const pr = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < W * H / 9; i++) { x.fillStyle = `rgba(${pr() < .5 ? '60,52,70' : '255,255,255'},${(pr() * .045).toFixed(3)})`; x.fillRect(pr() * W, pr() * H, 1, 1); }
    for (let i = 0; i < 70; i++) { x.strokeStyle = `rgba(90,80,100,${(.02 + pr() * .03).toFixed(3)})`; x.lineWidth = .5; x.beginPath(); const x0 = pr() * W, y0 = pr() * H; x.moveTo(x0, y0); x.quadraticCurveTo(x0 + pr() * 30 - 15, y0 + pr() * 30 - 15, x0 + pr() * 50 - 25, y0 + pr() * 50 - 25); x.stroke(); }
    const v = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.max(W, H) * .75); v.addColorStop(0, 'rgba(90,60,110,0)'); v.addColorStop(1, 'rgba(90,60,110,.05)'); x.fillStyle = v; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(90,80,100,.06)'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, H * .5); x.lineTo(W, H * .5 + 2); x.stroke();
  }

  /* ---------- page ribbons: two equal ribbons in rotational symmetry ---------- */
  const art = $('#pageArt');
  const pageScene = new R.Scene(art, {
    glow: { duration: 8000, halfWidth: .06, strength: .9, step: 2, gapMin: 2000, gapRand: 4000 },
    make: (W, H) => {
      const left = { n: 280, alpha: .24, w: .75, colors: R.SILK, join: 1,
        pts: [[-W * .06, H * .07], [W * .185, H * .15], [W * -.045, H * .34], [W * .075, H * .5], [0, 0], [W * .185, H * .85], [-W * .06, H * .93]],
        tx: [20, 120, -120, 90, 0, -90, 20], ty: [0, -40, 50, -30, 0, 30, 0] };
      const right = Object.assign({}, left, { pts: left.pts.map(([px, py]) => [W - px, H - py]), tx: left.tx.map(v => -v), ty: left.ty.map(v => -v) });
      return [R.bezierRibbon(left), R.bezierRibbon(right)];
    }
  });

  /* ---------- blanks size themselves to what's typed ---------- */
  const inputs = $$('.f');
  const fit = el => { const n = Math.max(el.value.length, Number(el.dataset.min) || el.placeholder.length || 3); el.style.width = (n + 1.2) + 'ch'; };
  inputs.forEach(el => { fit(el); el.addEventListener('input', () => { fit(el); el.classList.remove('bad'); }); });
  const nameIn = form.elements.name, floorIn = form.elements.floor;
  // the signature shrinks to fit long names rather than running off the line
  function setSig(t) {
    const el = $('#sigText'); el.textContent = t; el.style.fontSize = '';
    let fs = 52; while (el.scrollWidth > el.clientWidth + 1 && fs > 26) { fs -= 2; el.style.fontSize = fs + 'px'; }
  }
  nameIn.addEventListener('input', () => setSig(nameIn.value.trim()));
  floorIn.addEventListener('input', () => { $('#pl').textContent = Number(floorIn.value) === 1 || floorIn.value === '' ? 'post' : 'posts'; });
  ['floor', 'target', 'stretch'].forEach(n => form.elements[n].addEventListener('input', e => { e.target.value = e.target.value.replace(/[^0-9]/g, ''); fit(e.target); }));

  /* ---------- typed tick boxes ---------- */
  const choice = { pod: 'Yes', public: 'Yes' };
  $$('.opt button').forEach(b => b.addEventListener('click', () => {
    $$(`.opt button[data-group="${b.dataset.group}"]`).forEach(o => { o.classList.toggle('on', o === b); o.setAttribute('aria-checked', o === b); });
    choice[b.dataset.group] = b.dataset.value;
  }));

  /* ---------- the stamp ---------- */
  function drawStamp(size) {
    const c = document.createElement('canvas'); c.width = size * DPR; c.height = size * DPR;
    const g = c.getContext('2d'); g.setTransform(DPR * size / 200, 0, 0, DPR * size / 200, 0, 0);
    const cx = 100, cy = 100, INK = 'rgba(70,24,108,.92)';
    g.strokeStyle = INK; g.fillStyle = INK;
    [[94, 4.5], [86, 1.6], [56, 1.6], [50, 3.2]].forEach(([r, w]) => { g.lineWidth = w; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); });
    const ring = (txt, rad, start, span, font, inside) => {
      g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
      const chars = [...txt];
      chars.forEach((ch, i) => { const a = start + span * (i / (chars.length - 1)); g.save(); g.translate(cx + rad * Math.cos(a), cy + rad * Math.sin(a)); g.rotate(inside ? a - Math.PI / 2 : a + Math.PI / 2); g.fillText(ch, 0, 0); g.restore(); });
    };
    ring('The Pretext Pact', 71, -Math.PI * .86, Math.PI * .72, '17px Elite', false);
    ring('Winter Run ' + START.getFullYear(), 71, Math.PI * .80, -Math.PI * .60, '15px Elite', true);
    const star = a => { const x0 = cx + 71 * Math.cos(a), y0 = cy + 71 * Math.sin(a); g.beginPath(); for (let q = 0; q < 10; q++) { const rr = q % 2 ? 2.6 : 6.2, an = q * Math.PI / 5 - Math.PI / 2; g.lineTo(x0 + rr * Math.cos(an), y0 + rr * Math.sin(an)); } g.closePath(); g.fill(); };
    star(0); star(Math.PI);
    g.font = '84px Elite'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', cx + 2, cy + 5);
    // wear: speckles, dry streaks, uneven pressure
    g.globalCompositeOperation = 'destination-out'; let s = 42; const pr = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 1800; i++) { const a = pr() * 7, d = pr() * 100; g.fillStyle = `rgba(0,0,0,${.25 + pr() * .6})`; g.fillRect(cx + d * Math.cos(a), cy + d * Math.sin(a), pr() * 1.6 + .4, pr() * 1.6 + .4); }
    for (let i = 0; i < 9; i++) { g.strokeStyle = `rgba(0,0,0,${.18 + pr() * .2})`; g.lineWidth = .6 + pr() * 1.4; g.beginPath(); const y0 = cy - 90 + pr() * 180; g.moveTo(cx - 100, y0); g.bezierCurveTo(cx - 30, y0 + pr() * 14 - 7, cx + 30, y0 + pr() * 14 - 7, cx + 100, y0 + pr() * 10 - 5); g.stroke(); }
    const fade = g.createRadialGradient(cx + 30, cy + 20, 10, cx + 30, cy + 20, 130); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,.28)'); g.fillStyle = fade; g.fillRect(0, 0, 200, 200);
    return c;
  }
  document.fonts.load('17px Elite');  // the stamp is still typeset; warm the font before it's needed
  function placeStamp() {
    const target = $('#sealCanvas'), size = $('#seal').clientWidth, st = drawStamp(size);
    target.width = st.width; target.height = st.height; target.getContext('2d').drawImage(st, 0, 0);
  }

  /* ---------- celebration: silk streamers burst from the seal and sweep across the screen ---------- */
  function celebrate(ox, oy) {
    if (R.REDUCED) return Promise.resolve();
    const c = $('#celebrate'), W = innerWidth, H = innerHeight;
    // a full-screen canvas at retina resolution is 4x the pixels to repaint; at this speed nobody can tell the difference
    const CD = 1; c.width = W * CD; c.height = H * CD; c.style.opacity = 1; c.style.transition = '';
    const x = c.getContext('2d'); x.setTransform(CD, 0, 0, CD, 0, 0);
    const PALS = [R.SILK, R.SEA, R.DUSK, ['#ffb35c', '#ff8a5c', '#e2557a', '#8e2a7a'], ['#0f9b8e', '#2b59ff', '#4b2bd1', '#a12d79', '#d6337f']];
    const rand = Math.random, diag = Math.hypot(W, H), mobile = W < 700;
    const bezP = (p, t) => { const u = 1 - t; return [u*u*u*p[0][0]+3*u*u*t*p[1][0]+3*u*t*t*p[2][0]+t*t*t*p[3][0], u*u*u*p[0][1]+3*u*u*t*p[1][1]+3*u*t*t*p[2][1]+t*t*t*p[3][1]]; };
    const prep = st => {
      const S = 90, P = [], N = [];
      for (let i = 0; i <= S; i++) P.push(bezP(st.pts, i / S));
      for (let i = 0; i <= S; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(S, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; N.push([-dy / l, dx / l]); }
      st.P = P; st.N = N; st.S = S; st.cols = []; for (let i = 0; i < st.n; i++) st.cols.push(R.mix(st.pal, i / (st.n - 1)));
      return st;
    };
    const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
    const S = [];
    const burst = mobile ? 10 : 15;
    for (let i = 0; i < burst; i++) {
      const ang = -Math.PI / 2 + (i / burst) * Math.PI * 2 + (rand() - .5) * .35, dir = [Math.cos(ang), Math.sin(ang)], dist = diag * (.75 + rand() * .45);
      const side = rand() < .5 ? 1 : -1, n1 = rot(dir, side * (.8 + rand() * .7)), n2 = rot(dir, -side * (.7 + rand() * .7));
      const P3 = [ox + dir[0] * dist, oy + dir[1] * dist];
      S.push(prep({ pts: [[ox, oy], [ox + n1[0] * dist * .32, oy + n1[1] * dist * .32], [P3[0] - n2[0] * dist * .45, P3[1] - n2[1] * dist * .45], P3],
        w: (mobile ? 10 : 14) + rand() * 22, delay: rand() * 240, dur: 1500 + rand() * 700, len: .4 + rand() * .16, twist: 1.2 + rand() * 1.8, phase: rand() * 6, pal: PALS[i % PALS.length], n: 16, al: .7 }));
    }
    for (let j = 0; j < (mobile ? 3 : 5); j++) {
      const y0 = H * (.55 + rand() * .5), y1 = H * (-.15 + rand() * .45);
      S.push(prep({ pts: [[-W * .15, y0], [W * (.2 + rand() * .2), y0 - H * (.5 + rand() * .4)], [W * (.6 + rand() * .2), y1 + H * (.5 + rand() * .4)], [W * 1.15, y1]],
        w: (mobile ? 26 : 44) + rand() * 26, delay: 140 + j * 170, dur: 2200 + rand() * 500, len: .55, twist: 1.6 + rand(), phase: rand() * 6, pal: PALS[(j + 2) % PALS.length], n: 26, al: .58 }));
    }
    const sparks = [];
    for (let i = 0; i < (mobile ? 60 : 110); i++) {
      const a = rand() * Math.PI * 2, v = 2 + rand() * 9, pal = PALS[i % PALS.length];
      sparks.push({ x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, life: 1300 + rand() * 1300, r: 1.2 + rand() * 2.6, c: R.mix(pal, rand()), glint: rand() < .22, delay: rand() * 160 });
    }
    const easeOut = t => 1 - Math.pow(1 - t, 3);
    const t0 = performance.now(), TOTAL = 3300;
    return new Promise(res => {
      let shown = false;
      const frame = now => {
        const t = now - t0; x.clearRect(0, 0, W, H);
        // a soft bloom of light at the seal
        if (t < 700) { const k = t / 700, rad = 30 + 260 * easeOut(k), g = x.createRadialGradient(ox, oy, 0, ox, oy, rad); g.addColorStop(0, `rgba(255,214,235,${.55 * (1 - k)})`); g.addColorStop(.5, `rgba(214,51,127,${.18 * (1 - k)})`); g.addColorStop(1, 'rgba(214,51,127,0)'); x.fillStyle = g; x.fillRect(ox - rad, oy - rad, rad * 2, rad * 2); }
        for (const st of S) {
          const k = Math.min(1, Math.max(0, (t - st.delay) / st.dur)); if (k <= 0) continue;
          const head = easeOut(k) * (1 + st.len), tail = head - st.len;
          const a0 = Math.max(0, tail), a1 = Math.min(1, head); if (a1 <= a0) continue;
          const exit = Math.max(0, (tail - .55) / .45);
          x.lineWidth = 1.1;
          for (let i = 0; i < st.n; i++) {
            const o = i / (st.n - 1) - .5, col = st.cols[i], base = st.al * Math.pow(Math.sin(Math.PI * (i / (st.n - 1))), .5) * (1 - exit);
            const K = 3;
            for (let q = 0; q < K; q++) {
              const s0 = a0 + (a1 - a0) * q / K, s1 = a0 + (a1 - a0) * (q + 1) / K;
              x.strokeStyle = `rgba(${col},${base * (.15 + .85 * (q + 1) / K)})`; x.beginPath();
              const j0 = Math.floor(s0 * st.S), j1 = Math.ceil(s1 * st.S);
              for (let j = j0; j <= j1; j++) {
                const s = j / st.S, taper = Math.min(1, s * 8), off = o * st.w * taper * Math.cos(st.twist * Math.PI * 2 * s + st.phase + t * .004 + o * .6);
                const px = st.P[j][0] + st.N[j][0] * off, py = st.P[j][1] + st.N[j][1] * off;
                j === j0 ? x.moveTo(px, py) : x.lineTo(px, py);
              }
              x.stroke();
            }
          }
        }
        for (const p of sparks) {
          const k = (t - p.delay) / p.life; if (k <= 0 || k >= 1) continue;
          const tt = (t - p.delay) / 16.7; const px = p.x + p.vx * tt * (1 - k * .35), py = p.y + p.vy * tt + .06 * tt * tt;
          const al = (1 - k) * .9;
          x.fillStyle = `rgba(${p.c},${al})`;
          if (p.glint) { const r = p.r * 2.2 * (1 + .3 * Math.sin(t / 60 + p.r)); x.beginPath(); x.moveTo(px, py - r); x.quadraticCurveTo(px, py, px + r, py); x.quadraticCurveTo(px, py, px, py + r); x.quadraticCurveTo(px, py, px - r, py); x.quadraticCurveTo(px, py, px, py - r); x.fill(); }
          else { x.beginPath(); x.arc(px, py, p.r * (1 - k * .4), 0, 7); x.fill(); }
        }
        if (!shown && t > 2100) { shown = true; res(); }
        if (t < TOTAL) requestAnimationFrame(frame);
        else { c.style.transition = 'opacity .8s'; c.style.opacity = 0; setTimeout(() => x.clearRect(0, 0, W, H), 900); }
      };
      requestAnimationFrame(frame);
    });
  }

  /* ---------- the share card ---------- */
  async function shareCard(d) {
    await Promise.all(['84px Sig', 'italic 38px Instrument', '800 54px Manrope', '500 16px Manrope', '700 18px Manrope', '16px Elite'].map(f => document.fonts.load(f)));
    const W = 1200, H = 630, c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
    const x = c.getContext('2d'); x.scale(2, 2);
    x.fillStyle = '#fbfafa'; x.fillRect(0, 0, W, H);
    const silk = R.bezierRibbon({ n: 240, alpha: .42, w: .8, colors: R.SILK, join: 1.1, pts: [[W * .62, -60], [W * .66, H * .25], [W * .98, H * .05], [W * .86, H * .45], [0, 0], [W * .66, H * .82], [W * .98, H + 60]], tx: [40, 120, -160, 140, 0, -120, 60], ty: [30, 140, -200, 160, 0, -140, 40] });
    const sea = R.bezierRibbon({ n: 150, alpha: .3, w: .7, colors: R.SEA, join: .9, pts: [[W + 60, H * .2], [W * .88, H * .32], [W * .76, H * .1], [W * .73, H * .45], [0, 0], [W * .82, H * .95], [W + 60, H * .8]], tx: [0, -90, 110, -70, 0, 60, 0], ty: [20, -120, 150, -110, 0, 120, 20] });
    R.drawPartial(x, silk, 1); R.drawPartial(x, sea, 1);
    x.fillStyle = '#141217'; x.textBaseline = 'alphabetic';
    x.font = 'italic 400 38px Instrument'; x.fillText('pretext', 84, 112);
    let sz = 84; x.font = `${sz}px Sig`; while (x.measureText(d.name).width > 640 && sz > 40) { sz -= 4; x.font = `${sz}px Sig`; }
    x.fillStyle = '#2a1a5e'; x.fillText(d.name, 84, 262);
    x.fillStyle = '#141217'; x.font = '800 54px Manrope'; const lead = 'signed the Pretext '; x.fillText(lead, 84, 340);
    const lw = x.measureText(lead).width; x.font = 'italic 400 62px Instrument'; x.fillStyle = '#5a1f6e'; x.fillText('pact.', 84 + lw, 340);
    [[d.floor, 'floor a week'], [d.target, 'target'], [d.stretch, 'stretch']].forEach(([n, l], i) => {
      x.fillStyle = '#141217'; x.font = 'italic 400 46px Instrument'; x.fillText(String(n), 84 + i * 130, 425);
      x.fillStyle = '#8a8490'; x.font = '500 16px Manrope'; x.fillText(l, 84 + i * 130, 452);
    });
    x.fillStyle = '#4a4550'; x.font = '700 18px Manrope'; const foot = `Winter run, ${dayMonth(START)} to ${dayMonth(END)}`; x.fillText(foot, 84, 568);
    const host = siteUrl().replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (host) { const fw = x.measureText(foot).width; x.fillStyle = '#8a8490'; x.font = '500 18px Manrope'; x.fillText(host, 84 + fw + 18, 568); }
    const st = drawStamp(150); x.save(); x.translate(1010, 488); x.rotate(-9 * Math.PI / 180); x.drawImage(st, -75, -75, 150, 150); x.restore();
    return c.toDataURL('image/png');
  }
  function siteUrl() {
    if (CFG.SITE_URL) return CFG.SITE_URL;
    return location.protocol.startsWith('http') ? location.origin + location.pathname.replace(/pact\.html$/, '') : '';
  }

  /* ---------- validation ---------- */
  function read() {
    const v = n => form.elements[n].value.trim();
    let blog = v('blog'); if (blog && !/^https?:\/\//i.test(blog)) blog = 'https://' + blog;
    return { name: v('name'), email: v('email'), blog, floor: v('floor'), target: v('target'), stretch: v('stretch'), pod: choice.pod, public: choice.public, website: v('website') };
  }
  function validate(d) {
    inputs.forEach(i => i.classList.remove('bad'));
    const bad = (n, msg) => { form.elements[n].classList.add('bad'); form.elements[n].focus(); return msg; };
    if (!d.name) return bad('name', 'Please type your name in the first blank.');
    const f = Number(d.floor), t = Number(d.target), s = Number(d.stretch);
    if (d.floor === '' || f < 1 || f > 14) return bad('floor', 'Your floor should be between 1 and 14 posts a week.');
    if (d.target === '' || t < f || t > 14) return bad('target', 'Your target should be at least your floor, and no more than 14.');
    if (d.stretch === '' || s < t || s > 14) return bad('stretch', 'Your stretch should be at least your target, and no more than 14.');
    if (d.blog && !/^https?:\/\/[^\s.]+\.[^\s]{2,}/i.test(d.blog)) return bad('blog', "That blog link doesn't look quite right. You can also leave it blank.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return bad('email', 'Please add an email so we can reach you.');
    return '';
  }

  /* ---------- sending ---------- */
  async function send(d) {
    if (!CFG.APPS_SCRIPT_URL) return 'preview';
    let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    const off = -new Date().getTimezoneOffset(), sign = off >= 0 ? '+' : '-', hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0'), mm = Math.abs(off) % 60;
    const body = new URLSearchParams(Object.assign({}, d, { timezone: `UTC${sign}${hh}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${tz}`.trim() }));
    try { await fetch(CFG.APPS_SCRIPT_URL, { method: 'POST', mode: 'no-cors', body }); return 'ok'; }
    catch (e) { return 'fail'; }
  }

  /* ---------- sign and seal ---------- */
  let busy = false;
  form.addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return;
    const d = read(), msg = validate(d); $('#err').textContent = msg;
    if (msg) return;
    if (d.website) return; // a bot filled the hidden field
    busy = true; const btn = $('#signBtn'); btn.disabled = true; btn.textContent = 'Sealing…';
    const cardP = shareCard(d);  // drawn while the sign-up is sending, so it never competes with the animation
    const result = await send(d);
    if (result === 'fail') { $('#err').textContent = "That didn't go through. Check your connection and try again."; btn.disabled = false; btn.textContent = 'Sign and seal'; busy = false; return; }
    try { localStorage.setItem('pretext-signed', d.name); } catch (e) {}
    // seal it
    setSig(d.name);
    placeStamp();
    const seal = $('#seal'); seal.classList.add('pressed');
    setTimeout(() => form.classList.add('thud'), 330);
    btn.textContent = 'Sealed';
    const r = seal.getBoundingClientRect();
    await new Promise(r2 => setTimeout(r2, 380));
    await celebrate(r.left + r.width / 2, r.top + r.height / 2);
    // welcome
    const first = d.name.split(/\s+/)[0];
    $('#doneText').textContent = `Welcome to the winter run, ${first}. An email with your goals is on its way, and the daily check-in link will follow just before we start${CFG.SLACK_URL ? ', and you can join the Slack below' : ''}. Writing starts on ${dayMonth(START)}.` + (result === 'preview' ? ' (Preview mode: this sign-up was not saved.)' : '');
    const url = await cardP; $('#shareImg').src = url; $('#dl').href = url;
    const site = siteUrl();
    const text = `I just signed the Pretext pact: at least ${d.floor} ${Number(d.floor) === 1 ? 'post' : 'posts'} a week this winter, and ${d.stretch} on a very good week. Join me:`;
    $('#shareX').href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}${site ? '&url=' + encodeURIComponent(site) : ''}`;
    if (site) $('#shareLi').href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(site)}`; else $('#shareLi').hidden = true;
    if (CFG.SLACK_URL) { $('#slack').href = CFG.SLACK_URL; $('#slack').hidden = false; }
    const done = $('#done'); done.hidden = false; requestAnimationFrame(() => requestAnimationFrame(() => done.classList.add('on')));
  });

  /* ---------- start ---------- */
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    paper();
    pageScene.drawIn(2800, 150).then(() => pageScene.startGlow());
    PretextBrand.form(450);
  });
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(paper, 200); });
})();
