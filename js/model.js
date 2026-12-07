/*
 * Powerless - model.js
 * What happens inside a home when the heating stops in a winter storm.
 *
 * Heat: every room has two heat stores, its air (with light furniture) and its "mass" (walls, floor,
 * contents), joined by surface heat transfer. The air loses heat through walls, windows, roof and floor,
 * through air leaking in from outdoors (more with wind and with a bigger indoor-outdoor difference), and
 * trades heat with neighbouring rooms through walls and open doorways. People, candles and heaters add heat.
 *
 * Carbon monoxide: each room is well mixed. CO enters from a source, moves between rooms with the air that
 * flows through doorways and gaps, and leaves with the air leaking outdoors.
 *
 * In the blood: the Coburn-Forster-Kane equation turns the CO a person breathes into %COHb.
 * Everything is SI internally: °C, metres, watts, seconds.
 */
(function (root) {
  'use strict';
  const RHO_CP = 1.2 * 1006;       // J/(m³K) for air
  const G = 9.81;
  const CO_L_PER_G = 0.858;        // litres of CO per gram at 20 °C
  const CS = 0.000145, CW = 0.000174, F_REF = Math.sqrt(CS * 20 + CW * 16); // LBL stack and wind coefficients
  const MASS_PER_M2 = 205e3;       // J/K per m² floor (slab, walls, contents): the one shared constant, fitted by tools/calibrate.js
  const LIGHT_PER_M2 = 9e3;        // furniture and light contents in the air node
  const H_IN = 30;                 // W/K per m² floor between air and mass: about 4 m² of walls, ceiling, floor and furniture per m² of floor, at 7.5 W/m²K
  const WARM_GROUND = 12;          // °C, soil just under the floor of a house that was heated before the outage

  // CO sources (g/h) and heat (W). Sources on the method page.
  const SRC = {
    genStock: 600,   // carbureted portable generator, no emission controls (NIST/CPSC: around 500 g/h and up)
    genLow: 150,     // generator meeting the proposed low-CO limit for a one-cylinder engine
    grill: 60        // 800 g of charcoal over about 3 hours (BfR/BAM indoor test, see method page)
  };
  const GAIN = { adult: 75, older: 65, child: 55, baby: 25, candle: 80, heater: 1500, grill: 2000, engine: 3000 };

  // %COHb in the blood, Coburn-Forster-Kane (CFK). State in mL CO per mL blood. dtMin in minutes.
  const CAP = 0.208; // mL O2 (or CO) per mL blood for haemoglobin 15 g/dL
  function cfkStep(cohb, ppm, dtMin, kind) {
    const child = kind === 'child';
    const Vb = child ? 2000 : 5500, DL = child ? 14 : 30, VA = child ? 3800 : 6000, PL = 713, M = 218, PcO2 = 100, Vco = child ? 0.003 : 0.007;
    const B = 1 / DL + PL / VA, PI = ppm * 1e-6 * PL;
    const o2 = Math.max(0.02, CAP - cohb);
    const d = Vco / Vb + PI / (B * Vb) - cohb * PcO2 / (M * o2 * B * Vb);
    return Math.max(0, cohb + d * dtMin);
  }

  /*
   * scenario: { startC, people: {adults, older, children, babies}, occupied (room id), gather, closeAll,
   *   coverWindows, blockDrafts, candles, heaterGen, dripTaps, genGarage: 'off'|'closed'|'open', lowCO,
   *   grill, leaveAt (h or null), doors: { "a|b": bool open }, hours,
   *   plan: [{ at: hours, set: { ...any of the above } }]   choices made later in the outage }
   * storm: { temp: [°C per hour], wind: [m/s per hour], groundC }
   */
  const LOSS_KEYS = ['walls', 'windows', 'roof', 'floor', 'air', 'neighbours', 'garage']; // order matters: see lw below
  function simulate(home, storm, sc0) {
    const rooms = home.rooms, n = rooms.length, idx = Object.fromEntries(rooms.map((r, i) => [r.id, i]));
    let sc = Object.assign({}, sc0);
    const plan = (sc0.plan || []).filter(a => a && isFinite(a.at)).slice().sort((a, b) => a.at - b.at);
    const hours = Math.min(sc.hours || 96, storm.temp.length - 1);
    const dt = 30, steps = Math.round(hours * 3600 / dt), every = 10; // 30-second steps, sampled every 5 minutes
    const p = sc.people || { adults: 2 };
    const peopleW = (p.adults || 0) * GAIN.adult + (p.older || 0) * GAIN.older + (p.children || 0) * GAIN.child + (p.babies || 0) * GAIN.baby;
    const T = new Float64Array(n).fill(sc.startC), Tm = new Float64Array(n).fill(sc.startC), C = new Float64Array(n);
    // sc.vary scales what is least certain about a real home: air leakage, stored heat, insulation (for ranges)
    const V = sc0.vary || {}, vInf = V.inf || 1, vMass = V.mass || 1, vUA = V.ua || 1;
    const capA = rooms.map(r => RHO_CP * r.vol + LIGHT_PER_M2 * r.area), capM = rooms.map(r => (sc.massPerM2 || MASS_PER_M2) * home.T.mass * r.area * vMass);
    const uaW = rooms.map(r => (r.garage ? r.uaWall : r.uaWall * vUA)), uaR = rooms.map(r => (r.garage ? r.uaRoof : r.uaRoof * vUA)), uaF = rooms.map(r => (r.garage ? r.uaFloor : r.uaFloor * vUA));
    const hM = rooms.map(r => H_IN * r.area);
    rooms.forEach((r, i) => { if (r.garage) { T[i] = Tm[i] = Math.min(sc.startC, Math.max(storm.temp[0] + 6, 4)); } });
    // neighbours (rest of an apartment block): one big, slowly cooling store
    let Tn = sc.startC;
    const capN = 6 * rooms.reduce((s, r, i) => s + capA[i] + capM[i], 0);
    const uaN = 2.5 * rooms.reduce((s, r) => s + r.uaWall + r.uaWin, 0);
    const garageIdx = rooms.findIndex(r => r.garage);
    // links between rooms: wall conduction plus air flow through the door (open or closed)
    const links = home.links.map(l => {
      const a = idx[l.a], b = idx[l.b];
      const garageLink = rooms[a].garage || rooms[b].garage;
      // air leaking past the garage door scales with how airtight the house is (0.012 m³/s for a 1980s house)
      const gLeak = Math.min(0.02, Math.max(0.0015, 0.012 * home.T.ach50 / 8));
      return { a, b, key: `${l.a}|${l.b}`, l, garageLink, door: l.door, open: false, ua: 0, width: l.door ? l.door.width : 0, leak: garageLink ? gLeak : (l.door ? 0.005 : 0.001) };
    });
    // for each room, the links that touch it and the room on the other side (saves scanning every link)
    const adj = rooms.map((r, i) => links.map((L, q) => (L.a === i ? [q, L.b] : L.b === i ? [q, L.a] : null)).filter(Boolean));
    // everything that depends on the choices; worked out again whenever a planned choice comes due
    let occ, winUA, achMul, gen, genRate, freeze;
    // a generator runs 12 hours in every 24 from the hour it is started; a grill burns 3 hours in every 24
    let genStart = null, grillStart = null;
    const phases = [];
    function configure(hr) {
      occ = idx[sc.occupied] != null && !rooms[idx[sc.occupied]].garage ? idx[sc.occupied] : idx.living;
      for (const L of links) {
        let open = L.door ? L.door.open : false;
        if (L.door && L.garageLink) open = false;                                   // the door to the garage stays shut
        if (L.door && sc.closeAll) open = false;
        if (L.door && sc.gather && (L.a === occ || L.b === occ)) open = false;
        if (sc.doors && L.key in sc.doors && !L.garageLink) open = !!sc.doors[L.key];
        L.open = open;
        const dA = L.door ? L.door.width * 2.0 : 0;
        // walls between rooms are plain partitions; the wall to the garage is insulated like an outside wall
        L.ua = (L.garageLink ? home.T.wallU : 2.0) * Math.max(0, L.l.shared * home.H - dA) + (L.door && !open ? 2.5 * dA : 0);
      }
      // windows: a blanket over the glass adds about R 0.35 m²K/W
      winUA = rooms.map(r => (sc.coverWindows && !r.garage && r.uaWin > 0 ? r.winArea / (1 / (home.T.winU * vUA) + 0.35) : r.uaWin * vUA));
      achMul = (sc.blockDrafts ? 0.8 : 1) * (sc.coverWindows ? 0.92 : 1);
      gen = !!(sc.genGarage && sc.genGarage !== 'off' && garageIdx >= 0);
      const runs = gen || !!sc.heaterGen;
      if (runs && genStart == null) genStart = hr; else if (!runs) genStart = null;
      if (sc.grill && grillStart == null) grillStart = hr; else if (!sc.grill) grillStart = null;
      genRate = sc.lowCO ? SRC.genLow : SRC.genStock;
      freeze = sc.dripTaps ? -3 : 0;
      phases.push({ at: hr, occ: rooms[occ].id, doors: Object.fromEntries(links.filter(L => L.door).map(L => [L.key, L.open])),
        gather: !!sc.gather, closeAll: !!sc.closeAll, coverWindows: !!sc.coverWindows, blockDrafts: !!sc.blockDrafts, candles: sc.candles || 0,
        heaterGen: !!sc.heaterGen, dripTaps: !!sc.dripTaps, genGarage: gen ? sc.genGarage : 'off', lowCO: !!sc.lowCO, grill: !!sc.grill, leaveAt: sc.leaveAt == null ? null : sc.leaveAt });
    }
    configure(0);
    let pi = 0;
    while (pi < plan.length && plan[pi].at <= 0) { Object.assign(sc, plan[pi].set); pi++; phases.length = 0; genStart = grillStart = null; configure(0); }

    const nS = Math.floor(steps / every) + 1;
    const out = {
      dt: every * dt / 3600, n: nS, rooms: rooms.map(r => r.id), occ: rooms[occ].id,
      T: rooms.map(() => new Float32Array(nS)), C: rooms.map(() => new Float32Array(nS)),
      out: new Float32Array(nS), avg: new Float32Array(nS), cohb: new Float32Array(nS), cohbChild: new Float32Array(nS), present: new Uint8Array(nS),
      occAt: new Uint8Array(nS), where: new Float32Array(nS), cWhere: new Float32Array(nS), frz: new Float32Array(nS),
      genOn: new Uint8Array(nS), grillOn: new Uint8Array(nS),
      lossW: Object.fromEntries(LOSS_KEYS.map(k => [k, new Float32Array(nS)])), gainW: new Float32Array(nS),
      lossJ: Object.fromEntries(LOSS_KEYS.map(k => [k, 0])), gainJ: 0
    };
    let cohb = CAP * 0.005, cohbC = CAP * 0.005;
    const lossArr = LOSS_KEYS.map(key => out.lossW[key]);
    const Q = new Float64Array(links.length), Tnew = new Float64Array(n), gain = new Float64Array(n);
    const inflowC = new Float64Array(n), outQ = new Float64Array(n), src = new Float64Array(n), Cold = new Float64Array(n);
    const heatedArea = rooms.reduce((s, r) => s + (r.garage ? 0 : r.area), 0);
    // heat flows by path (W), in LOSS_KEYS order: walls, windows, roof, floor, air, neighbours, garage
    const lw = new Float64Array(7), lj = new Float64Array(7);
    for (let s = 0; s <= steps; s++) {
      const t = s * dt, hr = t / 3600, h0 = Math.floor(hr), f = hr - h0;
      // a choice made at this hour takes effect now
      let changed = false;
      while (pi < plan.length && plan[pi].at <= hr + 1e-9) { Object.assign(sc, plan[pi].set); pi++; changed = true; }
      if (changed) configure(hr);
      const To = storm.temp[h0] + (storm.temp[Math.min(h0 + 1, storm.temp.length - 1)] - storm.temp[h0]) * f;
      const U = storm.wind[h0] + (storm.wind[Math.min(h0 + 1, storm.wind.length - 1)] - storm.wind[h0]) * f;
      const present = sc.leaveAt == null || hr < sc.leaveAt;
      const genOn = genStart != null && (hr - genStart) % 24 < 12, grillOn = grillStart != null && (hr - grillStart) % 24 < 3;
      gain.fill(0); src.fill(0);
      // nobody runs a heater, a grill or a generator in a home they have left
      if (present) gain[occ] += peopleW + (sc.candles || 0) * GAIN.candle;
      if (sc.heaterGen && genOn && present) gain[occ] += GAIN.heater;
      if (grillOn && present) { gain[occ] += GAIN.grill; src[occ] += SRC.grill; }
      if (gen && genOn && present) { gain[garageIdx] += GAIN.engine; src[garageIdx] += genRate; gain[occ] += GAIN.heater; }
      if (s % every === 0) {
        const k = s / every;
        let av = 0;
        for (let i = 0; i < n; i++) { out.T[i][k] = T[i]; out.C[i][k] = C[i]; if (!rooms[i].garage) av += T[i] * rooms[i].area; }
        out.out[k] = To; out.avg[k] = av / heatedArea; out.cohb[k] = cohb / CAP * 100; out.cohbChild[k] = cohbC / CAP * 100; out.present[k] = present ? 1 : 0;
        out.occAt[k] = occ; out.where[k] = T[occ]; out.cWhere[k] = C[occ]; out.frz[k] = freeze;
        out.genOn[k] = genOn && present ? 1 : 0; out.grillOn[k] = grillOn && present ? 1 : 0;
        if (k > 0) for (let q = 0; q < 7; q++) lossArr[q][k] = lw[q];
        let g = 0; for (let i = 0; i < n; i++) if (!rooms[i].garage) g += gain[i];
        out.gainW[k] = g;
      }
      if (s === steps) break;
      // flows through doorways: buoyancy-driven exchange, never below a little mixing from people moving
      for (let q = 0; q < links.length; q++) {
        const L = links[q];
        if (L.door && L.open) {
          const dT = Math.abs(T[L.a] - T[L.b]);
          Q[q] = Math.max(0.03, (0.6 / 3) * L.width * 2.0 * Math.sqrt(G * 2.0 * dT / 283));
        } else Q[q] = L.leak;
      }
      lw.fill(0);
      // heat: every air node solved implicitly with its mass, then the mass nodes
      for (let i = 0; i < n; i++) {
        const r = rooms[i];
        let ach = r.achRef * vInf * Math.sqrt(CS * Math.abs(T[i] - To) + CW * U * U) / F_REF;
        if (r.garage) ach = sc.genGarage === 'open' && gen ? 8 : r.achRef;
        else ach *= achMul;
        const qInf = ach * r.vol / 3600;
        // soil under a house that was heated stays near 12 °C for days; a garage sits on colder ground
        const ground = r.floorTo === 'outdoor' ? To : r.floorTo === 'neighbours' ? Tn : r.garage ? storm.groundC : WARM_GROUND;
        // air and mass are solved together (implicitly): the mass acts on the air through an effective
        // conductance hE, which keeps the heat that leaves the air equal to the heat the mass takes up
        const hE = hM[i] * capM[i] / (capM[i] + dt * hM[i]);
        const party = r.uaParty || 0, Gair = RHO_CP * qInf;
        let G0 = uaW[i] + winUA[i] + uaR[i] + Gair, Gsum = G0 + hE + party + uaF[i];
        let rhs = G0 * To + hE * Tm[i] + party * Tn + uaF[i] * ground + gain[i];
        let toGarage = 0;
        const ai = adj[i];
        for (let m = 0; m < ai.length; m++) {
          const q = ai[m][0], j = ai[m][1], Gl = links[q].ua + RHO_CP * Q[q];
          Gsum += Gl; rhs += Gl * T[j];
          if (j === garageIdx) toGarage += Gl;
        }
        const Ti = (capA[i] * T[i] + dt * rhs) / (capA[i] + dt * Gsum);
        Tnew[i] = Ti; outQ[i] = qInf;
        // where the heat of the heated rooms goes (W), for the "where your heat goes" diagram
        if (!r.garage) {
          lw[0] += uaW[i] * (Ti - To); lw[1] += winUA[i] * (Ti - To); lw[2] += uaR[i] * (Ti - To);
          lw[3] += uaF[i] * (Ti - ground); lw[4] += Gair * (Ti - To); lw[5] += party * (Ti - Tn);
          if (toGarage) lw[6] += toGarage * (Ti - T[garageIdx]);
        }
      }
      for (let q = 0; q < 7; q++) lj[q] += lw[q] * dt;
      for (let i = 0; i < n; i++) if (!rooms[i].garage) out.gainJ += gain[i] * dt;
      for (let i = 0; i < n; i++) { T[i] = Tnew[i]; Tm[i] = (capM[i] * Tm[i] + dt * hM[i] * T[i]) / (capM[i] + dt * hM[i]); }
      if (home.hasNeighbours) {
        let gIn = 0; for (let i = 0; i < n; i++) gIn += (rooms[i].uaParty || 0) * (T[i] - Tn);
        Tn += dt * (uaN * (To - Tn) + gIn) / capN;
      }
      // carbon monoxide (ppm): semi-implicit mass balance per room
      inflowC.fill(0);
      Cold.set(C);
      for (let q = 0; q < links.length; q++) { const L = links[q]; inflowC[L.a] += Q[q] * Cold[L.b]; inflowC[L.b] += Q[q] * Cold[L.a]; }
      for (let i = 0; i < n; i++) {
        let qOut = outQ[i];
        const ai = adj[i];
        for (let m = 0; m < ai.length; m++) qOut += Q[ai[m][0]];
        const S = src[i] * CO_L_PER_G / 1000 / 3600 * 1e6; // m³/s of CO, times 1e6 for ppm
        C[i] = (rooms[i].vol * Cold[i] + dt * (S + inflowC[i])) / (rooms[i].vol + dt * qOut);
      }
      if (present) { cohb = cfkStep(cohb, C[occ], dt / 60, 'adult'); cohbC = cfkStep(cohbC, C[occ], dt / 60, 'child'); }
      else { cohb = cfkStep(cohb, 0, dt / 60, 'adult'); cohbC = cfkStep(cohbC, 0, dt / 60, 'child'); }
    }
    // the first sample has no flows yet: copy the second
    if (nS > 1) for (let q = 0; q < 7; q++) lossArr[q][0] = lossArr[q][1];
    LOSS_KEYS.forEach((key, q) => { out.lossJ[key] = lj[q]; });
    out.heatJ = rooms.reduce((a, r, i) => a + capA[i] * T[i] + capM[i] * Tm[i], 0); // stored heat at the end (J, from 0 °C)
    out.heat0 = rooms.reduce((a, r, i) => a + (capA[i] + capM[i]) * (r.garage ? 0 : sc0.startC), 0);
    out.heatedJ = rooms.reduce((a, r, i) => a + (r.garage ? 0 : capA[i] * T[i] + capM[i] * Tm[i]), 0);
    out.heated0 = rooms.reduce((a, r, i) => a + (r.garage ? 0 : (capA[i] + capM[i]) * sc0.startC), 0);
    out.phases = phases;
    out.doors = phases[phases.length - 1].doors;
    out.freezeAt = freeze;
    out.events = events(out, home);
    return out;
  }
  // the choices in force at hour h
  function phaseAt(o, h) { let ph = o.phases[0]; for (const x of o.phases) if (x.at <= h + 1e-9) ph = x; return ph; }

  // thresholds in the room where people are (°C): RMI cold-stress bands and the WHO 18 °C minimum
  const BANDS = [
    { c: 18, key: 'who', label: 'Below 18 °C (64 °F)', note: 'WHO minimum for a healthy home; older people and babies are at risk' },
    { c: 15.6, key: 'mild', label: 'Below 15.5 °C (60 °F)', note: 'Mild cold stress' },
    { c: 10, key: 'moderate', label: 'Below 10 °C (50 °F)', note: 'Moderate cold stress' },
    { c: 4.4, key: 'severe', label: 'Below 4.4 °C (40 °F)', note: 'Severe cold stress' }
  ];
  function firstBelow(arr, v, dt) { for (let k = 0; k < arr.length; k++) if (arr[k] < v) return k * dt; return null; }
  function events(o, home) {
    const dt = o.dt, ev = { bands: {}, pipes: [], alarm: null, cohb: {} };
    for (const b of BANDS) ev.bands[b.key] = firstBelow(o.where, b.c, dt);
    home.rooms.forEach((r, i) => {
      if (!r.pipes) return;
      let risk = null, fr = null;
      for (let k = 0; k < o.n; k++) { if (risk == null && o.T[i][k] < 2) risk = k * dt; if (o.T[i][k] < o.frz[k]) { fr = k * dt; break; } }
      ev.pipes.push({ room: r.id, name: r.name, risk, freeze: fr });
    });
    const pf = ev.pipes.map(p => p.freeze).filter(x => x != null);
    ev.pipeFreeze = pf.length ? Math.min(...pf) : null;
    // a CO alarm (UL 2034, latest allowed response): 70 ppm for 240 min, 150 for 50 min, 400 for 15 min
    const rules = [[400, 15], [150, 50], [70, 240]];
    const run = rules.map(() => 0);
    for (let k = 0; k < o.n && ev.alarm == null; k++) {
      if (!o.present[k]) { run.fill(0); continue; }
      rules.forEach(([ppm, min], q) => { run[q] = o.cWhere[k] >= ppm ? run[q] + dt * 60 : 0; if (run[q] >= min && ev.alarm == null) ev.alarm = k * dt; });
    }
    let peak = 0; for (let k = 0; k < o.n; k++) if (o.present[k]) peak = Math.max(peak, o.cWhere[k]);
    ev.peakCO = peak;
    for (const v of [10, 20, 30, 50]) { let t = null; for (let k = 0; k < o.n; k++) if (Math.max(o.cohb[k], o.cohbChild[k]) >= v) { t = k * dt; break; } ev.cohb[v] = t; }
    let mx = 0; for (let k = 0; k < o.n; k++) mx = Math.max(mx, o.cohb[k], o.cohbChild[k]);
    ev.peakCohb = mx;
    // hours spent at home below 10 °C, and the coldest it got where people were
    let cold = 0, low = Infinity;
    for (let k = 1; k < o.n; k++) if (o.present[k]) { if (o.where[k] < 10) cold += dt; low = Math.min(low, o.where[k]); }
    ev.coldHours = cold; ev.lowest = low === Infinity ? null : low;
    return ev;
  }

  root.PLModel = { simulate, phaseAt, cfkStep, BANDS, SRC, GAIN, MASS_PER_M2, LOSS_KEYS };
  if (typeof module !== 'undefined') module.exports = root.PLModel;
})(typeof self !== 'undefined' ? self : globalThis);
