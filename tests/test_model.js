/* Powerless model tests.  Run:  node tests/test_model.js */
'use strict';
const HM = require('../js/homes.js'), M = require('../js/model.js'), ST = require('../js/storms.js');
let fails = 0, n = 0;
const results = [];
const ok = (c, name, detail) => { n++; if (!c) fails++; results.push({ name, detail, ok: !!c }); console.log(`${c ? 'PASS' : 'FAIL'}  ${name}: ${detail}`); };
const flat = (T, hours, wind) => ({ temp: Array(hours + 1).fill(T), wind: Array(hours + 1).fill(wind || 0), groundC: 12 });
// a one-room "home" for exact checks
function box(vol, opts) {
  const area = vol / 2.5;
  const room = Object.assign({ id: 'room', name: 'Room', x: 0, y: 0, w: Math.sqrt(area), h: Math.sqrt(area), area, vol, ext: 0, winArea: 0, uaWall: 0, uaWin: 0, uaRoof: 0, uaFloor: 0, uaParty: 0, achRef: 0, floorTo: 'ground' }, opts || {});
  return { T: { mass: 1, winU: 2, wallU: 0.5, ach50: 0 }, rooms: [room], links: [], H: 2.5, hasNeighbours: false };
}

// 1. Energy: a sealed, perfectly insulated room gains exactly what a heater puts in
{
  const home = box(50), o = M.simulate(home, flat(0, 10), { startC: 20, people: {}, candles: 10, occupied: 'room', hours: 10 });
  const added = o.heatJ - o.heat0, expected = 10 * 80 * 10 * 3600;
  ok(Math.abs(added / expected - 1) < 0.002, 'Energy is conserved', `10 candles for 10 h add ${(added / 1e6).toFixed(3)} MJ to a sealed room, expected ${(expected / 1e6).toFixed(3)} MJ`);
}
// 2. Cooling: one room with no mass coupling follows Newton's law of cooling
{
  const home = box(50, { uaWall: 40 }), o = M.simulate(home, flat(-10, 48), { startC: 20, people: {}, occupied: 'room', hours: 48, massPerM2: 1 });
  const C = 1206 * 50 + 9e3 * 20, tau = C / 40 / 3600, t = 6, exact = -10 + 30 * Math.exp(-t / tau);
  const got = o.T[0][Math.round(t / o.dt)];
  ok(Math.abs(got - exact) < 0.15, "Newton's law of cooling", `after ${t} h: ${got.toFixed(2)} °C, exact ${exact.toFixed(2)} °C`);
}
// 3. Calibration against RMI hours of safety (whole-house average below 40 °F, Duluth storm)
{
  const storm = ST.PRESETS.duluth.build(), target = { old: 8, mid: 23, code: 45 }, got = {};
  for (const t of Object.keys(target)) {
    const o = M.simulate(HM.buildHome(t), storm, { startC: 21.1, people: {}, occupied: 'living', hours: 168 });
    got[t] = null; for (let k = 0; k < o.n; k++) if (o.avg[k] < 4.4) { got[t] = k * o.dt; break; }
  }
  const worst = Math.max(...Object.keys(target).map(t => Math.abs(got[t] / target[t] - 1)));
  ok(worst < 0.25 && got.old < got.mid && got.mid < got.code, 'Hours of safety match RMI within 25%',
    `1950s ${got.old.toFixed(1)} h (RMI 8), 1980s ${got.mid.toFixed(1)} h (RMI 23), 2009 code ${got.code.toFixed(1)} h (RMI 45)`);
}
// 4. Carbon monoxide: a single sealed room reaches the exact mass balance
{
  const home = box(19), o = M.simulate(home, flat(0, 3), { startC: 20, people: {}, occupied: 'room', grill: true, hours: 3 });
  const ppm2h = o.C[0][Math.round(2 / o.dt)], exact = M.SRC.grill * 2 * 0.858 / 1000 / 19 * 1e6;
  ok(Math.abs(ppm2h - exact) / exact < 0.01, 'CO mass balance', `${ppm2h.toFixed(0)} ppm after 2 h in a sealed 19 m³ room, exact ${exact.toFixed(0)} ppm`);
}
// 5. BfR/BAM test: 800 g of charcoal in a 19 m³ room gave more than 3,000 ppm after two hours
{
  const home = box(19, { achRef: 0.5 }), o = M.simulate(home, flat(0, 3), { startC: 20, people: {}, occupied: 'room', grill: true, hours: 3 });
  const ppm = o.C[0][Math.round(2 / o.dt)];
  ok(ppm > 3000, 'Charcoal grill matches the BfR/BAM room test', `${ppm.toFixed(0)} ppm after 2 h with half an air change per hour (measured: over 3,000 ppm)`);
}
// 6. Blood: 35 ppm for 8 hours keeps a resting adult near 5% COHb (the basis of the NIOSH 35 ppm limit)
{
  let c = 0.208 * 0.005; for (let m = 0; m < 480; m += 0.5) c = M.cfkStep(c, 35, 0.5, 'adult');
  const pct = c / 0.208 * 100;
  ok(pct > 3.5 && pct < 6.5, 'Coburn-Forster-Kane uptake', `${pct.toFixed(1)}% COHb after 8 h at 35 ppm (about 5% expected)`);
}
// 7. Physics that must hold in the full home
{
  const storm = ST.PRESETS.texas.build(), home = HM.buildHome('mid');
  const base = M.simulate(home, storm, { startC: 21, people: { adults: 2, older: 1 }, occupied: 'living', hours: 80 });
  const gather = M.simulate(home, storm, { startC: 21, people: { adults: 2, older: 1 }, occupied: 'bed2', gather: true, coverWindows: true, hours: 80 });
  const b = base.events.bands.mild, g = gather.events.bands.mild;
  ok((g == null ? 999 : g) > b, 'Gathering in a small room with covered windows buys time', `below 60 °F after ${b.toFixed(1)} h; gathered: ${g == null ? 'never in 80 h' : g.toFixed(1) + ' h'}`);
  const gen = M.simulate(home, storm, { startC: 21, people: { adults: 2 }, occupied: 'living', genGarage: 'closed', hours: 24 });
  ok(gen.events.alarm != null && gen.events.alarm < 6 && gen.events.peakCO > 150, 'A generator in the attached garage reaches the living room',
    `CO alarm by ${gen.events.alarm == null ? 'never' : gen.events.alarm.toFixed(1) + ' h'}, peak ${gen.events.peakCO.toFixed(0)} ppm, peak COHb ${gen.events.peakCohb.toFixed(0)}%`);
  const low = M.simulate(home, storm, { startC: 21, people: { adults: 2 }, occupied: 'living', genGarage: 'closed', lowCO: true, hours: 24 });
  ok(low.events.peakCO < gen.events.peakCO * 0.4, 'A low-CO generator cuts the exposure', `peak ${low.events.peakCO.toFixed(0)} ppm against ${gen.events.peakCO.toFixed(0)} ppm`);
}
// 8. The heat budget closes: what the heated rooms lost to each path, minus what people and candles gave,
//    equals the drop in heat stored in their air and walls
{
  const storm = ST.PRESETS.texas.build(), home = HM.buildHome('old');
  const o = M.simulate(home, storm, { startC: 21, people: { adults: 2, children: 1 }, occupied: 'living', candles: 2, hours: 48 });
  const lost = Object.values(o.lossJ).reduce((a, b) => a + b, 0), drop = o.heated0 - o.heatedJ, net = lost - o.gainJ;
  ok(Math.abs(drop - net) / lost < 0.01, 'The heat budget closes', `stored heat fell by ${(drop / 1e6).toFixed(1)} MJ; losses minus gains ${(net / 1e6).toFixed(1)} MJ (${(100 * Math.abs(drop - net) / lost).toFixed(2)}% apart)`);
}
// 9. A choice made later changes nothing before it is made, and a choice planned for hour 0 is the same as making it from the start
{
  const storm = ST.PRESETS.texas.build(), home = HM.buildHome('mid'), base = { startC: 21, people: { adults: 2 }, occupied: 'living', hours: 30 };
  const a = M.simulate(home, storm, Object.assign({}, base, { occupied: 'bed1', gather: true, coverWindows: true }));
  const b = M.simulate(home, storm, Object.assign({}, base, { plan: [{ at: 0, set: { occupied: 'bed1', gather: true, coverWindows: true } }] }));
  const c = M.simulate(home, storm, Object.assign({}, base, { plan: [{ at: 8, set: { coverWindows: true, blockDrafts: true } }] }));
  const d = M.simulate(home, storm, base);
  let same = 0, before = 0; const k8 = Math.round(8 / d.dt);
  for (let k = 0; k < a.n; k++) same = Math.max(same, Math.abs(a.where[k] - b.where[k]));
  for (let k = 0; k < k8; k++) before = Math.max(before, Math.abs(c.where[k] - d.where[k]));
  const after = c.where[a.n - 1] - d.where[a.n - 1];
  ok(same === 0 && before === 0 && after > 0.2, 'Choices take effect when they are made',
    `identical before hour 8 (largest gap ${before.toFixed(3)} °C), ${after.toFixed(1)} °C warmer by hour 30 after covering windows and blocking drafts`);
}
// 10. The likely range moves the right way: a leakier, lighter, less insulated version of the same home
//     cools faster, a tighter, heavier, better insulated one cools slower
{
  const storm = ST.PRESETS.texas.build(), home = HM.buildHome('mid'), sc = { startC: 21, people: { adults: 2 }, occupied: 'living', hours: 72 };
  const mid = M.simulate(home, storm, sc).events.bands.moderate;
  const worse = M.simulate(home, storm, Object.assign({ vary: { inf: 1.45, mass: 0.8, ua: 1.2 } }, sc)).events.bands.moderate;
  const better = M.simulate(home, storm, Object.assign({ vary: { inf: 0.7, mass: 1.25, ua: 0.85 } }, sc)).events.bands.moderate;
  const b = better == null ? 72 : better;
  ok(worse < mid && mid < b, 'The likely range brackets the typical home', `below 50 °F after ${worse.toFixed(1)} h (leaky, light) / ${mid.toFixed(1)} h (typical) / ${better == null ? 'not in 72 h' : better.toFixed(1) + ' h'} (tight, heavy)`);
}
console.log(`\n${n - fails} of ${n} checks passed.`);
require('fs').writeFileSync(require('path').join(__dirname, '..', 'js', 'tests-results.js'),
  '/* Generated by tests/test_model.js. Do not edit. */\n(typeof self !== "undefined" ? self : globalThis).PL_TESTS = ' + JSON.stringify(results) + ';\n');
process.exit(fails ? 1 : 0);
