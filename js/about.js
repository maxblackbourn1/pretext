/* The About page: the opening animation, the original hero ribbon and futures diagram, and the silk breaks. */
(() => {
  const { badge, add } = PX, $id = PX.$, CFG = window.PRETEXT || {};
  $id('gls').innerHTML=[[5,'asp','Aspirational','A week you’d be really proud of'],[3,'tgt','Target','~70% likely. You may miss it a few times'],[1,'flr','Floor','Doable even in a bad or light week']].map(g=>`<div>${badge(g[1],g[0],'lg')}<strong>${g[2]}</strong><small>e.g. ${g[0]} ${g[0]>1?'posts':'post'} a week</small></div>`).join('');
  document.fonts.ready.then(() => {
    add({
 // one easy loop, hanging to the right of the words
 r7:()=>innerWidth<900?{fil:0,veil:2.6,fea:.7,shade:.25,sway:.006,pts:[[-.3,.16],[.05,.20],[.35,.12],[.7,.10],[1.0,.22],[1.35,.26]],w:[.05,.065,.08,.08,.07,.06],tw:[.2,.5,1.2,2.2,2.9,3.2],at:w=>[0,0,Math.max(w,440)]}:{fil:0,veil:2.5,fea:.7,shade:.3,pts:[[.10,-1.0],[.50,-.22],[.88,.14],[1.18,.36],[1.16,.70],[.82,.76],[.66,.50],[.86,.24],[1.24,.10],[1.75,-.06],[2.3,-.2]],w:[.10,.115,.13,.14,.135,.125,.12,.125,.135,.13,.11],tw:[.2,.15,-.05,-.6,-1.4,-2.2,-2.9,-3.3,-3.5,-3.6,-3.8],at:(w,h)=>{const z=Math.min(h*1.02,w*.50);return[w-z*1.30,h*.50-z*.38,z]}},
 // the one requirement: one ribbon, drawn once across the dark
 r8:()=>({dark:1,fil:0,pal:SILK_PAL.night,veil:2,fea:.45,pts:[[-.15,.16],[.06,.10],[.26,.12],[.44,.22],[.60,.21],[.74,.09],[.90,.05],[1.18,.12]],w:[.045,.055,.066,.062,.064,.07,.06,.05],tw:[.3,.1,-.3,-1.1,-2.1,-2.9,-3.2,-3.5],at:(w,h)=>w<760?[-w*.35,w*.12,w*1.55]:[0,w*.008,w]}),
    });
    new PretextFutures($id('futures'));
  });
  window.PretextLive.apply();

  // ---------- the hero: the same ribbon and lattice as always
  const art = (() => { const $ = $id;
const HR=Ribbons;let hero=null;
function heroPts(W,H){return[[W*.60,-60],[W*.66,H*.18],[W*.98,H*.08],[W*.86,H*.42],[0,0],[W*.62,H*.74],[W*.98,H+60]]}
const bz=(a,b,c,d,t)=>{const u=1-t;return[0,1].map(i=>u*u*u*a[i]+3*u*u*t*b[i]+3*u*t*t*c[i]+t*t*t*d[i])};
function lattice(cv,W,H){const d=HR.DPR;cv.width=W*d;cv.height=H*d;const x=cv.getContext('2d');x.setTransform(d,0,0,d,0,0);if(W<701)return;const p=heroPts(W,H);p[4]=[p[3][0]+(p[3][0]-p[2][0])*1.1,p[3][1]+(p[3][1]-p[2][1])*1.1];
 const S=[];for(let i=0;i<=200;i++){const t=i/200;S.push(t<.5?bz(p[0],p[1],p[2],p[3],t*2):bz(p[3],p[4],p[5],p[6],t*2-1))}
 const G=26;for(let gx=W*.5;gx<W;gx+=G)for(let gy=G/2;gy<H;gy+=G){let best=1e9,bi=0;S.forEach((q,i)=>{const e=(q[0]-gx)**2+(q[1]-gy)**2;if(e<best){best=e;bi=i}});const e=Math.sqrt(best),f=Math.min(1,(gx-W*.5)/(W*.18));let r=.9;if(e<55){const a=1-e/55;x.fillStyle=`rgba(${HR.mix(HR.SILK,bi/200)},${(.08+.55*a)*f})`;r+=1.3*a}else x.fillStyle=`rgba(20,18,23,${.07*f})`;x.beginPath();x.arc(gx,gy,r,0,7);x.fill()}}
function original(){if(hero)return;const host=$('heroArt');
 hero=new HR.Scene(host,{glow:{duration:7200,halfWidth:.07,strength:1,step:3,gapMin:1600,gapRand:3600},make:(w,H)=>{
  // on a phone the same symbol sits above the words, whole, so it is never squeezed to the edge
  const ph=w<701,W=ph?H*1.55:w,o=ph?w-W+4:0,q=ph?.55:Math.min(1,.45+w/2000),M=l=>l.map(p=>[p[0]+o,p[1]]),z=l=>l.map(v=>v*q);
  return[HR.bezierRibbon({n:260,alpha:.32,w:.8,colors:HR.SILK,join:1.1,pts:M(heroPts(W,H)),tx:z([40,120,-160,140,0,-120,60]),ty:z([30,160,-220,180,0,-160,40])}),
   HR.bezierRibbon({n:170,alpha:.26,w:.7,colors:HR.SEA,join:.9,pts:M([[W+60,H*.18],[W*.86,H*.30],[W*.74,H*.10],[W*.70,H*.40],[0,0],[W*.80,H*.92],[W+60,H*.78]]),tx:z([0,-90,110,-70,0,60,0]),ty:z([20,-120,150,-110,0,120,20])})]},
  onResize:s=>lattice(host.querySelector('.rb-lattice'),s.W,s.H)});
 }

  original(); return hero })();
  const heroHost = $id('heroArt'), $ = s => document.querySelector(s);
  function reveal(logoDelay) { art.drawIn(2800, 120).then(() => { heroHost.classList.add('lit'); art.startGlow() }); PretextBrand.form(logoDelay) }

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
      intro.style.backgroundColor = 'rgba(255,255,255,0)';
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
