// Road routing over the network extracted by core/gamedata/mapdata.mjs (A* / Dijkstra).

const DRAWN = new Set([0, 1, 2]);

class Heap {
  constructor() { this.v = []; this.p = []; }
  get size() { return this.v.length; }
  push(v, p) {
    const V = this.v, P = this.p;
    let i = V.length; V.push(v); P.push(p);
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (P[j] <= p) break;
      V[i] = V[j]; P[i] = P[j]; i = j;
    }
    V[i] = v; P[i] = p;
  }
  pop() {
    const V = this.v, P = this.p;
    const top = V[0];
    const lv = V.pop(), lp = P.pop();
    if (V.length) {
      let i = 0;
      const n = V.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && P[c + 1] < P[c]) c++;
        if (P[c] >= lp) break;
        V[i] = V[c]; P[i] = P[c]; i = c;
      }
      V[i] = lv; P[i] = lp;
    }
    return top;
  }
}

export class MapRouter {
  constructor(map) {
    this.map = map;
    const n = map.vx.length, E = map.eFrom.length;
    this.n = n;

    // usable edges and their cost
    const cost = new Float64Array(E);
    const deg = new Uint32Array(n + 1);
    this.visible = new Uint8Array(n);
    for (let e = 0; e < E; e++) {
      const c = map.eCls[e], f = map.eFrom[e], t = map.eTo[e];
      let w = map.eLen[e];
      if (c === 4) {
        // roads hidden from the map: short connectors only, discouraged
        if (Math.hypot(map.vx[f] - map.vx[t], map.vz[f] - map.vz[t]) > 1500) { cost[e] = -1; continue; }
        w *= 3;
      } else if (c === 5) w *= 1.5;
      cost[e] = Math.max(w, 0.1);
      deg[f]++; deg[t]++;
      if (DRAWN.has(c)) { this.visible[f] = 1; this.visible[t] = 1; }
    }
    // CSR adjacency (both directions)
    const start = new Uint32Array(n + 1);
    for (let i = 0; i < n; i++) start[i + 1] = start[i] + deg[i];
    const fill = start.slice(0, n);
    const adjTo = new Uint32Array(start[n]), adjEdge = new Int32Array(start[n]), adjCost = new Float64Array(start[n]);
    for (let e = 0; e < E; e++) {
      if (cost[e] < 0) continue;
      const f = map.eFrom[e], t = map.eTo[e];
      let k = fill[f]++; adjTo[k] = t; adjEdge[k] = e + 1; adjCost[k] = cost[e];   // +: forward
      k = fill[t]++; adjTo[k] = f; adjEdge[k] = -(e + 1); adjCost[k] = cost[e];     // -: backward
    }
    Object.assign(this, { start, adjTo, adjEdge, adjCost });

    // grid of visible vertices for snapping
    this.cell = 2000;
    this.grid = new Map();
    for (let i = 0; i < n; i++) {
      if (!this.visible[i]) continue;
      const k = this._cellKey(Math.floor(map.vx[i] / this.cell), Math.floor(map.vz[i] / this.cell));
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push(i);
    }
  }

  _cellKey(cx, cz) { return (cx + 100000) * 200003 + (cz + 100000); }

  nearest(x, z, maxRadius = 30000) {
    const { vx, vz } = this.map;
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let best = -1, bestD = Infinity;
    for (let r = 0; r * this.cell <= maxRadius; r++) {
      for (let i = -r; i <= r; i++)
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          for (const v of this.grid.get(this._cellKey(cx + i, cz + j)) || []) {
            const d = (vx[v] - x) ** 2 + (vz[v] - z) ** 2;
            if (d < bestD) { bestD = d; best = v; }
          }
        }
      if (best >= 0 && Math.sqrt(bestD) <= r * this.cell) break;
    }
    return best;
  }

  // A*; returns { meters (road length, ferries excluded), cost, edges: [signed edge ids] } or null
  route(a, b) {
    if (a < 0 || b < 0) return null;
    if (a === b) return { meters: 0, edges: [] };
    const { vx, vz, eLen } = this.map;
    const g = new Float64Array(this.n).fill(Infinity);
    const via = new Int32Array(this.n);
    const closed = new Uint8Array(this.n);
    const h = v => Math.hypot(vx[v] - vx[b], vz[v] - vz[b]);
    const heap = new Heap();
    g[a] = 0; heap.push(a, h(a));
    while (heap.size) {
      const u = heap.pop();
      if (closed[u]) continue;
      if (u === b) break;
      closed[u] = 1;
      for (let k = this.start[u]; k < this.start[u + 1]; k++) {
        const v = this.adjTo[k];
        const nd = g[u] + this.adjCost[k];
        if (nd < g[v]) { g[v] = nd; via[v] = this.adjEdge[k]; heap.push(v, nd + h(v)); }
      }
    }
    if (g[b] === Infinity) return null;
    const edges = [];
    let meters = 0;
    for (let v = b; v !== a;) {
      const se = via[v], e = Math.abs(se) - 1;
      edges.push(se);
      if (this.map.eCls[e] !== 3) meters += eLen[e];
      v = se > 0 ? this.map.eFrom[e] : this.map.eTo[e];
    }
    edges.reverse();
    return { meters, cost: g[b], edges };
  }

  // Dijkstra from a to every target: { cost: [], meters: [] } (meters = road length, ferries excluded)
  costsFrom(a, targets) {
    const want = new Map();
    targets.forEach((t, i) => { if (t >= 0) { if (!want.has(t)) want.set(t, []); want.get(t).push(i); } });
    const cost = targets.map(() => Infinity), meters = targets.map(() => Infinity);
    if (a < 0) return { cost, meters };
    const { eLen, eCls } = this.map;
    const g = new Float64Array(this.n).fill(Infinity);
    const m = new Float64Array(this.n);
    const closed = new Uint8Array(this.n);
    const heap = new Heap();
    let left = want.size;
    g[a] = 0; heap.push(a, 0);
    while (heap.size && left) {
      const u = heap.pop();
      if (closed[u]) continue;
      closed[u] = 1;
      if (want.has(u)) { for (const i of want.get(u)) { cost[i] = g[u]; meters[i] = m[u]; } left--; }
      for (let k = this.start[u]; k < this.start[u + 1]; k++) {
        const v = this.adjTo[k];
        const nd = g[u] + this.adjCost[k];
        if (nd < g[v]) {
          g[v] = nd;
          const e = Math.abs(this.adjEdge[k]) - 1;
          m[v] = m[u] + (eCls[e] === 3 ? 0 : eLen[e]);
          heap.push(v, nd);
        }
      }
    }
    return { cost, meters };
  }

  // Flat [x, z, x, z, ...] polyline for a route, plus whether it uses a ferry
  geometry(edges) {
    const { geo, eGeo, eGeoN, eCls } = this.map;
    const pts = [];
    let ferry = false;
    for (const se of edges) {
      const e = Math.abs(se) - 1;
      if (eCls[e] === 3) ferry = true;
      const o = eGeo[e], n = eGeoN[e];
      const seg = [];
      for (let i = 0; i < n; i++) seg.push(geo[2 * (o + i)], geo[2 * (o + i) + 1]);
      if (se < 0) for (let i = n - 1; i >= 0; i--) pts.push(seg[2 * i], seg[2 * i + 1]);
      else pts.push(...seg);
    }
    // drop consecutive duplicates
    const out = [];
    for (let i = 0; i < pts.length; i += 2) {
      const l = out.length;
      if (l && Math.abs(out[l - 2] - pts[i]) < 0.5 && Math.abs(out[l - 1] - pts[i + 1]) < 0.5) continue;
      out.push(pts[i], pts[i + 1]);
    }
    return { points: out, ferry };
  }
}

// Best visiting order for stops after a fixed origin (open path), by exhaustive search up to 8 stops.
// matrix[i][j]: cost from point i to point j, where point 0 is the origin.
export function bestOrder(matrix) {
  const n = matrix.length - 1;
  if (n <= 1) return [...Array(n).keys()].map(i => i + 1);
  let best = null, bestCost = Infinity;
  const used = new Array(n + 1).fill(false);
  const path = [];
  const go = (last, cost) => {
    if (cost >= bestCost) return;
    if (path.length === n) { bestCost = cost; best = [...path]; return; }
    for (let i = 1; i <= n; i++) {
      if (used[i]) continue;
      used[i] = true; path.push(i);
      go(i, cost + matrix[last][i]);
      path.pop(); used[i] = false;
    }
  };
  go(0, 0);
  return best;
}
