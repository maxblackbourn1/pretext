/* Pretext homepage choreography */
(function () {
  const $ = s => document.querySelector(s);
  const R = window.Ribbons, CFG = window.PRETEXT || {};

  /* ---------- soft reveal on scroll ---------- */
  const revealIO = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
  }), { rootMargin: '0px 0px -8% 0px', threshold: .12 });
  window.PretextReveal = {
    observe(root) {
      (root || document).querySelectorAll('[data-stagger]').forEach(g => [...g.children].forEach((c, i) => c.style.setProperty('--d', i)));
      (root || document).querySelectorAll('[data-reveal]:not(.in)').forEach(el => revealIO.observe(el));
    }
  };
  PretextReveal.observe();

  /* ---------- nav and contact ---------- */
  const nav = $('#nav');
  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 24);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  if (CFG.CONTACT_EMAIL) {
    $('#contact').innerHTML = `Questions? <a href="mailto:${CFG.CONTACT_EMAIL}">${CFG.CONTACT_EMAIL}</a>`;
    $('#whoRuns').insertAdjacentHTML('beforeend', ` Questions or special cases: <a href="mailto:${CFG.CONTACT_EMAIL}" style="color:var(--plum)">${CFG.CONTACT_EMAIL}</a>.`);
  }

  /* ---------- hero ribbons ---------- */
  function heroPts(W, H) {
    /* on phones the ribbon hugs the right edge so it never sits under the text */
    if (W < 900) return [[W * .84, -60], [W * .90, H * .16], [W * 1.08, H * .07], [W * 1.0, H * .40], [0, 0], [W * .90, H * .76], [W * 1.08, H + 60]];
    return [[W * .60, -60], [W * .66, H * .18], [W * .98, H * .08], [W * .86, H * .42], [0, 0], [W * .62, H * .74], [W * .98, H + 60]];
  }
  function bez(a, b, c, d, t) { const u = 1 - t; return [u*u*u*a[0]+3*u*u*t*b[0]+3*u*t*t*c[0]+t*t*t*d[0], u*u*u*a[1]+3*u*u*t*b[1]+3*u*t*t*c[1]+t*t*t*d[1]]; }
  /* a faint lattice of nodes; the ones the ribbon passes over light up in its colours */
  function drawLattice(canvas, W, H) {
    const D = R.DPR; canvas.width = W * D; canvas.height = H * D;
    const x = canvas.getContext('2d'); x.setTransform(D, 0, 0, D, 0, 0);
    if (W < 900) return;
    const p = heroPts(W, H).map(a => a.slice()); p[4] = [p[3][0] + (p[3][0] - p[2][0]) * 1.1, p[3][1] + (p[3][1] - p[2][1]) * 1.1];
    const S = []; for (let i = 0; i <= 200; i++) { const t = i / 200; S.push(t < .5 ? bez(p[0], p[1], p[2], p[3], t * 2) : bez(p[3], p[4], p[5], p[6], t * 2 - 1)); }
    const G = 26;
    for (let gx = W * .5; gx < W; gx += G) for (let gy = G / 2; gy < H; gy += G) {
      let best = 1e9, bi = 0; S.forEach((q, i) => { const d = (q[0] - gx) ** 2 + (q[1] - gy) ** 2; if (d < best) { best = d; bi = i; } });
      const d = Math.sqrt(best), fade = Math.min(1, (gx - W * .5) / (W * .18));
      if (d < 55) { const c = R.mix(R.SILK, bi / 200), a = 1 - d / 55; x.fillStyle = `rgba(${c},${(.08 + .55 * a) * fade})`; x.beginPath(); x.arc(gx, gy, .9 + 1.3 * a, 0, 7); x.fill(); }
      else { x.fillStyle = `rgba(20,18,23,${.07 * fade})`; x.beginPath(); x.arc(gx, gy, .9, 0, 7); x.fill(); }
    }
  }
  const heroHost = $('#heroArt');
  const hero = new R.Scene(heroHost, {
    glow: { duration: 7200, halfWidth: .07, strength: 1, step: 3, gapMin: 1600, gapRand: 3600 },
    make: (W, H) => {
      const mobile = W < 900;
      const silk = R.bezierRibbon({ n: mobile ? 180 : 260, alpha: mobile ? .2 : .32, w: .8, colors: R.SILK, join: 1.1,
        pts: heroPts(W, H), tx: mobile ? [16, 50, -60, 50, 0, -50, 24] : [40, 120, -160, 140, 0, -120, 60], ty: [30, 160, -220, 180, 0, -160, 40] });
      const sea = R.bezierRibbon({ n: mobile ? 120 : 170, alpha: mobile ? .16 : .26, w: .7, colors: R.SEA, join: .9,
        pts: mobile ? [[W + 60, H * .2], [W * .95, H * .30], [W * .88, H * .12], [W * .86, H * .42], [0, 0], [W * .92, H * .9], [W + 60, H * .8]] : [[W + 60, H * .18], [W * .86, H * .30], [W * .74, H * .10], [W * .70, H * .40], [0, 0], [W * .80, H * .92], [W + 60, H * .78]],
        tx: [0, -90, 110, -70, 0, 60, 0], ty: [20, -120, 150, -110, 0, 120, 20] });
      return [silk, sea];
    },
    onResize: s => drawLattice(heroHost.querySelector('.rb-lattice'), s.W, s.H)
  });

  /* ---------- divider and footer ribbons: form when scrolled to ---------- */
  const divider = new R.Scene($('#dividerArt'), {
    composite: 'multiply',
    glow: { duration: 6000, halfWidth: .06, strength: 1, step: 2, gapMin: 2500, gapRand: 4000 },
    make: (W, H) => [R.bezierRibbon({ n: 160, alpha: .5, w: .75, colors: ['#0f9b8e', '#2b59ff', '#4b2bd1', '#a12d79', '#d6337f'], join: 1,
      pts: [[-40, H * .55], [W * .18, H * .05], [W * .32, H * .95], [W * .5, H * .5], [0, 0], [W * .82, H * .95], [W + 40, H * .45]],
      tx: [0, 30, -30, 20, 0, -20, 0], ty: [10, -110, 130, -70, 0, 120, -10] })]
  });
  // a warmer mirror of the lower divider, opening the "who it's for" band
  const divider2 = new R.Scene($('#divider2Art'), {
    composite: 'multiply',
    glow: { duration: 6500, halfWidth: .06, strength: 1, step: 2, gapMin: 2500, gapRand: 4000 },
    make: (W, H) => [R.bezierRibbon({ n: 160, alpha: W < 900 ? .38 : .48, w: .75, colors: ['#ffb35c', '#ff6b4a', '#d6337f', '#a12d79', '#5a1f6e'], join: 1,
      pts: [[W + 40, H * .55], [W * .82, H * .05], [W * .68, H * .95], [W * .5, H * .5], [0, 0], [W * .18, H * .95], [-40, H * .45]],
      tx: [0, -30, 30, -20, 0, 20, 0], ty: [10, -110, 130, -70, 0, 120, -10] })]
  });
  const footer = new R.Scene($('#footArt'), {
    composite: 'screen',
    glow: { halo: 12, composite: 'lighter', duration: 7000, halfWidth: .08, strength: .9, step: 3, gapMin: 1500, gapRand: 3000 },
    make: (W, H) => [R.bezierRibbon({ n: 220, alpha: W < 900 ? .32 : .5, w: .8, colors: ['#ffb35c', '#ff6b4a', '#d6337f', '#8b5cf6', '#3fa7d6'],
      pts: W < 900 ? [[W * .7, H + 40], [W * .76, H * .7], [W * .9, H * .98], [W * .92, H * .6], [W * .94, H * .25], [W * 1.04, H * .35], [W + 60, -40]] : [[W * .45, H + 40], [W * .55, H * .55], [W * .78, H * .95], [W * .82, H * .45], [W * .86, H * .05], [W * 1.02, H * .25], [W + 60, -40]],
      tx: W < 900 ? [0, 50, -60, 40, -30, 20, 0] : [0, 120, -140, 80, -60, 40, 0], ty: [0, -200, 180, -120, 160, -80, 0] })]
  });
  [[divider2, $('#divider2'), 2200], [divider, $('#divider'), 2200], [footer, $('#footer'), 2600]].forEach(([scene, el, dur]) => {
    const io = new IntersectionObserver(es => {
      if (es[0].isIntersecting) { io.disconnect(); scene.drawIn(dur, 150).then(() => scene.startGlow()); }
    }, { threshold: .25 });
    io.observe(el);
  });

  /* ---------- the futures chart ---------- */
  new window.PretextFutures($('#futures'));

  /* ---------- live sign-up numbers ---------- */
  window.PretextLive.apply();

  /* ---------- the page comes alive ---------- */
  function reveal(logoDelay) {
    document.body.classList.add('ready');
    hero.drawIn(2800, 120).then(() => { heroHost.classList.add('lit'); hero.startGlow(); });
    PretextBrand.form(logoDelay);
  }

  /* ---------- opening animation ---------- */
  function runIntro() {
    const intro = $('#intro');
    if (!intro || document.documentElement.classList.contains('no-intro')) { if (intro) intro.remove(); reveal(250); return; }
    try { sessionStorage.setItem('pretext-intro', '1'); } catch (e) {}
    document.documentElement.style.overflow = 'hidden';
    const ed = $('#ed'), title = $('#edTitle'), caret = $('#edCaret'), pub = $('#edPub'), status = $('#edStatus'),
      ptr = $('#edPtr'), toast = $('#edToast'), word = $('#logoWord');
    word.classList.add('hold');
    const T = []; const at = (ms, f) => T.push(setTimeout(f, ms));
    let revealed = false, finished = false;
    const doReveal = d => { if (!revealed) { revealed = true; reveal(d); } };
    const finish = () => {
      if (finished) return; finished = true; T.forEach(clearTimeout);
      word.classList.remove('hold'); intro.classList.add('out');
      document.querySelectorAll('.flyer').forEach(f => f.remove());
      document.documentElement.style.overflow = '';
      doReveal(200);
      setTimeout(() => intro.remove(), 900);
    };
    $('#introSkip').addEventListener('click', finish);
    addEventListener('keydown', finish, { once: true });

    at(120, () => ed.classList.add('on'));
    let t = 750;
    at(t, () => { title.textContent = ''; title.className = ''; });
    [...'pretense'].forEach((c, i) => at(t + 40 + i * 82, () => { title.textContent += c; }));
    t += 40 + 8 * 82 + 420;
    for (let i = 0; i < 3; i++) at(t + i * 78, () => { title.textContent = title.textContent.slice(0, -1); });
    t += 3 * 78 + 170;
    [...'xt'].forEach((c, i) => at(t + i * 100, () => { title.textContent += c; }));
    t += 2 * 100 + 160;
    at(t, () => { status.textContent = 'Saved'; });
    at(t + 120, () => {
      const r = pub.getBoundingClientRect(), e = ed.getBoundingClientRect();
      const sx = e.right - 60, sy = e.bottom + 70;
      ptr.style.left = sx + 'px'; ptr.style.top = sy + 'px'; ptr.style.transition = 'none'; ptr.style.transform = 'none';
      requestAnimationFrame(() => requestAnimationFrame(() => {
        ptr.style.transition = ''; ptr.style.opacity = 1;
        ptr.style.transform = `translate(${r.left + r.width * .55 - sx}px, ${r.top + r.height * .55 - sy}px)`;
      }));
    });
    t += 120 + 900;
    at(t, () => pub.classList.add('press'));
    at(t + 140, () => { pub.classList.remove('press'); pub.innerHTML = '<span class="spin"></span>'; });
    at(t + 640, () => { pub.classList.add('done'); pub.innerHTML = 'Published'; });
    at(t + 700, () => toast.classList.add('in'));
    t += 1000;
    at(t, () => {
      // the word leaves the editor and becomes the logo
      ptr.style.opacity = 0; caret.style.display = 'none';
      const from = title.getBoundingClientRect(), to = word.getBoundingClientRect();
      const fs = parseFloat(getComputedStyle(title.parentElement).fontSize), ls = parseFloat(getComputedStyle(word).fontSize);
      const fl = document.createElement('div'); fl.className = 'flyer'; fl.textContent = title.textContent;
      fl.style.left = from.left + 'px'; fl.style.top = from.top + 'px'; fl.style.fontSize = fs + 'px';
      document.body.appendChild(fl); title.style.visibility = 'hidden';
      ed.classList.add('fly');
      intro.style.transition = 'background-color .9s ease, opacity .7s ease';
      intro.style.backgroundColor = 'rgba(251,250,250,0)';
      requestAnimationFrame(() => requestAnimationFrame(() => {
        fl.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${ls / fs})`;
      }));
      doReveal(950);
    });
    at(t + 450, () => toast.classList.remove('in'));
    at(t + 1000, finish);
  }
  // fonts first, so the typed word and the logo share metrics
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(runIntro);
})();
