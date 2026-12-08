import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SiiDocument, parseNumber } from '../core/sii.mjs';
import { formatSingle } from '../core/bsii.mjs';
import { cityHash64 } from '../core/gamedata/cityhash.mjs';
import { levelInfo, xpForLevel, XP_TABLES } from '../core/levels.mjs';
import { prettyModel, Names } from '../core/names.mjs';

const SAMPLE = [
  'SiiNunit', '{',
  'economy : _nameless.1.2.3 {',
  ' bank: _nameless.1.2.4',
  ' event_queue: _nameless.1.2.5',
  ' experience_points: 48',
  ' visited_cities: 2',
  ' visited_cities[0]: berlin',
  ' visited_cities[1]: praha',
  ' visited_cities_count: 2',
  ' visited_cities_count[0]: 1',
  ' visited_cities_count[1]: 3',
  ' companies: 0',
  ' unknown_new_field: "keep me"',
  '}',
  '',
  'bank : _nameless.1.2.4 {',
  ' money_account: 18507',
  '}',
  '',
  'economy_event_queue : _nameless.1.2.5 {',
  ' data: 0',
  '}',
  '',
  '}',
].join('\r\n');

test('unchanged document is written back identically', () => {
  const doc = new SiiDocument(SAMPLE);
  assert.equal(doc.toText(), SAMPLE);
  assert.equal(doc.dirtyCount, 0);
});

test('editing keeps unknown fields and order', () => {
  const doc = new SiiDocument(SAMPLE);
  const e = doc.first('economy');
  e.set('experience_points', '200');
  e.setArray('visited_cities', ['berlin', 'praha', 'wien']);
  const text = doc.toText();
  assert.match(text, / experience_points: 200\r\n/);
  assert.match(text, / visited_cities: 3\r\n visited_cities\[0\]: berlin\r\n visited_cities\[1\]: praha\r\n visited_cities\[2\]: wien\r\n/);
  assert.match(text, / unknown_new_field: "keep me"/);
  assert.ok(text.indexOf('experience_points') < text.indexOf('visited_cities') && text.indexOf('visited_cities') < text.indexOf('unknown_new_field'));
  assert.equal(doc.get('_nameless.1.2.4').toText(), new SiiDocument(SAMPLE).get('_nameless.1.2.4').toText());
});

test('arrays and empty arrays', () => {
  const doc = new SiiDocument(SAMPLE);
  const e = doc.first('economy');
  assert.deepEqual(e.getArray('visited_cities_count'), ['1', '3']);
  assert.deepEqual(e.getArray('companies'), []);
});

test('new nameless ids are unique and well formed', () => {
  const doc = new SiiDocument(SAMPLE);
  const a = doc.newNamelessId(), b = doc.newNamelessId();
  assert.notEqual(a, b);
  assert.match(a, /^_nameless\.[0-9a-f]+(\.[0-9a-f]{4})*$/);
  assert.ok(!doc.byId.has(a));
});

test('float formatting and parsing', () => {
  assert.equal(formatSingle(0), '0');
  assert.equal(formatSingle(1), '1');
  assert.equal(formatSingle(0.5), '&3f000000');
  assert.equal(formatSingle(1e7), '&4b189680');
  assert.equal(parseNumber('&3f000000'), 0.5);
  assert.equal(parseNumber('nil', 7), 7);
});

test('cityhash of empty path (archive root)', () => {
  // CityHash64("") is the K2 constant
  assert.equal(cityHash64(Buffer.alloc(0)), 0x9ae16a3b2f90404fn);
});

test('levels', () => {
  const table = XP_TABLES.ets2;
  assert.equal(levelInfo(0, table).level, 0);
  assert.equal(levelInfo(199, table).level, 0);
  assert.equal(levelInfo(200, table).level, 1);
  assert.equal(levelInfo(1252, table).level, 2);
  assert.equal(levelInfo(xpForLevel(37, table), table).level, 37);
  assert.equal(xpForLevel(31, table) - xpForLevel(30, table), 6800);
});

test('names', () => {
  assert.equal(prettyModel('vnl2025'), 'VNL 2025');
  assert.equal(prettyModel('f150_23'), 'F150 (2023)');
  const n = new Names(null);
  assert.equal(n.busModel('scania_touring_23_129h4_450_2'), 'Scania Touring · 12.9 m 4x2 · 450 CV');
  assert.equal(n.busModel('volvo_9700_23_143d6_500'), 'Volvo 9700 DD · 14.3 m 6x2*4 · 500 CV');
  assert.equal(n.vehicleFromPath('/def/vehicle/truck/volvo.vnl2025/data.sii').name, 'Volvo VNL 2025');
});
