/*
 * Powerless - story.js
 * "Make the calls": one night of the Texas freeze, February 2021, lived as four decisions.
 * Every choice is fed to the same model as the simulator, from the hour it is made, and the night is
 * played forward on the floor plan until the next call. At the end: how the night went, and why.
 */
(function () {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const F = PLFmt, MD = PLModel, esc = F.esc;
  const sec = $('#story');
  if (!sec) return;
  const HOURS = 72, START = 21, PEOPLE = { adults: 2, older: 1, children: 1 };
  const home = PLHomes.buildHome('mid'), storm = PLStorms.PRESETS.texas.build();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const plan = PLPlan.create($('#sPlan'), $('#sTip'), { onDoor() {}, onRoom() {} }, { labels: false, still: true });
  plan.setHome(home);

  // the bedroom that holds its warmth best in this house, for the "one room" call
  const best = ['bed1', 'bed2'].map(id => {
    const o = MD.simulate(home, storm, { startC: START, people: PEOPLE, occupied: id, gather: true, hours: 24 });
    return { id, v: o.where[o.n - 1] };
  }).sort((a, b) => b.v - a.v)[0].id;
  const bestName = F.lower(home.byId[best].name);

  const T = c => F.T(c), band = F.band;
  const CALLS = [
    {
      at: 0, title: 'The power goes out',
      text: o => `The furnace clicks off. It is ${T(o.out)} outside and ${T(o.in)} in the house. The power company says the outages are rolling, so it should be back within the hour.`,
      opts: [
        { id: 'bed', label: 'Go back to bed. It will be back soon.', set: { occupied: 'bed1' }, short: 'Back to bed', note: 'Spread out across the house, your body heat barely counted.' },
        { id: 'room', label: `Wake everyone and move into the ${bestName}. Shut the door.`, set: { occupied: best, gather: true }, short: 'One room, door shut', note: 'Four people give off about 270 W. In one small room with the door shut, that heat stays with you.', good: true },
        { id: 'seal', label: 'Hang blankets over the windows, put towels along the doors, then back to bed.', set: { occupied: 'bed1', coverWindows: true, blockDrafts: true }, short: 'Blankets and towels', note: 'Blankets slow the heat lost through the glass; towels slow the cold air leaking in.', good: true }
      ]
    },
    {
      at: 6, title: 'Still dark',
      text: o => `Morning, and the power never came back. It is ${T(o.in)} inside now and ${T(o.out)} outside. The news says some homes could be dark for days. Your neighbor offers you his spare generator.`,
      opts: [
        { id: 'garage', label: 'Run it in the garage with the big door open, so the fumes can get out.', set: { genGarage: 'open' }, short: 'Generator in the garage', note: 'Even with the garage door open, exhaust drifts into the house through the door and the gaps around it.', bad: true },
        { id: 'outside', label: 'Set it up outside, 20 feet from the house, and run a space heater on an extension cord.', set: { heaterGen: true }, short: 'Generator outside', note: 'Real heat, and the fumes stay outdoors. This is the only safe way to use a generator.', good: true },
        { id: 'layers', label: 'Thank him, but no. Everyone puts on more layers.', set: {}, short: 'More layers', note: 'Layers keep your body warmer, but the house keeps cooling.' }
      ]
    },
    {
      at: 14, title: 'The afternoon',
      text: o => `The streets are glazed with ice and nothing is open. It is ${T(o.in)} inside. Your mother is shivering under two blankets${o.pipes ? ', and the kitchen tap has slowed to a trickle' : ''}.`,
      opts: [
        { id: 'grill', label: 'Bring the charcoal grill in from the patio and let it warm the room for a few hours.', set: { grill: true }, short: 'Grill indoors', note: 'Burning charcoal fills a closed room with carbon monoxide within an hour or two.', bad: true },
        { id: 'candles', label: 'Light four candles and close every inside door.', set: { candles: 4, closeAll: true }, short: 'Candles, doors shut', note: 'A little heat, and a fire risk. Flashlights are the safer light.' },
        { id: 'drip', label: 'Let the taps drip, so the pipes do not burst.', set: { dripTaps: true }, short: 'Taps dripping', note: 'Moving water freezes later. A burst pipe can flood a home and cut its water.', good: true }
      ]
    },
    {
      at: 20, title: 'Night two',
      text: o => `Tonight is forecast to be the coldest in decades, ${T(PLStorms.FtoC(6))}. It is ${T(o.in)} inside. A church three miles away has opened as a warming center, and the roads are icy.`,
      opts: [
        { id: 'go', label: 'Pack up and drive slowly to the warming center.', set: o => ({ leaveAt: o.at }), short: 'Warming center', note: 'The safest call of all. Leave while the roads and the house still allow it.', good: true },
        { id: 'stay', label: 'Stay home. You have made it this far.', set: {}, short: 'Stay home', note: 'Another night in a cold house, and the coldest one yet.' }
      ]
    }
  ];
  const EMERGENCY = {
    title: 'Something is wrong',
    text: o => `${o.alarm != null ? `The carbon monoxide alarm in the hall started beeping at ${F.clock(storm, o.alarm, false)}. ` : ''}Everyone has a pounding headache. Your mother feels sick, and your son is sleepy and hard to wake.`,
    opts: [
      { id: 'out', label: 'Turn everything off, get everyone outside into fresh air, and call 911.', set: o => ({ leaveAt: o.at, genGarage: 'off', grill: false }), short: 'Outside, call 911', note: 'Fresh air at once, then 911. Exactly right.', good: true },
      { id: 'rest', label: 'Give everyone painkillers and let them lie down.', set: {}, short: 'Lie down', note: 'Headache, sickness and sleepiness together are carbon monoxide until proven otherwise. Sleep is how it kills.', bad: true }
    ]
  };

  // on a phone the plan and the panel are stacked: bring whichever matters into view
  const narrow = () => matchMedia('(max-width: 980px)').matches;
  function bring(el) {
    if (!narrow()) return;
    const r = el.getBoundingClientRect();
    if (r.top < 64 || r.top > innerHeight * 0.45) el.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'start' });
  }

  // ---------- state ----------
  let choices = [], res = null, t = 0, mode = 'intro', anim = 0, emergencyDone = false, feedT = 0, lastAsk = null;
  const scenario = list => ({
    startC: START, people: PEOPLE, occupied: 'bed1', hours: HOURS,
    plan: list.map(c => ({ at: c.at, set: typeof c.opt.set === 'function' ? c.opt.set(c) : c.opt.set }))
  });
  function simulate() { res = MD.simulate(home, storm, scenario(choices)); }

  // ---------- the plan at hour h ----------
  function show(h) {
    t = h;
    const k = Math.max(0, Math.min(res.n - 1, Math.round(h / res.dt))), ph = MD.phaseAt(res, h);
    const Tm = {}, C = {}, pipes = {};
    res.rooms.forEach((id, i) => { Tm[id] = res.T[i][k]; C[id] = res.C[i][k]; });
    res.events.pipes.forEach(p => { pipes[p.room] = p.freeze != null && h >= p.freeze ? 'frozen' : p.risk != null && h >= p.risk ? 'risk' : 'ok'; });
    const present = !!res.present[k];
    plan.setState({
      T: Tm, C, Tout: res.out[k], wind: storm.wind[Math.min(storm.wind.length - 1, Math.floor(h))] || 5,
      occ: ph.occ, present, people: PEOPLE, doors: ph.doors, gen: ph.genGarage, genOn: !!res.genOn[k], grillOn: !!res.grillOn[k],
      candles: present ? ph.candles : 0, heaterOn: ph.heaterGen && present, pipes, fmt: (c, d) => F.T(c, d),
      day: F.daylight(F.hourOfDay(storm, h)), snow: Math.min(1, h / 60), cover: ph.coverWindows, drafts: ph.blockDrafts, breath: present && res.where[k] < 10
    });
    const d = new Date(new Date(storm.startDate).getTime() + h * 3600e3);
    $('#sClock').textContent = F.clock(storm, h, false);
    $('#sDate').textContent = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
    $('#sIn').textContent = `${present ? 'Where you are' : 'At home'} ${F.T(res.where[k])}`;
    $('#sOut').textContent = `Outside ${F.T(res.out[k])}`;
    const co = Math.max(res.cohb[k], res.cohbChild[k]);
    const coEl = $('#sCo'); coEl.hidden = co < 3; coEl.textContent = `Blood CO ${Math.round(co)}%`; coEl.classList.toggle('bad', co >= 15);
    $('#sProg').style.width = `${(h / HOURS * 100).toFixed(2)}%`;
  }

  // what pops up on the plan as the night goes by
  function moments() {
    const ev = res.events, list = [];
    const add = (v, l, n, c, k) => { if (v != null) list.push({ v, l, n, c, k }); };
    add(ev.bands.mild, `Below ${band(15.6)} where you are`, 'Mild cold stress', '#b3bfcd');
    add(ev.bands.moderate, `Below ${band(10)} where you are`, 'Dangerous for your mother and your son', '#5e9be0', 'danger');
    add(ev.bands.severe, `Below ${band(4.4)} where you are`, 'Severe cold stress', '#8c7cf5', 'danger');
    add(ev.pipeFreeze, 'The pipes freeze', 'Kitchen and bathroom', '#9be7ff');
    add(ev.alarm, 'CO alarm', 'Four beeps, again and again', '#e8e27a', 'alarm');
    add(ev.cohb[20], 'Blood CO 20%', 'Headache, dizziness, vomiting', '#ffb35c', 'danger');
    add(ev.cohb[30], 'Blood CO 30%', 'Confusion and collapse', '#ff6b6b', 'danger');
    const left = res.phases.find(p => p.leaveAt != null);
    if (left) add(left.leaveAt + 0.01, 'You leave', 'Somewhere warm', '#86d9ad');
    return list;
  }
  function moment(e) {
    const box = $('#sFeed'), d = document.createElement('div');
    d.className = 'moment'; d.style.setProperty('--c', e.c);
    d.innerHTML = `<b>${F.clock(storm, e.v, false)}</b><span>${esc(e.l)}</span><small>${esc(e.n)}</small>`;
    box.prepend(d);
    while (box.children.length > 2) box.lastChild.remove();
    setTimeout(() => d.classList.add('out'), 3000); setTimeout(() => d.remove(), 3600);
    if (window.PLSound) PLSound.event(e.k);
    // and a running log in the panel while the hours pass
    const log = $('#sLog');
    if (log) { const li = document.createElement('li'); li.style.setProperty('--c', e.c); li.innerHTML = `<b>${F.clock(storm, e.v, false)}</b> ${esc(e.l)}`; log.appendChild(li); }
  }

  // play the night from h0 to h1, then call done()
  function pass(h0, h1, secs, done) {
    cancelAnimationFrame(anim);
    const list = moments();
    if (reduce.matches || secs <= 0) { show(h1); done(); return; }
    const t0 = performance.now();
    feedT = h0;
    const step = now => {
      const f = Math.min(1, (now - t0) / (secs * 1000)), e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2, h = h0 + (h1 - h0) * e;
      for (const m of list) if (m.v > feedT && m.v <= h) moment(m);
      feedT = h;
      show(h);
      if (window.PLSound) PLSound.wind(0.5);
      if (f < 1) anim = requestAnimationFrame(step);
      else { if (window.PLSound) PLSound.wind(0); done(); }
    };
    anim = requestAnimationFrame(step);
  }

  // ---------- the panel ----------
  const panel = $('#sPanel');
  function readout(h) {
    const k = Math.max(0, Math.min(res.n - 1, Math.round(h / res.dt)));
    const pipes = res.events.pipes.some(p => p.risk != null && p.risk <= h);
    return { at: h, in: res.where[k], out: res.out[k], pipes, alarm: res.events.alarm != null && res.events.alarm <= h ? res.events.alarm : null };
  }
  function intro() {
    mode = 'intro'; choices = []; emergencyDone = false; simulate(); show(0); renderPath();
    panel.innerHTML = `<p class="sstep">Austin, Texas · 1:00 AM, Monday 15 February 2021</p>
      <h3 class="stitle">A record cold front has reached Texas.</h3>
      <p class="stext">You live in a house built in the 1980s with your partner, your son, who is 6, and your mother, who is 72. Over the next day you will make four calls. Each one is simulated, hour by hour, with that week's real temperatures.</p>
      <div class="sfam" aria-hidden="true"><span>You</span><span>Partner</span><span>Son, 6</span><span>Mother, 72</span></div>
      <button type="button" class="btn sgo" id="sStart">Turn out the lights</button>`;
    $('#sStart').addEventListener('click', () => { plan.flicker(); setTimeout(() => ask(0), reduce.matches ? 0 : 1100); });
  }
  function nextCall() {
    // the next scheduled call after the ones already made (the emergency is extra)
    const made = choices.filter(c => c.call >= 0).length;
    return made < CALLS.length ? made : -1;
  }
  function ask(i, emergencyAt) {
    mode = 'call'; lastAsk = [i, emergencyAt];
    const call = i === -2 ? EMERGENCY : CALLS[i], at = i === -2 ? emergencyAt : call.at;
    show(at);
    const o = readout(at), step = i === -2 ? 'Now' : `Call ${i + 1} of ${CALLS.length}`;
    panel.innerHTML = `<p class="sstep">${step} · ${F.clock(storm, at, false)}</p>
      <h3 class="stitle${i === -2 ? ' bad' : ''}">${call.title}</h3>
      <p class="stext">${call.text(o)}</p>
      <div class="sopts" role="group" aria-label="What do you do?">${call.opts.map((op, q) => `<button type="button" class="sopt" data-q="${q}"><span class="sk">${'ABC'[q]}</span><span>${esc(op.label)}</span></button>`).join('')}</div>`;
    panel.querySelectorAll('.sopt').forEach(b => b.addEventListener('click', () => choose(i, at, call.opts[+b.dataset.q])));
    if (mode === 'call' && choices.length) bring(panel);
    const first = panel.querySelector('.sopt'); if (first && sec.contains(document.activeElement)) first.focus({ preventScroll: true });
  }
  function choose(i, at, opt) {
    choices.push({ call: i, at, opt });
    if (i === -2) emergencyDone = true;
    simulate(); renderPath();
    const left = res.phases.find(p => p.leaveAt != null);
    const n = nextCall(), until = left ? HOURS : n >= 0 ? CALLS[n].at : HOURS;
    // carbon monoxide can cut the next call short
    let stopAt = null;
    if (!emergencyDone && !left) {
      for (let k = Math.ceil(at / res.dt) + 1; k < res.n && k * res.dt < until; k++) {
        if (res.present[k] && Math.max(res.cohb[k], res.cohbChild[k]) >= 15) { stopAt = k * res.dt; break; }
      }
    }
    const to = stopAt != null ? stopAt : until;
    mode = 'pass';
    bring($('.sstage'));
    const hrs = to - at;
    panel.innerHTML = `<p class="sstep">${F.clock(storm, at, false)} → ${F.clock(storm, to, false)}</p>
      <h3 class="stitle">${left ? 'The rest of the storm' : hrs >= 2 ? `${Math.round(hrs)} hours pass` : 'Time passes'}</h3>
      <p class="stext">${esc(opt.note)}</p>
      <ol class="slog" id="sLog" aria-label="What happens"></ol>
      <button type="button" class="btn ghost small" id="sSkip">Skip ahead</button>`;
    const go = () => (stopAt != null ? ask(-2, stopAt) : n >= 0 && !left ? ask(n) : report());
    $('#sSkip').addEventListener('click', () => { cancelAnimationFrame(anim); if (window.PLSound) PLSound.wind(0); show(to); go(); });
    pass(at, to, Math.min(9, 2 + hrs * (left || n < 0 ? 0.12 : 0.45)), go);
  }

  function renderPath() {
    $('#sPath').innerHTML = choices.map((c, q) => `<li class="${c.opt.bad ? 'bad' : c.opt.good ? 'good' : ''}"><button type="button" data-q="${q}" title="Go back to this call"><b>${F.clock(storm, c.at, false)}</b>${esc(c.opt.short)}</button></li>`).join('');
  }
  $('#sPath').addEventListener('click', e => {
    const b = e.target.closest('[data-q]'); if (!b) return;
    cancelAnimationFrame(anim);
    const q = +b.dataset.q, c = choices[q];
    choices = choices.slice(0, q);
    emergencyDone = choices.some(x => x.call === -2);
    simulate(); renderPath();
    ask(c.call, c.at);
  });

  // ---------- how the night went ----------
  function stats(o) {
    const ev = o.events, left = o.phases.find(p => p.leaveAt != null);
    return { lowest: ev.lowest, cold: ev.coldHours, peak: ev.peakCohb, child: Math.max(...o.cohbChild), adult: Math.max(...o.cohb), pipes: ev.pipeFreeze, left: left ? left.leaveAt : null, alarm: ev.alarm };
  }
  function report() {
    mode = 'report';
    const s = stats(res);
    let title, sub, tone;
    if (s.peak >= 50) { tone = 'bad'; title = 'This is how people died in the Texas freeze.'; sub = `Your son's blood carbon monoxide would have reached ${Math.round(s.child)}%, a level that is often fatal. Nineteen Texans died of carbon monoxide poisoning during the storm, most while trying to keep warm.`; }
    else if (s.peak >= 25) { tone = 'bad'; title = 'Carbon monoxide poisoning.'; sub = `Blood CO reached ${Math.round(s.peak)}%: confusion, vomiting, collapse.${s.left != null ? ' Getting everyone into fresh air is what saved them.' : ''}`; }
    else if (s.lowest != null && (s.lowest < 4.4 || s.cold >= 10)) { tone = 'cold'; title = 'A dangerously cold night.'; sub = `Your mother and your son spent ${F.H(s.cold)} below ${band(10)}, and it got down to ${F.T(s.lowest)}. Hypothermia caused most of the storm's 246 deaths, and most of the people it killed were 60 or older.`; }
    else if (s.left != null) { tone = 'good'; title = 'You got everyone somewhere warm.'; sub = `You left with the house at ${F.T(res.where[Math.round(s.left / res.dt)])}.${s.pipes != null ? ` The pipes froze after you left, ${F.clock(storm, s.pipes)}, but pipes can be fixed.` : ''}`; }
    else { tone = 'good'; title = 'You kept everyone warm enough.'; sub = `The coldest it got where you were was ${F.T(s.lowest)}.`; }
    // the same night with the safest calls
    const safe = MD.simulate(home, storm, scenario([
      { at: 0, opt: CALLS[0].opts[1] }, { at: 6, opt: CALLS[1].opts[1] }, { at: 14, opt: CALLS[2].opts[2] }, { at: 20, opt: CALLS[3].opts[0] }
    ].map(c => Object.assign(c, { call: 0 })))), ss = stats(safe);
    const cell = (l, v, n, bad) => `<div class="sst${bad ? ' bad' : ''}"><span>${l}</span><b>${v}</b><small>${n}</small></div>`;
    setTimeout(() => bring(panel), 50);
    panel.innerHTML = `<p class="sstep">How the night went</p>
      <h3 class="stitle ${tone}">${title}</h3>
      <p class="stext">${sub}</p>
      <div class="sstats">
        ${cell('Coldest where you were', s.lowest == null ? '–' : F.T(s.lowest), s.lowest != null && s.lowest < 10 ? 'Below the danger line' : 'Above the danger line', s.lowest != null && s.lowest < 10)}
        ${cell(`At home below ${band(10)}`, s.cold > 0 ? F.H(s.cold) : 'Never', s.cold > 0 ? 'Risk for older people and children' : 'Good', s.cold >= 6)}
        ${cell('Highest blood CO', `${Math.round(s.peak)}%`, s.peak >= 25 ? 'Poisoning' : s.peak >= 10 ? 'Headaches' : 'Normal is under 3%', s.peak >= 10)}
        ${cell('Water pipes', s.pipes == null ? 'Held' : 'Froze', s.pipes == null ? `Through ${HOURS} hours` : F.clock(storm, s.pipes), s.pipes != null)}
      </div>
      <ol class="scalls">${choices.map(c => `<li class="${c.opt.bad ? 'bad' : c.opt.good ? 'good' : ''}"><b>${F.clock(storm, c.at, false)} · ${esc(c.opt.short)}</b><span>${esc(c.opt.note)}</span></li>`).join('')}</ol>
      <p class="ssafe"><b>The safest calls</b> (one room with the door shut, generator outside, taps dripping, warming center) would have kept you ${ss.cold > 0 ? `below ${band(10)} for only ${F.H(ss.cold)}` : `above ${band(10)} the whole time`}, with no carbon monoxide.</p>
      <div class="sacts"><button type="button" class="btn" id="sAgain">Make different calls</button><a class="btn ghost" href="#sim">Now try your own home</a></div>`;
    $('#sAgain').addEventListener('click', () => { intro(); sec.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'start' }); });
  }

  addEventListener('pl-units', () => {
    if (mode === 'intro') intro();
    else if (mode === 'report') report();
    else if (mode === 'call' && lastAsk) ask(lastAsk[0], lastAsk[1]);
    else show(t);
  });
  document.fonts && document.fonts.ready.then(() => plan.resize());
  intro();
})();
