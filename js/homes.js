/*
 * Powerless - homes.js
 * Floor plans and building types. A plan is a set of rectangular rooms (metres, x to the east, y to the
 * south, as drawn on screen) with doors between them and windows on outside walls. buildHome() works out
 * which wall segments face outdoors, which are shared with another room, and the areas the model needs.
 */
(function (root) {
  'use strict';
  const H = 2.5; // ceiling height (m)

  // ---------- floor plans ----------
  const PLANS = {
    house: {
      name: 'Single-storey house with attached garage',
      rooms: [
        { id: 'living', name: 'Living room', x: 0, y: 0, w: 6, h: 5, win: [['n', 3.0], ['w', 1.5]] },
        { id: 'kitchen', name: 'Kitchen', x: 6, y: 0, w: 4, h: 5, win: [['n', 1.2]], pipes: true },
        { id: 'hall', name: 'Hallway', x: 0, y: 5, w: 10, h: 1.5, win: [] },
        { id: 'bed1', name: 'Main bedroom', x: 0, y: 6.5, w: 4, h: 3.5, win: [['w', 1.2], ['s', 1.2]] },
        { id: 'bath', name: 'Bathroom', x: 4, y: 6.5, w: 2.5, h: 3.5, win: [['s', 0.6]], pipes: true },
        { id: 'bed2', name: 'Small bedroom', x: 6.5, y: 6.5, w: 3.5, h: 3.5, win: [['s', 1.2], ['e', 1.2]] },
        { id: 'garage', name: 'Garage', x: 10, y: 0, w: 6, h: 6, win: [], garage: true }
      ],
      // doors: [roomA, roomB, position along the shared wall (m from its start), width]
      doors: [['living', 'hall', 1.5, 0.9], ['living', 'kitchen', 1.6, 0.9], ['kitchen', 'hall', 2.0, 0.9],
        ['hall', 'bed1', 2.6, 0.8], ['hall', 'bath', 0.8, 0.8], ['hall', 'bed2', 1.2, 0.8], ['kitchen', 'garage', 2.4, 0.9]],
      roof: 'outdoor', floor: 'ground', neighbours: null
    },
    apartment: {
      name: 'End apartment on a middle floor',
      rooms: [
        { id: 'living', name: 'Living room', x: 0, y: 0, w: 5, h: 4, win: [['n', 2.4], ['w', 1.2]] },
        { id: 'kitchen', name: 'Kitchen', x: 5, y: 0, w: 4, h: 3, win: [['n', 1.2]], pipes: true },
        { id: 'hall', name: 'Hallway', x: 5, y: 3, w: 4, h: 1, win: [] },
        { id: 'bed1', name: 'Bedroom', x: 0, y: 4, w: 4, h: 3, win: [['w', 1.2], ['s', 1.2]] },
        { id: 'bath', name: 'Bathroom', x: 4, y: 4, w: 2, h: 3, win: [], pipes: true },
        { id: 'bed2', name: 'Small bedroom', x: 6, y: 4, w: 3, h: 3, win: [['s', 1.2]] }
      ],
      doors: [['living', 'hall', 0.1, 0.8], ['kitchen', 'hall', 1.5, 0.8], ['living', 'bed1', 2.6, 0.8],
        ['hall', 'bath', 0.15, 0.7], ['hall', 'bed2', 1.6, 0.8]],
      party: ['e'],       // walls on these sides of the building face neighbours, not outdoors
      roof: 'neighbours', floor: 'neighbours'
    }
  };
  PLANS.mobile = Object.assign({}, PLANS.apartment, { name: 'Mobile home', party: [], roof: 'outdoor', floor: 'outdoor' });

  /*
   * Building types. U values in W/m²K, ach50 = air changes per hour at 50 Pa (blower-door test), mass in J/K
   * per m² of floor for walls, floors and contents that store heat. Values are typical of each era and are
   * listed with their sources on the method page.
   */
  const TYPES = {
    mobile: { name: 'Mobile home', plan: 'mobile', wallU: 1.1, winU: 5.0, roofU: 0.8, floorU: 0.9, ach50: 18, mass: 0.6 },
    old: { name: 'House built in the 1950s', plan: 'house', wallU: 1.4, winU: 5.0, roofU: 0.6, floorU: 0.6, ach50: 20, mass: 1 },
    mid: { name: 'House built in the 1980s', plan: 'house', wallU: 0.45, winU: 2.8, roofU: 0.2, floorU: 0.4, ach50: 8, mass: 1 },
    code: { name: 'House built to the 2009 code', plan: 'house', wallU: 0.32, winU: 1.9, roofU: 0.12, floorU: 0.3, ach50: 5, mass: 1 },
    passive: { name: 'Passive House', plan: 'house', wallU: 0.12, winU: 0.8, roofU: 0.08, floorU: 0.12, ach50: 0.6, mass: 1 },
    apartment: { name: 'Apartment (1980s block)', plan: 'apartment', wallU: 0.5, winU: 2.8, roofU: 0.5, floorU: 0.5, ach50: 6, mass: 1.2 }
  };
  const GARAGE = { wallU: 2.0, roofU: 1.5, ach: 1.2 };

  // which side of a room an edge is on, and its two end points
  function edges(r) {
    return { n: [r.x, r.y, r.x + r.w, r.y], s: [r.x, r.y + r.h, r.x + r.w, r.y + r.h], w: [r.x, r.y, r.x, r.y + r.h], e: [r.x + r.w, r.y, r.x + r.w, r.y + r.h] };
  }
  const inside = (r, x, y) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;

  /*
   * Split every room edge into pieces: outdoors, shared with another room, or facing neighbours.
   * Returns rooms with areas and a list of links between rooms.
   */
  function buildHome(typeId) {
    const T = TYPES[typeId], P = PLANS[T.plan];
    const rooms = P.rooms.map(r => Object.assign({}, r, { area: r.w * r.h, vol: r.w * r.h * H }));
    const byId = Object.fromEntries(rooms.map(r => [r.id, r]));
    const links = {}; // "a|b" -> { a, b, shared (m), door }
    const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
    const step = 0.1;
    for (const r of rooms) {
      r.ext = 0; r.party = 0; r.segs = [];
      const E = edges(r);
      for (const side of ['n', 's', 'w', 'e']) {
        const [x0, y0, x1, y1] = E[side], L = Math.hypot(x1 - x0, y1 - y0), nx = side === 'e' ? 1 : side === 'w' ? -1 : 0, ny = side === 's' ? 1 : side === 'n' ? -1 : 0;
        let cur = null;
        for (let s = step / 2; s < L; s += step) {
          const px = x0 + (x1 - x0) * s / L + nx * 0.05, py = y0 + (y1 - y0) * s / L + ny * 0.05;
          const other = rooms.find(o => o !== r && inside(o, px, py));
          const kind = other ? other.id : (P.party || []).includes(side) ? 'party' : 'out';
          if (kind === 'out') r.ext += step; else if (kind === 'party') r.party += step;
          else { const k = key(r.id, other.id); (links[k] = links[k] || { a: r.id < other.id ? r.id : other.id, b: r.id < other.id ? other.id : r.id, shared: 0 }).shared += step / 2; }
          // keep segments for drawing walls
          if (!cur || cur.kind !== kind) { cur = { side, kind, s0: s - step / 2, s1: s + step / 2, x0, y0, x1, y1, L }; r.segs.push(cur); } else cur.s1 = s + step / 2;
        }
      }
      r.winArea = (r.win || []).reduce((a, [, w]) => a + w * 1.2, 0);
    }
    for (const [a, b, at, width] of P.doors) { const l = links[key(a, b)]; if (l) l.door = { at, width, open: true, a, b }; }
    // envelope conductances (W/K)
    const ach50 = T.ach50, volHeated = rooms.filter(r => !r.garage).reduce((s, r) => s + r.vol, 0);
    const extHeated = rooms.filter(r => !r.garage).reduce((s, r) => s + r.ext, 0);
    for (const r of rooms) {
      if (r.garage) {
        r.uaWall = GARAGE.wallU * r.ext * H; r.uaWin = 0; r.uaRoof = GARAGE.roofU * r.area; r.uaFloor = 0.6 * r.area;
        r.achRef = GARAGE.ach;
      } else {
        const wall = Math.max(0, r.ext * H - r.winArea);
        r.uaWall = T.wallU * wall; r.uaWin = T.winU * r.winArea;
        r.uaRoof = P.roof === 'outdoor' ? T.roofU * r.area : 0;
        r.uaFloor = T.floorU * r.area;
        r.uaParty = 0.8 * r.party * H + (P.roof === 'neighbours' ? 0.6 * r.area : 0) + (P.floor === 'neighbours' ? 0.6 * r.area : 0);
        // air leakage shared out by each room's share of the outside walls (natural rate = ACH50 / 20)
        r.achRef = extHeated > 0 ? (ach50 / 20) * (r.ext / extHeated) * volHeated / r.vol : 0;
      }
      r.floorTo = r.garage ? 'ground' : P.floor;
    }
    return { type: typeId, typeName: T.name, planName: P.name, T, P, rooms, byId, links: Object.values(links), H, hasNeighbours: P.roof === 'neighbours' || (P.party || []).length > 0 };
  }

  root.PLHomes = { PLANS, TYPES, buildHome, H };
  if (typeof module !== 'undefined') module.exports = root.PLHomes;
})(typeof self !== 'undefined' ? self : globalThis);
