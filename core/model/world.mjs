// Cities, garages and coach terminals.
import { parseNumber } from '../sii.mjs';

const isRef = v => v && v !== 'null' && v !== 'nil';

// company.volatile.<company>.<city>
export function splitCompanyId(id) {
  const parts = id.split('.');
  return { company: parts[2], city: parts.slice(3).join('.') };
}

export function allCities(session) {
  const set = new Set();
  for (const id of session.economy.getArray('companies')) set.add(splitCompanyId(id).city);
  for (const id of session.economy.getArray('garages')) set.add(id.replace(/^garage\./, ''));
  return [...set].filter(Boolean);
}

export function listCities(session) {
  const visited = new Set(session.economy.getArray('visited_cities'));
  return allCities(session)
    .map(token => ({ token, name: session.names.city(token), country: session.names.cityCountry(token), visited: visited.has(token) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function setCitiesVisited(session, tokens, visited) {
  const e = session.economy;
  const cities = e.getArray('visited_cities');
  const counts = e.getArray('visited_cities_count');
  while (counts.length < cities.length) counts.push('1');

  let changed = 0;
  for (const t of tokens) {
    const idx = cities.indexOf(t);
    if (visited && idx < 0) { cities.push(t); counts.push('1'); changed++; }
    if (!visited && idx >= 0) { cities.splice(idx, 1); counts.splice(idx, 1); changed++; }
  }
  if (!changed) return 0;

  e.setArray('visited_cities', cities);
  e.setArray('visited_cities_count', counts);
  session.log('world', `${visited ? 'Visitadas' : 'Marcadas como no visitadas'} ${changed} ciudades`);
  return changed;
}

// Garage status: 0 not owned, 6 tiny (HQ start), 2 small, 3 large
export const GARAGE_CAPACITY = { 0: 0, 6: 1, 2: 3, 3: 5 };

export function listGarages(session) {
  const hq = session.player?.get('hq_city');
  return session.economy.getArray('garages').map(id => {
    const g = session.doc.get(id);
    if (!g) return null;
    const token = id.replace(/^garage\./, '');
    const vehicles = g.getArray('vehicles'), drivers = g.getArray('drivers');
    return {
      id,
      token,
      name: session.names.city(token),
      country: session.names.cityCountry(token),
      status: parseNumber(g.get('status')),
      hq: token === hq,
      vehicles: vehicles.filter(isRef).length,
      drivers: drivers.filter(isRef).length,
      slots: Math.max(vehicles.length, drivers.length),
    };
  }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

function resize(list, capacity) {
  const out = list.slice(0, capacity);
  while (out.length < capacity) out.push('null');
  return out;
}

export function setGarageStatus(session, id, status) {
  const g = session.doc.get(id);
  if (!g || g.type !== 'garage') throw new Error('Garage not found');
  if (!(status in GARAGE_CAPACITY)) throw new Error('Invalid garage status');

  const token = id.replace(/^garage\./, '');
  const hq = session.player?.get('hq_city') === token;
  if (hq && status === 0) throw new Error('HQ_GARAGE');

  const capacity = GARAGE_CAPACITY[status];
  const vehicles = g.getArray('vehicles'), drivers = g.getArray('drivers'), trailers = g.getArray('trailers');

  // Never drop trucks or drivers
  const occupied = Math.max(
    ...vehicles.map((v, i) => (isRef(v) ? i + 1 : 0)), ...drivers.map((v, i) => (isRef(v) ? i + 1 : 0)), 0);
  if (capacity < occupied || (capacity === 0 && trailers.some(isRef))) throw new Error('GARAGE_OCCUPIED');

  g.set('status', String(status));
  g.setArray('vehicles', resize(vehicles, capacity));
  g.setArray('drivers', resize(drivers, capacity));
  if (capacity === 0) g.setArray('trailers', []);

  const names = { 0: 'no comprado', 6: 'diminuto', 2: 'pequeño', 3: 'grande' };
  session.log('world', `Garaje ${session.names.city(token)}: ${names[status]}`);
}

// Coaches: bus terminals in cities and tourist viewpoints
export function listBusStops(session) {
  return session.economy.getArray('bus_stops')
    .map(id => {
      const b = session.doc.get(id);
      if (!b) return null;
      const viewpoint = id.startsWith('bus_stop.viewpoints.');
      const token = id.split('.').slice(2).join('.');
      return {
        id,
        token,
        type: viewpoint ? 'viewpoint' : 'city',
        name: viewpoint ? session.names.viewpoint(token) : session.names.city(token),
        country: viewpoint ? '' : session.names.cityCountry(token),
        discovered: b.get('discovered') === 'true',
        offers: b.getArray('lines_offer').length,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
}

export function setBusStopsDiscovered(session, ids, discovered) {
  let n = 0;
  for (const id of ids) {
    const b = session.doc.get(id);
    if (!b || b.type !== 'bus_stop') continue;
    if ((b.get('discovered') === 'true') === discovered) continue;
    b.set('discovered', discovered ? 'true' : 'false');
    n++;
  }
  if (n) session.log('coaches', `${discovered ? 'Descubiertas' : 'Ocultadas'} ${n} terminales de autocar`);
  return n;
}

// --- map exploration ------------------------------------------------------------------------------
// economy.discovered_items lists (in ascending order, decimal) the uids of the roads and junctions
// the player has seen on the map. `discoverable` comes from the game's map files.

export function mapDiscovery(session, discoverable) {
  const have = new Set(session.economy.getArray('discovered_items'));
  let found = 0;
  for (const u of discoverable) if (have.has(u)) found++;
  return { discovered: found, total: discoverable.length };
}

export function discoverMap(session, discoverable) {
  const e = session.economy;
  const current = e.getArray('discovered_items');
  const set = new Set(current);
  let added = 0;
  for (const u of discoverable) if (!set.has(u)) { set.add(u); added++; }
  if (!added) return { added: 0, total: set.size };
  const sorted = [...set].map(v => BigInt(v)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(String);
  e.setArray('discovered_items', sorted);
  session.log('world', `Mapa descubierto: ${added} tramos de carretera y cruces nuevos`);
  return { added, total: sorted.length };
}

// --- cargo market (own trailer) -------------------------------------------------------------------
// Cargo market offers are generated by the game from company.cargo_offer_seeds, whose values are
// the offers' expiration times (game minutes). New values make the game generate new offers.

export function refreshCargoMarket(session, companyIds = null) {
  const now = session.gameTime;
  const ids = companyIds?.length ? companyIds : session.economy.getArray('companies');
  let companies = 0, offers = 0;
  for (const id of ids) {
    const c = session.doc.get(id);
    if (!c || c.type !== 'company') continue;
    const seeds = c.getArray('cargo_offer_seeds');
    if (!seeds.length) continue;
    const used = new Set();
    c.setArray('cargo_offer_seeds', seeds.map(() => {
      let v;
      do v = now + 180 + Math.floor(Math.random() * 1620); while (used.has(v));
      used.add(v);
      return String(v);
    }));
    companies++; offers += seeds.length;
  }
  if (companies) session.log('jobs', companies === 1
    ? `Mercado de cargas renovado en ${session.names.company(splitCompanyId(ids[0]).company)} (${session.names.city(splitCompanyId(ids[0]).city)})`
    : `Mercado de cargas renovado en ${companies} empresas`);
  return { companies, offers };
}

// --- discover everything ----------------------------------------------------------------------------
// What the game shows on the world map once seen:
//   roads       economy.discovered_items (map road / junction uids, ascending)
//   cities      economy.visited_cities (+ visited_cities_count)
//   companies   company.discovered
//   dealers     economy.unlocked_dealers (city tokens of cities with a truck dealer)
//   agencies    economy.unlocked_recruitments (city tokens of cities with a recruitment agency)
//   busStops    bus_stop.discovered (coach terminals)
//   viewpoints  economy.discovered_cutscene_items (+ _states: 1 seen on the map, 2 watched)
// map: the extracted game map (null when not available); gameData: extracted definitions.

export const DISCOVERY_PARTS = ['roads', 'cities', 'companies', 'dealers', 'agencies', 'busStops', 'viewpoints'];

const viewpointUids = (map, gameData) => Object.entries(gameData?.viewpoints || {})
  .filter(([token, v]) => v.uid && (!map?.viewpoints || token in map.viewpoints))
  .map(([, v]) => v.uid);

const count = (list, have) => { let n = 0; for (const x of list) if (have.has(x)) n++; return { done: n, total: list.length }; };

export function discoveryStatus(session, map, gameData) {
  const e = session.economy;
  const companies = e.getArray('companies').map(id => session.doc.get(id)).filter(c => c?.type === 'company');
  const stops = e.getArray('bus_stops').map(id => session.doc.get(id)).filter(b => b?.type === 'bus_stop');
  const vps = viewpointUids(map, gameData);
  return {
    roads: map?.discoverable?.length ? count(map.discoverable, new Set(e.getArray('discovered_items'))) : null,
    cities: count(allCities(session), new Set(e.getArray('visited_cities'))),
    companies: { done: companies.filter(c => c.get('discovered') === 'true').length, total: companies.length },
    dealers: map?.dealers ? count(map.dealers, new Set(e.getArray('unlocked_dealers'))) : null,
    agencies: map?.recruitments ? count(map.recruitments, new Set(e.getArray('unlocked_recruitments'))) : null,
    busStops: stops.length ? { done: stops.filter(b => b.get('discovered') === 'true').length, total: stops.length } : null,
    viewpoints: vps.length ? count(vps, new Set(e.getArray('discovered_cutscene_items'))) : null,
  };
}

function addTokens(e, key, tokens) {
  const list = e.getArray(key);
  const have = new Set(list);
  const add = tokens.filter(t => !have.has(t));
  if (add.length) e.setArray(key, [...list, ...add]);
  return add.length;
}

// parts: which of DISCOVERY_PARTS to discover. Returns how many items each part added.
export function discoverEverything(session, map, gameData, parts = DISCOVERY_PARTS) {
  const e = session.economy;
  const want = new Set(parts);
  const added = {};

  if (want.has('roads') && map?.discoverable?.length) {
    const current = e.getArray('discovered_items');
    const set = new Set(current);
    let n = 0;
    for (const u of map.discoverable) if (!set.has(u)) { set.add(u); n++; }
    if (n) e.setArray('discovered_items', [...set].map(BigInt).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(String));
    added.roads = n;
  }
  if (want.has('cities')) {
    const cities = e.getArray('visited_cities');
    const counts = e.getArray('visited_cities_count');
    while (counts.length < cities.length) counts.push('1');
    const have = new Set(cities);
    let n = 0;
    for (const c of allCities(session)) if (!have.has(c)) { cities.push(c); counts.push('1'); n++; }
    if (n) { e.setArray('visited_cities', cities); e.setArray('visited_cities_count', counts); }
    added.cities = n;
  }
  if (want.has('companies')) {
    let n = 0;
    for (const id of e.getArray('companies')) {
      const c = session.doc.get(id);
      if (c?.type === 'company' && c.has('discovered') && c.get('discovered') !== 'true') { c.set('discovered', 'true'); n++; }
    }
    added.companies = n;
  }
  if (want.has('dealers') && map?.dealers) added.dealers = addTokens(e, 'unlocked_dealers', map.dealers);
  if (want.has('agencies') && map?.recruitments) added.agencies = addTokens(e, 'unlocked_recruitments', map.recruitments);
  if (want.has('busStops')) {
    let n = 0;
    for (const id of e.getArray('bus_stops')) {
      const b = session.doc.get(id);
      if (b?.type === 'bus_stop' && b.get('discovered') !== 'true') { b.set('discovered', 'true'); n++; }
    }
    added.busStops = n;
  }
  if (want.has('viewpoints')) {
    const items = e.getArray('discovered_cutscene_items');
    const states = e.getArray('discovered_cutscene_items_states');
    const pairs = items.map((u, i) => [u, states[i] ?? '1']);
    const have = new Set(items);
    let n = 0;
    for (const u of viewpointUids(map, gameData)) if (!have.has(u)) { pairs.push([u, '1']); n++; }
    if (n) {
      pairs.sort((a, b) => { const x = BigInt(a[0]), y = BigInt(b[0]); return x < y ? -1 : x > y ? 1 : 0; });
      e.setArray('discovered_cutscene_items', pairs.map(p => p[0]));
      e.setArray('discovered_cutscene_items_states', pairs.map(p => p[1]));
    }
    added.viewpoints = n;
  }

  const total = Object.values(added).reduce((a, b) => a + b, 0);
  if (total) {
    const names = { roads: 'tramos', cities: 'ciudades', companies: 'empresas', dealers: 'concesionarios', agencies: 'agencias', busStops: 'terminales', viewpoints: 'miradores' };
    session.log('world', 'Mapa descubierto: ' + Object.entries(added).filter(([, n]) => n).map(([k, n]) => `${n} ${names[k]}`).join(', '));
  }
  return added;
}
