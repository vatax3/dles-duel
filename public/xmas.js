// ================= Version de Noël =================
// Active automatiquement du 1er décembre au 6 janvier ; désactivable par appareil (localStorage dd_xmas = 'off').
// Tout est regroupé ici (et sous body.xmas dans style.css) pour être facile à retirer.

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };

export function isXmasSeason(d = new Date()) {
  const m = d.getMonth(), day = d.getDate();
  return m === 11 || (m === 0 && day <= 6);
}
export const xmasEnabled = () => isXmasSeason() && lsGet('dd_xmas') !== 'off';
export const xmasOn = () => document.body.classList.contains('xmas');

// ---------- Neige ----------
let snow = null;
function startSnow() {
  if (snow) return;
  const c = document.createElement('canvas'); c.id = 'snow'; c.setAttribute('aria-hidden', 'true');
  document.body.prepend(c);
  const ctx = c.getContext('2d'); if (!ctx) { c.remove(); return; }
  let flakes = [], raf = 0, last = 0;
  const make = (anyY) => {
    const z = Math.random(); // profondeur : 0 = loin, 1 = près
    return { x: Math.random() * c.width, y: anyY ? Math.random() * c.height : -10 * devicePixelRatio,
      r: (0.8 + z * 2.4) * devicePixelRatio, vy: (0.25 + z * 0.9) * devicePixelRatio, a: 0.25 + z * 0.5,
      ph: Math.random() * 6.28, sw: 0.3 + Math.random() * 0.8 };
  };
  const resize = () => {
    c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
    const n = Math.round(Math.min(120, Math.max(50, innerWidth / 12)));
    flakes = Array.from({ length: n }, () => make(true));
    if (reduced()) draw();
  };
  const draw = () => {
    ctx.clearRect(0, 0, c.width, c.height); ctx.fillStyle = '#fff';
    for (const f of flakes) { ctx.globalAlpha = f.a; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill(); }
    ctx.globalAlpha = 1;
  };
  const frame = t => {
    const dt = Math.min(3, last ? (t - last) / 16.7 : 1); last = t;
    for (const f of flakes) {
      f.ph += 0.012 * dt; f.y += f.vy * dt; f.x += Math.sin(f.ph) * f.sw * devicePixelRatio * 0.5 * dt;
      if (f.y > c.height + 10) Object.assign(f, make(false));
      if (f.x < -10) f.x = c.width + 5; else if (f.x > c.width + 10) f.x = -5;
    }
    draw(); raf = requestAnimationFrame(frame);
  };
  const run = () => { cancelAnimationFrame(raf); last = 0; if (!document.hidden && !reduced()) raf = requestAnimationFrame(frame); };
  const onVis = () => document.hidden ? cancelAnimationFrame(raf) : run();
  addEventListener('resize', resize); document.addEventListener('visibilitychange', onVis);
  resize(); run();
  snow = { stop() { cancelAnimationFrame(raf); removeEventListener('resize', resize); document.removeEventListener('visibilitychange', onVis); c.remove(); } };
}
function stopSnow() { snow?.stop(); snow = null; }

// ---------- Guirlande ----------
const BULBS = ['#e5483f', '#e5b53b', '#3fae5a', '#3f8be5'];
function addGarland() {
  if (document.querySelector('.garland')) return;
  const g = document.createElement('div'); g.className = 'garland'; g.setAttribute('aria-hidden', 'true');
  const n = Math.max(10, Math.round(innerWidth / 38)); // une ampoule au creux de chaque feston du fil
  let d = 'M0 4';
  for (let i = 0; i < n; i++) d += ` Q${i + 0.5} 16 ${i + 1} 4`;
  g.innerHTML = `<svg viewBox="0 0 ${n} 20" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="#3a3f4b" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>`;
  for (let i = 0; i < n; i++) {
    const b = document.createElement('i');
    b.style.left = `${(i + 0.5) / n * 100}%`;
    b.style.setProperty('--c', BULBS[i % BULBS.length]);
    b.style.animationDelay = `${(i % BULBS.length) * 0.4 + Math.random() * 0.3}s`;
    if (i % 2) b.className = 'odd';
    g.append(b);
  }
  document.body.prepend(g);
}

const TREE = '🎄 ';
export function applyXmas(on) {
  document.body.classList.toggle('xmas', on);
  if (on) { startSnow(); addGarland(); if (!document.title.startsWith(TREE)) document.title = TREE + document.title; }
  else { stopSnow(); document.querySelector('.garland')?.remove(); if (document.title.startsWith(TREE)) document.title = document.title.slice(TREE.length); }
}

// ---------- Victoire : pluie de flocons, étoiles et boules ----------
function star(ctx, s) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? s * 0.42 : s, a = i * Math.PI / 5 - Math.PI / 2; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  ctx.closePath(); ctx.fill();
}
function flake(ctx, s) {
  ctx.lineWidth = Math.max(1, s / 6); ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -s);
    ctx.moveTo(0, -s * 0.55); ctx.lineTo(s * 0.25, -s * 0.8); ctx.moveTo(0, -s * 0.55); ctx.lineTo(-s * 0.25, -s * 0.8); ctx.stroke();
  }
}
export function xmasBurst(c, main) {
  const ctx = c.getContext('2d'); if (!ctx) return;
  const dpr = devicePixelRatio;
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  const kinds = ['flake', 'flake', 'star', 'ball', 'ball'];
  const balls = [main, '#e5483f', '#3fae5a', '#e5b53b'];
  const parts = Array.from({ length: 130 }, () => {
    const k = kinds[Math.floor(Math.random() * kinds.length)];
    return { k, x: Math.random() * c.width, y: -Math.random() * c.height * 0.6, vx: (Math.random() - 0.5) * 1.5 * dpr, vy: (1.5 + Math.random() * 2.5) * dpr,
      s: (k === 'ball' ? 4 + Math.random() * 4 : 7 + Math.random() * 8) * dpr, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.08,
      ph: Math.random() * 6, c: k === 'star' ? '#f3c94a' : k === 'flake' ? '#ffffff' : balls[Math.floor(Math.random() * balls.length)] };
  });
  const t0 = performance.now(), D = 4200;
  (function frame(t) {
    ctx.clearRect(0, 0, c.width, c.height);
    const fade = Math.min(1, (D - (t - t0)) / 600);
    ctx.globalAlpha = Math.max(0, fade);
    for (const p of parts) {
      p.ph += 0.05; p.x += p.vx + Math.sin(p.ph) * 0.6 * dpr; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = ctx.strokeStyle = p.c;
      if (p.k === 'star') star(ctx, p.s);
      else if (p.k === 'flake') flake(ctx, p.s);
      else { ctx.beginPath(); ctx.arc(0, 0, p.s, 0, 6.283); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(-p.s * 0.35, -p.s * 0.35, p.s * 0.3, 0, 6.283); ctx.fill(); }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (t - t0 < D) requestAnimationFrame(frame); else ctx.clearRect(0, 0, c.width, c.height);
  })(t0);
}

// ---------- Décor de l'image partagée ----------
export function decorateShare(x, W, H) {
  // flocons discrets en fond
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  x.fillStyle = '#ffffff';
  for (let i = 0; i < 90; i++) { x.globalAlpha = 0.06 + rnd() * 0.14; x.beginPath(); x.arc(rnd() * W, rnd() * H, 1.5 + rnd() * 3.5, 0, 6.283); x.fill(); }
  x.globalAlpha = 1;
  // guirlande en haut
  x.strokeStyle = '#3a3f4b'; x.lineWidth = 3; x.beginPath();
  const n = 14, step = W / n;
  for (let i = 0; i <= n; i++) { const px = i * step; i ? x.quadraticCurveTo(px - step / 2, 34, px, 12) : x.moveTo(px, 12); }
  x.stroke();
  for (let i = 0; i < n; i++) {
    const px = i * step + step / 2, py = 24;
    x.fillStyle = BULBS[i % BULBS.length]; x.shadowColor = BULBS[i % BULBS.length]; x.shadowBlur = 16;
    x.beginPath(); x.ellipse(px, py + 9, 7, 10, 0, 0, 6.283); x.fill();
  }
  x.shadowBlur = 0;
}
