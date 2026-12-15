// lib/boostPlaces.js — the towns, cities and states a boosted post can be
// aimed at, and which of them a point on the map is in.
//
// A person's place is never looked up anywhere else: a point (latitude,
// longitude) is matched to the nearest town in this list, here, and only
// the town's name is used. India first; other countries can be added as
// files beside this one.
//
// Data: GeoNames (www.geonames.org), via the cities.json package,
// licensed CC BY 4.0.
const path = require('path');

const FILES = { IN: 'places-in.json' };
const loaded = new Map();
const CELL = 0.5; // degrees: the grid that keeps "nearest town" quick

function load(iso) {
  const key = String(iso || '').toUpperCase();
  if (loaded.has(key)) return loaded.get(key);
  const file = FILES[key];
  if (!file) { loaded.set(key, null); return null; }
  // eslint-disable-next-line global-require, import/no-dynamic-require
  const raw = require(path.join(__dirname, '..', 'data', file));
  const states = raw.states || {};
  const cities = raw.cities.map(([name, lat, lng, st], i) => ({ id: `${key}-${i}`, name, lat, lng, state: String(st || ''), stateName: states[st] || '' }));
  const grid = new Map();
  for (const c of cities) {
    const g = `${Math.floor(c.lat / CELL)}:${Math.floor(c.lng / CELL)}`;
    if (!grid.has(g)) grid.set(g, []);
    grid.get(g).push(c);
  }
  const byId = new Map(cities.map((c) => [c.id, c]));
  const out = { iso: key, states, cities, grid, byId };
  loaded.set(key, out);
  return out;
}

const fold = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// The nearest town to a point, within 60 km, or null.
function townAt(iso, at) {
  const d = load(iso);
  if (!d || !at) return null;
  const gy = Math.floor(at.lat / CELL); const gx = Math.floor(at.lng / CELL);
  let best = null; let bestD = Infinity;
  for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
    for (const c of d.grid.get(`${gy + dy}:${gx + dx}`) || []) {
      const k = (c.lat - at.lat) ** 2 + ((c.lng - at.lng) * Math.cos((at.lat * Math.PI) / 180)) ** 2;
      if (k < bestD) { bestD = k; best = c; }
    }
  }
  return best && Math.sqrt(bestD) * 111 <= 60 ? best : null;
}

// Searching by name: towns and cities, or states.
function search(iso, kind, q, limit = 12) {
  const d = load(iso);
  if (!d) return [];
  const f = fold(q);
  if (kind === 'state') {
    return Object.entries(d.states).map(([id, name]) => ({ id: `${d.iso}.${id}`, name })).filter((s) => !f || fold(s.name).includes(f))
      .sort((a, b) => (fold(a.name).startsWith(f) ? 0 : 1) - (fold(b.name).startsWith(f) ? 0 : 1) || a.name.localeCompare(b.name)).slice(0, limit);
  }
  if (!f) return [];
  return d.cities.filter((c) => fold(c.name).startsWith(f)).sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name)).slice(0, limit)
    .map((c) => ({ id: c.id, name: c.name, state: c.stateName }));
}

const cityOf = (id) => { const iso = String(id || '').split('-')[0]; const d = load(iso); return d ? d.byId.get(String(id)) || null : null; };
const stateName = (id) => { const [iso, st] = String(id || '').split('.'); const d = load(iso); return d && d.states[st] ? d.states[st] : ''; };
const hasPlaces = (iso) => Boolean(load(iso));

module.exports = { townAt, search, cityOf, stateName, hasPlaces, fold };
