// Extracts the road network, cities, companies and ferry ports from the installed game's map
// sectors (map/<name>/sec*.base inside the .scs archives).
//
// Sector .base layout (map format 9xx, see sk-zk/TruckLib for the full item definitions):
//   header: u32 coreVersion, token gameId, u32 gameMapVersion
//   u32 itemCount, items (type-specific, no length prefix)
//   u32 nodeCount, nodes (56 bytes each)
//   u32 visAreaChildCount, u64 uids
// Items have no length prefix, so instead of decoding every item type the node table is located
// from the end of the file, and the few item types needed here are found by their header
// (u32 type + u64 uid) using the item uids that the nodes reference.
import fs from 'node:fs';
import path from 'node:path';
import { HashFsArchive } from './hashfs.mjs';

const NODE_SIZE = 56;
const KDOP_ITEM = 8 + 40 + 4 + 1; // uid, bounds, flags, view distance

const T_ROAD = 0x03, T_PREFAB = 0x04, T_COMPANY = 0x06, T_CITY = 0x0C, T_FERRY = 0x13, T_BUS_STOP = 0x25, T_MAP_AREA = 0x2A;
const WANTED = new Set([T_ROAD, T_PREFAB, T_COMPANY, T_CITY, T_FERRY, T_BUS_STOP, T_MAP_AREA]);

const CHARS = '\0' + '0123456789abcdefghijklmnopqrstuvwxyz_';
export function decodeToken(lo, hi) {
  let v = BigInt(hi) * 4294967296n + BigInt(lo);
  let s = '';
  while (v > 0n) {
    const i = Number(v % 38n);
    if (i === 0) return null;
    s += CHARS[i];
    v /= 38n;
  }
  return s;
}
const tokenAt = (b, o) => decodeToken(b.readUInt32LE(o), b.readUInt32LE(o + 4));

// 53-bit key for a 64-bit uid (collisions are astronomically unlikely for map uids)
const key = (lo, hi) => (hi & 0x1fffff) * 4294967296 + lo;
const keyAt = (b, o) => key(b.readUInt32LE(o), b.readUInt32LE(o + 4));

// --- node table -----------------------------------------------------------------------------------

function quatOk(b, o) {
  const w = b.readFloatLE(o), x = b.readFloatLE(o + 4), y = b.readFloatLE(o + 8), z = b.readFloatLE(o + 12);
  const n = w * w + x * x + y * y + z * z;
  return n > 0.98 && n < 1.02;
}

// Returns { start, count } of the node table, or null. The file ends with
// [u32 nodeCount][nodes][u32 visCount][u64 uids]; every visCount candidate is tried and the
// largest node table whose rotations are all unit quaternions wins.
export function locateNodes(b) {
  const L = b.length;
  let best = null;
  for (let m = 0; m < 4096 && L - 4 - 8 * m >= 20; m++) {
    const visStart = L - 4 - 8 * m;
    if (b.readUInt32LE(visStart) !== m) continue;
    for (let n = 0; visStart - 4 - NODE_SIZE * n >= 20; n++) {
      const at = visStart - 4 - NODE_SIZE * n;
      if (b.readUInt32LE(at) !== n) continue;
      let ok = true;
      for (let i = 0; i < n && ok; i++) ok = quatOk(b, at + 4 + i * NODE_SIZE + 20);
      if (ok && (!best || n > best.count)) best = { start: at + 4, count: n };
    }
  }
  return best;
}

// --- extraction -----------------------------------------------------------------------------------

function listSectorFiles(gameDir, mapName) {
  const files = new Map(); // name -> archive path (later archives win)
  const scs = fs.readdirSync(gameDir).filter(f => f.toLowerCase().endsWith('.scs'));
  const ordered = [...scs.filter(f => !f.startsWith('dlc_')).sort(), ...scs.filter(f => f.startsWith('dlc_')).sort()];
  for (const f of ordered) {
    let a;
    try { a = new HashFsArchive(path.join(gameDir, f)); } catch { continue; }
    try {
      const l = a.listDir('map/' + mapName);
      if (l) for (const n of l.files) if (n.endsWith('.base')) files.set(n, path.join(gameDir, f));
    } finally { a.close(); }
  }
  return files;
}

function readDefs(gameDir) {
  // road looks (for road classification) and ferry connections
  const looks = {}, ferries = [], viewpoints = {}, prefabKinds = {};
  const scs = fs.readdirSync(gameDir).filter(f => f.toLowerCase().endsWith('.scs') && (f === 'def.scs' || f.startsWith('dlc_')));
  for (const f of scs) {
    let a;
    try { a = new HashFsArchive(path.join(gameDir, f)); } catch { continue; }
    try {
      const w = a.listDir('def/world');
      for (const n of w?.files || []) {
        if (!/^road_look.*\.sii$/.test(n)) continue;
        const t = (a.readFile('def/world/' + n) || Buffer.alloc(0)).toString('utf8');
        for (const m of t.matchAll(/road_look\s*:\s*([\w.]+)\s*\{([\s\S]*?)\n\s*\}/g)) {
          const body = m[2];
          const lanesR = (body.match(/lanes_right\[\]/g) || []).length;
          const lanesL = (body.match(/lanes_left\[\]/g) || []).length;
          const name = (/name:\s*"([^"]*)"/.exec(body) || [])[1] || '';
          looks[m[1].replace(/^road\./, '')] = { lanes: Math.max(lanesR, lanesL), name };
        }
      }
      // truck dealers and recruitment agencies, by prefab model
      for (const n of w?.files || []) {
        if (!/^prefab.*\.sii$/.test(n)) continue;
        const t = (a.readFile('def/world/' + n) || Buffer.alloc(0)).toString('utf8');
        for (const m of t.matchAll(/prefab_model\s*:\s*prefab\.(\w+)\s*\{([\s\S]*?)\n\s*\}/g)) {
          const desc = (/prefab_desc\s*:\s*"([^"]*)"/.exec(m[2]) || [])[1] || '';
          if (/dealer/i.test(desc)) prefabKinds[m[1]] = 'dealer';
          else if (/recruitment/i.test(desc)) prefabKinds[m[1]] = 'recruitment';
        }
      }
      const pa = a.listDir('def/photo_album');
      for (const n of pa?.files || []) {
        const t = (a.readFile('def/photo_album/' + n) || Buffer.alloc(0)).toString('utf8');
        for (const m of t.matchAll(/photo_album_item\s*:\s*album\.viewpoints\.(\w+)\s*\{([\s\S]*?)\n\s*\}/g)) {
          const uid = /objects_uid\[\]\s*:\s*0x([0-9A-Fa-f]+)/.exec(m[2]);
          if (!uid) continue;
          const v = BigInt('0x' + uid[1]);
          viewpoints[m[1]] = key(Number(v & 0xffffffffn), Number(v >> 32n));
        }
      }
      const fc = a.listDir('def/ferry/connection');
      for (const n of fc?.files || []) {
        const t = (a.readFile('def/ferry/connection/' + n) || Buffer.alloc(0)).toString('utf8');
        for (const m of t.matchAll(/ferry_connection\s*:\s*conn\.([\w]+)\.([\w]+)\s*\{([\s\S]*?)\n\s*\}/g)) {
          const dist = Number((/distance\s*:\s*([\d.]+)/.exec(m[3]) || [])[1] || 0);
          ferries.push([m[1], m[2], dist]);
        }
      }
    } finally { a.close(); }
  }
  return { looks, ferries, viewpoints, prefabKinds };
}

export async function extractMap(gameDir, mapName, onProgress = () => {}) {
  const sectorFiles = listSectorFiles(gameDir, mapName);
  const { looks, ferries, viewpoints, prefabKinds } = readDefs(gameDir);
  const vpByKey = new Map(Object.entries(viewpoints).map(([k, v]) => [v, k]));
  const vpPos = {};

  const nodes = new Map(); // key -> [x, z, tx, tz]  (tx/tz: unit forward direction)
  const refs = new Map();  // item key -> { start: nodeKey (fw), end: nodeKey (bw) }, from every sector
  const roads = [], prefabs = [], cities = [], companies = [], ports = [], busStops = [], areas = [];
  const accepted = new Set(), pending = [];

  // Decodes the start of an item; returns null when the bytes do not look like one
  const parseItem = (b, p, type) => {
    const q = p + 4, ik = keyAt(b, q);
    const uid = () => b.readBigUInt64LE(q).toString();
    if (type === T_ROAD) {
      const k3 = b[q + 50], k4 = b[q + 51], r4 = b[q + 56];
      const look = tokenAt(b, q + 57);
      if (!look) return null;
      return { kind: 'road', item: { k: ik, uid: uid(), look, secret: !!(k3 & 1), hidden: !!(k4 & 2), avoid: !!(r4 & 16), city: !!(k3 & 8) } };
    }
    let o = q + KDOP_ITEM;
    const flags = b.readUInt32LE(q + 48);
    if (type === T_PREFAB) {
      const model = tokenAt(b, o); o += 16;
      if (!model) return null;
      const parts = b.readUInt32LE(o); if (parts > 64) return null; o += 4 + parts * 8;
      const n = b.readUInt32LE(o); if (n < 1 || n > 16) return null; o += 4;
      const list = [];
      for (let i = 0; i < n; i++) list.push(keyAt(b, o + i * 8));
      o += n * 8;
      const slaves = b.readUInt32LE(o); if (slaves > 256) return null; o += 4 + slaves * 8;
      const ferry = keyAt(b, o);
      return { kind: 'prefab', item: { k: ik, uid: uid(), model, nodes: list, ferry, hidden: !!(flags & (1 << 17)), secret: !!(flags & (1 << 5)) } };
    }
    if (type === T_CITY) {
      const city = tokenAt(b, o);
      return city ? { kind: 'city', item: { city, w: b.readFloatLE(o + 8), h: b.readFloatLE(o + 12), node: keyAt(b, o + 16), hidden: !!(flags & 1) } } : null;
    }
    if (type === T_COMPANY) {
      const city = tokenAt(b, o), company = tokenAt(b, o + 16);
      return city && company ? { kind: 'company', item: { city, company, prefab: keyAt(b, o + 8), node: keyAt(b, o + 24) } } : null;
    }
    if (type === T_FERRY) {
      const port = tokenAt(b, o);
      return port ? { kind: 'port', item: { k: ik, port, prefab: keyAt(b, o + 8), node: keyAt(b, o + 16) } } : null;
    }
    if (type === T_BUS_STOP) {
      const city = tokenAt(b, o);
      return city ? { kind: 'busStop', item: { city, prefab: keyAt(b, o + 8), node: keyAt(b, o + 16) } } : null;
    }
    if (type === T_MAP_AREA) {
      const n = b.readUInt32LE(o); if (n < 3 || n > 4096) return null; o += 4;
      const list = [];
      for (let i = 0; i < n; i++) list.push(keyAt(b, o + i * 8));
      if (flags & 24) return { kind: 'skip' };
      return { kind: 'area', item: { nodes: list, color: b.readUInt32LE(o + n * 8), over: !!(flags & 1) } };
    }
    return null;
  };
  const lists = { road: roads, prefab: prefabs, city: cities, company: companies, port: ports, busStop: busStops, area: areas };
  const accept = (k, r) => { if (accepted.has(k)) return; accepted.add(k); if (lists[r.kind]) lists[r.kind].push(r.item); };

  const byArchive = new Map();
  for (const [name, arch] of sectorFiles) {
    if (!byArchive.has(arch)) byArchive.set(arch, []);
    byArchive.get(arch).push(name);
  }

  let done = 0;
  const total = sectorFiles.size;
  for (const [arch, names] of byArchive) {
    const a = new HashFsArchive(arch);
    try {
      for (const name of names) {
        onProgress(done++ / total);
        if (done % 25 === 0) await new Promise(r => setImmediate(r)); // keep the main process responsive
        const b = a.readFile(`map/${mapName}/${name}`);
        if (!b || b.length < 28) continue;
        const nt = locateNodes(b);
        if (!nt) continue;

        // nodes and the item uids they reference
        for (let i = 0; i < nt.count; i++) {
          const o = nt.start + i * NODE_SIZE;
          const nk = keyAt(b, o);
          const x = b.readInt32LE(o + 8) / 256, z = b.readInt32LE(o + 16) / 256;
          // forward = rotate (0,0,-1) by quaternion (w, x, y, z)
          const qw = b.readFloatLE(o + 20), qx = b.readFloatLE(o + 24), qy = b.readFloatLE(o + 28), qz = b.readFloatLE(o + 32);
          const fx = -(2 * (qx * qz + qw * qy));
          const fz = -(1 - 2 * (qx * qx + qy * qy));
          nodes.set(nk, [x, z, fx, fz]);
          const bw = keyAt(b, o + 36), fw = keyAt(b, o + 44);
          if (vpByKey.has(fw) || vpByKey.has(bw)) vpPos[vpByKey.get(fw) || vpByKey.get(bw)] ||= { x: Math.round(x), z: Math.round(z) };
          if (fw) { const r = refs.get(fw) || {}; r.start = nk; refs.set(fw, r); }
          if (bw) { const r = refs.get(bw) || {}; r.end = nk; refs.set(bw, r); }
        }

        // items of interest: accepted when a node references them; roads and prefabs whose
        // nodes live in another sector are kept aside and checked once every sector is read
        const end = nt.start - 4;
        for (let p = 20; p + 12 < end; p++) {
          const type = b[p];
          if (!WANTED.has(type) || b[p + 1] || b[p + 2] || b[p + 3]) continue;
          const ik = keyAt(b, p + 4);
          const known = refs.has(ik);
          if (!known && type !== T_ROAD && type !== T_PREFAB) continue;
          let r;
          try { r = parseItem(b, p, type); } catch { r = null; }
          if (!r) continue;
          if (known) accept(ik, r);
          else if (type === T_PREFAB || looks[r.item.look]) pending.push([ik, r]);
        }
      }
    } finally { a.close(); }
  }
  for (const [k, r] of pending) if (refs.has(k)) accept(k, r);
  const roadNodes = new Map();
  for (const r of roads) { const ref = refs.get(r.k); if (ref?.start && ref?.end) roadNodes.set(r.k, [ref.start, ref.end]); }
  onProgress(1);
  const net = buildNetwork({ nodes, roads: roads.filter(r => roadNodes.has(r.k)), roadNodes, prefabs, cities, companies, ports, busStops, areas, looks, ferries });
  net.viewpoints = vpPos;
  // map items the game lists in economy.discovered_items once seen (roads and prefabs shown on the map)
  net.discoverable = [...roads.filter(r => !r.hidden), ...prefabs.filter(p => !p.hidden)].map(x => x.uid);
  // cities with a truck dealer / recruitment agency (economy.unlocked_dealers / unlocked_recruitments)
  const services = { dealer: new Set(), recruitment: new Set() };
  for (const p of prefabs) {
    const kind = prefabKinds[p.model];
    if (!kind) continue;
    const n = p.nodes.map(k => nodes.get(k)).find(Boolean);
    const city = n && cityAt(cities, nodes, n[0], n[1]);
    if (city) services[kind].add(city);
  }
  net.dealers = [...services.dealer].sort();
  net.recruitments = [...services.recruitment].sort();
  if (process.env.TSS_MAP_DEBUG) net.debugItems = { roads, prefabs };
  return net;
}

// City whose area contains the point (the smallest one), else the nearest city within 3 km
function cityAt(cities, nodes, x, z) {
  let best = null, bestArea = Infinity, near = null, nearD = 3000 * 3000;
  for (const c of cities) {
    const n = nodes.get(c.node);
    if (!n) continue;
    const area = c.w * c.h;
    if (x >= n[0] && x <= n[0] + c.w && z >= n[1] && z <= n[1] + c.h && area < bestArea) { best = c.city; bestArea = area; }
    const dx = n[0] + c.w / 2 - x, dz = n[1] + c.h / 2 - z, d = dx * dx + dz * dz;
    if (d < nearD) { near = c.city; nearD = d; }
  }
  return best || near;
}

// --- network --------------------------------------------------------------------------------------

function roadClass(look, looks) {
  const l = looks[look];
  const lanes = l?.lanes || 1;
  if (lanes >= 2) return 0; // motorway / dual carriageway
  if (/hw|high|mot|exp/.test(look)) return 0;
  return 1;
}

// Samples a road's Hermite curve into points (flat x,z array, excluding the end point)
function sampleRoad(a, b, out) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  const steps = len < 60 ? 1 : Math.min(12, Math.ceil(len / 60));
  const m0x = a[2] * len, m0z = a[3] * len, m1x = b[2] * len, m1z = b[3] * len;
  // a road whose tangents point away from its end is drawn straight
  const straight = (m0x * dx + m0z * dz) < 0 || (m1x * dx + m1z * dz) < 0;
  out.push(a[0], a[1]);
  if (straight) return len;
  for (let i = 1; i < steps; i++) {
    const t = i / steps, t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    out.push(h00 * a[0] + h10 * m0x + h01 * b[0] + h11 * m1x, h00 * a[1] + h10 * m0z + h01 * b[1] + h11 * m1z);
  }
  return len;
}

function buildNetwork(raw) {
  const { nodes, roads, roadNodes, prefabs, looks } = raw;
  const vid = new Map(); // node key -> vertex index
  const vx = [], vz = [];
  const vertex = k => {
    let i = vid.get(k);
    if (i === undefined) {
      const n = nodes.get(k);
      if (!n) return -1;
      i = vx.length; vid.set(k, i); vx.push(n[0]); vz.push(n[1]);
    }
    return i;
  };

  // edges: from, to, length (m), class, geometry offset/count
  // classes: 0 motorway, 1 road, 2 prefab, 3 ferry, 4 road hidden from the UI map, 5 hidden prefab / ferry link
  const eFrom = [], eTo = [], eLen = [], eCls = [], eGeo = [], eGeoN = [], eCity = [];
  const geo = [];
  const addEdge = (f, t, len, cls, pts, city = 0) => {
    eFrom.push(f); eTo.push(t); eLen.push(Math.round(len * 10) / 10); eCls.push(cls); eCity.push(city);
    eGeo.push(geo.length / 2); eGeoN.push(pts.length / 2);
    for (const v of pts) geo.push(v);
  };

  for (const r of roads) {
    const [sk, ek] = roadNodes.get(r.k);
    const a = nodes.get(sk), b = nodes.get(ek);
    if (!a || !b) continue;
    const f = vertex(sk), t = vertex(ek);
    const pts = [];
    const len = sampleRoad(a, b, pts);
    pts.push(b[0], b[1]);
    let cls = roadClass(r.look, looks);
    if (r.hidden) cls = 4; // routable but not drawn
    addEdge(f, t, len * (r.avoid ? 3 : 1), cls, pts, r.city ? 1 : 0);
  }

  const prefabByKey = new Map();
  for (const p of prefabs) {
    prefabByKey.set(p.k, p);
    const vs = p.nodes.map(vertex).filter(i => i >= 0);
    // connect every pair of prefab nodes; geometry goes through the prefab centre
    if (vs.length < 2) continue;
    const cx = vs.reduce((s, i) => s + vx[i], 0) / vs.length, cz = vs.reduce((s, i) => s + vz[i], 0) / vs.length;
    for (let i = 0; i < vs.length; i++)
      for (let j = i + 1; j < vs.length; j++) {
        const A = vs[i], B = vs[j];
        const len = Math.hypot(vx[A] - cx, vz[A] - cz) + Math.hypot(vx[B] - cx, vz[B] - cz);
        addEdge(A, B, len, p.hidden ? 5 : 2, [vx[A], vz[A], cx, cz, vx[B], vz[B]]);
      }
  }

  // ferry ports: a virtual vertex linked to its prefab's nodes, and ferry edges between ports
  const portVertex = {};
  for (const p of raw.ports) {
    const n = nodes.get(p.node);
    if (!n) continue;
    const v = vx.length; vx.push(n[0]); vz.push(n[1]);
    portVertex[p.port] = v;
    const pf = prefabByKey.get(p.prefab);
    for (const nk of pf?.nodes || []) {
      const i = vertex(nk);
      if (i >= 0) addEdge(v, i, Math.hypot(vx[i] - n[0], vz[i] - n[1]), 5, [n[0], n[1], vx[i], vz[i]]);
    }
  }
  for (const [a, b, dist] of raw.ferries) {
    const A = portVertex[a], B = portVertex[b];
    if (A === undefined || B === undefined) continue;
    const straight = Math.hypot(vx[A] - vx[B], vz[A] - vz[B]);
    addEdge(A, B, Math.max(straight, (dist || 0) * 1000 / 19) * 1.5, 3, [vx[A], vz[A], vx[B], vz[B]]);
  }

  // cities: centre of the largest visible city area
  const cityPos = {};
  for (const c of raw.cities) {
    const n = nodes.get(c.node);
    if (!n || c.hidden) continue;
    const area = c.w * c.h;
    if (!cityPos[c.city] || cityPos[c.city].area < area) cityPos[c.city] = { x: n[0] + c.w / 2, z: n[1] + c.h / 2, area };
  }
  for (const c of raw.cities) { // cities with only hidden areas
    const n = nodes.get(c.node);
    if (n && !cityPos[c.city]) cityPos[c.city] = { x: n[0] + c.w / 2, z: n[1] + c.h / 2, area: c.w * c.h };
  }

  const prefabVertex = pk => {
    const pf = prefabByKey.get(pk);
    for (const nk of pf?.nodes || []) { const i = vid.get(nk); if (i !== undefined) return i; }
    return -1;
  };

  const companies = [];
  for (const c of raw.companies) {
    const n = nodes.get(c.node);
    if (!n) continue;
    companies.push({ city: c.city, company: c.company, x: Math.round(n[0]), z: Math.round(n[1]), v: prefabVertex(c.prefab) });
  }
  const busStops = [];
  for (const s of raw.busStops) {
    const n = nodes.get(s.node);
    if (n) busStops.push({ city: s.city, x: Math.round(n[0]), z: Math.round(n[1]), v: prefabVertex(s.prefab) });
  }

  const areas = [];
  for (const ar of raw.areas) {
    const pts = [];
    for (const nk of ar.nodes) { const n = nodes.get(nk); if (n) pts.push(Math.round(n[0]), Math.round(n[1])); }
    if (pts.length >= 6) areas.push({ c: ar.color, p: pts });
  }

  return {
    vx: vx.map(v => Math.round(v * 2) / 2), vz: vz.map(v => Math.round(v * 2) / 2), eFrom, eTo, eLen, eCls, eCity, eGeo, eGeoN, geo: geo.map(v => Math.round(v * 2) / 2),
    cities: Object.fromEntries(Object.entries(cityPos).map(([k, v]) => [k, { x: Math.round(v.x), z: Math.round(v.z) }])),
    companies, busStops, areas,
  };
}

// --- cache ----------------------------------------------------------------------------------------

export function mapSignature(gameDir) {
  return fs.readdirSync(gameDir).filter(f => f.endsWith('.scs')).sort().map(f => {
    const s = fs.statSync(path.join(gameDir, f));
    return `${f}:${s.size}:${Math.floor(s.mtimeMs)}`;
  }).join('|') + '#map5';
}

export async function loadMap(game, { gameDir, cacheDir, onProgress } = {}) {
  const mapName = game === 'ats' ? 'usa' : 'europe';
  const signature = mapSignature(gameDir);
  const file = cacheDir ? path.join(cacheDir, `map-${game}.json`) : null;
  if (file && fs.existsSync(file)) {
    try {
      const c = JSON.parse(await fs.promises.readFile(file, 'utf8'));
      if (c.signature === signature) return c.map;
    } catch { /* rebuild */ }
  }
  const map = await extractMap(gameDir, mapName, onProgress);
  if (file) {
    fs.mkdirSync(cacheDir, { recursive: true });
    await fs.promises.writeFile(file, JSON.stringify({ signature, map }));
  }
  return map;
}
