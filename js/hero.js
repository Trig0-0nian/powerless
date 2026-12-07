/*
 * Powerless - hero.js
 * The opening scene: a street at night in falling snow. A moment after the page loads the power fails and
 * the windows go dark one house at a time, until only a candle is left.
 */
(function () {
  'use strict';
  const cv = document.getElementById('heroCv');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, dpr = 1, houses = [], flakes = [], t0 = performance.now(), raf = 0, on = true;

  // a fixed street so the scene looks the same on every visit
  function rnd(seed) { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647; }

  function build() {
    const b = cv.getBoundingClientRect();
    W = b.width; H = b.height; dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const r = rnd(7), base = H * 0.97;
    houses = []; let x = -20;
    while (x < W + 40) {
      const k = Math.max(0.8, Math.min(1.7, H / 560));
      const w = (80 + r() * 100) * k, h = (52 + r() * 60) * k, roof = (20 + r() * 30) * k;
      const wins = [];
      const cols = Math.max(1, Math.floor(w / (38 * k))), rows = h > 80 * k ? 2 : 1;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) if (r() > 0.18) wins.push({ x: x + (i + 0.5) * w / cols - 7 * k, y: base - h + 14 * k + j * 34 * k, lit: r() > 0.15, k });
      houses.push({ x, w, h, roof, base, wins, off: 0.9 + (x / W) * 1.6 + r() * 0.35, warm: r() });
      x += w + 6 + r() * 18;
    }
    // one window keeps a candle burning
    const mid = houses.find(q => q.x > W * 0.66 && q.wins.length) || houses[houses.length - 2];
    if (mid && mid.wins.length) mid.wins[0].candle = true, mid.wins[0].lit = true;
    flakes = Array.from({ length: Math.round(W * H / 5200) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 0.5 + Math.random() * 1.8, v: 12 + Math.random() * 30, p: Math.random() * 7 }));
  }

  function frame(now) {
    raf = 0;
    const t = still ? 99 : (now - t0) / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#070b14'); sky.addColorStop(0.65, '#0c1424'); sky.addColorStop(1, '#16223a');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // street light glow that fails with the power
    const lamp = t < 0.9 ? 1 : Math.max(0, 1 - (t - 0.9) * 3);
    for (const h of houses) {
      const dark = t > h.off;
      ctx.fillStyle = '#0a101c';
      ctx.beginPath();
      ctx.moveTo(h.x, h.base); ctx.lineTo(h.x, h.base - h.h); ctx.lineTo(h.x + h.w / 2, h.base - h.h - h.roof); ctx.lineTo(h.x + h.w, h.base - h.h); ctx.lineTo(h.x + h.w, h.base);
      ctx.fill();
      // snow on the roof
      ctx.strokeStyle = 'rgba(220,232,248,0.55)'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(h.x - 2, h.base - h.h + 1); ctx.lineTo(h.x + h.w / 2, h.base - h.h - h.roof); ctx.lineTo(h.x + h.w + 2, h.base - h.h + 1); ctx.stroke();
      for (const w of h.wins) {
        let a = 0;
        if (w.candle && dark) a = 0.5 + 0.18 * Math.sin(t * 7.3) * Math.sin(t * 3.1);
        else if (w.lit && !dark) a = 0.9;
        else if (w.lit && t - h.off < 0.25) a = 0.9 * (1 - (t - h.off) / 0.25) * (Math.sin(t * 90) > 0 ? 1 : 0.4);
        ctx.fillStyle = a > 0 ? (w.candle && dark ? `rgba(255,170,80,${a})` : `rgba(255,${196 + h.warm * 30 | 0},${120 + h.warm * 40 | 0},${a})`) : '#141d2e';
        ctx.fillRect(w.x, w.y, 14 * w.k, 17 * w.k);
        if (a > 0.3) { ctx.fillStyle = `rgba(255,190,110,${a * 0.08})`; ctx.fillRect(w.x - 12 * w.k, w.y - 12 * w.k, 38 * w.k, 41 * w.k); }
      }
    }
    if (lamp > 0) {
      const g = ctx.createRadialGradient(W * 0.3, H * 0.62, 0, W * 0.3, H * 0.62, 160);
      g.addColorStop(0, `rgba(255,200,120,${0.14 * lamp})`); g.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    ctx.fillStyle = 'rgba(214,226,244,0.75)';
    for (const f of flakes) {
      if (!still) { f.y += f.v / 60; f.x += Math.sin(t * 0.8 + f.p) * 0.3 + 0.25; if (f.y > H) { f.y = -4; f.x = Math.random() * W; } if (f.x > W) f.x = 0; }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
    }
    // ground
    ctx.fillStyle = '#1a2740'; ctx.fillRect(0, H * 0.97, W, H * 0.03);
    if (!still && on) raf = requestAnimationFrame(frame);
  }

  build(); frame(performance.now());
  addEventListener('resize', () => { build(); if (!raf) frame(performance.now()); });
  new IntersectionObserver(es => { on = es[0].isIntersecting; if (on && !raf && !still) raf = requestAnimationFrame(frame); }).observe(cv);
})();
