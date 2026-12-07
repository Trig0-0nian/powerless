/*
 * Powerless - sound.js
 * Optional sound, off until you turn it on: wind while the outage plays, a soft tone when something
 * happens, and the four-beep pattern of a real carbon monoxide alarm. Everything is synthesised with the
 * Web Audio API, so there are no sound files to download.
 */
(function (root) {
  'use strict';
  let ctx = null, on = false, windGain = null, windFilter = null, master = null;
  try { on = localStorage.getItem('pl-sound') === '1'; } catch (e) { /* private browsing */ }

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    // wind: two seconds of brown-ish noise on a loop, through a slowly wandering band-pass filter
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 420; windFilter.Q.value = 0.7;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
    lfo.frequency.value = 0.13; lfoGain.gain.value = 180; lfo.connect(lfoGain); lfoGain.connect(windFilter.frequency); lfo.start();
    src.connect(windFilter); windFilter.connect(windGain); windGain.connect(master); src.start();
    return true;
  }

  // level 0..1: how hard the wind blows; 0 silences it
  function wind(level) {
    if (!on || !ctx) return;
    windGain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.22, ctx.currentTime, 0.4);
  }

  function tone(f, at, dur, vol, type) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(master); o.start(at); o.stop(at + dur + 0.05);
  }

  function event(kind) {
    if (!on || !start()) return;
    const t = ctx.currentTime + 0.02;
    if (kind === 'alarm') {
      // CO alarms beep four times, pause, and repeat
      for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) tone(3100, t + r * 1.6 + i * 0.2, 0.1, 0.05, 'square');
    } else if (kind === 'danger') {
      tone(330, t, 0.5, 0.12, 'triangle'); tone(277, t + 0.18, 0.7, 0.1, 'triangle');
    } else {
      tone(988, t, 0.5, 0.06); tone(1319, t + 0.09, 0.7, 0.045);
    }
  }

  function set(v) {
    on = !!v;
    try { localStorage.setItem('pl-sound', on ? '1' : '0'); } catch (e) { /* private browsing */ }
    if (on) start(); else if (windGain) windGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    root.dispatchEvent(new Event('pl-sound'));
  }

  root.PLSound = { get on() { return on; }, set, wind, event };
})(typeof self !== 'undefined' ? self : globalThis);
