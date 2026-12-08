// Freight market job creator.
// Uses the job offers already in the save (real distances, trailers, trucks) plus game definitions when available.
import { Block, parseNumber, unquote } from '../sii.mjs';
import { splitCompanyId, setCitiesVisited } from './world.mjs';
import { setOfferEvent } from './events.mjs';

const isRef = v => v && v !== 'null' && v !== 'nil';

function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function buildJobIndex(session) {
  if (session.cache.jobIndex) return session.cache.jobIndex;

  const doc = session.doc;
  const companies = new Map();          // id -> { id, company, city, offers: [] }
  const edges = new Map();              // "a|b" -> { distances: [], ferryTime, ferryPrice }
  const cargoTrailers = new Map();      // cargo -> Map("def|variant" -> { definition, variant, units: Map, count })
  const observedOut = new Map();        // company type -> Set(cargo)
  const observedIn = new Map();         // cargo -> Set(company type)
  const trucks = new Map();             // company truck -> count

  for (const id of session.economy.getArray('companies')) {
    const { company, city } = splitCompanyId(id);
    const block = doc.get(id);
    companies.set(id, { id, company, city, offers: block ? block.getArray('job_offer') : [] });
  }

  for (const c of companies.values()) {
    for (const offerId of c.offers) {
      const o = doc.get(offerId);
      if (!o) continue;
      const target = unquote(o.get('target') || '');
      const cargo = (o.get('cargo') || '').replace(/^cargo\./, '');
      if (!target || !cargo || cargo === 'null') continue;

      const dot = target.indexOf('.');
      const targetCompany = target.slice(0, dot), targetCity = target.slice(dot + 1);

      if (!observedOut.has(c.company)) observedOut.set(c.company, new Set());
      observedOut.get(c.company).add(cargo);
      if (!observedIn.has(cargo)) observedIn.set(cargo, new Set());
      observedIn.get(cargo).add(targetCompany);

      const dist = parseNumber(o.get('shortest_distance_km'));
      if (dist > 0 && targetCity !== c.city) {
        const key = [c.city, targetCity].sort().join('|');
        const e = edges.get(key) || { distances: [], ferryTime: 0, ferryPrice: 0 };
        e.distances.push(dist);
        e.ferryTime = Math.max(e.ferryTime, parseNumber(o.get('ferry_time')));
        e.ferryPrice = Math.max(e.ferryPrice, parseNumber(o.get('ferry_price')));
        edges.set(key, e);
      }

      const definition = o.get('trailer_definition'), variant = o.get('trailer_variant');
      if (isRef(definition) && isRef(variant)) {
        if (!cargoTrailers.has(cargo)) cargoTrailers.set(cargo, new Map());
        const m = cargoTrailers.get(cargo);
        const k = definition + '|' + variant;
        const t = m.get(k) || { definition, variant, units: new Map(), count: 0 };
        const u = parseNumber(o.get('units_count'));
        t.units.set(u, (t.units.get(u) || 0) + 1);
        t.count++;
        m.set(k, t);
      }

      const truck = o.get('company_truck');
      if (isRef(truck)) trucks.set(truck, (trucks.get(truck) || 0) + 1);
    }
  }

  // City graph
  const graph = new Map();
  for (const [key, e] of edges) {
    const [a, b] = key.split('|');
    const d = Math.min(...e.distances);
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!graph.has(x)) graph.set(x, []);
      graph.get(x).push({ to: y, d, ferryTime: e.ferryTime, ferryPrice: e.ferryPrice });
    }
  }

  session.cache.jobIndex = { companies, edges, graph, cargoTrailers, observedOut, observedIn, trucks };
  return session.cache.jobIndex;
}

// Shortest known road distance from a city to all cities
export function distancesFrom(index, fromCity) {
  const dist = new Map([[fromCity, { d: 0, ferryTime: 0, ferryPrice: 0, hops: 0 }]]);
  const done = new Set();
  for (;;) {
    let cur = null, best = Infinity;
    for (const [city, v] of dist) if (!done.has(city) && v.d < best) { best = v.d; cur = city; }
    if (cur === null) break;
    done.add(cur);
    const v = dist.get(cur);
    for (const e of index.graph.get(cur) || []) {
      const nd = v.d + e.d;
      const prev = dist.get(e.to);
      if (!prev || nd < prev.d) dist.set(e.to, { d: nd, ferryTime: v.ferryTime + e.ferryTime, ferryPrice: v.ferryPrice + e.ferryPrice, hops: v.hops + 1 });
    }
  }
  return dist;
}

export function estimateRoute(session, fromCity, toCity) {
  const index = buildJobIndex(session);
  if (fromCity === toCity) return { distance: 5, ferryTime: 0, ferryPrice: 0, exact: true };
  const direct = index.edges.get([fromCity, toCity].sort().join('|'));
  if (direct) return { distance: Math.min(...direct.distances), ferryTime: direct.ferryTime, ferryPrice: direct.ferryPrice, exact: true };
  const r = distancesFrom(index, fromCity).get(toCity);
  return r ? { distance: Math.round(r.d), ferryTime: r.ferryTime, ferryPrice: r.ferryPrice, exact: false } : null;
}

// --- options for the UI -----------------------------------------------------------------------

export function sourceOptions(session) {
  const index = buildJobIndex(session);
  const gd = session.gameData;
  return [...index.companies.values()]
    .filter(c => !gd || (gd.companies[c.company]?.out?.length ?? 0) > 0 || index.observedOut.has(c.company))
    .map(c => ({
      id: c.id,
      company: c.company,
      companyName: session.names.company(c.company),
      city: c.city,
      cityName: session.names.city(c.city),
      country: session.names.cityCountry(c.city),
      offers: c.offers.length,
    }))
    .sort((a, b) => a.cityName.localeCompare(b.cityName) || a.companyName.localeCompare(b.companyName));
}

function cargoesOut(session, companyType) {
  const index = buildJobIndex(session);
  const fromGame = session.gameData?.companies?.[companyType]?.out;
  const set = new Set(fromGame && fromGame.length ? fromGame : []);
  for (const c of index.observedOut.get(companyType) || []) set.add(c);
  return [...set];
}

function cargoesIn(session, companyType) {
  const fromGame = session.gameData?.companies?.[companyType]?.in;
  return new Set(fromGame || []);
}

export function cargoOptions(session, sourceId) {
  const index = buildJobIndex(session);
  const src = index.companies.get(sourceId);
  if (!src) return [];
  return cargoesOut(session, src.company)
    .map(cargo => {
      const def = session.gameData?.cargoes?.[cargo];
      return {
        token: cargo,
        name: session.names.cargo(cargo),
        adr: def?.adr || 0,
        fragile: (def?.fragility || 0) >= 0.7,
        valuable: !!def?.valuable,
        heavy: !!def?.overweight,
        trailers: trailerOptions(session, cargo).length,
      };
    })
    .filter(c => c.trailers > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function destinationOptions(session, sourceId, cargo) {
  const index = buildJobIndex(session);
  const src = index.companies.get(sourceId);
  if (!src) return [];
  const dist = distancesFrom(index, src.city);
  const observed = index.observedIn.get(cargo) || new Set();

  return [...index.companies.values()]
    .filter(c => c.id !== sourceId && (cargoesIn(session, c.company).has(cargo) || observed.has(c.company)))
    .map(c => {
      const r = c.city === src.city ? { d: 5, ferryTime: 0, ferryPrice: 0 } : dist.get(c.city);
      return {
        id: c.id,
        company: c.company,
        companyName: session.names.company(c.company),
        city: c.city,
        cityName: session.names.city(c.city),
        country: session.names.cityCountry(c.city),
        distance: r ? Math.round(r.d) : null,
        ferry: r ? r.ferryTime > 0 : false,
      };
    })
    .sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));
}

function bestUnits(units) {
  return [...units.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 1;
}

export function trailerOptions(session, cargo) {
  const index = buildJobIndex(session);
  const result = new Map();

  for (const t of (index.cargoTrailers.get(cargo) || new Map()).values())
    result.set(t.definition + '|' + t.variant, { definition: t.definition, variant: t.variant, units: bestUnits(t.units), count: t.count, estimated: false });

  // Trailers used by other cargo with the same body type, units recalculated by volume and mass
  const def = session.gameData?.cargoes?.[cargo];
  if (def?.bodyTypes?.length) {
    for (const [other, trailers] of index.cargoTrailers) {
      if (other === cargo) continue;
      const od = session.gameData.cargoes[other];
      if (!od || !od.bodyTypes?.some(b => def.bodyTypes.includes(b))) continue;
      for (const t of trailers.values()) {
        const k = t.definition + '|' + t.variant;
        if (result.has(k)) continue;
        const u = bestUnits(t.units);
        const byVolume = def.volume > 0 ? (u * od.volume) / def.volume : u;
        const byMass = def.mass > 0 ? (u * od.mass) / def.mass : u;
        result.set(k, { definition: t.definition, variant: t.variant, units: Math.max(1, Math.floor(Math.min(byVolume, byMass))), count: 0, estimated: true });
      }
    }
  }

  return [...result.values()]
    .map(t => ({ ...t, name: session.names.trailerDef(t.definition) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function companyTruckOptions(session) {
  const index = buildJobIndex(session);
  return [...index.trucks.entries()].sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ id, name: session.names.companyTruck(id), count }));
}

// --- creation ---------------------------------------------------------------------------------

const JOB_FIELDS = ['target', 'expiration_time', 'urgency', 'shortest_distance_km', 'ferry_time', 'ferry_price', 'cargo', 'company_truck',
  'trailer_variant', 'trailer_definition', 'units_count', 'fill_ratio', 'trailer_place'];

export function createJob(session, p) {
  const index = buildJobIndex(session);
  const src = index.companies.get(p.source);
  const dst = index.companies.get(p.destination);
  if (!src || !dst) throw new Error('Company not found');
  if (!p.cargo || !p.trailerDefinition || !p.trailerVariant) throw new Error('Missing cargo or trailer');

  const route = estimateRoute(session, src.city, dst.city);
  const distance = Math.max(1, Math.round(p.distance ?? route?.distance ?? 0));
  if (!distance) throw new Error('UNKNOWN_DISTANCE');

  const expiration = session.gameTime + Math.max(1, Math.round((p.expirationHours ?? 72) * 60));
  const values = {
    target: `"${dst.company}.${dst.city}"`,
    expiration_time: String(expiration),
    urgency: String(Math.max(0, Math.min(2, p.urgency ?? 0))),
    shortest_distance_km: String(distance),
    ferry_time: String(Math.round(p.ferryTime ?? route?.ferryTime ?? 0)),
    ferry_price: String(Math.round(p.ferryPrice ?? route?.ferryPrice ?? 0)),
    cargo: 'cargo.' + p.cargo,
    company_truck: p.companyTruck || companyTruckOptions(session)[0]?.id || 'null',
    trailer_variant: p.trailerVariant,
    trailer_definition: p.trailerDefinition,
    units_count: String(Math.max(1, Math.round(p.units ?? 1))),
    fill_ratio: '1',
    trailer_place: '0',
  };

  // Reuse offer slots of the company (like the game regenerates them), add a new slot when all are used
  const companyBlock = session.doc.get(src.id);
  const offers = companyBlock.getArray('job_offer');
  const used = (session.createdSlots ||= new Map());
  const usedHere = used.get(src.id) || new Set();

  let slot = offers.findIndex((id, i) => !usedHere.has(i) && session.doc.get(id));
  let offer;
  if (slot >= 0) {
    offer = session.doc.get(offers[slot]);
  } else {
    offer = new Block('job_offer_data', session.doc.newNamelessId(), JOB_FIELDS.map(k => ` ${k}: ${values[k]}`));
    session.doc.addBlock(offer, offers.length ? offers[offers.length - 1] : src.id);
    offers.push(offer.id);
    companyBlock.setArray('job_offer', offers);
    slot = offers.length - 1;
  }
  for (const k of JOB_FIELDS) offer.set(k, values[k]);
  usedHere.add(slot);
  used.set(src.id, usedHere);

  setOfferEvent(session, src.id, slot, expiration);

  // Freight market shows jobs from known places
  if (p.markVisited !== false) {
    if (companyBlock.has('discovered')) companyBlock.set('discovered', 'true');
    setCitiesVisited(session, [src.city], true);
  }

  session.log('jobs', `Carga creada: ${session.names.cargo(p.cargo)} · ${session.names.company(src.company)} (${session.names.city(src.city)}) → ${session.names.company(dst.company)} (${session.names.city(dst.city)}) · ${distance} km`);
  return { offerId: offer.id, slot, distance, expiration };
}
