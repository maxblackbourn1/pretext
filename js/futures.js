/* The futures chart: one ribbon, tight through the past, then fanning out at "Now"
   into a wide spread from futures that go very well to catastrophe.
   Plays once when scrolled into view; the "Now" marker keeps a gentle pulse afterwards. */
(function () {
  const { mix, DPR, REDUCED } = Ribbons;
  const FATE = ['#ffbf6a', '#ff9466', '#f0628f', '#c04fd0', '#7b45d6', '#5b3496', '#7d1c45', '#8a1226', '#4a0812', '#1a0306'];
  const PAST = ['#ffb35c', '#ff6b4a', '#d6337f', '#a12d79', '#5a1f6e', '#3a1d8f'];
  const BG = '#fbfafa';
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const rnd = i => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };
  const T_SWEEP = 2400, T_HOLD = 450, T_FAN = 2400, T_LABEL = 900, T_END = T_SWEEP + T_HOLD + T_FAN + T_LABEL;

  class Futures {
    constructor(host) {
      this.host = host; this.canvas = host.querySelector('canvas'); this.started = false; this.cache = null;
      this.resize();
      let t; new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { if (Math.abs(host.clientWidth - this.W) > 2) { this.resize(); if (this.started) this.cacheFinal(); } }, 150); }).observe(host);
      new IntersectionObserver(es => {
        this.visible = es[0].isIntersecting;
        if (es[0].isIntersecting && es[0].intersectionRatio > .35 && !this.started) this.play();
      }, { threshold: [0, .35, .6] }).observe(host);
    }
    resize() {
      const W = this.host.clientWidth, wide = W >= 760, H = wide ? 560 : Math.round(Math.max(400, W * 1.05));
      this.W = W; this.H = H; this.wide = wide;
      this.canvas.style.height = H + 'px';
      this.canvas.width = Math.round(W * DPR); this.canvas.height = Math.round(H * DPR);
      this.x = this.canvas.getContext('2d'); this.x.setTransform(DPR, 0, 0, DPR, 0, 0);
      const L = wide ? 40 : 24, R = W - (wide ? 30 : 10);
      this.g = { L, R, MID: H * .52, XN: L + (R - L) * (wide ? .46 : .40), XF: wide ? R - 262 : R, TOP: wide ? 58 : 66, BOT: H - (wide ? 58 : 52), N: wide ? 320 : 220 };
      if (!this.started) this.draw(0);
    }
    pastY(i, px) {
      const { N, L, XN, MID } = this.g, k = i / (N - 1), o = k - .5, t = (px - L) / (XN - L);
      const s = this.wide ? 1 : .75;
      return MID + 22 * s * Math.sin(t * 5.2 + .6) * (1 - t * .85) + o * (14 + 22 * t) * s * Math.cos(t * 7 + o * 1.4);
    }
    futureY(i, px) {
      const { N, XN, XF, MID, TOP, BOT } = this.g, k = i / (N - 1), o = k - .5, t = (px - XN) / (XF - XN);
      const start = this.pastY(i, XN), c0 = this.pastY(N / 2, XN), spread = 1 - Math.pow(1 - t, 2.3);
      const centre = c0 + (MID - 14 - c0) * spread, wMax = (BOT - TOP) * .96, w0 = 36, width = w0 + (wMax - w0) * spread;
      let y = centre + o * width * (.86 + .14 * Math.cos(t * 5.2 + o * 3.4));
      const u = Math.min(1, t / .4), blend = u * u * (3 - 2 * u); y = start + (y - start) * blend;
      const turb = Math.max(0, o - .12) / .38; y += turb * turb * t * t * 16 * Math.sin(t * 12 + o * 18);
      const tb = Math.max(0, k - .72) / .28; y += tb * tb * Math.pow(t, 1.5) * (20 * Math.sin(t * 17 + i * .9) + 9 * Math.sin(t * 31 + i * 2.3));
      return y;
    }
    draw(ms, noRing) {
      const x = this.x, { L, R, MID, XN, XF, TOP, BOT, N } = this.g, W = this.W, H = this.H, wide = this.wide;
      const Y0 = 2016, YN = 2026;
      x.clearRect(0, 0, W, H); x.fillStyle = BG; x.fillRect(0, 0, W, H);
      const pSweep = ease(Math.min(1, ms / T_SWEEP)), markerX = L + (XN - L) * pSweep;
      const pFan = Math.max(0, Math.min(1, (ms - T_SWEEP - T_HOLD) / T_FAN));
      const pLab = Math.max(0, Math.min(1, (ms - T_SWEEP - T_HOLD - T_FAN * .55) / T_LABEL));
      // time axis
      x.strokeStyle = 'rgba(20,18,23,.12)'; x.lineWidth = 1;
      x.beginPath(); x.moveTo(L, BOT + 26); x.lineTo(XN, BOT + 26); x.stroke();
      x.setLineDash([2, 5]); x.beginPath(); x.moveTo(XN, BOT + 26); x.lineTo(R, BOT + 26); x.stroke(); x.setLineDash([]);
      x.font = '500 13px Manrope'; x.textAlign = 'center';
      for (let y = Y0; y <= YN; y += wide ? 2 : 5) { const px = L + (XN - L) * (y - Y0) / (YN - Y0); x.fillStyle = `rgba(138,132,144,${px <= markerX + 1 ? 1 : 0})`; x.fillText(y, px, BOT + 48); }
      const qx = XN + (XN - L) * 2 / (YN - Y0);
      x.fillStyle = `rgba(138,132,144,${pFan})`; x.font = '600 15px Manrope'; x.fillText('?', qx, BOT + 48); x.font = '500 13px Manrope';
      // past ribbon up to the marker
      x.lineWidth = .8;
      for (let i = 0; i < N; i++) {
        const k = i / (N - 1), c = mix(PAST, k);
        x.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${.42 * Math.pow(Math.sin(Math.PI * k), .6)})`;
        x.beginPath(); const steps = Math.max(2, Math.ceil((markerX - L) / 4));
        for (let s = 0; s <= steps; s++) { const px = L + (markerX - L) * s / steps, py = this.pastY(i, px); s ? x.lineTo(px, py) : x.moveTo(px, py); }
        x.stroke();
      }
      // the fan of futures
      if (pFan > 0) {
        const fx = XN + (XF - XN) * easeOut(pFan);
        for (let i = 0; i < N; i++) {
          const k = i / (N - 1);
          let a = (.22 + .18 * Math.pow(Math.sin(Math.PI * k), .5)) * Math.min(1, pFan * 1.6);
          if (k > .62) a *= 1 + (k - .62) * 4.2;
          const c1 = mix(PAST, k), c2 = mix(FATE, k), g = x.createLinearGradient(XN, 0, XF, 0);
          const endA = k > .72 ? a * .12 : a * Math.max(0, (k - .45) / .27) * .12, holdA = k > .62 ? a : a * (.55 + .45 * Math.max(0, (k - .3) / .3));
          g.addColorStop(0, `rgba(${c1},${a})`); g.addColorStop(.6, `rgba(${c2},${a})`);
          g.addColorStop(.86, `rgba(${c2},${Math.min(a, holdA)})`); g.addColorStop(1, `rgba(${c2},${Math.max(0, endA)})`);
          x.strokeStyle = g; x.beginPath(); const steps = Math.max(2, Math.ceil((fx - XN) / 4));
          for (let s = 0; s <= steps; s++) { const px = XN + (fx - XN) * s / steps, py = this.futureY(i, px); s ? x.lineTo(px, py) : x.moveTo(px, py); }
          x.stroke();
        }
        if (pFan < 1) {
          // the soft leading edge melts away over the last stretch, so the finished fan never pops in
          const m = 1 - Math.max(0, Math.min(1, (pFan - .7) / .3)), mA = m * m * (3 - 2 * m);
          const g = x.createLinearGradient(fx - 60, 0, fx, 0); g.addColorStop(0, 'rgba(251,250,250,0)'); g.addColorStop(1, `rgba(251,250,250,${mA})`);
          x.fillStyle = g; x.fillRect(fx - 60, 0, 61, BOT + 20); x.fillStyle = BG; x.fillRect(fx, 0, W - fx, BOT + 20);
        }
      }
      if (wide) { x.fillStyle = BG; x.fillRect(XF + 2, 0, W - XF, BOT + 20); }
      // marker
      x.strokeStyle = '#141217'; x.lineWidth = 1.25; x.beginPath(); x.moveTo(markerX, TOP - 14); x.lineTo(markerX, BOT + 26); x.stroke();
      const label = ms < T_SWEEP ? String(Math.round(Y0 + (YN - Y0) * pSweep)) : 'Now';
      x.font = '700 13px Manrope'; const tw = x.measureText(label).width + 22;
      x.fillStyle = '#141217'; x.beginPath(); x.roundRect(markerX - tw / 2, TOP - 40, tw, 26, 13); x.fill();
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.fillText(label, markerX, TOP - 22);
      if (ms > T_SWEEP && !noRing) this.ring(ms);
      // labels
      if (pLab > 0 && !wide) {
        // phones: labels sit on the chart itself, right-aligned at the far edge of the fan
        x.textAlign = 'right'; x.font = 'italic 400 20px Instrument'; x.lineJoin = 'round';
        const lab = (t, y, c, halo) => { if (halo) { x.strokeStyle = `rgba(251,250,250,${pLab * .55})`; x.lineWidth = 3; x.strokeText(t, R, y); } x.fillStyle = `rgba(${c},${pLab})`; x.fillText(t, R, y); };
        lab('Flourishing', TOP - 16, '176,92,36');
        x.font = 'italic 400 18px Instrument'; lab('Everything', MID - 8, '91,58,143', 1); lab('in between', MID + 12, '91,58,143', 1);
        x.font = 'italic 400 20px Instrument'; lab('Catastrophe', BOT + 48, '122,16,32');
      }
      if (pLab > 0 && wide) {
        const lx = XF + 18; x.textAlign = 'left'; x.font = 'italic 400 25px Instrument';
        x.fillStyle = `rgba(176,92,36,${pLab})`; x.fillText('Flourishing', lx, TOP + 24);
        x.fillStyle = `rgba(91,58,143,${pLab})`; x.fillText('Everything in between', lx, MID + 8);
        x.fillStyle = `rgba(122,16,32,${pLab})`; x.fillText('Catastrophe', lx, BOT - 8);
      }
    }
    ring(ms) {
      const x = this.x, { XN, N } = this.g, cy = this.pastY(N / 2, XN), pp = ((ms - T_SWEEP) % 1800) / 1800;
      x.strokeStyle = `rgba(20,18,23,${.5 * (1 - pp)})`; x.lineWidth = 1.2; x.beginPath(); x.arc(XN, cy, 6 + pp * 22, 0, 7); x.stroke();
      x.fillStyle = '#141217'; x.beginPath(); x.arc(XN, cy, 3, 0, 7); x.fill();
    }
    cacheFinal() {
      this.draw(T_END, true);
      const c = document.createElement('canvas'); c.width = this.canvas.width; c.height = this.canvas.height;
      c.getContext('2d').drawImage(this.canvas, 0, 0); this.cache = c;
    }
    play() {
      this.started = true;
      if (REDUCED) { this.cacheFinal(); this.x.drawImage(this.cache, 0, 0, this.W, this.H); this.ring(T_SWEEP + 400); return; }
      const t0 = performance.now();
      const f = now => {
        const ms = now - t0;
        if (ms < T_END) { this.draw(ms); requestAnimationFrame(f); return; }
        if (!this.cache) this.cacheFinal();
        if (this.visible && !document.hidden) {
          // repaint only the small square around the pulsing ring, snapped to whole device pixels
          // so its edges never show as hairline seams in the ribbon
          const x = this.x, cx = this.g.XN, cy = this.pastY(this.g.N / 2, cx), r = 32, D = this.canvas.width / this.W;
          const x0 = Math.floor((cx - r) * D), y0 = Math.floor((cy - r) * D), sz = Math.ceil(2 * r * D);
          x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
          x.drawImage(this.cache, x0, y0, sz, sz, x0, y0, sz, sz);
          x.restore();
          x.save(); x.beginPath(); x.rect(x0 / D, y0 / D, sz / D, sz / D); x.clip(); this.ring(ms); x.restore();
        }
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    }
  }
  window.PretextFutures = Futures;
})();
