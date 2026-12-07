/*
 * Powerless - heatflow.js
 * "Where your heat goes": a cross-section of the home with an arrow for every way heat leaves it.
 * Arrow widths follow the model's heat flows at the moment shown, so you can see the windows and the
 * leaky gaps doing most of the damage, and the warm ground or the neighbours giving some heat back.
 */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const COL = { windows: '#7cc4ff', walls: '#9fb2cc', roof: '#b9a3ff', air: '#e6edf5', floor: '#c7a27a', garage: '#f0a36b', neighbours: '#7fd6a8' };
  const NAME = { windows: 'Windows', walls: 'Walls', roof: 'Roof', air: 'Air leaks', floor: 'Floor', garage: 'To the garage', neighbours: 'Neighbors' };
  const BACK = '#ffd28f';

  // arrow positions for each kind of home, in a 400 x 250 drawing: [x1, y1, x2, y2, label x, label y, anchor]
  const LAYOUT = {
    house: {
      windows: [92, 131, 40, 131], walls: [92, 158, 40, 158], air: [92, 184, 40, 184],
      roof: [158, 112, 158, 24], floor: [158, 194, 158, 246], garage: [222, 184, 300, 184]
    },
    apartment: {
      windows: [128, 106, 64, 106], walls: [128, 132, 64, 132], air: [128, 158, 64, 158],
      neighbours: [270, 140, 352, 140], floor: [205, 164, 205, 216]
    },
    mobile: {
      windows: [108, 116, 50, 116], walls: [108, 140, 50, 140], air: [108, 163, 50, 163],
      roof: [200, 96, 200, 22], floor: [200, 170, 200, 226]
    }
  };

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function create(svg, legend, cap) {
    let kind = null, arrows = {}, inside = null, garage = null, gainTxt = null, scale = 1;

    function scene(home) {
      kind = home.P.roof === 'neighbours' ? 'apartment' : home.P.floor === 'outdoor' ? 'mobile' : 'house';
      svg.textContent = '';
      svg.setAttribute('viewBox', '0 0 460 250');
      const defs = el('defs', {}, svg);
      const top = el('g', { transform: 'translate(60,0)' }, svg);
      const hatch = el('pattern', { id: 'hfHatch', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
      el('rect', { width: 7, height: 7, fill: '#141e30' }, hatch);
      el('line', { x1: 0, y1: 0, x2: 0, y2: 7, stroke: '#26344d', 'stroke-width': 3 }, hatch);
      const soil = el('pattern', { id: 'hfSoil', width: 12, height: 12, patternUnits: 'userSpaceOnUse' }, defs);
      el('rect', { width: 12, height: 12, fill: '#151c27' }, soil);
      el('circle', { cx: 3, cy: 4, r: 1, fill: '#232c3a' }, soil); el('circle', { cx: 9, cy: 9, r: 1.2, fill: '#202938' }, soil);
      const g = el('g', {}, top);
      const wall = '#d8e1ec';
      if (kind === 'house') {
        el('rect', { x: -60, y: 200, width: 460, height: 50, fill: 'url(#hfSoil)' }, g);
        el('line', { x1: -60, y1: 200, x2: 400, y2: 200, stroke: '#e8f0fa', 'stroke-width': 3, opacity: 0.5 }, g); // snow on the ground
        garage = el('rect', { x: 226, y: 142, width: 132, height: 58, fill: '#30405a' }, g);
        el('rect', { x: 226, y: 142, width: 132, height: 58, fill: 'url(#hfHatch)', opacity: 0.35 }, g);
        el('path', { d: 'M222 142 H362 V200', fill: 'none', stroke: '#9aa7ba', 'stroke-width': 5 }, g);
        el('text', { x: 292, y: 134, 'text-anchor': 'middle', class: 'hfl' }, g).textContent = 'Garage';
        inside = el('rect', { x: 96, y: 120, width: 126, height: 80, fill: '#8a6a50' }, g);
        el('path', { d: 'M92 200 V120 M222 200 V120', stroke: wall, 'stroke-width': 8 }, g);
        el('path', { d: 'M80 124 L158 64 L236 124', fill: 'none', stroke: wall, 'stroke-width': 8, 'stroke-linejoin': 'round' }, g);
        el('path', { d: 'M76 120 L158 56 L240 120', fill: 'none', stroke: '#eef4fb', 'stroke-width': 3, opacity: 0.55 }, g); // snow on the roof
        el('line', { x1: 92, y1: 120, x2: 222, y2: 120, stroke: wall, 'stroke-width': 4 }, g);
        el('rect', { x: 88, y: 121, width: 8, height: 21, fill: '#9fd4ff' }, g); // window
        el('path', { d: 'M92 179 v3 M92 185 v3', stroke: '#0b111d', 'stroke-width': 9 }, g); // gaps
      } else if (kind === 'apartment') {
        el('rect', { x: 132, y: 20, width: 268, height: 62, fill: 'url(#hfHatch)' }, g);
        el('rect', { x: 132, y: 172, width: 268, height: 62, fill: 'url(#hfHatch)' }, g);
        el('rect', { x: 278, y: 82, width: 122, height: 90, fill: 'url(#hfHatch)' }, g);
        for (const [x, y, t] of [[205, 56, 'Neighbors above'], [205, 212, 'Neighbors below'], [340, 160, 'Next door']]) el('text', { x, y, 'text-anchor': 'middle', class: 'hfl' }, g).textContent = t;
        inside = el('rect', { x: 132, y: 86, width: 142, height: 82, fill: '#8a6a50' }, g);
        el('path', { d: 'M128 82 V172 M278 82 V172', stroke: wall, 'stroke-width': 8 }, g);
        el('path', { d: 'M128 82 H400 M128 172 H400', stroke: '#5c6a80', 'stroke-width': 6 }, g);
        el('rect', { x: 124, y: 98, width: 8, height: 22, fill: '#9fd4ff' }, g);
        el('path', { d: 'M128 152 v3 M128 158 v3', stroke: '#0b111d', 'stroke-width': 9 }, g);
      } else {
        el('rect', { x: -60, y: 214, width: 460, height: 36, fill: 'url(#hfSoil)' }, g);
        el('line', { x1: -60, y1: 214, x2: 400, y2: 214, stroke: '#e8f0fa', 'stroke-width': 3, opacity: 0.5 }, g);
        for (const x of [130, 200, 270]) el('rect', { x: x - 7, y: 172, width: 14, height: 42, fill: '#3a465a' }, g); // blocks: cold air under the floor
        inside = el('rect', { x: 112, y: 100, width: 176, height: 68, fill: '#8a6a50' }, g);
        el('path', { d: 'M108 172 V100 M292 172 V100', stroke: wall, 'stroke-width': 8 }, g);
        el('path', { d: 'M104 102 Q200 74 296 102', fill: 'none', stroke: wall, 'stroke-width': 7 }, g);
        el('line', { x1: 104, y1: 170, x2: 296, y2: 170, stroke: wall, 'stroke-width': 5 }, g);
        el('rect', { x: 104, y: 108, width: 8, height: 20, fill: '#9fd4ff' }, g);
        el('path', { d: 'M108 155 v3 M108 161 v3', stroke: '#0b111d', 'stroke-width': 9 }, g);
        el('text', { x: 200, y: 200, 'text-anchor': 'middle', class: 'hfl' }, g).textContent = 'Open air under the floor';
      }
      gainTxt = el('text', { x: kind === 'house' ? 182 : kind === 'apartment' ? 236 : 248, y: kind === 'house' ? 140 : kind === 'apartment' ? 104 : 120, 'text-anchor': 'middle', class: 'hfg' }, top);
      arrows = {};
      for (const key in LAYOUT[kind]) {
        const a = LAYOUT[kind][key], grp = el('g', { class: 'hfa' }, top);
        const base = el('line', { 'stroke-linecap': 'round' }, grp), flow = el('line', { class: 'flow', 'stroke-linecap': 'round', stroke: 'rgba(255,255,255,0.55)', 'stroke-dasharray': '1.5 9' }, grp);
        const head = el('polygon', {}, grp);
        const lab = el('text', { class: 'hft' }, grp), t1 = el('tspan', {}, lab), t2 = el('tspan', { class: 'hfw' }, lab);
        arrows[key] = { a, grp, base, flow, head, lab, t1, t2 };
      }
    }

    let lastHome = null;
    function setHome(home, res) {
      if (home !== lastHome) { scene(home); lastHome = home; } // the drawing only changes with the home
      // one width scale for the whole outage, so the arrows thin out as the home cools
      let mx = 1;
      for (const key in arrows) { const arr = res.lossW[key]; for (let k = 0; k < res.n; k += 6) mx = Math.max(mx, Math.abs(arr[k])); }
      scale = mx;
      // the whole outage, as a bar
      let tot = 0; const parts = [];
      for (const key of PLModel.LOSS_KEYS) { const v = res.lossJ[key]; if (v > 0) { tot += v; parts.push([key, v]); } }
      parts.sort((a, b) => b[1] - a[1]);
      const back = PLModel.LOSS_KEYS.filter(k => res.lossJ[k] < 0).map(k => k === 'floor' ? (kind === 'apartment' ? 'the flat below' : 'the ground') : 'the neighbors');
      legend.innerHTML = `<div class="hbar">${parts.map(([k, v]) => `<i style="width:${(v / tot * 100).toFixed(1)}%;background:${COL[k]}" title="${NAME[k]}"></i>`).join('')}</div>` +
        `<div class="legend">${parts.map(([k, v]) => `<span><i style="background:${COL[k]}"></i>${NAME[k]} ${Math.round(v / tot * 100)}%</span>`).join('')}</div>` +
        `<p class="hnote">Share of the heat lost over the whole outage.${back.length ? ` Some heat also comes back from ${[...new Set(back)].join(' and ')}.` : ''}</p>`;
    }

    function update(res, k, fmt) {
      if (!kind) return;
      let out = 0;
      for (const key in arrows) out += Math.max(0, res.lossW[key][k]);
      for (const key in arrows) {
        const A = arrows[key], w = res.lossW[key][k], abs = Math.abs(w);
        const vis = abs > 3;
        A.grp.style.display = vis ? '' : 'none';
        if (!vis) continue;
        const width = 2 + 13 * Math.sqrt(abs / scale), back = w < 0;
        let [x1, y1, x2, y2] = A.a;
        if (back) { [x1, y1, x2, y2] = [x2, y2, x1, y1]; }
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, hl = Math.max(9, width * 1.15);
        const ex = x2 - ux * hl * 0.8, ey = y2 - uy * hl * 0.8, c = back ? BACK : COL[key];
        for (const ln of [A.base, A.flow]) { ln.setAttribute('x1', x1); ln.setAttribute('y1', y1); ln.setAttribute('x2', ex); ln.setAttribute('y2', ey); }
        A.base.setAttribute('stroke', c); A.base.setAttribute('stroke-width', width.toFixed(1)); A.base.setAttribute('opacity', back ? 0.75 : 0.85);
        A.flow.setAttribute('stroke-width', Math.max(1.2, width * 0.42).toFixed(1));
        const px = -uy, py = ux, hw = Math.max(6, width * 0.95);
        A.head.setAttribute('points', `${x2},${y2} ${ex + px * hw},${ey + py * hw} ${ex - px * hw},${ey - py * hw}`);
        A.head.setAttribute('fill', c);
        A.t1.textContent = back ? (key === 'floor' ? (kind === 'apartment' ? 'From below' : 'From the ground') : 'From neighbors') : `${NAME[key]} ${out > 0 ? Math.round(w / out * 100) : 0}%`;
        A.t2.textContent = `${back ? '+' : ''}${PLFmt.W(abs)}`;
        A.t1.style.fill = c;
        // two-line labels: past the tip of an arrow pointing left, above one pointing right, beside an upright one
        const [ax1, ay1, ax2, ay2] = A.a;
        let lx, ly, anchor = 'start';
        if (ay1 === ay2 && ax2 < ax1) { lx = ax2 - 7; ly = ay1 - 2; anchor = 'end'; }
        else if (ay1 === ay2) { lx = ax1 + 8; ly = ay1 - width / 2 - 19; }
        else { lx = ax1 + width / 2 + 8; ly = ay2 < ay1 ? ay2 + 12 : (ay1 + ay2) / 2 + 2; }
        A.lab.setAttribute('text-anchor', anchor);
        for (const [tsp, dy] of [[A.t1, 0], [A.t2, 13]]) { tsp.setAttribute('x', lx); tsp.setAttribute('y', ly + dy); }
      }
      const avg = res.avg[k];
      inside.setAttribute('fill', `rgb(${PLPlan.tempRGB(avg).join(',')})`);
      if (garage) { const gi = res.rooms.indexOf('garage'); if (gi >= 0) garage.setAttribute('fill', `rgb(${PLPlan.tempRGB(res.T[gi][k]).join(',')})`); }
      const gw = res.gainW[k];
      gainTxt.textContent = `${fmt(avg, 0)} inside`;
      cap.innerHTML = `<b>${PLFmt.W(out)}</b> leaving the home${gw > 1 ? `, <b class="gw">${PLFmt.W(gw)}</b> coming from ${res.present[k] ? 'people and what they run' : 'nothing'}` : ''}`;
    }
    return { setHome, update };
  }
  root.PLHeat = { create, COL, NAME };
})(typeof self !== 'undefined' ? self : globalThis);
