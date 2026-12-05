/* Live numbers from the public Google Sheet (written by the Apps Script backend).
   Nothing is ever invented: if the sheet isn't configured or a number is zero, the element stays hidden. */
(function () {
  function parseCSV(text) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else if (c !== '\r') f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    if (!rows.length) return [];
    const h = rows[0];
    return rows.slice(1).filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
  }
  async function sheet(id, name) {
    const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(name)}&_=${Date.now()}`);
    if (!r.ok) throw new Error(name + ' ' + r.status);
    return parseCSV(await r.text());
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https?:\/\//i.test(String(u || '')) ? u : '';

  window.PretextLive = {
    async load() {
      const id = (window.PRETEXT || {}).PUBLIC_SHEET_ID;
      if (!id) return null;
      try {
        const [summary, people] = await Promise.all([sheet(id, 'Summary'), sheet(id, 'People')]);
        const sum = Object.fromEntries(summary.map(r => [r.Key, r.Value]));
        return { count: Number(sum.writers || 0), people };
      } catch (e) { console.warn('Live data unavailable', e); return null; }
    },
    async apply() {
      if (!(window.PRETEXT || {}).SHOW_SIGNUPS) return;
      const d = await this.load();
      if (!d || !d.count) return;
      document.querySelectorAll('[data-live="count"]').forEach(el => { el.textContent = d.count.toLocaleString('en-US'); });
      document.querySelectorAll('[data-live="count-label"]').forEach(el => { el.textContent = d.count === 1 ? 'person has' : 'people have'; });
      document.querySelectorAll('[data-live-show]').forEach(el => el.hidden = false);
      const list = document.getElementById('signers');
      if (list && d.people.length) {
        list.innerHTML = d.people.map(p => {
          const url = safeUrl(p.Blog);
          const name = url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(p.Name)}</a>` : esc(p.Name);
          // once writing starts, show each listed writer's streak and latest post
          const streak = Number(p.Streak || 0), latest = safeUrl(p.LatestUrl);
          const meta = [streak > 0 ? `${streak}-day streak` : '', latest ? `<a href="${esc(latest)}" target="_blank" rel="noopener">${esc(p.LatestTitle || 'latest post')}</a>` : ''].filter(Boolean).join(', ');
          return `<li data-reveal>${name}${meta ? `<small>${meta}</small>` : ''}</li>`;
        }).join('');
        const sec = document.getElementById('signed');
        if (sec) sec.hidden = false;
        if (window.PretextReveal) window.PretextReveal.observe(list);
      }
    }
  };
})();
