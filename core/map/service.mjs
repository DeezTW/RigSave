// Map features for the UI: drawing data, road routes between stops, distances and stop ordering.
import { MapRouter, bestOrder } from './router.mjs';
import { buildJobIndex } from '../model/jobs.mjs';

const DEFAULT_RATIO = { ets2: 17.7, ats: 19 }; // in-game km per 1000 map metres (calibrated per save)

export class MapService {
  constructor(game, map) {
    this.game = game;
    this.map = map;
    this.router = new MapRouter(map);
    this._companyIndex = new Map();
    for (const c of map.companies) this._companyIndex.set(c.city + '|' + c.company, c);
    this._render = null;
  }

  // --- points -------------------------------------------------------------------------------------
  // p: { city } | { city, company } | { viewpoint } | { x, z }

  position(p) {
    if (!p) return null;
    if (p.company) { const c = this._companyIndex.get(p.city + '|' + p.company); if (c) return { x: c.x, z: c.z, v: c.v }; }
    if (p.viewpoint) { const v = this.map.viewpoints?.[p.viewpoint]; if (v) return { x: v.x, z: v.z }; }
    if (p.city) { const c = this.map.cities[p.city]; if (c) return { x: c.x, z: c.z }; }
    if (Number.isFinite(p.x) && Number.isFinite(p.z)) return { x: p.x, z: p.z };
    return null;
  }

  vertex(p) {
    const pos = this.position(p);
    if (!pos) return -1;
    if (pos.v >= 0) return pos.v;
    return this.router.nearest(pos.x, pos.z);
  }

  // --- distances ----------------------------------------------------------------------------------

  // km per 1000 map metres, fitted to the exact distances of the job offers in the save
  ratio(session) {
    if (session.cache.mapRatio) return session.cache.mapRatio;
    const ratios = [];
    try {
      const bySource = new Map();
      for (const [k, e] of buildJobIndex(session).edges) {
        const [a, b] = k.split('|');
        if (!this.map.cities[a] || !this.map.cities[b] || e.ferryTime > 0) continue;
        if (!bySource.has(a)) bySource.set(a, []);
        bySource.get(a).push([b, Math.min(...e.distances)]);
      }
      let runs = 0;
      for (const [a, list] of bySource) {
        if (runs++ >= 12) break;
        const r = this.router.costsFrom(this.vertex({ city: a }), list.map(([b]) => this.vertex({ city: b })));
        list.forEach(([, km], i) => {
          const m = r.meters[i];
          if (m > 3000 && Number.isFinite(m)) { const q = km / (m / 1000); if (q > 8 && q < 30) ratios.push(q); }
        });
      }
    } catch { /* no offers */ }
    ratios.sort((x, y) => x - y);
    session.cache.mapRatio = ratios.length >= 5 ? ratios[ratios.length >> 1] : DEFAULT_RATIO[this.game];
    return session.cache.mapRatio;
  }

  km(session, meters) { return Math.max(1, Math.round(meters / 1000 * this.ratio(session))); }

  // Road distance in km from one point to many: [km | null]
  distances(session, from, targets) {
    const r = this.router.costsFrom(this.vertex(from), targets.map(t => this.vertex(t)));
    return r.meters.map(m => (Number.isFinite(m) ? this.km(session, m) : null));
  }

  // --- routes -------------------------------------------------------------------------------------

  // Route through the points in order: { legs: [{ km, ferry, points: Float32Array }], km }
  route(session, points) {
    const legs = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const a = this.vertex(points[i]), b = this.vertex(points[i + 1]);
      const r = this.router.route(a, b);
      if (!r) { legs.push({ km: null, ferry: false, points: new Float32Array(0) }); continue; }
      const g = this.router.geometry(r.edges);
      // join the snapped road to the exact point positions
      const pa = this.position(points[i]), pb = this.position(points[i + 1]);
      const pts = [pa.x, pa.z, ...g.points, pb.x, pb.z];
      legs.push({ km: this.km(session, r.meters), ferry: g.ferry, points: Float32Array.from(pts) });
    }
    return { legs, km: legs.reduce((s, l) => s + (l.km || 0), 0) };
  }

  // Shortest visiting order of points[1..] starting at points[0]
  order(session, points) {
    const vs = points.map(p => this.vertex(p));
    const matrix = vs.map(v => this.router.costsFrom(v, vs).cost);
    const order = bestOrder(matrix);
    const len = seq => seq.reduce((s, j, i) => s + matrix[i === 0 ? 0 : seq[i - 1]][j], 0);
    const current = points.slice(1).map((_, i) => i + 1);
    const before = len(current), after = order ? len(order) : before;
    return { order: order || current, improvement: before > 0 && Number.isFinite(before) ? 1 - after / before : 0 };
  }

  // --- drawing ------------------------------------------------------------------------------------

  renderData(session) {
    if (!this._render) {
      const { geo, eGeo, eGeoN, eCls, areas } = this.map;
      let count = 0, edges = 0;
      for (let e = 0; e < eCls.length; e++) if (eCls[e] <= 3) { count += eGeoN[e]; edges++; }
      const coords = new Float32Array(count * 2);
      const offsets = new Uint32Array(edges + 1);
      const cls = new Uint8Array(edges);
      let p = 0, k = 0;
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let e = 0; e < eCls.length; e++) {
        if (eCls[e] > 3) continue;
        offsets[k] = p; cls[k] = eCls[e]; k++;
        for (let i = 0; i < eGeoN[e]; i++) {
          const x = geo[2 * (eGeo[e] + i)], z = geo[2 * (eGeo[e] + i) + 1];
          coords[2 * p] = x; coords[2 * p + 1] = z; p++;
          if (eCls[e] !== 3) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
        }
      }
      offsets[k] = p;
      let ac = 0;
      for (const a of areas) ac += a.p.length;
      const areaCoords = new Float32Array(ac), areaOffsets = new Uint32Array(areas.length + 1);
      ac = 0;
      areas.forEach((a, i) => { areaOffsets[i] = ac / 2; areaCoords.set(a.p, ac); ac += a.p.length; });
      areaOffsets[areas.length] = ac / 2;
      this._render = { coords, offsets, cls, areaCoords, areaOffsets, bounds: { minX, minZ, maxX, maxZ } };
    }
    const names = session.names;
    return {
      game: this.game,
      ...this._render,
      cities: Object.entries(this.map.cities).map(([token, c]) => ({ token, name: names.city(token), country: names.cityCountry(token), x: c.x, z: c.z })),
      viewpoints: Object.entries(this.map.viewpoints || {}).map(([token, v]) => ({ token, name: names.busStop('bus_stop.viewpoints.' + token), x: v.x, z: v.z })),
      companies: this.map.companies.map(c => ({ city: c.city, company: c.company, x: c.x, z: c.z })),
    };
  }
}
