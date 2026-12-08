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
