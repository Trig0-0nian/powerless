/*
 * Powerless - app.js
 * Wires the model to the page: scenario controls, the floor plan, the time line, the danger ladder, charts,
 * the "what helps most" ranking, the responders' street, the printable plan and shareable links.
 */
(function () {
  'use strict';
  const HM = PLHomes, MD = PLModel, ST = PLStorms;
  const $ = (s, el) => (el || document).querySelector(s);
  const F = PLFmt, esc = F.esc, lower = F.lower, fmtT = F.T, fmtH = F.H, band = F.band, shortH = F.shortH, store = F.store;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const toU = c => F.toU(c);

  // ---------- state, kept in the address bar so a scenario can be shared ----------
  const DEF = { home: 'mid', storm: 'texas', low: -15, high: -5, wind: 5, hours: 72, startC: 21, ad: 2, ol: 0, ch: 1, ba: 0, med: 0, occ: 'living',
    gather: 0, closeAll: 0, cover: 0, drafts: 0, candles: 0, drip: 0, heater: 0, gen: 'off', lowCO: 0, grill: 0, leave: null, doors: {}, place: null };
  const NUM = ['low', 'high', 'wind', 'hours', 'startC', 'ad', 'ol', 'ch', 'ba', 'med', 'gather', 'closeAll', 'cover', 'drafts', 'candles', 'drip', 'heater', 'lowCO', 'grill'];
  let st = readHash();
  function readHash() {
    const s = JSON.parse(JSON.stringify(DEF));
    const q = new URLSearchParams(location.hash.slice(1));
    for (const [k, v] of q) {
      if (k === 'home' && HM.TYPES[v]) s.home = v;
      else if (k === 'storm' && (ST.PRESETS[v] || v === 'live')) s.storm = v;
      else if (k === 'occ' && /^[a-z0-9]+$/.test(v)) s.occ = v;
      else if (k === 'gen' && ['off', 'closed', 'open'].includes(v)) s.gen = v;
      else if (k === 'leave') s.leave = v === '' ? null : clamp(+v || 0, 0, 168);
      else if (k === 'doors') v.split(',').forEach(p => { const [d, o] = p.split(':'); if (/^[a-z0-9]+\|[a-z0-9]+$/.test(d)) s.doors[d] = o === '1'; });
      else if (k === 'place') { const [n, la, lo] = v.split(';'); if (n && isFinite(la) && isFinite(lo)) s.place = { name: n, lat: +la, lon: +lo }; }
      else if (NUM.includes(k) && isFinite(+v)) s[k] = +v;
    }
    s.hours = clamp(s.hours, 12, 96); s.startC = clamp(s.startC, 14, 26);
    for (const k of ['ad', 'ol', 'ch', 'ba']) s[k] = clamp(Math.round(s[k]), 0, 8);
    s.candles = clamp(Math.round(s.candles), 0, 6);
    if (s.storm === 'live' && !s.place) s.storm = 'texas';
    return s;
  }
  function writeHash() {
    const q = new URLSearchParams();
    for (const k of Object.keys(DEF)) {
      if (k === 'doors') { const d = Object.entries(st.doors).map(([a, o]) => `${a}:${o ? 1 : 0}`).join(','); if (d) q.set('doors', d); }
      else if (k === 'place') { if (st.place && st.storm === 'live') q.set('place', `${st.place.name};${st.place.lat.toFixed(3)};${st.place.lon.toFixed(3)}`); }
      else if (st[k] !== DEF[k]) q.set(k, st[k] == null ? '' : st[k]);
    }
    const h = q.toString();
    history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
  }

  // ---------- the scenario ----------
  let baseKey = '', baseRes = null;
  let home = null, storm = null, res = null, base = null, live = null, t = 0, playing = false, liveOpen = false;
  // "doing nothing": everyone in the living room, doors open, no blankets, no heaters
  const NOTHING = { occ: 'living', gather: 0, closeAll: 0, cover: 0, drafts: 0, candles: 0, drip: 0, heater: 0, gen: 'off', lowCO: 0, grill: 0, leave: null, doors: {} };
  const isNothing = s => Object.keys(NOTHING).every(k => (k === 'doors' ? !Object.keys(s.doors).length : s[k] === NOTHING[k]));
  const people = s => ({ adults: s.ad, older: s.ol, children: s.ch, babies: s.ba });
  function scenario(s, over) {
    return Object.assign({
      startC: s.startC, people: people(s), occupied: s.occ, gather: !!s.gather, closeAll: !!s.closeAll, coverWindows: !!s.cover,
      blockDrafts: !!s.drafts, candles: s.candles, heaterGen: !!s.heater, dripTaps: !!s.drip, genGarage: home.byId.garage ? s.gen : 'off',
      lowCO: !!s.lowCO, grill: !!s.grill, leaveAt: s.leave, doors: s.doors, hours: s.hours
    }, over || {});
  }
  function buildStorm() {
    if (st.storm === 'live' && live) return live;
    if (st.storm === 'custom') return ST.PRESETS.custom.build({ low: st.low, high: Math.max(st.low, st.high), wind: st.wind, days: 4 });
    return ST.PRESETS[st.storm === 'live' ? 'texas' : st.storm].build();
  }
  const stormHours = () => Math.floor((storm.temp.length - 1) / 6) * 6;

  // ---------- floor plan ----------
  const plan = PLPlan.create($('#plan'), $('#tip'), {
    onDoor(key) { st.doors[key] = !(res.doors[key] !== false); run(); },
    onRoom(id) { if (id !== st.occ) { st.occ = id; run(); toast(`Everyone moves to the ${lower(home.byId[id].name)}`); } }
  });

  const heat = PLHeat.create($('#heatSvg'), $('#heatLeg'), $('#heatCap'));

  // ---------- run ----------
  let rankKey = '', streetKey = '';
  function run(opts) {
    opts = opts || {};
    const typeChanged = !home || home.type !== st.home;
    if (typeChanged) {
      const oldPlan = home && home.P;
      home = HM.buildHome(st.home);
      if (oldPlan && oldPlan !== home.P) st.doors = {};
      if (!home.byId[st.occ] || home.byId[st.occ].garage) st.occ = 'living';
      plan.setHome(home);
      fillRooms();
    }
    storm = buildStorm();
    const maxH = Math.min(96, stormHours());
    st.hours = clamp(st.hours, 12, maxH);
    if (st.leave != null && st.leave >= st.hours) st.leave = null;
    res = MD.simulate(home, storm, scenario(st));
    // "doing nothing" only changes with the home, the storm and who is in it: reuse it when it can be,
    // and skip it while a slider is being dragged (it comes back when the drag ends)
    const bk = [st.home, st.storm, st.place && st.place.name, st.low, st.high, st.wind, st.startC, st.ad, st.ol, st.ch, st.ba, st.hours].join();
    if (isNothing(st)) base = null;
    else if (bk === baseKey && baseRes) base = baseRes;
    else if (opts.fast) base = null;
    else { baseRes = base = MD.simulate(home, storm, scenario(Object.assign({}, st, NOTHING))); baseKey = bk; }
    ens = null; ensTok++; // the likely range belongs to the old scenario: drop it until the new one is ready
    heat.setHome(home, res);
    t = clamp(t, 0, st.hours);
    feedT = t;
    syncControls();
    renderHeadline();
    renderTicks();
    renderLadder();
    drawCharts();
    renderTime();
    writeHash();
    const rk = [st.home, st.storm, st.place && st.place.name, st.low, st.high, st.wind, st.startC, st.ad, st.ol, st.ch, st.ba, F.units, stormHours()].join();
    if (rk !== rankKey) { rankKey = rk; schedule(renderRank, 'rank'); }
    const sk = [st.storm, st.place && st.place.name, st.low, st.high, st.wind, st.startC, stormHours()].join();
    if (sk !== streetKey) { streetKey = sk; schedule(buildStreet, 'street'); }
    else if (opts.units) renderStreet();
    if (!opts.fast) schedule(runRange, 'range');
  }

  // ---------- how sure: the same scenario for homes a little leakier or tighter, lighter or heavier ----------
  // Twelve variations from a Halton sequence: air leakage x0.7 to x1.45, stored heat x0.8 to x1.25,
  // insulation (U values) x0.85 to x1.2. The band shows the middle of their spread.
  let ens = null, ensTok = 0;
  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const VARY = Array.from({ length: 12 }, (_, i) => ({ inf: 0.7 * Math.pow(1.45 / 0.7, halton(i + 1, 2)), mass: 0.8 + 0.45 * halton(i + 1, 3), ua: 0.85 + 0.35 * halton(i + 1, 5) }));
  async function runRange() {
    const tok = ++ensTok, runs = [], sc = scenario(st);
    for (const v of VARY) {
      await idle(); if (tok !== ensTok) return;
      runs.push(MD.simulate(home, storm, Object.assign({}, sc, { vary: v })));
    }
    const n = res.n, lo = new Float32Array(n), hi = new Float32Array(n), col = new Float32Array(runs.length);
    for (let k = 0; k < n; k++) { for (let q = 0; q < runs.length; q++) col[q] = runs[q].where[Math.min(k, runs[q].n - 1)]; col.sort(); lo[k] = col[1]; hi[k] = col[runs.length - 2]; }
    const when = key => runs.map(o => o.events.bands[key]).map(v => (v == null ? Infinity : v)).sort((a, b) => a - b);
    ens = { lo, hi, when, n };
    renderHeadline(); drawCharts();
  }
  const timers = {};
  function schedule(fn, id) { clearTimeout(timers[id]); timers[id] = setTimeout(fn, 160); }

  // ---------- controls ----------
  const homeChips = [['mobile', 'Mobile home'], ['old', '1950s house'], ['mid', '1980s house'], ['code', '2009 code house'], ['passive', 'Passive House'], ['apartment', 'Apartment']];
  $('#homeChips').innerHTML = homeChips.map(([id, n]) => `<button type="button" class="chip" data-home="${id}">${n}</button>`).join('') +
    `<label class="slide" style="width:100%">Heating set to before the outage <output id="startCO"></output><input id="startC" type="range" min="16" max="24" step="0.5"></label>`;
  $('#homeChips').addEventListener('click', e => { const b = e.target.closest('[data-home]'); if (b) { st.home = b.dataset.home; run(); } });
  const stormChips = [['texas', 'Texas freeze 2021'], ['quebec', 'Quebec ice storm 1998'], ['duluth', 'Polar cold snap'], ['custom', 'Make my own'], ['live', 'Forecast for my town']];
  $('#stormChips').innerHTML = stormChips.map(([id, n]) => `<button type="button" class="chip" data-storm="${id}">${n}</button>`).join('');
  $('#stormChips').addEventListener('click', e => {
    const b = e.target.closest('[data-storm]'); if (!b) return;
    if (b.dataset.storm === 'live') { liveOpen = true; $('#stormLive').hidden = false; $('#stormCustom').hidden = true; markStorm('live'); if (live) { st.storm = 'live'; run(); } else $('#placeQ').focus(); return; }
    liveOpen = false; st.storm = b.dataset.storm; run();
  });
  function markStorm(id) { document.querySelectorAll('[data-storm]').forEach(b => b.setAttribute('aria-pressed', b.dataset.storm === id)); }

  const PEOPLE = [['ad', 'Adults', '', 'adult'], ['ol', 'Older adults', '65 and over', 'older adult'], ['ch', 'Children', '', 'child'], ['ba', 'Babies', 'under 1', 'baby']];
  $('#people').innerHTML = PEOPLE.map(([k, n, s]) => `<div class="pp"><span class="lab">${n}${s ? `<small>${s}</small>` : ''}</span><span class="stepper" role="group" aria-label="${n}"><button type="button" data-p="${k}" data-d="-1" aria-label="One fewer">−</button><b id="pp_${k}" aria-live="polite">0</b><button type="button" data-p="${k}" data-d="1" aria-label="One more">+</button></span></div>`).join('');
  $('#people').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (!b) return; st[b.dataset.p] = clamp(st[b.dataset.p] + +b.dataset.d, 0, 8); run(); });
  $('#med').addEventListener('change', e => { st.med = e.target.checked ? 1 : 0; run(); });
  $('#occSel').addEventListener('change', e => { st.occ = e.target.value; run(); });
  function fillRooms() { $('#occSel').innerHTML = home.rooms.filter(r => !r.garage).map(r => `<option value="${r.id}">${r.name}</option>`).join(''); }

  const SAFE = [
    ['gather', 'Shut the door of the room you are in', 'Keeps everyone\'s body heat in one room'],
    ['closeAll', 'Close every inside door', 'Each room keeps its own heat'],
    ['cover', 'Hang blankets over the windows', 'Glass loses heat fastest'],
    ['drafts', 'Block drafts', 'Towels along the bottom of doors, tape over gaps'],
    ['drip', 'Let the taps drip', 'Moving water freezes later'],
    ['heater', 'Generator outdoors, running a space heater', 'At least 6 m (20 ft) from the house, exhaust pointing away'],
    ['candles', 'Candles', 'A little heat and light, but a fire risk']
  ];
  const DANGER = [
    ['genClosed', 'Generator in the attached garage', 'Garage door closed'],
    ['genOpen', 'Generator in the garage, door open', 'Many people think this is safe'],
    ['lowCO', 'It is a low-CO generator', 'Makes about a quarter of the carbon monoxide'],
    ['grill', 'Charcoal grill indoors', 'Burned for 3 hours each day']
  ];
  // small hand-drawn icons for the choices
  const IC = {
    gather: '<path d="M4 18V5h9v13M13 5l4 2v12l-4-1"/><circle cx="15" cy="12" r=".8" fill="currentColor"/>',
    closeAll: '<path d="M3 18h14M5 18V4h10v14"/><path d="M8 4v14"/>',
    cover: '<rect x="3" y="4" width="14" height="12" rx="1"/><path d="M3 7c3 1.5 4 1.5 7 0s4-1.5 7 0M5 7v9M15 7v9"/>',
    drafts: '<path d="M2 8h9a2.5 2.5 0 1 0-2.5-2.5M2 12h13a2.5 2.5 0 1 1-2.5 2.5"/>',
    drip: '<path d="M4 6h7a3 3 0 0 1 3 3v2"/><path d="M14 14.5c0 1.4-.9 2.5-2 2.5s-2-1.1-2-2.5S12 11 12 11s2 2.1 2 3.5z"/>',
    heater: '<rect x="3" y="5" width="9" height="11" rx="1.5"/><path d="M6 9h3M6 12h3M12 10h3l2-2M15 10v4"/>',
    candles: '<path d="M8 18V10h4v8M10 10V8"/><path d="M10 3c1.4 1.6 1.6 2.8 0 4-1.6-1.2-1.4-2.4 0-4z"/>',
    genClosed: '<rect x="3" y="7" width="11" height="8" rx="1.5"/><path d="M6 15v2M11 15v2M14 9h2v4h-2"/><path d="M6 4c.8.8.8 1.6 0 2.4M9 4c.8.8.8 1.6 0 2.4"/>',
    genOpen: '<path d="M2 17h16M3 17V7l7-4 7 4v10"/><path d="M6 17v-5h8v5"/>',
    lowCO: '<path d="M4 16c0-6 5-10 12-11-1 7-5 12-11 12"/><path d="M4 16l6-6"/>',
    grill: '<path d="M3 8h14a7 7 0 0 1-14 0zM6 15l-2 4M14 15l2 4M7 5c.8-.8.8-1.6 0-2.4M10 5c.8-.8.8-1.6 0-2.4M13 5c.8-.8.8-1.6 0-2.4"/>'
  };
  const ic = k => `<svg class="ic" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${IC[k] || ''}</svg>`;
  const tgl = ([k, n, s], bad) => k === 'candles'
    ? `<div class="tg" id="tg_candles">${ic('candles')}<span class="tx">${n}<small>${s}</small></span><span class="stepper cnt" role="group" aria-label="Candles"><button type="button" data-c="-1" aria-label="One fewer candle">−</button><b id="candleN">0</b><button type="button" data-c="1" aria-label="One more candle">+</button></span></div>`
    : `<label class="tg${bad ? ' bad' : ''}" id="tg_${k}"><input type="checkbox" data-t="${k}"><span class="sw"></span>${ic(k)}<span class="tx">${n}<small>${s}</small></span></label>`;
  $('#safeT').innerHTML = SAFE.map(x => tgl(x, false)).join('');
  $('#dangerT').innerHTML = DANGER.map(x => tgl(x, true)).join('');
  document.querySelector('.panel').addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.t; if (!k) return;
    const on = e.target.checked;
    if (k === 'genClosed') st.gen = on ? 'closed' : 'off';
    else if (k === 'genOpen') st.gen = on ? 'open' : 'off';
    else st[k] = on ? 1 : 0;
    run();
  });
  $('#safeT').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { st.candles = clamp(st.candles + +b.dataset.c, 0, 6); run(); } });

  // sliders: update while dragging (one run per frame)
  let pend = null;
  function onSlide(id, fn) {
    $('#' + id).addEventListener('input', e => { fn(+e.target.value); paintRange(e.target); if (!pend) pend = requestAnimationFrame(() => { pend = null; run({ fast: true }); }); });
    $('#' + id).addEventListener('change', () => { cancelAnimationFrame(pend); pend = null; run(); });
  }
  onSlide('startC', v => { st.startC = v; });
  onSlide('hours', v => { st.hours = v; });
  onSlide('leave', v => { st.leave = v >= +$('#leave').max ? null : v; });
  onSlide('cLow', v => { st.low = v; if (st.high < v) st.high = v; });
  onSlide('cHigh', v => { st.high = v; if (st.low > v) st.low = v; });
  onSlide('cWind', v => { st.wind = v; });
  function paintRange(el) { const p = (el.value - el.min) / (el.max - el.min) * 100; el.style.setProperty('--p', p + '%'); }

  function syncControls() {
    document.querySelectorAll('[data-home]').forEach(b => b.setAttribute('aria-pressed', b.dataset.home === st.home));
    if (st.storm === 'live') liveOpen = true;
    markStorm(liveOpen ? 'live' : st.storm);
    $('#stormLive').hidden = !liveOpen;
    $('#stormCustom').hidden = st.storm !== 'custom';
    const set = (id, v, txt) => { const el = $('#' + id); el.value = v; paintRange(el); if (txt != null) $('#' + id + 'O').textContent = txt; };
    set('startC', st.startC, fmtT(st.startC, F.units === "F" ? 0 : 1));
    const maxH = Math.min(96, stormHours());
    $('#hours').max = maxH;
    set('hours', st.hours, fmtH(st.hours));
    $('#leave').max = st.hours;
    set('leave', st.leave == null ? st.hours : st.leave, st.leave == null ? 'Stay home' : st.leave === 0 ? 'Right away' : `after ${fmtH(st.leave)}`);
    set('cLow', st.low, fmtT(st.low)); set('cHigh', st.high, fmtT(st.high)); set('cWind', st.wind, `${Math.round(st.wind * 3.6)} km/h`);
    for (const [k] of PEOPLE) $('#pp_' + k).textContent = st[k];
    $('#med').checked = !!st.med;
    $('#occSel').value = st.occ;
    const garage = !!home.byId.garage;
    for (const [k] of SAFE.concat(DANGER)) {
      if (k === 'candles') continue;
      const el = $(`[data-t="${k}"]`), lab = $('#tg_' + k);
      const on = k === 'genClosed' ? st.gen === 'closed' : k === 'genOpen' ? st.gen === 'open' : !!st[k];
      el.checked = on; lab.classList.toggle('on', on);
      const dis = (k === 'genClosed' || k === 'genOpen') ? !garage : k === 'lowCO' ? (!garage || st.gen === 'off') : false;
      el.disabled = dis; lab.style.opacity = dis ? 0.45 : '';
      lab.title = dis ? (k === 'lowCO' ? 'Turn on a garage generator first' : 'This home has no attached garage') : '';
    }
    $('#candleN').textContent = st.candles; $('#tg_candles').classList.toggle('on', st.candles > 0);
    // storm note
    const p = st.storm === 'live' ? null : ST.PRESETS[st.storm];
    let note = p ? p.note : '';
    if (st.storm === 'live' && live) {
      const mn = Math.min(...live.temp), mx = Math.max(...live.temp);
      note = `Live forecast for ${esc(live.place)} from Open-Meteo, starting this hour: ${fmtT(mn)} at the coldest, ${fmtT(mx)} at the warmest.${mn > 0 ? ' That is not freezing, so the home cools slowly. Try a built-in storm to see a real emergency.' : ''}`;
    }
    $('#stormNote').innerHTML = note; $('#stormNote').classList.remove('err');
    $('#scrub').max = st.hours;
    document.querySelectorAll('.units button').forEach(b => b.setAttribute('aria-pressed', b.dataset.u === F.units));
    $('#coFig').hidden = !hasCO();

  }
  const hasCO = () => (st.gen !== 'off' && !!home.byId.garage) || !!st.grill;

  // ---------- live forecast ----------
  $('#placeForm').addEventListener('submit', async e => {
    e.preventDefault();
    const q = $('#placeQ').value.trim(); if (q.length < 2) return;
    const list = $('#placeList'), note = $('#stormNote');
    list.innerHTML = '<p class="note">Searching…</p>';
    try {
      const r = await ST.geocode(q);
      if (!r.length) { list.innerHTML = `<p class="note err">No town called "${esc(q)}" was found. Check the spelling, or try a bigger town nearby.</p>`; return; }
      list.innerHTML = r.map((p, i) => `<button type="button" data-i="${i}">${esc(p.name)} <small>${esc([p.admin, p.country].filter(Boolean).join(', '))}</small></button>`).join('');
      list.onclick = ev => { const b = ev.target.closest('[data-i]'); if (b) usePlace(r[+b.dataset.i]); };
    } catch (err) {
      list.innerHTML = '';
      note.textContent = 'The forecast service could not be reached. Check your connection, or use one of the built-in storms, which work offline.';
      note.classList.add('err');
    }
  });
  async function usePlace(p) {
    const list = $('#placeList'), note = $('#stormNote');
    list.innerHTML = `<p class="note">Getting the forecast for ${esc(p.name)}…</p>`;
    try {
      live = await ST.forecast(p);
      if (live.temp.length < 25) throw new Error('short');
      st.place = { name: p.name, lat: p.lat, lon: p.lon }; st.storm = 'live';
      list.innerHTML = ''; run();
    } catch (err) {
      list.innerHTML = '';
      note.textContent = 'The forecast could not be loaded right now. Try again in a minute, or use a built-in storm.';
      note.classList.add('err');
    }
  }

  // ---------- headline and the time line ----------
  const roomName = id => lower(home.byId[id].name);
  function renderHeadline() {
    const ev = res.events, r = roomName(res.occ), hrs = fmtH(st.hours);
    let h;
    if (ev.cohb[20] != null) {
      h = `<span class="bad">Carbon monoxide is the bigger danger here.</span> ` + (ev.alarm != null ? `A CO alarm would sound after <em>${fmtH(ev.alarm)}</em>, and ` : 'With no alarm, ') +
        (ev.cohb[30] != null ? `blood CO passes 30% (confusion, collapse) after <em>${fmtH(ev.cohb[30])}</em>.` : `blood CO reaches <em>${Math.round(ev.peakCohb)}%</em>.`);
    } else if (ev.bands.severe != null) h = `The ${r} falls below ${band(4.4)} after <em>${fmtH(ev.bands.severe)}</em>. Below ${band(10)} after <em>${fmtH(ev.bands.moderate)}</em>.`;
    else if (ev.bands.moderate != null) h = `The ${r} falls below ${band(10)} after <em>${fmtH(ev.bands.moderate)}</em>, and stays above ${band(4.4)} through all ${hrs} without power.`;
    else if (ev.bands.mild != null) h = `The ${r} falls below ${band(15.6)} after <em>${fmtH(ev.bands.mild)}</em>, but stays above ${band(10)} through all ${hrs} without power.`;
    else h = `The ${r} stays above ${band(15.6)} through all ${hrs} without power.`;
    if (!st.ad && !st.ol && !st.ch && !st.ba) h = `Nobody is home. ` + h.replace(/^The /, 'The ');
    if (st.leave != null) h += ` You leave for a warming center ${st.leave ? `after ${fmtH(st.leave)}` : 'right away'}.`;
    else if (base && ev.cohb[20] == null) {
      // how much the choices change things, against doing nothing
      const key = ['moderate', 'mild', 'who'].find(k => base.events.bands[k] != null);
      if (key) {
        const lim = { moderate: 10, mild: 15.6, who: 18 }[key], b0 = base.events.bands[key], b1 = ev.bands[key] == null ? st.hours : ev.bands[key], d = b1 - b0;
        if (d >= 0.25) h += ` <span class="cmp up">${ev.bands[key] == null ? 'At least ' : ''}+${fmtH(d)}</span> above ${band(lim)} compared with doing nothing.`;
        else if (d <= -0.25) h += ` <span class="cmp down">${fmtH(-d)} sooner</span> than doing nothing.`;
      }
    }
    // the likely range, once the variations have run
    let rng = '';
    if (ens && ens.n === res.n && ev.cohb[20] == null) {
      const key = ['moderate', 'mild', 'who'].find(k => ev.bands[k] != null || ens.when(k)[1] < Infinity);
      if (key) {
        const w = ens.when(key), a = w[1], b = w[w.length - 2], lim = { moderate: 10, mild: 15.6, who: 18 }[key];
        const f = v => (v === Infinity ? `more than ${fmtH(st.hours)}` : fmtH(v));
        rng = `<p class="range"><i aria-hidden="true"></i>Homes like this one differ. Allowing for that, the ${lower(home.byId[res.occ].name)} falls below ${band(lim)} ${a === b ? `after ${f(a)}` : `somewhere between ${f(a)} and ${f(b)}`}.</p>`;
      }
    }
    $('#status').innerHTML = `<p class="head">${h}</p>${rng}<p class="now" id="now"></p>`;
    $('#simSub').textContent = `${home.typeName}. ${st.storm === 'live' && live ? 'Forecast for ' + live.place : (ST.PRESETS[st.storm] || ST.PRESETS.texas).name}.`;
    updateMini(h);
  }

  const EVC = { who: '#d9a066', mild: '#b3bfcd', moderate: '#5e9be0', severe: '#8c7cf5', pipes: '#9be7ff', alarm: '#e8e27a', co30: '#ff6b6b', leave: '#86d9ad', med: '#ff6b6b' };
  function events() {
    const ev = res.events, list = [];
    if (st.med) list.push({ c: EVC.med, l: 'Oxygen machine stops', v: 0, n: 'It needs power. Keep backup oxygen and call your supplier' });
    list.push({ c: EVC.who, l: `Below ${band(18)}`, v: ev.bands.who, n: 'WHO minimum for a healthy home', k: 'band' });
    list.push({ c: EVC.mild, l: `Below ${band(15.6)}`, v: ev.bands.mild, n: 'Mild cold stress' });
    list.push({ c: EVC.moderate, l: `Below ${band(10)}`, v: ev.bands.moderate, n: (st.ol || st.ba) ? 'Hypothermia risk for older people and babies' : 'Moderate cold stress' });
    list.push({ c: EVC.severe, l: `Below ${band(4.4)}`, v: ev.bands.severe, n: 'Severe cold stress', k: 'danger' });
    const pf = ev.pipes.filter(p => p.freeze != null).sort((a, b) => a.freeze - b.freeze)[0];
    list.push({ c: EVC.pipes, l: 'Water pipes freeze', v: pf ? pf.freeze : null, n: pf ? `First in the ${lower(pf.name)}` : (st.drip ? 'Dripping taps help' : 'Kitchen and bathroom') });
    if (hasCO()) {
      list.push({ c: EVC.alarm, l: 'CO alarm sounds', v: ev.alarm, n: 'If you have one with a working battery', k: 'alarm' });
      list.push({ c: EVC.co30, l: 'Confusion, collapse', v: ev.cohb[30], n: `30% CO in the blood${st.ch || st.ba ? ' (children first)' : ''}`, k: 'danger' });
    }
    if (st.leave != null) list.push({ c: EVC.leave, l: 'You leave', v: st.leave, n: 'Warming center or a warm home' });
    return list;
  }
  function renderLadder() {
    $('#ladder').innerHTML = events().map((e, i) => `<button type="button" class="step${e.v == null ? ' none' : ''}" data-i="${i}" data-t="${e.v == null ? '' : e.v}" style="--c:${e.c}">
      <span class="l">${e.l}</span><span class="v">${e.v == null ? `Not in ${fmtH(st.hours)}` : e.v === 0 ? 'At once' : fmtH(e.v)}</span><span class="n">${e.n}</span></button>`).join('');
    markLadder();
  }
  $('#ladder').addEventListener('click', e => { const b = e.target.closest('.step'); if (b && b.dataset.t !== '') { stop(); setT(+b.dataset.t + 0.01); } });
  function markLadder() { document.querySelectorAll('#ladder .step').forEach(b => b.classList.toggle('past', b.dataset.t !== '' && t >= +b.dataset.t)); }
  function renderTicks() {
    $('#ticks').innerHTML = events().filter(e => e.v != null && e.v <= st.hours).map(e => `<i style="left:${(e.v / st.hours * 100).toFixed(2)}%;background:${e.c}" title="${esc(e.l)}"></i>`).join('');
  }

  function clockLabel(h) {
    if (storm.startDate) {
      const d = new Date(new Date(storm.startDate).getTime() + h * 3600e3);
      return d.toLocaleString('en-US', { weekday: 'short', hour: 'numeric' }) + (st.storm !== 'live' ? `, ${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })}` : '');
    }
    const start = 19, hh = start + h, day = Math.floor(hh / 24) + 1, hr = Math.floor(hh % 24);
    return `Day ${day}, ${((hr + 11) % 12) + 1} ${hr < 12 ? 'am' : 'pm'}`;
  }
  function renderTime() {
    const k = clamp(Math.round(t / res.dt), 0, res.n - 1), occ = res.rooms.indexOf(res.occ);
    const Tm = {}, C = {};
    res.rooms.forEach((id, i) => { Tm[id] = res.T[i][k]; C[id] = res.C[i][k]; });
    const present = !!res.present[k];
    const pipes = {};
    res.events.pipes.forEach(p => { pipes[p.room] = p.freeze != null && t >= p.freeze ? 'frozen' : p.risk != null && t >= p.risk ? 'risk' : 'ok'; });
    const wind = storm.wind[clamp(Math.floor(t), 0, storm.wind.length - 1)] || 0;
    plan.setState({
      T: Tm, C, Tout: res.out[k], wind, occ: res.occ, present, people: people(st),
      doors: res.doors, gen: scenario(st).genGarage, genOn: !!res.genOn[k], grillOn: !!res.grillOn[k],
      candles: present ? st.candles : 0, heaterOn: !!st.heater && present, pipes, fmt: (c, d) => fmtT(c, d),
      day: F.daylight(F.hourOfDay(storm, t)), snow: clamp(t / 60, 0, 1), cover: !!st.cover, drafts: !!st.drafts, breath: present && res.where[k] < 10
    });
    heat.update(res, k, fmtT);
    if (playing) { feed(feedT, t); PLSound.wind(0.35 + wind / 14); }
    feedT = t;
    const sc = $('#scrub'); sc.value = t; paintRange(sc);
    $('#clock').textContent = shortH(t);
    $('#clockSub').textContent = t < 0.05 ? 'power goes out' : clockLabel(t);
    let now = `${clockLabel(t)} · ${home.byId[res.occ].name} ${fmtT(res.T[occ][k], 1)} · outside ${fmtT(res.out[k])}`;
    if (hasCO()) now += ` · CO ${Math.round(res.C[occ][k])} ppm · blood CO ${res.cohb[k].toFixed(0)}%${st.ch || st.ba ? `, child ${res.cohbChild[k].toFixed(0)}%` : ''}`;
    if (!present) now += ' · you have left';
    const nowEl = $('#now'); if (nowEl) nowEl.textContent = now;
    // for screen readers: every room at this moment (not while playing, to keep it quiet)
    if (!playing) $('#roomsSr').textContent = `At ${clockLabel(t)}: ` + home.rooms.map(r => `${r.name} ${fmtT(Tm[r.id], 1)}`).join(', ') + `. Outside ${fmtT(res.out[k])}.`;
    markLadder(); moveCursors(k);
  }
  function setT(v) { t = clamp(v, 0, st.hours); renderTime(); }

  // moments: while the outage plays, each event pops up on the plan as it happens
  let feedT = 0;
  function feed(t0, t1) {
    if (t1 <= t0) return;
    for (const e of events()) if (e.v != null && e.v > t0 && e.v <= t1) moment(e);
  }
  function moment(e) {
    const box = $('#feed'), d = document.createElement('div');
    d.className = 'moment'; d.style.setProperty('--c', e.c);
    d.innerHTML = `<b>${F.clock(storm, e.v, false)}</b><span>${esc(e.l)}</span><small>${esc(e.n)}</small>`;
    box.prepend(d);
    while (box.children.length > 2) box.lastChild.remove();
    setTimeout(() => d.classList.add('out'), 3400);
    setTimeout(() => d.remove(), 4000);
    PLSound.event(e.k);
  }
  // every sound button on the page shows and sets the same setting
  const sndBtns = document.querySelectorAll('.snd');
  const sndSync = () => sndBtns.forEach(b => { b.setAttribute('aria-pressed', PLSound.on); b.classList.toggle('on', PLSound.on); });
  sndBtns.forEach(b => b.addEventListener('click', () => { PLSound.set(!PLSound.on); if (PLSound.on && playing) PLSound.wind(0.5); }));
  addEventListener('pl-sound', sndSync); sndSync();
  $('#scrub').addEventListener('input', e => { stop(); setT(+e.target.value); });

  // play: the whole outage in about 14 seconds
  let last = 0;
  function tick(now) {
    if (!playing) return;
    const dt = clamp((now - last) / 1000, 0, 0.1); last = now;
    t += dt * st.hours / 14;
    if (t >= st.hours) { t = st.hours; renderTime(); stop(); return; }
    renderTime(); requestAnimationFrame(tick);
  }
  function play() { if (t >= st.hours - 0.01) t = 0; playing = true; last = performance.now(); $('#playIco').innerHTML = '<path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor"/>'; $('#playBtn').setAttribute('aria-label', 'Pause'); requestAnimationFrame(tick); }
  function stop() { PLSound.wind(0); playing = false; $('#playIco').innerHTML = '<path d="M4 2.5v11l9-5.5z" fill="currentColor"/>'; $('#playBtn').setAttribute('aria-label', 'Play'); }
  $('#playBtn').addEventListener('click', () => (playing ? stop() : play()));

  // ---------- charts ----------
  const NS = 'http://www.w3.org/2000/svg';
  function niceStep(range, n) { const raw = range / n, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
  const charts = {};
  function frame(svg, lo, hi, yfmt, ylines) {
    const w = Math.max(260, Math.round(svg.getBoundingClientRect().width || 500)), h = 200, B = { l: 40, r: 12, t: 10, b: 24 };
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const hrs = (res.n - 1) * res.dt;
    const x = v => B.l + (w - B.l - B.r) * v / hrs, y = v => B.t + (h - B.t - B.b) * (hi - v) / (hi - lo);
    let g = '';
    for (const [v, txt] of ylines) g += `<line x1="${B.l}" x2="${w - B.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#223149"/><text x="${B.l - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${txt}</text>`;
    const xs = hrs > 72 ? 24 : 12;
    for (let v = 0; v <= hrs + 0.01; v += xs) g += `<text x="${x(v).toFixed(1)}" y="${h - 6}" text-anchor="middle">${v} h</text>`;
    return { w, h, B, x, y, g, hrs };
  }
  const path = (arr, F, step) => { let d = ''; for (let k = 0; k < res.n; k += step) d += (k ? 'L' : 'M') + F.x(k * res.dt).toFixed(1) + ',' + F.y(arr[k]).toFixed(1); return d; };
  function drawCharts() {
    const svg = $('#chT'), occ = res.rooms.indexOf(res.occ), step = Math.max(1, Math.floor(res.n / 500));
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < res.n; k += step) { lo = Math.min(lo, res.out[k]); for (let i = 0; i < res.rooms.length; i++) { lo = Math.min(lo, res.T[i][k]); hi = Math.max(hi, res.T[i][k]); } }
    hi = Math.max(hi, st.startC) + 1; lo = Math.min(lo, 0) - 1;
    const stepU = niceStep(toU(hi) - toU(lo), 4), lines = [];
    for (let v = Math.ceil(toU(lo) / stepU) * stepU; v <= toU(hi); v += stepU) lines.push([PLFmt.units === "F" ? (v - 32) * 5 / 9 : v, `${String(Math.round(v)).replace('-', '−')}°`]);
    const F = frame(svg, lo, hi, null, lines);
    let g = F.g;
    // band lines, with their labels nudged apart when two lines sit close together
    const labs = MD.BANDS.map(b => ({ b, y: F.y(b.c) - 4 })).sort((p, q) => p.y - q.y);
    for (let q = 1; q < labs.length; q++) if (labs[q].y - labs[q - 1].y < 11) labs[q].y = labs[q - 1].y + 11;
    for (const { b, y } of labs) { const yy = F.y(b.c).toFixed(1); g += `<line x1="${F.B.l}" x2="${F.w - F.B.r}" y1="${yy}" y2="${yy}" stroke="${EVC[b.key]}" stroke-dasharray="3 4" opacity="0.7"/><text x="${F.w - F.B.r - 2}" y="${y.toFixed(1)}" text-anchor="end" style="fill:${EVC[b.key]}">${band(b.c)}</text>`; }
    g += `<path d="${path(res.out, F, step)}" fill="none" stroke="#74839b" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    res.rooms.forEach((id, i) => { if (i !== occ) g += `<path d="${path(res.T[i], F, step)}" fill="none" stroke="${home.byId[id].garage ? '#58657a' : '#6f8fb8'}" stroke-width="1.2" opacity="0.75"${home.byId[id].garage ? ' stroke-dasharray="2 3"' : ''}/>`; });
    if (ens && ens.n === res.n) {
      let d = ''; for (let k = 0; k < res.n; k += step) d += (k ? 'L' : 'M') + F.x(k * res.dt).toFixed(1) + ',' + F.y(ens.hi[k]).toFixed(1);
      for (let k = Math.floor((res.n - 1) / step) * step; k >= 0; k -= step) d += 'L' + F.x(k * res.dt).toFixed(1) + ',' + F.y(ens.lo[k]).toFixed(1);
      g += `<path d="${d}Z" fill="rgba(255,210,143,0.16)" stroke="none"/>`;
    }
    if (base) g += `<path d="${path(base.where, F, step)}" fill="none" stroke="#e9eef5" stroke-width="1.6" stroke-dasharray="2 4" opacity="0.7"/>`;
    g += `<path d="${path(res.where, F, step)}" fill="none" stroke="#ffd28f" stroke-width="2.6"/>`;
    g += `<line class="cur" y1="${F.B.t}" y2="${F.h - F.B.b}" stroke="#e9eef5" stroke-width="1" opacity="0.6"/><circle class="dot" r="4.5" fill="#ffd28f" stroke="#0b111d" stroke-width="2"/>`;
    svg.innerHTML = g; charts.T = { F, arr: res.where, svg };
    let lg = svg.nextElementSibling;
    if (!lg || !lg.classList.contains('legend')) { lg = document.createElement('div'); lg.className = 'legend'; svg.after(lg); }
    lg.innerHTML = `<span><i style="background:#ffd28f"></i>${home.byId[res.occ].name} (where everyone is)</span>${ens && ens.n === res.n ? '<span><i class="band"></i>Likely range</span>' : ''}${base ? '<span><i class="dash"></i>Doing nothing</span>' : ''}<span><i style="background:#6f8fb8"></i>Other rooms</span><span><i style="background:#74839b"></i>Outside</span>`;
    if (hasCO()) {
      const svc = $('#chC'), peak = Math.max(...res.cohb, ...res.cohbChild);
      const top = Math.max(35, Math.ceil(peak / 10) * 10 + 5);
      const yl = []; for (let v = 0; v <= top; v += top > 60 ? 20 : 10) yl.push([v, v + '%']);
      const G = frame(svc, 0, top, null, yl);
      let s = G.g;
      for (const [v, txt, c] of [[10, 'Headache', '#e8e27a'], [20, 'Dizzy, sick', '#ffb35c'], [30, 'Confusion, collapse', '#ff8a6b'], [50, 'Coma, can kill', '#ff5c5c']]) {
        if (v > top) continue; const yy = G.y(v).toFixed(1);
        s += `<line x1="${G.B.l}" x2="${G.w - G.B.r}" y1="${yy}" y2="${yy}" stroke="${c}" stroke-dasharray="3 4" opacity="0.7"/><text x="${G.w - G.B.r - 2}" y="${(G.y(v) - 4).toFixed(1)}" text-anchor="end" style="fill:${c}">${txt}</text>`;
      }
      if (st.ch || st.ba) s += `<path d="${path(res.cohbChild, G, step)}" fill="none" stroke="#ff8a6b" stroke-width="2" stroke-dasharray="6 3"/>`;
      s += `<path d="${path(res.cohb, G, step)}" fill="none" stroke="#e8e27a" stroke-width="2.4"/>`;
      s += `<line class="cur" y1="${G.B.t}" y2="${G.h - G.B.b}" stroke="#e9eef5" stroke-width="1" opacity="0.6"/><circle class="dot" r="4.5" fill="#e8e27a" stroke="#0b111d" stroke-width="2"/>`;
      svc.innerHTML = s; charts.C = { F: G, arr: res.cohb, svg: svc };
      let lc = svc.nextElementSibling;
      if (!lc || !lc.classList.contains('legend')) { lc = document.createElement('div'); lc.className = 'legend'; svc.after(lc); }
      lc.innerHTML = `<span><i style="background:#e8e27a"></i>Adult</span>${st.ch || st.ba ? '<span><i style="background:#ff8a6b"></i>Child (breathes faster, so rises sooner)</span>' : ''}<span>% of blood carrying CO instead of oxygen</span>`;
    } else charts.C = null;
    moveCursors(clamp(Math.round(t / res.dt), 0, res.n - 1));
  }
  function moveCursors(k) {
    for (const c of [charts.T, charts.C]) {
      if (!c) continue;
      const x = c.F.x(k * res.dt).toFixed(1), l = c.svg.querySelector('.cur'), d = c.svg.querySelector('.dot');
      if (l) { l.setAttribute('x1', x); l.setAttribute('x2', x); }
      if (d) { d.setAttribute('cx', x); d.setAttribute('cy', c.F.y(c.arr[k]).toFixed(1)); }
    }
  }
  for (const id of ['chT', 'chC']) {
    const svg = $('#' + id); let down = false;
    const fromEv = e => { const c = id === 'chT' ? charts.T : charts.C; if (!c) return; const b = svg.getBoundingClientRect(), px = (e.clientX - b.left) * c.F.w / b.width; stop(); setT((px - c.F.B.l) / (c.F.w - c.F.B.l - c.F.B.r) * c.F.hrs); };
    svg.addEventListener('pointerdown', e => { down = true; fromEv(e); });
    svg.addEventListener('pointermove', e => { if (down) fromEv(e); });
    addEventListener('pointerup', () => { down = false; });
  }
  let rz = 0;
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (res) drawCharts(); }, 150); });

  // ---------- what helps most ----------
  const THRESH = [[10, 'moderate'], [15.6, 'mild'], [18, 'who']];
  // heavy work is done a few simulations at a time, so scrolling and dragging stay smooth on phones
  const idle = () => new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 60 }) : setTimeout(r, 0)));
  let rankTok = 0;
  async function renderRank() {
    const tok = ++rankTok, STALE = {};
    try {
    const hrs = Math.min(168, storm.temp.length - 1), base = Object.assign({}, DEF, { home: st.home, startC: st.startC, ad: st.ad, ol: st.ol, ch: st.ch, ba: st.ba, hours: hrs, doors: {} });
    const sim = async over => { await idle(); if (tok !== rankTok) throw STALE; return MD.simulate(home, storm, scenario(base, Object.assign({ hours: hrs }, over))); };
    const b0 = await sim({});
    const pick = THRESH.find(([c, k]) => b0.events.bands[k] != null);
    const rankEl = $('#rank'), never = $('#never');
    $('#helpsH').nextElementSibling.textContent = pick
      ? `Every option was simulated for your home, your storm and your household. Ranked by how long the room you are in stays above ${band(pick[0])}${pick[0] === 10 ? ', the point where cold becomes dangerous' : ''}.`
      : `Your home stays above ${band(18)} for the whole storm, even with no heat. Nothing below is needed, but here is what each option does.`;
    const key = pick ? pick[1] : 'who';
    const when = o => o.events.bands[key];
    const val = o => (when(o) == null ? hrs : when(o));
    const rows = [];
    // gather: try each room, keep the best
    let best = null;
    for (const r of home.rooms) { if (!/^(living|bed)/.test(r.id)) continue; /* rooms people can live and sleep in */ const o = await sim({ occupied: r.id, gather: true }); if (!best || val(o) > best.v) best = { v: val(o), o, room: r }; }
    rows.push({ id: 'gather', n: `Everyone in the ${lower(best.room.name)}, door shut`, s: 'Body heat stays in one small room', o: best.o, set: { occ: best.room.id, gather: 1 } });
    rows.push({ id: 'cover', n: 'Blankets over the windows', s: 'Cuts heat loss through the glass', o: await sim({ coverWindows: true }), set: { cover: 1 } });
    rows.push({ id: 'drafts', n: 'Block drafts', s: 'Towels at doors, tape over gaps', o: await sim({ blockDrafts: true }), set: { drafts: 1 } });
    rows.push({ id: 'closeAll', n: 'Close every inside door', s: 'Rooms stop sharing their heat', o: await sim({ closeAll: true }), set: { closeAll: 1 } });
    rows.push({ id: 'candles', n: 'Four candles', s: 'Fire risk: the Red Cross advises flashlights instead', o: await sim({ candles: 4 }), set: { candles: 4 } });
    rows.push({ id: 'heater', n: 'Generator outdoors, space heater inside', s: '6 m (20 ft) from the house, 12 hours a day', o: await sim({ heaterGen: true }), set: { heater: 1 } });
    rows.push({ id: 'all', n: 'All the free steps together', s: `Small room with the door shut, blankets, no drafts`, o: await sim({ occupied: best.room.id, gather: true, coverWindows: true, blockDrafts: true, closeAll: true }), set: { occ: best.room.id, gather: 1, cover: 1, drafts: 1, closeAll: 1 } });
    rows.forEach(r => { r.v = val(r.o); r.gain = r.v - val(b0); });
    rows.sort((a, b) => b.v - a.v);
    const all = [{ id: 'base', n: 'Doing nothing', s: 'Everyone in the living room, doors open', o: b0, v: val(b0), gain: 0 }].concat(rows).sort((a, b) => b.v - a.v);
    const mx = Math.max(...all.map(r => r.v), 1);
    const shown = v => (v >= hrs ? `over ${fmtH(hrs)}` : fmtH(v));
    rankEl.innerHTML = all.map((r, i) => `<li class="${r.id === 'base' ? 'base' : ''}${i === 0 && r.id !== 'base' ? ' best' : ''}">
      <span class="nm">${r.n}<small>${r.s}</small></span>
      <span class="hr">${shown(r.v)}${r.id !== 'base' ? `<small>${r.gain > 0.05 ? '+' + fmtH(r.gain) : 'no change'}</small>` : ''}</span>
      ${r.set ? `<button type="button" class="try" data-set='${JSON.stringify(r.set)}'>Try it on the plan</button>` : ''}
      <span class="bar"><i style="width:${(r.v / mx * 100).toFixed(1)}%"></i></span></li>`).join('') +
      `<li class="go"><span class="nm">Safest of all: go somewhere warm<small>A warming center, or friends whose power is on. Leave before the roads and the house get too cold.</small></span><span class="hr">∞</span><span class="bar"><i style="width:100%"></i></span></li>`;
    rankEl.querySelectorAll('li').forEach(li => li.classList.add('in'));

    // the dangerous ways, simulated for the first day
    const dz = [], h24 = Math.min(hrs, 24);
    if (home.byId.garage) {
      dz.push(['Generator in the attached garage', 'Garage door closed', await sim({ genGarage: 'closed', hours: h24 })]);
      dz.push(['Same generator, garage door open', 'Fumes still drift in through the door to the house', await sim({ genGarage: 'open', hours: h24 })]);
      dz.push(['A low-CO generator in the garage', 'Garage door closed', await sim({ genGarage: 'closed', lowCO: true, hours: h24 })]);
    }
    dz.push(['Charcoal grill indoors', 'In the living room, burning for 3 hours', await sim({ grill: true, hours: h24 })]);
    const kids = st.ch || st.ba;
    never.innerHTML = `<h3>Never heat your home like this</h3><p>The same home, simulated for the first day. Carbon monoxide has no smell or color. ${home.byId.garage ? '' : 'This home has no garage, so only the grill is shown. '}</p>` +
      dz.map(([n, s, o]) => {
        const e = o.events, pk = e.peakCohb;
        const c30 = e.cohb[30], c20 = e.cohb[20];
        const verdict = c30 != null ? `<strong>Confusion and collapse after ${fmtH(c30)}</strong>` : c20 != null ? `<strong>Dizziness and vomiting after ${fmtH(c20)}</strong>` : e.cohb[10] != null ? `<strong>Headaches after ${fmtH(e.cohb[10])}</strong>` : 'Lower levels, but still not safe';
        const seg = [[10, '#e8e27a'], [20, '#ffb35c'], [30, '#ff8a6b'], [60, '#ff5c5c']];
        let prev = 0; const meter = seg.map(([v, c]) => { const w = Math.max(0, Math.min(pk, v) - prev) / 60 * 100; prev = v; return `<i style="width:${w.toFixed(1)}%;background:${c}"></i>`; }).join('');
        return `<div class="dz"><b>${n}</b><p class="what">${s}. ${verdict}. Blood CO peaks at ${Math.round(pk)}%${kids ? ' in a child' : ''}, ${Math.round(e.peakCO).toLocaleString()} ppm in the room. ${e.alarm != null ? `A CO alarm would sound after ${fmtH(e.alarm)}.` : ''}</p><div class="meter" role="img" aria-label="Peak blood CO ${Math.round(pk)} percent">${meter}</div></div>`;
      }).join('') + `<p class="note" style="margin-top:12px">Feel a headache, dizziness or sick while a generator, grill or heater runs? Get everyone into fresh air now and call your emergency number.</p>`;
      } catch (e) { if (e !== STALE) throw e; }
  }
  $('#rank').addEventListener('click', e => {
    const b = e.target.closest('.try'); if (!b) return;
    Object.assign(st, NOTHING, JSON.parse(b.dataset.set)); st.doors = {};
    run(); $('#sim').scrollIntoView({ behavior: 'smooth' }); toast('Applied to the plan above');
  });

  // ---------- responders: one street ----------
  const STREET = [
    { no: 1, type: 'old', who: 'Older woman, lives alone', p: { older: 1 }, v: 'older', tag: 'Older, alone' },
    { no: 3, type: 'mid', who: 'Family with a baby', p: { adults: 2, babies: 1 }, v: 'baby', tag: 'Baby' },
    { no: 5, type: 'code', who: 'Couple', p: { adults: 2 }, tag: '' },
    { no: 7, type: 'mobile', who: 'Older couple', p: { older: 2 }, v: 'older', tag: 'Older' },
    { no: 9, type: 'mid', who: 'Man on home oxygen', p: { older: 1, adults: 1 }, v: 'med', tag: 'Oxygen' },
    { no: 11, type: 'apartment', who: 'Student, lives alone', p: { adults: 1 }, tag: 'Alone' },
    { no: 2, type: 'old', who: 'Family of four', p: { adults: 2, children: 2 }, v: 'child', tag: 'Kids' },
    { no: 4, type: 'passive', who: 'Couple and a toddler', p: { adults: 2, children: 1 }, v: 'child', tag: 'Toddler' },
    { no: 6, type: 'mobile', who: 'Parent and two children', p: { adults: 1, children: 2 }, v: 'child', tag: 'Kids' },
    { no: 8, type: 'mid', who: 'Adult, lives alone', p: { adults: 1 }, tag: 'Alone' },
    { no: 10, type: 'apartment', who: 'Older man, lives alone', p: { older: 1 }, v: 'older', tag: 'Older, alone' },
    { no: 12, type: 'code', who: 'Family with a baby', p: { adults: 2, babies: 1 }, v: 'baby', tag: 'Baby' },
    { no: 13, type: 'old', who: 'Couple', p: { adults: 2 }, tag: '' },
    { no: 15, type: 'mid', who: 'Wheelchair user, lives alone', p: { adults: 1 }, v: 'mobility', tag: 'Wheelchair' },
    { no: 17, type: 'apartment', who: 'Family of three', p: { adults: 2, children: 1 }, v: 'child', tag: 'Kid' },
    { no: 14, type: 'old', who: 'Older adult with dementia', p: { older: 1 }, v: 'older', tag: 'Needs care' },
    { no: 16, type: 'code', who: 'Adult, lives alone', p: { adults: 1 }, tag: 'Alone' },
    { no: 18, type: 'mobile', who: 'Adult, lives alone', p: { adults: 1 }, tag: 'Alone' }
  ];
  const VUL = { older: 'Older adults lose body heat faster', baby: 'Babies cannot keep themselves warm', child: 'Children cool faster than adults', med: 'Oxygen machine stops without power', mobility: 'May not be able to leave alone' };
  let streetRes = [], selHouse = null;
  let streetTok = 0;
  async function buildStreet() {
    const tok = ++streetTok, hrs = Math.min(72, storm.temp.length - 1), homes = {}, out = [];
    for (const h of STREET) {
      await idle(); if (tok !== streetTok) return;
      const hm = homes[h.type] || (homes[h.type] = HM.buildHome(h.type));
      const o = MD.simulate(hm, storm, { startC: st.startC, people: h.p, occupied: 'living', hours: hrs });
      // the deadline: 60 °F for people at higher risk, 50 °F for everyone else, at once for oxygen users
      const lim = h.v ? 15.6 : 10, k0 = o.rooms.indexOf('living');
      let dl = h.v === 'med' ? 0 : null;
      if (dl == null) for (let k = 0; k < o.n; k++) if (o.T[k0][k] < lim) { dl = k * o.dt; break; }
      out.push({ h, o, dl, lim, k0, hm });
    }
    streetRes = out;
    $('#stT').max = hrs;
    if (+$('#stT').value > hrs) $('#stT').value = Math.min(12, hrs);
    renderStreet();
  }
  const houseSvg = (type, rgb) => {
    const f = `rgb(${rgb.join(',')})`, win = '#0b111d';
    if (type === 'mobile') return `<svg viewBox="0 0 60 44" aria-hidden="true"><rect x="4" y="18" width="52" height="20" rx="2" fill="${f}"/><rect x="4" y="15" width="52" height="4" fill="#dfe8f3" opacity=".7"/><rect x="11" y="24" width="8" height="6" fill="${win}" opacity=".55"/><rect x="40" y="24" width="8" height="6" fill="${win}" opacity=".55"/><rect x="26" y="24" width="7" height="14" fill="${win}" opacity=".4"/><rect x="2" y="38" width="56" height="2" fill="#2a3a55"/></svg>`;
    if (type === 'apartment') return `<svg viewBox="0 0 60 44" aria-hidden="true"><rect x="12" y="4" width="36" height="36" fill="#2a3850"/><rect x="12" y="2" width="36" height="3" fill="#dfe8f3" opacity=".7"/><rect x="14" y="16" width="32" height="12" fill="${f}"/><rect x="18" y="19" width="6" height="6" fill="${win}" opacity=".5"/><rect x="36" y="19" width="6" height="6" fill="${win}" opacity=".5"/><g fill="#0b111d" opacity=".5"><rect x="18" y="7" width="6" height="6"/><rect x="36" y="7" width="6" height="6"/><rect x="18" y="31" width="6" height="6"/><rect x="36" y="31" width="6" height="6"/></g><rect x="2" y="40" width="56" height="2" fill="#2a3a55"/></svg>`;
    return `<svg viewBox="0 0 60 44" aria-hidden="true"><path d="M8 20 30 5l22 15v20H8z" fill="${f}"/><path d="M5 21 30 3l25 18" fill="none" stroke="#dfe8f3" stroke-width="2.6" stroke-linejoin="round" opacity=".75"/><rect x="15" y="25" width="8" height="7" fill="${win}" opacity=".55"/><rect x="37" y="25" width="8" height="7" fill="${win}" opacity=".55"/><rect x="26.5" y="27" width="7" height="13" fill="${win}" opacity=".4"/>${type === 'passive' ? '<rect x="9" y="38" width="42" height="2" fill="#86d9ad"/>' : ''}<rect x="2" y="40" width="56" height="2" fill="#2a3a55"/></svg>`;
  };
  const TN = { mobile: 'Mobile home', old: '1950s house', mid: '1980s house', code: '2009 code house', passive: 'Passive House', apartment: 'Apartment' };
  // homes a responder has already checked on, kept on this device
  let checked = new Set((F.store.get('pl-checked') || '').split(',').filter(Boolean).map(Number));
  const saveChecked = () => F.store.set('pl-checked', [...checked].join(','));
  let streetOrder = [];
  function renderStreet() {
    if (!streetRes.length) return;
    const tt = +$('#stT').value; paintRange($('#stT'));
    $('#stO').textContent = fmtH(tt) || '0 h';
    // still to check first, by deadline; homes already checked go to the bottom
    streetOrder = streetRes.slice().sort((a, b) => (checked.has(a.h.no) - checked.has(b.h.no)) || (a.dl == null ? 1e9 : a.dl) - (b.dl == null ? 1e9 : b.dl) || (b.h.v ? 1 : 0) - (a.h.v ? 1 : 0));
    const rank = new Map(streetOrder.filter(r => !checked.has(r.h.no) && r.dl != null).map((r, i) => [r.h.no, i + 1]));
    const cell = r => {
      const k = clamp(Math.round(tt / r.o.dt), 0, r.o.n - 1), c = r.o.T[r.k0][k], n = rank.get(r.h.no), done = checked.has(r.h.no);
      const due = r.dl != null && r.dl <= tt;
      return `<button type="button" class="hs${selHouse === r.h.no ? ' sel' : ''}${done ? ' done' : ''}" data-no="${r.h.no}" aria-label="No. ${r.h.no}, ${TN[r.h.type]}, ${esc(r.h.who)}, ${fmtT(c)}${done ? ', checked' : n ? `, number ${n} to check` : ''}">
        ${done ? '<i class="badge ok" aria-hidden="true">✓</i>' : n ? `<i class="badge${due ? ' due' : ''}" aria-hidden="true">${n}</i>` : ''}${houseSvg(r.h.type, PLPlan.tempRGB(c))}<span class="t">${fmtT(c)}</span><span class="tag">No. ${r.h.no}${r.h.tag ? ' · ' + r.h.tag : ''}</span></button>`;
    };
    $('#houses').innerHTML = streetRes.slice(0, 6).map(cell).join('') + '<div class="road" aria-hidden="true"></div>' + streetRes.slice(6, 12).map(cell).join('') + '<div class="road" aria-hidden="true"></div>' + streetRes.slice(12).map(cell).join('');
    $('#checkList').innerHTML = streetOrder.map(r => {
      const done = checked.has(r.h.no);
      const cls = done ? 'done' : r.dl != null && r.dl <= tt ? 'now' : r.dl != null && r.dl <= tt + 6 ? 'soon' : '';
      const when = r.dl == null ? `<span class="when">Safe<small>for ${fmtH(Math.min(72, storm.temp.length - 1))}</small></span>` : r.dl === 0 ? `<span class="when">Now<small>needs power</small></span>` : `<span class="when">${fmtH(r.dl)}<small>below ${band(r.lim)}</small></span>`;
      return `<li class="${cls}${selHouse === r.h.no ? ' sel' : ''}" data-no="${r.h.no}"><label class="cb" title="Mark as checked"><input type="checkbox" data-chk="${r.h.no}"${done ? ' checked' : ''} aria-label="No. ${r.h.no} checked"><span></span></label><span class="who" tabindex="0" data-pick="${r.h.no}"><b>No. ${r.h.no} · ${esc(r.h.who)}</b><small>${TN[r.h.type]}${r.h.v ? ' · ' + VUL[r.h.v] : ''}</small>${selHouse === r.h.no ? `<a href="#sim" data-open="${r.h.no}">Open this home in the simulator</a>` : ''}</span>${when}</li>`;
    }).join('');
    $('#chkCount').textContent = `${checked.size} of ${streetRes.length} checked`;
  }
  $('#stT').addEventListener('input', renderStreet);
  function pickHouse(no) { selHouse = selHouse === no ? null : no; renderStreet(); }
  $('#houses').addEventListener('click', e => { const b = e.target.closest('[data-no]'); if (b) pickHouse(+b.dataset.no); });
  $('#checkList').addEventListener('change', e => {
    const c = e.target.dataset && e.target.dataset.chk; if (!c) return;
    if (e.target.checked) checked.add(+c); else checked.delete(+c);
    saveChecked(); renderStreet();
  });
  $('#checkList').addEventListener('click', e => {
    const a = e.target.closest('[data-open]');
    if (a) {
      e.preventDefault();
      const r = streetRes.find(x => x.h.no === +a.dataset.open);
      Object.assign(st, NOTHING, { home: r.h.type, ad: r.h.p.adults || 0, ol: r.h.p.older || 0, ch: r.h.p.children || 0, ba: r.h.p.babies || 0, med: r.h.v === 'med' ? 1 : 0 });
      st.doors = {}; t = 0; run(); $('#sim').scrollIntoView({ behavior: 'smooth' });
      toast(`No. ${r.h.no}: ${r.h.who.toLowerCase()}, ${TN[r.h.type].toLowerCase()}`);
      return;
    }
    const w = e.target.closest('[data-pick]'); if (w) pickHouse(+w.dataset.pick);
  });
  $('#checkList').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.pick) { e.preventDefault(); pickHouse(+e.target.dataset.pick); } });
  $('#chkReset').addEventListener('click', () => { checked = new Set(); saveChecked(); renderStreet(); });
  // the list as a spreadsheet file, for a dispatcher or a volunteer group
  $('#chkCsv').addEventListener('click', () => {
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [['Order', 'House', 'Household', 'Home', 'Why', 'Check by (hours after power loss)', 'Checked']].concat(streetOrder.map((r, i) => [i + 1, `No. ${r.h.no}`, r.h.who, TN[r.h.type], r.h.v ? VUL[r.h.v] : '', r.dl == null ? 'safe for 72 h' : r.dl === 0 ? 'now' : r.dl.toFixed(1), checked.has(r.h.no) ? 'yes' : 'no']));
    const blob = new Blob([rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'powerless-welfare-checks.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  });

  // ---------- get ready ----------
  const READY = [
    ['In the house', [
      ['co', 'A battery CO alarm near the bedrooms', 'Test it. It is the only warning carbon monoxide gives.', '#helps'],
      ['light', 'Flashlights and spare batteries', 'Safer than candles, which start fires in outages.'],
      ['warm', 'Blankets, hats and sleeping bags for everyone', 'Sleeping warm matters more than the room.'],
      ['room', 'Pick the room you will gather in', 'Small, few windows, a door that shuts. The simulator shows which.', '#sim'],
      ['valve', 'Know where the water shut-off valve is', 'If a frozen pipe bursts, every minute floods more.']
    ]],
    ['Supplies', [
      ['water', 'A gallon (4 L) of water per person per day, for 3 days', 'Frozen pipes and pump failures cut water too.'],
      ['food', 'Food that needs no cooking', 'And a manual can opener.'],
      ['power', 'A charged power bank and a battery radio', 'For news, and to call for help.'],
      ['meds', 'A week of medicines', 'Pharmacies close when roads ice over.']
    ]],
    ['Plans', [
      ['center', 'Find your nearest warming center', 'Cities and counties post them when a storm is coming.'],
      ['medical', 'Tell your power company if someone needs power for medical equipment', 'Ask about their priority list, and plan a backup.'],
      ['gen', 'If you have a generator: a place outdoors, 20 ft from the house', 'Never the garage, even with the door open.', '#helps'],
      ['fuel', 'Keep the car at least half full', 'For getting somewhere warm. Never run it in a garage.'],
      ['neighbors', 'Two neighbors you will check on', 'Especially anyone older or living alone.', '#street']
    ]]
  ];
  let ready = new Set((F.store.get('pl-ready') || '').split(',').filter(Boolean));
  const readyTotal = READY.reduce((n, [, l]) => n + l.length, 0);
  function renderReady() {
    $('#readyList').innerHTML = READY.map(([g, items]) => `<div class="rgroup"><h3>${g}</h3><ul>${items.map(([id, n, s, link]) =>
      `<li class="${ready.has(id) ? 'on' : ''}"><label class="cb"><input type="checkbox" data-ready="${id}"${ready.has(id) ? ' checked' : ''}><span></span></label><span class="rtx"><b>${n}</b><small>${s}${link ? ` <a href="${link}">See why</a>` : ''}</small></span></li>`).join('')}</ul></div>`).join('');
    syncRing();
  }
  function syncRing() {
    const n = ready.size, f = n / readyTotal;
    $('#readyN').textContent = n; $('#readyOf').textContent = `of ${readyTotal}`;
    $('#readyArc').style.strokeDashoffset = (119.4 * (1 - f)).toFixed(1);
    $('#readyRing').setAttribute('aria-label', `${n} of ${readyTotal} ready`);
    $('#readyRing').classList.toggle('full', n === readyTotal);
  }
  $('#readyList').addEventListener('change', e => {
    const id = e.target.dataset && e.target.dataset.ready; if (!id) return;
    if (e.target.checked) ready.add(id); else ready.delete(id);
    e.target.closest('li').classList.toggle('on', e.target.checked);
    F.store.set('pl-ready', [...ready].join(',')); syncRing();
  });
  renderReady();

  // ---------- printable plan ----------
  $('#printBtn').addEventListener('click', () => {
    const ev = res.events, rows = events().filter(e => e.v != null).map(e => `<tr><td>${e.l}</td><td>${e.v === 0 ? 'At once' : 'after ' + fmtH(e.v)}</td><td>${e.n}</td></tr>`).join('');
    const top = [...document.querySelectorAll('#rank li:not(.base):not(.go) .nm')].slice(0, 3).map(n => `<li>${n.childNodes[0].textContent.trim()}</li>`).join('');
    const who = PEOPLE.filter(([k]) => st[k]).map(([k, n, , one]) => `${st[k]} ${st[k] === 1 ? one : n.toLowerCase()}`).join(', ') || 'nobody';
    const leaveBy = ev.bands.moderate != null ? fmtH(Math.max(0, ev.bands.moderate - 2)) : null;
    $('#printPlan').innerHTML = `<h1>Our winter power outage plan</h1>
      <p class="meta">${home.typeName} · ${who} · worked out with Powerless for: ${st.storm === 'live' && live ? 'forecast for ' + esc(live.place) : (ST.PRESETS[st.storm] || ST.PRESETS.texas).name} · printed ${new Date().toLocaleDateString()}</p>
      <h2>If the power goes out in a storm like this</h2><table><tr><th>What happens</th><th>When</th><th>Why it matters</th></tr>${rows || '<tr><td colspan="3">The home stays warm for the whole outage.</td></tr>'}</table>
      <div class="cols"><div><h2>What we will do</h2><ol>${top}<li>Let the taps drip in the kitchen and bathroom</li>${leaveBy ? `<li><b>Leave for somewhere warm within ${leaveBy} of the power going out</b>, before it is dangerously cold</li>` : '<li>Leave if the house gets too cold or anyone feels unwell</li>'}</ol>
      <h2>Where we will go</h2><p>Warming center or warm home:</p><div class="line"></div><div class="line"></div></div>
      <div><h2>Have ready</h2><ul class="tick">${READY.flatMap(([, l]) => l).map(([id, n]) => `<li>${ready.has(id) ? '☑' : '☐'} ${n}</li>`).join('')}${st.med ? '<li>☐ <b>Backup oxygen</b>, and the power company knows someone depends on it</li>' : ''}</ul>
      <h2>Numbers</h2><p>Emergency: <b>${F.emergency()}</b></p><p>Power company outage line:</p><div class="line"></div><p>Neighbor we check on:</p><div class="line"></div></div></div>
      <div class="warn"><b>Carbon monoxide kills.</b> Never run a generator, grill, camp stove or car in the home, garage, basement or near a window. A generator goes at least 6 m (20 ft) outside, exhaust pointing away. Headache, dizziness, feeling sick or sleepy: get everyone outside into fresh air and call ${F.emergency().split(' ')[0]}.</div>`;
    print();
  });

  // ---------- the numbers behind the plan, as a spreadsheet ----------
  $('#csvBtn').addEventListener('click', () => {
    const rooms = home.rooms, head = ['Hour', 'Time', `Outside (°${F.units})`].concat(rooms.map(r => `${r.name} (°${F.units})`), ['Where people are', 'CO there (ppm)', 'Blood CO adult (%)', 'Blood CO child (%)', 'Heat lost (W)']);
    const rows = [head];
    for (let k = 0; k < res.n; k += Math.round(1 / res.dt)) {
      const h = k * res.dt, lost = MD.LOSS_KEYS.reduce((a, key) => a + res.lossW[key][k], 0);
      rows.push([h.toFixed(0), clockLabel(h), toU(res.out[k]).toFixed(1)].concat(rooms.map((r, i) => toU(res.T[i][k]).toFixed(1)),
        [home.rooms[res.occAt[k]].name, res.cWhere[k].toFixed(0), res.cohb[k].toFixed(1), res.cohbChild[k].toFixed(1), lost.toFixed(0)]));
    }
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const blob = new Blob([rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `powerless-${st.home}-${st.storm}.csv`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Hour-by-hour data downloaded');
  });

  // ---------- share, units, toast ----------
  function toast(msg) { let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.textContent = msg; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 1800); }
  $('#shareBtn').addEventListener('click', async () => {
    writeHash();
    try { await navigator.clipboard.writeText(location.href); toast('Link copied: it opens this exact scenario'); }
    catch (e) { prompt('Copy this link', location.href); }
  });
  document.querySelector('.units').addEventListener('click', e => { const b = e.target.closest('[data-u]'); if (b) F.setUnits(b.dataset.u); });
  addEventListener('pl-units', () => { rankKey = ''; heroFacts(); run({ units: true }); });
  function heroFacts() { const el = $('#fOld'); if (el) el.nextElementSibling.textContent = `for a 1950s house to fall below ${band(4.4)} in a polar cold snap (RMI)`; }

  // mobile: a summary bar while the plan is off screen
  const mini = document.createElement('div'); mini.className = 'mini'; mini.innerHTML = '<span class="sw2"></span><span class="tx"></span><a href="#sim">See plan</a>'; document.body.appendChild(mini);
  function updateMini(h) { mini.querySelector('.tx').innerHTML = h.replace(/<[^>]+>/g, ''); const occ = res.rooms.indexOf(res.occ); mini.querySelector('.sw2').style.background = `rgb(${PLPlan.tempRGB(res.T[occ][res.n - 1]).join(',')})`; }
  if ('IntersectionObserver' in window) {
    let stageOn = true, panelOn = false;
    const upd = () => mini.classList.toggle('on', !stageOn && panelOn);
    new IntersectionObserver(es => { stageOn = es[0].isIntersecting; upd(); }).observe($('.planwrap'));
    new IntersectionObserver(es => { panelOn = es[0].isIntersecting; upd(); }).observe($('.panel'));
  }

  // tests from tests/test_model.js
  if (window.PL_TESTS) $('#checkSum').textContent = `${PL_TESTS.filter(c => c.ok).length} of ${PL_TESTS.length} physics checks pass`;
  if (window.PL_TESTS) $('#checks').innerHTML = PL_TESTS.map(c => `<div class="ck"><span class="ok${c.ok ? '' : ' x'}">${c.ok ? '✓' : '✗'}</span><span><b>${esc(c.name)}</b>${esc(c.detail)}</span></div>`).join('');

  // sections ease in as they scroll into view
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const els = document.querySelectorAll('.storyhead, .sgrid, .simhead, .helps h2, .helpgrid, .readyhead, .readygrid, .streethead, .streetgrid, #sciH, .sci article, .checks');
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((el, i) => { el.classList.add('reveal'); el.style.transitionDelay = el.matches('.sci article') ? `${(i % 3) * 80}ms` : ''; io.observe(el); });
  }

  // the moment the power goes out, the first time the plan comes into view
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => { if (es[0].isIntersecting) { io.disconnect(); setTimeout(() => plan.flicker(), 250); } }, { threshold: 0.55 });
    io.observe($('#plan'));
  }

  // ---------- start ----------
  if (matchMedia('(pointer: coarse)').matches) $('.planhint').textContent = 'Tap a room to move everyone there. Tap a door to open or close it.';
  heroFacts();
  if (st.storm === 'live' && st.place) {
    ST.forecast(st.place).then(f => { live = f; run(); }).catch(() => { st.storm = 'texas'; run(); $('#stormNote').textContent = 'The live forecast could not be loaded, so the Texas 2021 storm is shown instead.'; $('#stormNote').classList.add('err'); });
    st.storm = 'texas'; run(); st.storm = 'live';
  } else run();
  // links to sections scroll without touching the address bar, which holds the scenario
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]'); if (!a || e.defaultPrevented) return;
    const id = a.getAttribute('href').slice(1), el = id ? document.getElementById(id) : document.body;
    if (!el) return;
    e.preventDefault();
    (id === 'top' ? document.body : el).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  addEventListener('hashchange', () => { if (!location.hash.includes('=')) return; const n = readHash(); if (JSON.stringify(n) !== JSON.stringify(st)) { st = n; run(); } });
  document.fonts && document.fonts.ready.then(() => { plan.resize(); });
})();
