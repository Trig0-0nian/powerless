/*
 * Powerless - plan.js
 * Draws the floor plan on a canvas: every room in the colour of its temperature, walls, windows and doors,
 * frost when a room drops below freezing, carbon monoxide as a drifting haze, and the people inside.
 * Click a room to move everyone there, click a door to open or close it.
 */
(function (root) {
  'use strict';

  // temperature (°C) to colour: warm amber through slate to deep winter blue
  const STOPS = [
    [-20, [33, 27, 78]], [-10, [41, 39, 112]], [0, [40, 62, 150]], [4.4, [42, 86, 164]],
    [10, [58, 112, 160]], [15.6, [104, 118, 132]], [18, [150, 118, 82]], [22, [186, 100, 46]]
  ];
  function tempRGB(c) {
    if (c <= STOPS[0][0]) return STOPS[0][1];
    for (let i = 1; i < STOPS.length; i++) {
      if (c <= STOPS[i][0]) {
        const [c0, a] = STOPS[i - 1], [c1, b] = STOPS[i], f = (c - c0) / (c1 - c0);
        return [0, 1, 2].map(k => Math.round(a[k] + (b[k] - a[k]) * f));
      }
    }
    return STOPS[STOPS.length - 1][1];
  }
  const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
  const SHORT = { living: 'Living', kitchen: 'Kitchen', hall: 'Hall', bed1: 'Bed 1', bath: 'Bath', bed2: 'Bed 2', garage: 'Garage' };
  const reduce = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function Plan(canvas, tip, cb, opts) {
    opts = opts || {};
    const ctx = canvas.getContext('2d');
    let home = null, geo = null, st = null, hover = null, W = 0, Hp = 0, dpr = 1, s = 1, ox = 0, oy = 0;
    let snow = [], raf = 0, visible = true, lastDraw = 0, tPrev = 0, flickT = -1e9, snowCv = null;
    const M = 1.7; // metres of yard drawn around the building

    function setHome(h) {
      home = h; geo = geometry(h); hover = null; tip.classList.remove('on');
      resize();
    }

    // door lines, windows and wall pieces in plan metres
    function geometry(h) {
      const touchX = (a, b) => Math.abs(a.x + a.w - b.x) < 1e-6 ? b.x : Math.abs(b.x + b.w - a.x) < 1e-6 ? a.x : null;
      const doors = h.links.filter(l => l.door).map(l => {
        const a = h.byId[l.a], b = h.byId[l.b], fx = touchX(a, b);
        let o, fixed, s0;
        if (fx != null) { o = 'v'; fixed = fx; s0 = Math.max(a.y, b.y); }
        else { o = 'h'; fixed = Math.abs(a.y + a.h - b.y) < 1e-6 ? b.y : a.y; s0 = Math.max(a.x, b.x); }
        const d0 = s0 + l.door.at, d1 = d0 + l.door.width;
        // the leaf swings into the room that is not the hallway (or into the second room)
        const into = l.a === 'hall' ? b : l.b === 'hall' ? a : b;
        const sign = o === 'h' ? (into.y >= fixed ? 1 : -1) : (into.x >= fixed ? 1 : -1);
        return { key: `${l.a}|${l.b}`, a: l.a, b: l.b, o, fixed, d0, d1, sign, garage: !!(a.garage || b.garage) };
      });
      const wins = [];
      for (const r of h.rooms) for (const [side, w] of (r.win || [])) {
        const horiz = side === 'n' || side === 's';
        const len = horiz ? r.w : r.h, c0 = (horiz ? r.x : r.y) + (len - w) / 2;
        const fixed = side === 'n' ? r.y : side === 's' ? r.y + r.h : side === 'w' ? r.x : r.x + r.w;
        wins.push({ room: r.id, o: horiz ? 'h' : 'v', fixed, d0: c0, d1: c0 + w, side });
      }
      let x1 = 0, y1 = 0;
      for (const r of h.rooms) { x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
      // the front door, for drawing only (the model counts its leaks with the rest of the air leakage)
      const hall = h.byId.hall, front = h.P.roof === 'outdoor' && h.P.floor === 'ground'
        ? { o: 'v', fixed: hall.x, d0: hall.y + 0.3, d1: hall.y + 1.2, side: 'w' }
        : { o: 'v', fixed: hall.x + hall.w, d0: hall.y + 0.1, d1: hall.y + 0.9, side: 'e' };
      return { doors, wins, front, w: x1, h: y1 };
    }

    function resize() {
      if (!home) return;
      const box = canvas.parentElement.getBoundingClientRect();
      const wM = geo.w + 2 * M, hM = geo.h + 2 * M + 0.6;
      W = Math.max(280, Math.floor(box.width));
      s = W / wM;
      Hp = Math.round(hM * s);
      const maxH = Math.max(260, root.innerHeight * 0.62);
      if (Hp > maxH) { s = maxH / hM; Hp = Math.round(maxH); }
      dpr = Math.min(root.devicePixelRatio || 1, 2.5);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hp * dpr);
      canvas.style.height = Hp + 'px';
      ox = (W - (geo.w * s)) / 2; oy = (M + 0.3) * s;
      const n = Math.round(W * Hp / 2600);
      snow = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * Hp, r: 0.6 + Math.random() * 1.6, v: 0.25 + Math.random() * 0.6, p: Math.random() * 6.28 }));
      draw(performance.now());
    }

    const X = x => ox + x * s, Y = y => oy + y * s;

    let tipFrom = null;
    function setState(next) {
      st = next;
      if (tip.classList.contains('on') && tipFrom) showTip(tipFrom); // keep the numbers in the tip current
      if (!raf || reduce.matches) draw(performance.now());
    }

    function loop(now) {
      raf = 0;
      if (!visible || document.hidden || reduce.matches) return;
      if (now - lastDraw > 33) { draw(now); lastDraw = now; }
      raf = requestAnimationFrame(loop);
    }
    function start() { if (!raf && !reduce.matches) raf = requestAnimationFrame(loop); }
    if ('IntersectionObserver' in root) {
      new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) start(); }, { rootMargin: '80px' }).observe(canvas);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });

    function draw(now) {
      if (!home || !st) return;
      const t = now / 1000, dtA = Math.min(0.1, t - tPrev || 0); tPrev = t;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, Hp);
      // yard and falling snow
      // night to grey winter day, following the clock
      const dl = st.day || 0, mix = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * dl));
      const g = ctx.createLinearGradient(0, 0, 0, Hp);
      g.addColorStop(0, rgba(mix([13, 21, 36], [52, 66, 88]), 1)); g.addColorStop(1, rgba(mix([17, 27, 44], [70, 84, 106]), 1));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, Hp);
      // snow piling up against the outside walls as the storm goes on
      if (st.snow > 0.02) {
        // snow drifts against the outside walls: drawn solid on a scratch canvas so overlaps do not darken,
        // then laid down see-through; the rooms drawn on top hide the inner half
        if (!snowCv) { snowCv = document.createElement('canvas'); }
        if (snowCv.width !== canvas.width || snowCv.height !== canvas.height) { snowCv.width = canvas.width; snowCv.height = canvas.height; }
        const sx = snowCv.getContext('2d'), d = (0.18 + 0.5 * st.snow) * s;
        sx.setTransform(dpr, 0, 0, dpr, 0, 0); sx.clearRect(0, 0, W, Hp);
        sx.lineCap = 'square'; sx.strokeStyle = '#e6eef9';
        for (const [wd, al] of [[d * 2, 0.45], [d * 1.2, 1]]) {
          sx.globalAlpha = al; sx.lineWidth = wd; sx.beginPath();
          for (const r of home.rooms) for (const sg of r.segs) {
            if (sg.kind !== 'out') continue;
            sx.moveTo(X(sg.x0 + (sg.x1 - sg.x0) * sg.s0 / sg.L), Y(sg.y0 + (sg.y1 - sg.y0) * sg.s0 / sg.L));
            sx.lineTo(X(sg.x0 + (sg.x1 - sg.x0) * sg.s1 / sg.L), Y(sg.y0 + (sg.y1 - sg.y0) * sg.s1 / sg.L));
          }
          sx.stroke();
        }
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.1 + 0.16 * st.snow; ctx.drawImage(snowCv, 0, 0); ctx.restore();
      }
      const wind = st.wind || 0, fall = 18 + wind * 3;
      ctx.fillStyle = `rgba(232,240,252,${0.55 + 0.2 * dl})`;
      for (const p of snow) {
        if (!reduce.matches) {
          p.y += p.v * fall * dtA * 2; p.x += (wind * 4 * p.v + Math.sin(t + p.p) * 6) * dtA;
          if (p.y > Hp) { p.y = -3; p.x = Math.random() * W; }
          if (p.x > W + 4) p.x = -4; else if (p.x < -4) p.x = W + 4;
        }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }

      const fmt = st.fmt, wallOut = Math.max(3, 0.24 * s), wallIn = Math.max(1.5, 0.1 * s);
      // rooms
      for (const r of home.rooms) {
        const c = st.T[r.id], rgb = tempRGB(c);
        ctx.fillStyle = rgba(rgb, 1);
        ctx.fillRect(X(r.x), Y(r.y), r.w * s, r.h * s);
        if (r.garage) {
          ctx.save(); ctx.beginPath(); ctx.rect(X(r.x), Y(r.y), r.w * s, r.h * s); ctx.clip();
          ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1;
          for (let k = -r.h * s; k < r.w * s; k += 9) { ctx.beginPath(); ctx.moveTo(X(r.x) + k, Y(r.y) + r.h * s); ctx.lineTo(X(r.x) + k + r.h * s, Y(r.y)); ctx.stroke(); }
          ctx.restore();
        }
        // frost creeping in from the outside walls below 0 °C
        if (c < 0.5) {
          const a = Math.min(0.55, (0.5 - c) / 14);
          ctx.save(); ctx.beginPath(); ctx.rect(X(r.x), Y(r.y), r.w * s, r.h * s); ctx.clip();
          for (const sg of r.segs) {
            if (sg.kind !== 'out') continue;
            const ax = sg.x0 + (sg.x1 - sg.x0) * sg.s0 / sg.L, ay = sg.y0 + (sg.y1 - sg.y0) * sg.s0 / sg.L;
            const bx = sg.x0 + (sg.x1 - sg.x0) * sg.s1 / sg.L, by = sg.y0 + (sg.y1 - sg.y0) * sg.s1 / sg.L;
            const d = (0.5 + Math.min(1.2, (0.5 - c) / 10)) * s, nx = sg.side === 'w' ? 1 : sg.side === 'e' ? -1 : 0, ny = sg.side === 'n' ? 1 : sg.side === 's' ? -1 : 0;
            const gr = ctx.createLinearGradient(X(ax), Y(ay), X(ax) + nx * d, Y(ay) + ny * d);
            gr.addColorStop(0, `rgba(226,240,255,${a})`); gr.addColorStop(1, 'rgba(226,240,255,0)');
            ctx.fillStyle = gr;
            ctx.fillRect(Math.min(X(ax), X(bx) + nx * d), Math.min(Y(ay), Y(by) + ny * d), Math.abs(X(bx) - X(ax)) + Math.abs(nx * d), Math.abs(Y(by) - Y(ay)) + Math.abs(ny * d));
          }
          ctx.restore();
        }
      }
      // carbon monoxide haze, drifting
      for (const r of home.rooms) {
        const ppm = st.C[r.id] || 0;
        if (ppm < 9) continue;
        const a = Math.min(0.8, 0.12 + 0.68 * Math.log10(ppm / 9) / Math.log10(1500 / 9));
        ctx.save(); ctx.beginPath(); ctx.rect(X(r.x), Y(r.y), r.w * s, r.h * s); ctx.clip();
        const n = Math.max(3, Math.round(r.area / 5));
        for (let k = 0; k < n; k++) {
          const ph = k * 2.399 + r.x * 1.3 + r.y * 0.7;
          const cx = X(r.x) + (0.5 + 0.42 * Math.sin(t * 0.21 + ph)) * r.w * s, cy = Y(r.y) + (0.5 + 0.4 * Math.cos(t * 0.17 + ph * 1.7)) * r.h * s;
          const rad = (0.9 + 0.35 * Math.sin(t * 0.3 + ph)) * Math.max(r.w, r.h) * s * 0.55;
          const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          rg.addColorStop(0, `rgba(205,206,120,${a * 0.6})`); rg.addColorStop(1, 'rgba(205,206,120,0)');
          ctx.fillStyle = rg; ctx.fillRect(X(r.x), Y(r.y), r.w * s, r.h * s);
        }
        ctx.restore();
      }

      // walls, with gaps where doors are
      const doorOn = (k, a, b) => geo.doors.filter(d => d.key === k || d.key === `${b}|${a}`);
      ctx.lineCap = 'square';
      for (const r of home.rooms) {
        for (const sg of r.segs) {
          let ax = sg.x0 + (sg.x1 - sg.x0) * sg.s0 / sg.L, ay = sg.y0 + (sg.y1 - sg.y0) * sg.s0 / sg.L;
          let bx = sg.x0 + (sg.x1 - sg.x0) * sg.s1 / sg.L, by = sg.y0 + (sg.y1 - sg.y0) * sg.s1 / sg.L;
          const out = sg.kind === 'out', party = sg.kind === 'party';
          ctx.strokeStyle = party ? '#5c6a80' : out ? '#e6ecf4' : 'rgba(230,236,244,0.78)';
          ctx.lineWidth = out || party ? wallOut : wallIn;
          // split around doors on this piece of wall
          const horiz = Math.abs(ay - by) < 1e-6;
          let pieces = [[horiz ? ax : ay, horiz ? bx : by]];
          if (!out && !party) {
            for (const d of doorOn(`${r.id}|${sg.kind}`, r.id, sg.kind)) {
              pieces = pieces.flatMap(([p0, p1]) => (d.d1 <= p0 || d.d0 >= p1) ? [[p0, p1]] : [[p0, d.d0], [d.d1, p1]].filter(([u, v]) => v - u > 0.02));
            }
          }
          for (const [p0, p1] of pieces) {
            ctx.beginPath();
            if (horiz) { ctx.moveTo(X(p0), Y(ay)); ctx.lineTo(X(p1), Y(ay)); } else { ctx.moveTo(X(ax), Y(p0)); ctx.lineTo(X(ax), Y(p1)); }
            ctx.stroke();
          }
          if (party) { // neighbours' side: hatch marks
            ctx.save(); ctx.strokeStyle = 'rgba(200,210,226,0.35)'; ctx.lineWidth = 1;
            const len = horiz ? bx - ax : by - ay;
            for (let q = 0.2; q < len; q += 0.45) {
              ctx.beginPath();
              if (horiz) { ctx.moveTo(X(ax + q), Y(ay) - wallOut / 2); ctx.lineTo(X(ax + q) + wallOut / 2, Y(ay) + wallOut / 2); }
              else { ctx.moveTo(X(ax) - wallOut / 2, Y(ay + q)); ctx.lineTo(X(ax) + wallOut / 2, Y(ay + q) + wallOut / 2); }
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }
      // windows (frost on the glass below 2 °C)
      for (const w of geo.wins) {
        const c = st.T[w.room], frost = Math.max(0, Math.min(1, (2 - c) / 10));
        const L = (w.d1 - w.d0) * s, th = wallOut + 1;
        const x = w.o === 'h' ? X(w.d0) : X(w.fixed) - th / 2, y = w.o === 'h' ? Y(w.fixed) - th / 2 : Y(w.d0);
        const ww = w.o === 'h' ? L : th, hh = w.o === 'h' ? th : L;
        ctx.fillStyle = '#16233a'; ctx.fillRect(x, y, ww, hh);
        ctx.fillStyle = `rgba(150,205,255,${0.55 - frost * 0.15})`; ctx.fillRect(x + 1, y + 1, ww - 2, hh - 2);
        if (frost > 0) {
          ctx.fillStyle = `rgba(240,248,255,${0.25 + frost * 0.7})`;
          ctx.fillRect(x + 1, y + 1, ww - 2, hh - 2);
          ctx.strokeStyle = `rgba(255,255,255,${frost})`; ctx.lineWidth = 1;
          const n = Math.floor(L / 6);
          for (let k = 0; k < n; k++) {
            const u = (k + 0.5) / n, len = th * 0.5 * (0.6 + 0.4 * Math.sin(k * 3.7));
            const px = w.o === 'h' ? x + u * ww : x + ww / 2, py = w.o === 'h' ? y + hh / 2 : y + u * hh;
            ctx.beginPath(); ctx.moveTo(px - len, py - len); ctx.lineTo(px + len, py + len); ctx.moveTo(px + len, py - len); ctx.lineTo(px - len, py + len); ctx.stroke();
          }
        }
        ctx.strokeStyle = 'rgba(230,240,250,0.9)'; ctx.lineWidth = 1;
        ctx.beginPath();
        if (w.o === 'h') { ctx.moveTo(x, y + hh / 2); ctx.lineTo(x + ww, y + hh / 2); } else { ctx.moveTo(x + ww / 2, y); ctx.lineTo(x + ww / 2, y + hh); }
        ctx.stroke();
        // a blanket hung on the inside of the glass
        if (st.cover && !home.byId[w.room].garage) {
          const bt = Math.max(3, 0.13 * s), inward = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] }[w.side];
          const bx0 = w.o === 'h' ? X(w.d0) - 2 : X(w.fixed) + (inward[0] > 0 ? th / 2 : -th / 2 - bt);
          const by0 = w.o === 'h' ? Y(w.fixed) + (inward[1] > 0 ? th / 2 : -th / 2 - bt) : Y(w.d0) - 2;
          const bw = w.o === 'h' ? L + 4 : bt, bh = w.o === 'h' ? bt : L + 4;
          ctx.fillStyle = '#b07a46'; ctx.fillRect(bx0, by0, bw, bh);
          ctx.strokeStyle = 'rgba(255,230,190,0.55)'; ctx.setLineDash([2, 2]); ctx.lineWidth = 1;
          ctx.strokeRect(bx0 + 1, by0 + 1, bw - 2, bh - 2); ctx.setLineDash([]);
        }
      }
      // the front door, with a rolled towel against the gap when drafts are blocked
      {
        const f = geo.front, th = wallOut + 2, L = (f.d1 - f.d0) * s;
        ctx.fillStyle = '#c48a55'; ctx.fillRect(X(f.fixed) - th / 2, Y(f.d0), th, L);
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(X(f.fixed) - 1, Y(f.d0) + 2, 2, L - 4);
        if (st.drafts) {
          const tw = Math.max(4, 0.16 * s), tx = f.side === 'w' ? X(f.fixed) + th / 2 + 1 : X(f.fixed) - th / 2 - tw - 1;
          ctx.fillStyle = '#e8dcc8'; ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(tx, Y(f.d0) - 2, tw, L + 4, tw / 2) : ctx.rect(tx, Y(f.d0) - 2, tw, L + 4);
          ctx.fill();
          ctx.strokeStyle = 'rgba(120,100,80,0.5)'; ctx.lineWidth = 1;
          for (let q = Y(f.d0) + 3; q < Y(f.d1); q += 5) { ctx.beginPath(); ctx.moveTo(tx + 1, q); ctx.lineTo(tx + tw - 1, q); ctx.stroke(); }
        }
      }
      // doors: open ones show the swing, closed ones a solid leaf
      for (const d of geo.doors) {
        const open = st.doors[d.key] !== false, hot = hover && hover.door === d.key;
        const L = (d.d1 - d.d0) * s;
        const hx = d.o === 'h' ? X(d.d0) : X(d.fixed), hy = d.o === 'h' ? Y(d.fixed) : Y(d.d0);
        ctx.lineWidth = hot ? 3 : 2;
        if (open) {
          const ex = d.o === 'h' ? hx : hx + d.sign * L, ey = d.o === 'h' ? hy + d.sign * L : hy;
          ctx.strokeStyle = hot ? '#ffd28f' : 'rgba(236,241,248,0.9)';
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(ex, ey); ctx.stroke();
          ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
          ctx.beginPath();
          const a0 = d.o === 'h' ? 0 : (d.sign > 0 ? 0 : Math.PI), a1 = d.o === 'h' ? d.sign * Math.PI / 2 : Math.PI / 2;
          ctx.arc(hx, hy, L, Math.min(a0, a1), Math.max(a0, a1));
          ctx.stroke(); ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = hot ? '#ffd28f' : d.garage ? '#9aa7ba' : '#ffb35c';
          ctx.lineWidth = Math.max(3, wallIn + 2);
          ctx.beginPath();
          if (d.o === 'h') { ctx.moveTo(X(d.d0), hy); ctx.lineTo(X(d.d1), hy); } else { ctx.moveTo(hx, Y(d.d0)); ctx.lineTo(hx, Y(d.d1)); }
          ctx.stroke();
        }
      }

      // labels, pipes, people, sources
      const big = Math.max(11, Math.min(16, s * 0.34)), small = Math.max(10, Math.min(13, s * 0.27));
      for (const r of home.rooms) {
        const cx = X(r.x + r.w / 2), cy = Y(r.y + r.h / 2), wpx = r.w * s;
        const name = wpx < big * 7.2 ? SHORT[r.id] || r.name : r.name;
        const tSize = Math.min(big + 3, wpx / 4.4); // the temperature always fits inside its room
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 4;
        ctx.fillStyle = 'rgba(255,255,255,0.86)'; ctx.font = `600 ${Math.min(small, wpx / 4.2)}px "Atkinson Hyperlegible", system-ui, sans-serif`;
        const yOff = r.id === st.occ && st.present ? -big * 1.5 : -big * 0.55;
        ctx.fillText(name, cx, cy + yOff);
        ctx.fillStyle = '#fff'; ctx.font = `700 ${tSize}px "Bricolage Grotesque", system-ui, sans-serif`;
        ctx.fillText(fmt(st.T[r.id], 1), cx, cy + yOff + big * 1.2);
        const ppm = st.C[r.id] || 0;
        if (ppm >= 9) {
          ctx.font = `700 ${Math.min(small, wpx / 6.5)}px "Atkinson Hyperlegible", system-ui, sans-serif`;
          ctx.fillStyle = ppm >= 70 ? '#ffe17a' : '#e9eab0';
          ctx.fillText(`CO ${Math.round(ppm).toLocaleString()} ppm`, cx, cy + yOff + big * 2.35);
        }
        ctx.shadowBlur = 0;
        if (r.pipes) drawPipe(X(r.x) + 0.42 * s, Y(r.y + r.h) - 0.42 * s, st.pipes[r.id], s);
        if (r.id === st.occ && st.present) drawPeople(cx, cy + yOff + big * 1.2 + (big + 3) * 0.55 + (ppm >= 9 ? small * 1.3 : 0) + Math.max(5, Math.min(9, s * 0.17)) * 2.7, st.people, s, t);
        if (r.id === st.occ && st.present && st.candles) drawCandles(r, st.candles, t);
        if (r.id === st.occ && st.grillOn) drawGrill(X(r.x + r.w) - 0.7 * s, Y(r.y) + 0.7 * s, s, t);
        if (r.garage && st.gen !== 'off') drawGenerator(cx, Y(r.y + r.h) - 1.1 * s, s, t, st.genOn, st.gen === 'open');
        if (hover && hover.room === r.id) {
          ctx.strokeStyle = 'rgba(255,210,143,0.95)'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
          ctx.strokeRect(X(r.x) + 3, Y(r.y) + 3, r.w * s - 6, r.h * s - 6); ctx.setLineDash([]);
        }
      }
      if (st.heaterOn) drawOutdoorGen(t);
      // the power goes out: the lights flicker and die
      const fe = now - flickT;
      if (fe >= 0 && fe < 1700) {
        const seq = [[0, 0.9], [380, 0.9], [430, 0.15], [520, 0.8], [600, 0.05], [660, 0.6], [760, 0.6], [820, 0], [1700, 0]];
        let a = 0; for (let q = 0; q < seq.length - 1; q++) if (fe >= seq[q][0] && fe < seq[q + 1][0]) { a = seq[q][1]; break; }
        if (a > 0) {
          for (const r of home.rooms) if (!r.garage) {
            const gx = X(r.x + r.w / 2), gy = Y(r.y + r.h / 2), rad = Math.max(r.w, r.h) * s * 0.75;
            const lg = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
            lg.addColorStop(0, `rgba(255,220,160,${0.55 * a})`); lg.addColorStop(1, `rgba(255,200,130,${0.12 * a})`);
            ctx.save(); ctx.beginPath(); ctx.rect(X(r.x), Y(r.y), r.w * s, r.h * s); ctx.clip(); ctx.fillStyle = lg; ctx.fillRect(X(r.x), Y(r.y), r.w * s, r.h * s); ctx.restore();
          }
        }
        if (fe > 820) {
          const al = Math.min(1, (fe - 820) / 200) * Math.min(1, (1700 - fe) / 300);
          ctx.save(); ctx.globalAlpha = al; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = `800 ${Math.max(18, s * 0.9)}px "Bricolage Grotesque", system-ui, sans-serif`;
          ctx.fillStyle = 'rgba(11,17,29,0.75)'; const tw = ctx.measureText('Power out').width + 28;
          ctx.fillRect(W / 2 - tw / 2, Y(geo.h / 2) - s * 0.75, tw, s * 1.5);
          ctx.fillStyle = '#ffd28f'; ctx.fillText('Power out', W / 2, Y(geo.h / 2) + 1); ctx.restore();
        }
      }

      // outside: temperature, scale bar, north arrow, neighbours
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      if (opts.labels !== false) {
        ctx.fillStyle = '#e9eef5'; ctx.font = `700 ${Math.max(12, small + 1)}px "Atkinson Hyperlegible", system-ui, sans-serif`;
        ctx.fillText(`Outside ${fmt(st.Tout, 0)}`, 12, 20);
        ctx.fillStyle = '#93a1b8'; ctx.font = `400 ${small}px "Atkinson Hyperlegible", system-ui, sans-serif`;
        ctx.fillText(`Wind ${Math.round(wind * 3.6)} km/h`, 12, 20 + small + 4);
      }
      const sbY = Hp - 12, sbX = 12, five = 5 * s;
      ctx.strokeStyle = '#93a1b8'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(sbX, sbY - 5); ctx.lineTo(sbX, sbY); ctx.lineTo(sbX + five, sbY); ctx.lineTo(sbX + five, sbY - 5); ctx.stroke();
      ctx.fillStyle = '#93a1b8'; ctx.fillText('5 m', sbX + five + 6, sbY);
      ctx.save(); ctx.translate(W - 18, 22);
      ctx.fillStyle = '#93a1b8'; ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(5, 4); ctx.lineTo(0, 1); ctx.lineTo(-5, 4); ctx.closePath(); ctx.fill();
      ctx.textAlign = 'center'; ctx.fillText('N', 0, 18); ctx.restore();
      if ((home.P.party || []).includes('e')) {
        ctx.save(); ctx.translate(X(geo.w) + Math.max(14, 0.6 * s), Y(geo.h / 2)); ctx.rotate(Math.PI / 2);
        ctx.textAlign = 'center'; ctx.fillStyle = '#8c9ab0'; ctx.fillText('Stairwell and the next apartment', 0, 0); ctx.restore();
      }
      if (home.P.roof === 'neighbours') {
        ctx.textAlign = 'center'; ctx.fillStyle = '#8c9ab0';
        ctx.fillText('Apartments above and below keep some warmth', X(geo.w / 2), Y(geo.h) + Math.max(18, 0.75 * s));
      }
    }

    function drawPipe(x, y, state, s) {
      const col = state === 'frozen' ? '#ff6b6b' : state === 'risk' ? '#ffb35c' : 'rgba(225,233,244,0.75)';
      const u = Math.max(7, Math.min(12, s * 0.22));
      ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = Math.max(2, u * 0.28); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - u, y); ctx.lineTo(x + u * 0.4, y); ctx.lineTo(x + u * 0.4, y - u * 0.9); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - u * 0.15, y - u * 0.9); ctx.lineTo(x + u * 0.95, y - u * 0.9); ctx.stroke();
      if (state === 'frozen') { // little ice star
        ctx.lineWidth = 1.4; const cx = x + u * 1.3, cy = y - u * 0.1;
        for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3; ctx.beginPath(); ctx.moveTo(cx - Math.cos(a) * u * 0.5, cy - Math.sin(a) * u * 0.5); ctx.lineTo(cx + Math.cos(a) * u * 0.5, cy + Math.sin(a) * u * 0.5); ctx.stroke(); }
      }
      ctx.restore();
    }

    function drawPeople(cx, cy, p, s, t) {
      const list = [];
      for (let i = 0; i < (p.adults || 0); i++) list.push(1);
      for (let i = 0; i < (p.older || 0); i++) list.push(0.95);
      for (let i = 0; i < (p.children || 0); i++) list.push(0.72);
      for (let i = 0; i < (p.babies || 0); i++) list.push(0.5);
      if (!list.length) return;
      // people move closer together as the room gets colder
      const c = st.T[st.occ], close = Math.max(0, Math.min(1, (18 - c) / 12));
      const u = Math.max(5, Math.min(9, s * 0.17)), gap = u * (2.2 - 0.75 * close), x0 = cx - (list.length - 1) * gap / 2;
      ctx.save();
      list.forEach((k, i) => {
        const x = x0 + i * gap, b = reduce.matches ? 0 : Math.sin(t * 1.6 + i) * 0.6 * (1 - close * 0.6), h = u * k;
        ctx.fillStyle = 'rgba(255,248,236,0.95)';
        ctx.beginPath(); ctx.arc(x, cy - h * 1.75 + b, h * 0.62, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x - h * 0.9, cy + b); ctx.quadraticCurveTo(x - h * 0.9, cy - h * 1.05 + b, x, cy - h * 1.05 + b); ctx.quadraticCurveTo(x + h * 0.9, cy - h * 1.05 + b, x + h * 0.9, cy + b); ctx.closePath(); ctx.fill();
        // you can see your breath below about 10 °C
        if (st.breath && !reduce.matches) {
          const ph = (t * 0.55 + i * 0.37) % 1, bx = x + h * 0.7 + ph * h * 1.6, byy = cy - h * 1.9 + b - ph * h * 1.2;
          ctx.fillStyle = `rgba(235,244,255,${0.42 * (1 - ph) * Math.min(1, ph * 5)})`;
          ctx.beginPath(); ctx.arc(bx, byy, h * (0.2 + ph * 0.45), 0, 6.283); ctx.fill();
        }
      });
      ctx.restore();
    }

    function drawCandles(r, n, t) {
      const pts = [[0.18, 0.2], [0.82, 0.2], [0.18, 0.8], [0.82, 0.8], [0.5, 0.15], [0.5, 0.85]];
      for (let i = 0; i < Math.min(n, 6); i++) {
        const x = X(r.x + r.w * pts[i][0]), y = Y(r.y + r.h * pts[i][1]);
        const f = reduce.matches ? 1 : 0.8 + 0.2 * Math.sin(t * 9 + i * 2) * Math.sin(t * 5.3 + i);
        const g = ctx.createRadialGradient(x, y, 0, x, y, 22 * f);
        g.addColorStop(0, 'rgba(255,190,100,0.55)'); g.addColorStop(1, 'rgba(255,190,100,0)');
        ctx.fillStyle = g; ctx.fillRect(x - 24, y - 24, 48, 48);
        ctx.fillStyle = '#fff1c9'; ctx.beginPath(); ctx.ellipse(x, y - 1, 1.8, 3.6 * f, 0, 0, 6.283); ctx.fill();
      }
    }

    function drawGrill(x, y, s, t) {
      const u = Math.max(8, s * 0.28);
      const g = ctx.createRadialGradient(x, y, 0, x, y, u * 2.2);
      g.addColorStop(0, 'rgba(255,110,50,0.6)'); g.addColorStop(1, 'rgba(255,110,50,0)');
      ctx.fillStyle = g; ctx.fillRect(x - u * 2.2, y - u * 2.2, u * 4.4, u * 4.4);
      ctx.fillStyle = '#2a2f38'; ctx.beginPath(); ctx.arc(x, y, u, 0, 6.283); ctx.fill();
      ctx.strokeStyle = '#ff8a4c'; ctx.lineWidth = 1.5;
      for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(x - u * 0.7, y + k * u * 0.4); ctx.lineTo(x + u * 0.7, y + k * u * 0.4); ctx.stroke(); }
    }

    function drawGenerator(cx, cy, s, t, on, open) {
      const w = Math.max(30, s * 1.2), h = w * 0.62;
      ctx.save();
      ctx.fillStyle = '#c4492f'; ctx.strokeStyle = '#2a1a16'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 4) : ctx.rect(cx - w / 2, cy - h / 2, w, h); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.max(9, h * 0.36)}px "Atkinson Hyperlegible", system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(on ? 'GEN' : 'off', cx, cy + 1);
      if (on && !reduce.matches) {
        for (let k = 0; k < 4; k++) {
          const ph = (t * 0.6 + k / 4) % 1, px = cx + w / 2 + ph * w * 0.9, py = cy - h / 2 - ph * h * 1.6;
          ctx.fillStyle = `rgba(190,190,170,${0.5 * (1 - ph)})`;
          ctx.beginPath(); ctx.arc(px, py, 3 + ph * 9, 0, 6.283); ctx.fill();
        }
      }
      ctx.restore();
      if (open) { // the big garage door, open
        const g = home.rooms.find(r => r.garage);
        ctx.save(); ctx.strokeStyle = '#ffb35c'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(X(g.x + 0.6), Y(g.y + g.h)); ctx.lineTo(X(g.x + g.w - 0.6), Y(g.y + g.h)); ctx.stroke(); ctx.restore();
        ctx.fillStyle = '#ffb35c'; ctx.font = `600 11px "Atkinson Hyperlegible", system-ui, sans-serif`; ctx.textAlign = 'center';
        ctx.fillText('garage door open', X(g.x + g.w / 2), Y(g.y + g.h) + 15);
      }
    }

    function drawOutdoorGen(t) {
      const occ = home.byId[st.occ], gx = Math.max(24, X(0) - 0.95 * s), gy = Y(-0.95);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,179,92,0.8)'; ctx.setLineDash([3, 4]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx, Y(occ.y + occ.h / 2), X(occ.x + occ.w / 2) - 10, Y(occ.y + occ.h / 2)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#c4492f'; ctx.fillRect(gx - 9, gy - 6, 18, 12);
      ctx.fillStyle = '#ffb35c'; ctx.font = `600 11px "Atkinson Hyperlegible", system-ui, sans-serif`; ctx.textAlign = 'left';
      ctx.fillText('Generator outdoors, 6 m from the house', gx + 14, gy + 4);
      ctx.restore();
    }

    // hit testing
    function at(ev) {
      const b = canvas.getBoundingClientRect(), px = ev.clientX - b.left, py = ev.clientY - b.top;
      const mx = (px - ox) / s, my = (py - oy) / s;
      for (const d of geo.doors) {
        const along = d.o === 'h' ? mx : my, across = d.o === 'h' ? my : mx;
        if (along > d.d0 - 0.15 && along < d.d1 + 0.15 && Math.abs(across - d.fixed) < Math.max(0.4, 14 / s)) return { door: d.key, garage: d.garage, px, py };
      }
      const r = home.rooms.find(q => mx >= q.x && mx <= q.x + q.w && my >= q.y && my <= q.y + q.h);
      return r ? { room: r.id, px, py } : null;
    }
    let tipTimer = 0;
    function showTip(h) {
      tipFrom = h;
      if (!h || !st) { tip.classList.remove('on'); return; }
      let html;
      if (h.door) {
        const d = geo.doors.find(q => q.key === h.door), open = st.doors[h.door] !== false;
        const nm = id => home.byId[id].name.toLowerCase();
        html = d.garage ? `<b>Door to the garage</b>Kept shut, but fumes still get past it.`
          : `<b>Door: ${nm(d.a)} to ${nm(d.b)}</b>${open ? 'Open' : 'Closed'}${opts.still ? '' : open ? '. Click to close it.' : '. Click to open it.'}`;
      } else {
        const r = home.byId[h.room], c = st.T[h.room], ppm = st.C[h.room] || 0;
        const pipe = r.pipes ? `<br>Pipes: ${st.pipes[h.room] === 'frozen' ? 'freezing' : st.pipes[h.room] === 'risk' ? 'at risk' : 'fine'}` : '';
        html = `<b>${r.name}</b>${st.fmt(c, 1)}${ppm >= 1 ? ` · CO ${Math.round(ppm)} ppm` : ''}${pipe}${r.garage ? '<br>Unheated' : h.room === st.occ && st.present ? '<br>Everyone is here' : opts.still ? '' : '<br>Click to move everyone here'}`;
      }
      tip.innerHTML = html;
      tip.classList.add('on');
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = Math.max(4, Math.min(W - tw - 4, h.px + 14)) + 'px';
      tip.style.top = Math.max(4, h.py - th - 12) + 'px';
    }
    canvas.addEventListener('pointermove', ev => {
      if (!home) return;
      const h = at(ev), key = h ? h.door || h.room : null, old = hover ? hover.door || hover.room : null;
      hover = h; canvas.style.cursor = !opts.still && h && !(h.room && home.byId[h.room].garage) && !h.garage ? 'pointer' : 'default';
      if (ev.pointerType === 'mouse') showTip(h);
      if (key !== old) draw(performance.now());
    });
    canvas.addEventListener('pointerleave', () => { hover = null; tip.classList.remove('on'); draw(performance.now()); });
    canvas.addEventListener('click', ev => {
      const h = at(ev);
      if (!h) return;
      if (opts.still) { /* look, don't touch */ }
      else if (h.door && !h.garage) cb.onDoor(h.door);
      else if (h.room && !home.byId[h.room].garage) cb.onRoom(h.room);
      hover = h;
      setTimeout(() => showTip(h), 0);
      if (ev.pointerType !== 'mouse') { clearTimeout(tipTimer); tipTimer = setTimeout(() => { tip.classList.remove('on'); tipFrom = null; hover = null; draw(performance.now()); }, 2600); }
    });
    root.addEventListener('resize', () => { clearTimeout(canvas._rt); canvas._rt = setTimeout(resize, 120); });

    function flicker() {
      if (reduce.matches) return;
      flickT = performance.now(); start();
    }
    return { setHome, setState, resize, start, flicker, tempRGB };
  }

  root.PLPlan = { create: Plan, tempRGB, rgba };
})(typeof self !== 'undefined' ? self : globalThis);
