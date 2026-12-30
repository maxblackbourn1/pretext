/* Shared by every page: badges, ribbons that wake when they scroll into view, the footer loop, and "Join us" becoming "Your page". */
window.PX = (() => {
  const $ = i => document.getElementById(i), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');

  // ---------- badges: a closed brush-stroke ring; the inside tells the tier
  const ring = (a0, a1, r, wm) => { const N = 140, o = [], n = []; for (let i = 0; i <= N; i++) { const k = i / N, a = (a0 + (a1 - a0) * k) * Math.PI / 180, w = wm * Math.pow(Math.sin(Math.PI * k), .55) + .25, q = r + .35 * Math.sin(k * Math.PI * 3); o.push([(q + w / 2) * Math.cos(a), (q + w / 2) * Math.sin(a)]); n.push([(q - w / 2) * Math.cos(a), (q - w / 2) * Math.sin(a)]) } return 'M' + o.concat(n.reverse()).map(p => p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join('L') + 'Z' };
  document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="ring-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3d2380"/><stop offset=".55" stop-color="#7d44c9"/><stop offset="1" stop-color="#c2a6ff"/></linearGradient><radialGradient id="fill-asp" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#c2a6ff"/><stop offset=".5" stop-color="#7d44c9"/><stop offset="1" stop-color="#3d2380"/></radialGradient><g id="ring-none"><circle r="11.6" fill="none" stroke="#cfc8dc" stroke-width=".9" stroke-dasharray="1.4 2.2"/></g><g id="ring-flr"><circle r="9.6" fill="#fff"/><path d="' + ring(-95, 300, 11.6, 3.6) + '" fill="url(#ring-grad)"/></g><g id="ring-tgt"><circle r="10.7" fill="#efe7ff"/><path d="' + ring(-95, 300, 11.6, 3.6) + '" fill="url(#ring-grad)"/></g><g id="ring-asp"><circle r="11.2" fill="url(#fill-asp)"/><path d="' + ring(-95, 300, 11.6, 3.8) + '" fill="url(#ring-grad)"/></g></defs></svg>');
  const TN = { asp: 'Aspirational', tgt: 'Target', flr: 'Floor', none: 'Below floor' }, tier = (n, g) => n >= g[2] ? 'asp' : n >= g[1] ? 'tgt' : n >= g[0] ? 'flr' : 'none';
  const badge = (t, n, c = '', l = '') => t === 'fut' ? '<span class="bd t-fut" aria-hidden="true"></span>' : `<span class="bd t-${t} ${c}"${l ? ` title="${l}" role="img" aria-label="${l}"` : ''}><svg viewBox="-16 -16 32 32" aria-hidden="true"><use href="#ring-${t}"/></svg><b>${n}</b></span>`;

  // ---------- someone who has opened their personal link on this device has signed up
  let id = ''; try { id = localStorage.getItem('pretext_id') || '' } catch (e) {}
  const mine = id ? 'me?id=' + encodeURIComponent(id) : '';
  if (mine) {
    document.querySelectorAll('a[href="pact.html"]').forEach(a => { a.href = mine; a.textContent = 'Your page' });
    if ($('fp')) $('fp').textContent = 'Check in for today, book rest days and see how your week is going.';
  }

  // ---------- ribbons
  const D = {}, live = {}, seen = new Set(), t0 = performance.now() - 3000;
  const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting ? seen.add(e.target.id) : seen.delete(e.target.id)));
  // if a browser can't draw a ribbon, the page simply goes without it
  function up(i) { const c = $(i); if (!c || !D[i]) return; if (!live[i]) { live[i] = Silk(c, D[i]()); io.observe(c) } const s = live[i]; if (!s) return; s.set({ ...D[i](), dirty: 1 }); s.size(); s.draw((performance.now() - t0) / 1000) }
  const add = defs => { Object.assign(D, defs); Object.keys(defs).forEach(up) };
  const ptr = { x: 0, y: 0 }; addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1 } });
  const frame = []; let last = 0;
  const tick = n => { requestAnimationFrame(tick); if (n - last < 24 || document.hidden) return; last = n; const P = SILK_P; P.x += (ptr.x - P.x) * .05; P.y += (ptr.y - P.y) * .05; frame.forEach(f => f()); for (const i of seen) { const s = live[i]; if (s && !s.busy) s.draw((n - t0) / 1000 - (s.off || 0)) } };
  const redo = []; let lw = innerWidth;
  new ResizeObserver(() => { if (innerWidth !== lw) { lw = innerWidth; redo.forEach(f => f()); Object.keys(D).forEach(up) } }).observe(document.body);

  // one stroke of handwriting: in from the top right, round a single loop, away to the lower left
  const LOOP = { pts: [[2.35, -.4], [1.85, -.1], [1.38, .16], [.98, .54], [1.0, 1.0], [1.42, 1.03], [1.71, .66], [1.5, .25], [1.08, .22], [.66, .55], [.24, .81], [-.25, .93], [-.8, .96]], w: [.13, .14, .15, .14, .115, .13, .165, .165, .13, .11, .09, .07, .05], tw: [.3, .5, .2, -.5, -1.3, -2.3, -3.1, -3.6, -4.4, -5.2, -5.9, -6.3, -6.8] };
  document.fonts.ready.then(() => {
    if ($('r6')) add({ r6: () => ({ ...LOOP, dark: 1, pal: SILK_PAL.night, veil: 2.2, fea: .4, at: (w, h) => w < 900 ? (z => [w - z * 1.86, h * .35, z])(Math.min(w * .55, 330)) : [w * .70 - h * .80 * 1.3, h * .02, h * .80] }) });
    if (!still) requestAnimationFrame(tick);
  });
  return { $, still, esc, badge, tier, TN, id, mine, add, up, live, D, frame, redo };
})();
