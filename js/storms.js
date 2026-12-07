/*
 * Powerless - storms.js
 * Outdoor temperature and wind, hour by hour from the moment the power goes out.
 * Built-in storms work offline. A live forecast for any town comes from Open-Meteo (free, no key).
 */
(function (root) {
  'use strict';
  const FtoC = f => (f - 32) * 5 / 9;
  // smooth curve through a list of [hour, °C] turning points (half a cosine between each pair)
  function through(points, hours) {
    const out = [];
    for (let h = 0; h <= hours; h++) {
      let k = 0; while (k < points.length - 2 && points[k + 1][0] < h) k++;
      const [h0, a] = points[k], [h1, b] = points[k + 1], f = Math.max(0, Math.min(1, (h - h0) / (h1 - h0)));
      out.push(+(a + (b - a) * (1 - Math.cos(Math.PI * f)) / 2).toFixed(2));
    }
    return out;
  }
  const PRESETS = {
    duluth: {
      name: 'Polar cold snap (RMI test storm, Duluth)', short: 'Polar cold snap', place: 'Duluth, Minnesota',
      note: 'The scenario Rocky Mountain Institute used for its "hours of safety" study: outdoor temperature falling from 5 °F to −25 °F over seven days.',
      build() {
        const temp = [], wind = [];
        for (let h = 0; h <= 168; h++) { temp.push(+FtoC(5 - 30 * h / 168).toFixed(2)); wind.push(4.5); }
        return { temp, wind, groundC: 4, startLabel: 'Hour 0' };
      }
    },
    texas: {
      name: 'Texas freeze, February 2021 (Austin)', short: 'Texas freeze 2021', place: 'Austin, Texas',
      note: 'Starts at 1 am on 15 February 2021, when rolling blackouts began. Built from Austin\'s reported daily highs and lows (14 to 18 Feb, record low 6 °F on the 16th); the two figures not published for the 15th and 17th are interpolated.',
      build() {
        // hours from 01:00 on 15 Feb: lows at 07:00, highs at 15:00
        const pts = [[-10, FtoC(31)], [6, FtoC(10)], [14, FtoC(23)], [30, FtoC(6)], [38, FtoC(27)], [54, FtoC(16.5)], [62, FtoC(29.5)], [78, FtoC(27)], [86, FtoC(32)]];
        const temp = through(pts, 86), wind = temp.map(() => 5);
        return { temp, wind, groundC: 12, startDate: '2021-02-15T01:00', tz: -6 };
      }
    },
    quebec: {
      name: 'Ice storm, Quebec, January 1998 (Montréal)', short: 'Quebec ice storm 1998', place: 'Montréal, Canada',
      note: 'Starts at 7 pm on 6 January 1998, the day 700,000 Hydro-Québec customers lost power; some homes south of Montréal waited weeks. Built from Montréal\'s daily highs and lows recorded by Environment and Climate Change Canada, 6 to 14 January.',
      build() {
        // hours from 19:00 on 6 Jan: lows at 07:00, highs at 15:00 (°C)
        const pts = [[-4, -0.9], [12, -6.4], [20, -3.7], [36, -4.7], [44, -2.8], [60, -4.5], [68, 1.6], [84, -2.8], [92, 3.2],
          [108, -11.8], [116, -2.8], [132, -13.4], [140, -5.7], [156, -10.9], [164, 2.5], [180, -18.8]];
        const temp = through(pts, 168), wind = temp.map(() => 5);
        return { temp, wind, groundC: 2, startDate: '1998-01-06T19:00' };
      }
    },
    custom: {
      name: 'Your own cold snap', short: 'Custom', place: '',
      note: 'A steady cold spell with a daily cycle: coldest at 7 am, warmest at 3 pm.',
      build(o) {
        o = Object.assign({ low: -15, high: -5, wind: 5, days: 5 }, o || {});
        const pts = [];
        for (let d = -1; d <= o.days + 1; d++) { pts.push([d * 24 + 7 - 19, o.low]); pts.push([d * 24 + 15 - 19, o.high]); }
        // the outage starts at 7 pm
        const hours = o.days * 24, temp = through(pts.filter(p => p[0] > -24), hours), wind = temp.map(() => o.wind);
        return { temp, wind, groundC: Math.max(2, Math.min(12, (o.low + o.high) / 2 + 8)) };
      }
    }
  };

  // Live forecast: geocode a town, then hourly temperature and wind for the next 7 days
  async function geocode(q) {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=en&format=json`);
    if (!r.ok) throw new Error('geocode');
    const j = await r.json();
    return (j.results || []).map(x => ({ name: x.name, admin: x.admin1 || '', country: x.country || '', lat: x.latitude, lon: x.longitude }));
  }
  async function forecast(p) {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&hourly=temperature_2m,wind_speed_10m,soil_temperature_54cm&wind_speed_unit=ms&forecast_days=7&timezone=auto`;
    const r = await fetch(u);
    if (!r.ok) throw new Error('forecast');
    const j = await r.json(), H = j.hourly;
    const now = Date.now(), times = H.time.map(t => Date.parse(t + 'Z') - (j.utc_offset_seconds || 0) * 1000);
    let i0 = times.findIndex(t => t >= now - 3600e3); if (i0 < 0) i0 = 0;
    const temp = H.temperature_2m.slice(i0).map(Number), wind = H.wind_speed_10m.slice(i0).map(Number);
    const soil = (H.soil_temperature_54cm || []).slice(i0).filter(v => v != null);
    const groundC = soil.length ? soil.reduce((a, b) => a + b, 0) / soil.length : Math.max(2, temp.reduce((a, b) => a + b, 0) / temp.length + 6);
    return { temp, wind, groundC, startDate: H.time[i0], tzOffset: j.utc_offset_seconds || 0, place: `${p.name}${p.admin ? ', ' + p.admin : ''}`, live: true };
  }

  root.PLStorms = { PRESETS, through, geocode, forecast, FtoC };
  if (typeof module !== 'undefined') module.exports = root.PLStorms;
})(typeof self !== 'undefined' ? self : globalThis);
