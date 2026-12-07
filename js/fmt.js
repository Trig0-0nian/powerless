/*
 * Powerless - fmt.js
 * Units and the words for times and temperatures, shared by every part of the page.
 */
(function (root) {
  'use strict';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private browsing */ } }
  };
  // countries that use °F
  const fLocales = /^en-(US|LR)|^my\b|^en-(BS|BZ|KY|PW|FM|MH)/;
  let units = store.get('pl-units') || (fLocales.test(navigator.language || '') ? 'F' : 'C');
  const toU = c => (units === 'F' ? c * 9 / 5 + 32 : c);
  function T(c, d) {
    d = d || 0;
    const v = toU(c), r = Math.round(v * 10 ** d) / 10 ** d;
    return `${(Object.is(r, -0) ? 0 : r).toFixed(d).replace('-', '−')} °${units}`;
  }
  // thresholds read as round numbers in either unit: 18 °C / 64 °F, 15.6 °C / 60 °F, 10 / 50, 4.4 / 40
  const band = c => (units === 'F' ? `${Math.round(c * 9 / 5 + 32)} °F` : `${c % 1 ? c.toFixed(1) : c} °C`);
  function H(h) {
    if (h == null) return null;
    if (h < 0.99) return `${Math.max(5, Math.round(h * 12) * 5)} min`;
    if (h < 10) { let a = Math.floor(h), m = Math.round((h - a) * 12) * 5; if (m === 60) { a++; m = 0; } return m ? `${a} h ${m} min` : `${a} h`; }
    if (h < 48) return `${Math.round(h)} h`;
    const d = Math.floor(h / 24), r = Math.round(h - d * 24);
    return r ? `${d} days ${r} h` : `${d} days`;
  }
  const shortH = h => (h < 48 ? `${Math.round(h)} h` : `${Math.floor(h / 24)} d ${Math.round(h % 24)} h`);
  const W = w => (Math.abs(w) >= 1000 ? `${(w / 1000).toFixed(1)} kW` : `${Math.round(w / 10) * 10} W`);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
  // the clock for an hour of the outage: a real date when the storm has one, otherwise day and hour from 7 pm
  function clock(storm, h, withDay) {
    if (storm.startDate) {
      const d = new Date(new Date(storm.startDate).getTime() + h * 3600e3);
      return d.toLocaleString('en-US', withDay === false ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric' });
    }
    const hh = 19 + h, day = Math.floor(hh / 24) + 1, hr = Math.floor(hh % 24), mn = Math.floor((hh % 1) * 60 / 5) * 5;
    const tm = withDay === false ? `${((hr + 11) % 12) + 1}:${String(mn).padStart(2, '0')} ${hr < 12 ? 'AM' : 'PM'}` : `${((hr + 11) % 12) + 1} ${hr < 12 ? 'AM' : 'PM'}`;
    return withDay === false ? tm : `Day ${day}, ${tm}`;
  }
  // hour of the day (0-24) at hour h of the outage, for daylight
  function hourOfDay(storm, h) {
    if (storm.startDate) { const d = new Date(new Date(storm.startDate).getTime() + h * 3600e3); return d.getHours() + d.getMinutes() / 60; }
    return (19 + h) % 24;
  }
  // 0 at night, 1 at noon (winter day, roughly 7:30 to 17:00)
  const daylight = hod => Math.max(0, Math.min(1, Math.sin((hod - 7.5) / 9.5 * Math.PI) * 1.4));

  // the emergency number for where the reader probably is, from the browser's language and region
  const EMERGENCY = { US: '911', CA: '911', MX: '911', PH: '911', GB: '999', IE: '112', AU: '000', NZ: '111', IN: '112', BD: '999',
    PK: '1122', NG: '112', ZA: '112', KE: '999', JP: '119', KR: '119', CN: '120', HK: '999', SG: '995', MY: '999', BR: '192', AR: '107', AE: '998', SA: '997', EG: '123', TR: '112' };
  function emergency() {
    const langs = navigator.languages || [navigator.language || ''];
    for (const l of langs) { const m = /-([A-Z]{2})\b/.exec(l || ''); if (m && EMERGENCY[m[1]]) return `${EMERGENCY[m[1]]} (or your local emergency number)`; }
    return '112 or your local emergency number';
  }

  root.PLFmt = {
    get units() { return units; },
    setUnits(u) { units = u === 'F' ? 'F' : 'C'; store.set('pl-units', units); dispatchEvent(new Event('pl-units')); },
    toU, T, band, H, shortH, W, esc, lower, clock, hourOfDay, daylight, store, emergency
  };
})(typeof self !== 'undefined' ? self : globalThis);
