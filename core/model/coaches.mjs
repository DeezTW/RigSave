// Coach (bus) route creator: line offers at bus terminals.
import { Block, parseNumber, unquote } from '../sii.mjs';
import { buildJobIndex } from './jobs.mjs';
import { setOfferEvent } from './events.mjs';

const isRef = v => v && v !== 'null' && v !== 'nil';

function median(values, def) {
  if (!values.length) return def;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

// Nodes: "city.<token>" or "viewpoints.<token>"
const stopNode = stopId => stopId.replace(/^bus_stop\./, '');

export function buildCoachIndex(session) {
  if (session.cache.coachIndex) return session.cache.coachIndex;

  const legs = new Map();      // "a>b" -> { d: [], base: [], time: [], ferry: [] }
  const buses = new Map();
  const baseRatio = [], timeRatio = [];
  let offers = 0;

  for (const block of session.doc.ofType('line_offer_data')) {
    offers++;
    const source = stopNode(block.get('source') || '');
    const targets = block.getArray('saved_targets').map(unquote);
    const d = block.getArray('targets_distances').map(Number);
    const t = block.getArray('targets_times').map(Number);
    const base = block.getArray('targets_base_times').map(Number);
    const ferry = block.getArray('targets_ferry_times').map(Number);

    let from = source;
    targets.forEach((to, i) => {
      if (d[i] > 0) {
        const k = from + '>' + to;
        const l = legs.get(k) || { d: [], base: [], time: [], ferry: [] };
        l.d.push(d[i]); l.base.push(base[i] || 0); l.time.push(t[i] || 0); l.ferry.push(ferry[i] || 0);
        legs.set(k, l);
        if (base[i] > 0) baseRatio.push(base[i] / d[i]);
        if (base[i] > 0 && t[i] > 0) timeRatio.push(t[i] / base[i]);
      }
      from = to;
    });

    const bus = block.get('bus_name');
    if (isRef(bus) && bus !== '""') buses.set(bus, (buses.get(bus) || 0) + 1);
  }

  // Graph for estimates: coach legs + truck road distances between cities
  const graph = new Map();
  const addEdge = (a, b, d, ferry) => {
    if (!graph.has(a)) graph.set(a, []);
    graph.get(a).push({ to: b, d, ferry });
  };
  for (const [k, l] of legs) {
    const [a, b] = k.split('>');
    addEdge(a, b, median(l.d), median(l.ferry, 0));
    addEdge(b, a, median(l.d), median(l.ferry, 0));
  }
  for (const [k, e] of buildJobIndex(session).edges) {
    const [a, b] = k.split('|');
    const d = Math.min(...e.distances);
    addEdge('city.' + a, 'city.' + b, d, 0);
    addEdge('city.' + b, 'city.' + a, d, 0);
  }

  session.cache.coachIndex = {
    legs, graph, offers,
    buses: [...buses.entries()].sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ id, count })),
    baseRatio: median(baseRatio, 0.8),
    timeRatio: median(timeRatio, 1.2),
  };
  return session.cache.coachIndex;
}

function shortest(index, from, to) {
  const dist = new Map([[from, { d: 0, ferry: 0 }]]);
  const done = new Set();
  for (;;) {
    let cur = null, best = Infinity;
    for (const [n, v] of dist) if (!done.has(n) && v.d < best) { best = v.d; cur = n; }
    if (cur === null || cur === to) break;
    done.add(cur);
    for (const e of index.graph.get(cur) || []) {
      const nd = dist.get(cur).d + e.d;
      if (!dist.has(e.to) || nd < dist.get(e.to).d) dist.set(e.to, { d: nd, ferry: dist.get(cur).ferry + e.ferry });
    }
  }
  return dist.get(to) || null;
}

// mapKm: road distance measured on the game map, used when the save has no exact distance
export function estimateLeg(session, from, to, mapKm = null) {
  const index = buildCoachIndex(session);
  const direct = index.legs.get(from + '>' + to);
  if (direct) {
    return { from, to, distance: median(direct.d), baseTime: median(direct.base), time: median(direct.time), ferryTime: median(direct.ferry, 0), exact: true };
  }
  const reverse = index.legs.get(to + '>' + from);
  const graph = reverse ? null : shortest(index, from, to);
  if (!reverse && mapKm > 0) {
    const baseTime = Math.max(5, Math.round(mapKm * index.baseRatio));
    return { from, to, distance: mapKm, baseTime, time: Math.round(baseTime * index.timeRatio), ferryTime: Math.round(graph?.ferry || 0), exact: false, map: true };
  }
  const r = reverse ? { d: median(reverse.d), ferry: median(reverse.ferry, 0) } : graph;
  if (!r) return { from, to, distance: null, exact: false };
  const distance = Math.round(r.d);
  const baseTime = Math.max(5, Math.round(distance * index.baseRatio));
  return { from, to, distance, baseTime, time: Math.round(baseTime * index.timeRatio), ferryTime: Math.round(r.ferry), exact: false };
}

export function routeLegs(session, source, targets, mapKm = []) {
  const legs = [];
  let from = stopNode(source);
  targets.forEach((t, i) => {
    const to = stopNode(t);
    legs.push(estimateLeg(session, from, to, mapKm[i]));
    from = to;
  });
  return legs;
}

// Viewpoints for tourist trips from a city terminal, nearest first; exact = the game already offered this trip
export function viewpointOptions(session, sourceId) {
  const source = stopNode(sourceId);
  return session.economy.getArray('bus_stops')
    .filter(id => id.startsWith('bus_stop.viewpoints.') && session.doc.get(id))
    .map(id => {
      const node = stopNode(id);
      const leg = estimateLeg(session, source, node);
      return { id, node, name: session.names.busStop(id), distance: leg.distance, exact: leg.exact };
    })
    .sort((a, b) => (b.exact - a.exact) || (a.distance ?? 1e9) - (b.distance ?? 1e9));
}

export function coachOptions(session) {
  const index = buildCoachIndex(session);
  const stops = session.economy.getArray('bus_stops').filter(id => session.doc.get(id));
  return {
    stops: stops.map(id => ({
      id,
      node: stopNode(id),
      type: id.startsWith('bus_stop.viewpoints.') ? 'viewpoint' : 'city',
      name: session.names.busStop(id),
      country: id.startsWith('bus_stop.city.') ? session.names.cityCountry(id.slice('bus_stop.city.'.length)) : '',
    })).sort((a, b) => a.name.localeCompare(b.name)),
    buses: index.buses.map(b => ({ ...b, name: session.names.busModel(b.id) })),
  };
}

const LINE_FIELDS = ['type', 'source', 'saved_targets', 'targets_distances', 'targets_times', 'targets_ferry_times', 'targets_base_times',
  'departure_time_of_day', 'bus_name', 'expiration_time', 'tight_schedule_rank', 'satisfaction_decrease_rank', 'low_acceleration_rank'];

// p: { source: bus_stop id, type: 'regular'|'tourist', targets: [node], bus, departure (minutes), expirationHours, ranks, discover }
export function createLine(session, p) {
  const stop = session.doc.get(p.source);
  if (!stop || stop.type !== 'bus_stop') throw new Error('Bus terminal not found');

  const sourceNode = stopNode(p.source);
  let targets = (p.targets || []).map(stopNode).filter(Boolean);

  if (p.type === 'tourist') {
    const vp = targets.find(t => t.startsWith('viewpoints.'));
    if (!vp) throw new Error('TOURIST_NEEDS_VIEWPOINT');
    if (!sourceNode.startsWith('city.')) throw new Error('TOURIST_NEEDS_CITY_SOURCE');
    targets = [vp, sourceNode];
  } else {
    if (!targets.length) throw new Error('ROUTE_NEEDS_STOPS');
    if (targets.some(t => !t.startsWith('city.'))) throw new Error('REGULAR_ONLY_CITIES');
  }

  const index = buildCoachIndex(session);
  const legs = routeLegs(session, p.source, targets, p.mapKm || []);

  // Distances and times edited by the user
  (p.legs || []).forEach((o, i) => {
    const leg = legs[i];
    if (!leg || !o) return;
    if (o.distance > 0 && o.distance !== leg.distance) {
      leg.distance = Math.round(o.distance);
      leg.baseTime = Math.max(5, Math.round(leg.distance * index.baseRatio));
      leg.time = Math.round(leg.baseTime * index.timeRatio);
      leg.exact = false;
    }
    if (o.time > 0) leg.time = Math.round(o.time);
  });
  if (legs.some(l => !l.distance)) throw new Error('UNKNOWN_DISTANCE');

  const expiration = session.gameTime + Math.max(1, Math.round((p.expirationHours ?? 72) * 60));
  const departure = ((Math.round(p.departure ?? 480) % 1440) + 1440) % 1440;
  const bus = p.bus || buildCoachIndex(session).buses[0]?.id;
  if (!bus) throw new Error('NO_BUS_MODEL');
  const ranks = p.ranks || {};

  const fields = {
    type: p.type === 'tourist' ? 'tourist' : 'regular',
    source: p.source,
    saved_targets: targets.map(t => `"${t}"`),
    targets_distances: legs.map(l => String(l.distance)),
    targets_times: legs.map(l => String(l.time)),
    targets_ferry_times: legs.map(l => String(l.ferryTime || 0)),
    targets_base_times: legs.map(l => String(l.baseTime)),
    departure_time_of_day: String(departure),
    bus_name: bus,
    expiration_time: String(expiration),
    tight_schedule_rank: String(ranks.tight_schedule || 0),
    satisfaction_decrease_rank: String(ranks.satisfaction_decrease || 0),
    low_acceleration_rank: String(ranks.low_acceleration || 0),
  };

  // Reuse a line offer slot of the terminal, or add a new one
  const offers = stop.getArray('lines_offer');
  const used = (session.createdLineSlots ||= new Map());
  const usedHere = used.get(p.source) || new Set();
  let slot = offers.findIndex((id, i) => !usedHere.has(i) && session.doc.get(id));
  let offer;

  if (slot >= 0) {
    offer = session.doc.get(offers[slot]);
  } else {
    const lines = [];
    for (const k of LINE_FIELDS) {
      const v = fields[k];
      if (Array.isArray(v)) { lines.push(` ${k}: ${v.length}`); v.forEach((x, i) => lines.push(` ${k}[${i}]: ${x}`)); }
      else lines.push(` ${k}: ${v}`);
    }
    offer = new Block('line_offer_data', session.doc.newNamelessId(), lines);
    session.doc.addBlock(offer, offers.length ? offers[offers.length - 1] : stop.id);
    offers.push(offer.id);
    stop.setArray('lines_offer', offers);
    slot = offers.length - 1;
  }

  for (const k of LINE_FIELDS) {
    if (Array.isArray(fields[k])) offer.setArray(k, fields[k]);
    else offer.set(k, fields[k]);
  }
  usedHere.add(slot);
  used.set(p.source, usedHere);

  setOfferEvent(session, p.source, slot, expiration);
  if (p.discover !== false && stop.get('discovered') !== 'true') stop.set('discovered', 'true');

  const total = legs.reduce((s, l) => s + l.distance, 0);
  session.log('coaches', `Ruta de autocar creada: ${session.names.busStop(p.source)} → ${targets.map(t => session.names.busStop(t)).join(' → ')} · ${total} km`);
  return { offerId: offer.id, slot, legs, total };
}
