/* The wordmark underline: a silk ribbon that dips under the tail of the p,
   then widens to a square end exactly where the word ends. */
(function () {
  function wordmarkRibbon(W, H) {
    const OFF = 30, Wt = W - OFF, xs = -8, taper = 10;
    const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    return Ribbons.customRibbon({
      n: 150, w: .55, colors: Ribbons.SILK, glowGain: 1.9,
      alpha: k => .5 * Math.pow(Math.sin(Math.PI * k), .45),
      path: (i, k) => {
        const u = k - .5, pts = [];
        for (let X = xs; X <= Wt; X += .75) {
          const s = Math.max(0, X / Wt);
          const w = (3 + 13 * Math.pow(s, 1.1)) * (ss(xs, xs + taper, X) * .85 + .15);
          const cy = 26 * .42 + 1.8 * Math.sin(s * Math.PI * 1.7 - .5) + w * .18 + 9 * Math.exp(-Math.pow((X - 7) / 10, 2));
          pts.push([X + OFF, cy + u * w * Math.cos(s * Math.PI * .75 + u * .5)]);
        }
        return pts;
      }
    });
  }
  window.PretextBrand = {
    scene: null,
    init() {
      const host = document.querySelector('.logo .lr');
      if (!host) return null;
      this.scene = new Ribbons.Scene(host, {
        stagger: 0,
        glow: { crisp: true, halo: 2.5, duration: 2400, halfWidth: .16, strength: 1, step: 1, gapMin: 6000, gapRand: 7000 },
        make: (W, H) => [wordmarkRibbon(W, H)]
      });
      return this.scene;
    },
    form(delay) {
      const s = this.scene || this.init();
      if (!s) return Promise.resolve();
      return s.drawIn(1500, delay || 0).then(() => s.startGlow());
    }
  };
})();
