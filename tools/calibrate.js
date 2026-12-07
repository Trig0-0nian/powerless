/* Finds the one shared heat-storage constant that best matches RMI's hours of safety (40 °F, Duluth storm). */
const HM = require('../js/homes.js'), M = require('../js/model.js'), ST = require('../js/storms.js');
const storm = ST.PRESETS.duluth.build();
const target = { old: 8, mid: 23, code: 45 };
function hoursTo(type, mass) {
  const home = HM.buildHome(type);
  const o = M.simulate(home, storm, { startC: 21.1, people: {}, occupied: 'living', hours: 168, massPerM2: mass });
  for (let k = 0; k < o.n; k++) if (o.avg[k] < 4.4) return k * o.dt;
  return Infinity;
}
let best = null;
for (let m = 20e3; m <= 500e3; m += 5e3) {
  const h = Object.fromEntries(Object.keys(target).map(t => [t, hoursTo(t, m)]));
  const err = Object.keys(target).reduce((s, t) => s + Math.log(h[t] / target[t]) ** 2, 0);
  if (!best || err < best.err) best = { m, err, h };
}
console.log('best mass per m2', best.m, 'hours', JSON.stringify(best.h), 'passive', hoursTo('passive', best.m), 'apartment', hoursTo('apartment', best.m), 'mobile', hoursTo('mobile', best.m));
