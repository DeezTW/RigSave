import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeToken, locateNodes } from '../core/gamedata/mapdata.mjs';
import { MapRouter, bestOrder } from '../core/map/router.mjs';

const CHARS = '\0' + '0123456789abcdefghijklmnopqrstuvwxyz_';
function encodeToken(s) {
  let v = 0n;
  for (let i = s.length - 1; i >= 0; i--) v = v * 38n + BigInt(CHARS.indexOf(s[i]));
  return [Number(v & 0xffffffffn), Number(v >> 32n)];
}

test('tokens decode', () => {
  for (const s of ['berlin', 'road_hw_1', 'a1']) assert.equal(decodeToken(...encodeToken(s)), s);
});

test('node table is found from the end of a sector file', () => {
  const nodes = 3, vis = 1;
  const items = Buffer.alloc(77, 0x5a); // opaque item data
  const b = Buffer.alloc(16 + 4 + items.length + 4 + nodes * 56 + 4 + vis * 8);
  b.writeUInt32LE(907, 0);
  b.writeUInt32LE(1, 16);
  items.copy(b, 20);
  let o = 20 + items.length;
  b.writeUInt32LE(nodes, o); o += 4;
  for (let i = 0; i < nodes; i++) {
    b.writeUInt32LE(100 + i, o);           // uid
    b.writeInt32LE(256 * (10 * i), o + 8); // x
    b.writeFloatLE(1, o + 20);             // quaternion w
    o += 56;
  }
  b.writeUInt32LE(vis, o);
  b.writeUInt32LE(0xdeadbeef, o + 4); b.writeUInt32LE(0x12345678, o + 8); // vis uid
  const r = locateNodes(b);
  assert.deepEqual(r, { start: 20 + items.length + 4, count: nodes });
});

// 0 - 1 - 2 in a line, plus a long detour 0 - 3 - 2
function smallMap() {
  return {
    vx: [0, 1000, 2000, 1000], vz: [0, 0, 0, 3000],
    eFrom: [0, 1, 0, 3], eTo: [1, 2, 3, 2], eLen: [1000, 1000, 3200, 3200], eCls: [1, 1, 1, 1], eCity: [0, 0, 0, 0],
    eGeo: [0, 2, 4, 6], eGeoN: [2, 2, 2, 2],
    geo: [0, 0, 1000, 0, 1000, 0, 2000, 0, 0, 0, 1000, 3000, 1000, 3000, 2000, 0],
    cities: {}, companies: [], busStops: [], areas: [],
  };
}

test('router finds the shortest road and its geometry', () => {
  const r = new MapRouter(smallMap());
  const route = r.route(0, 2);
  assert.equal(route.meters, 2000);
  assert.deepEqual(r.geometry(route.edges).points, [0, 0, 1000, 0, 2000, 0]);
  // reverse direction walks the edges backwards
  assert.deepEqual(r.geometry(r.route(2, 0).edges).points, [2000, 0, 1000, 0, 0, 0]);
  assert.equal(r.nearest(1900, 100), 2);
  assert.deepEqual(r.costsFrom(0, [1, 2]).meters, [1000, 2000]);
});

test('best stop order avoids going back and forth', () => {
  // points on a line: origin 0, stops at 30, 10, 20 -> best order 10, 20, 30
  const xs = [0, 30, 10, 20];
  const matrix = xs.map(a => xs.map(b => Math.abs(a - b)));
  assert.deepEqual(bestOrder(matrix), [2, 3, 1]);
});
