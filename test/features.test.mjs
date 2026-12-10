// Repair options, engine / transmission swap and "discover everything" on a small save.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SaveSession } from '../core/session.mjs';
import { repairInUse, vehicleParts, setVehiclePart } from '../core/model/vehicles.mjs';
import { discoveryStatus, discoverEverything } from '../core/model/world.mjs';

const GAME = [
  'SiiNunit', '{',
  'economy : _nameless.1.0.1 {',
  ' bank: _nameless.1.0.2',
  ' player: _nameless.1.0.3',
  ' companies: 2',
  ' companies[0]: company.volatile.tradeaux.berlin',
  ' companies[1]: company.volatile.tradeaux.paris',
  ' garages: 1',
  ' garages[0]: garage.prague',
  ' bus_stops: 1',
  ' bus_stops[0]: bus_stop.city.berlin',
  ' game_time: 600',
  ' visited_cities: 1',
  ' visited_cities[0]: berlin',
  ' visited_cities_count: 1',
  ' visited_cities_count[0]: 3',
  ' discovered_cutscene_items: 1',
  ' discovered_cutscene_items[0]: 900',
  ' discovered_cutscene_items_states: 1',
  ' discovered_cutscene_items_states[0]: 2',
  ' unlocked_dealers: 1',
  ' unlocked_dealers[0]: berlin',
  ' unlocked_recruitments: 0',
  ' discovered_items: 2',
  ' discovered_items[0]: 5',
  ' discovered_items[1]: 20',
  '}',
  'bank : _nameless.1.0.2 {',
  ' money_account: 100',
  '}',
  'player : _nameless.1.0.3 {',
  ' assigned_truck: _nameless.1.0.4',
  ' trucks: 1',
  ' trucks[0]: _nameless.1.0.4',
  '}',
  'vehicle : _nameless.1.0.4 {',
  ' accessories: 3',
  ' accessories[0]: _nameless.1.0.5',
  ' accessories[1]: _nameless.1.0.6',
  ' accessories[2]: _nameless.1.0.7',
  ' engine_wear: &3e800000',
  ' engine_wear_unfixable: &3d800000',
  ' wheels_wear: 2',
  ' wheels_wear[0]: &3e800000',
  ' wheels_wear[1]: &3e800000',
  ' wheels_wear_unfixable: 2',
  ' wheels_wear_unfixable[0]: &3d185d61',
  ' wheels_wear_unfixable[1]: &3d185d61',
  ' fuel_relative: &3e800000',
  '}',
  'vehicle_accessory : _nameless.1.0.5 {',
  ' data_path: "/def/vehicle/truck/iveco.sway/data.sii"',
  ' refund: 0',
  '}',
  'vehicle_accessory : _nameless.1.0.6 {',
  ' data_path: "/def/vehicle/truck/iveco.sway/engine/xc13_580hp.sii"',
  ' refund: 27300',
  '}',
  'vehicle_accessory : _nameless.1.0.7 {',
  ' data_path: "/def/vehicle/truck/iveco.sway/transmission/traxon_12.sii"',
  ' refund: 9000',
  '}',
  'company : company.volatile.tradeaux.berlin {',
  ' discovered: true',
  '}',
  'company : company.volatile.tradeaux.paris {',
  ' discovered: false',
  '}',
  'garage : garage.prague {',
  ' status: 0',
  '}',
  'bus_stop : bus_stop.city.berlin {',
  ' discovered: false',
  '}',
  '}',
].join('\r\n');

function open() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rigsave-'));
  const saveDir = path.join(root, 'profiles', 'ABC', 'save', '1');
  fs.mkdirSync(saveDir, { recursive: true });
  fs.writeFileSync(path.join(saveDir, 'game.sii'), GAME);
  return new SaveSession({ game: 'ets2', profileDir: path.join(root, 'profiles', 'ABC'), saveDir }).load();
}
const truck = s => s.doc.get('_nameless.1.0.4');

test('a normal repair also replaces the tyres; permanent engine wear stays', () => {
  const s = open();
  repairInUse(s, { full: false, refuel: true });
  const v = truck(s);
  assert.deepEqual(v.getArray('wheels_wear'), ['0', '0']);
  assert.deepEqual(v.getArray('wheels_wear_unfixable'), ['0', '0']);
  assert.equal(v.get('engine_wear'), '0');
  assert.equal(v.get('engine_wear_unfixable'), '&3d800000');
  assert.equal(v.get('fuel_relative'), '1');
});

test('repair only keeps the fuel, refuel only keeps the damage', () => {
  const s = open();
  repairInUse(s, { repair: true, refuel: false });
  assert.equal(truck(s).get('fuel_relative'), '&3e800000');
  assert.equal(truck(s).get('engine_wear'), '0');

  const s2 = open();
  repairInUse(s2, { repair: false, refuel: true });
  assert.equal(truck(s2).get('fuel_relative'), '1');
  assert.equal(truck(s2).get('engine_wear'), '&3e800000');
  assert.equal(s2.changes.length, 1);
});

test('engine and transmission can come from another truck', () => {
  const s = open();
  assert.deepEqual(vehicleParts(s, '_nameless.1.0.4'), {
    engine: '/def/vehicle/truck/iveco.sway/engine/xc13_580hp.sii',
    transmission: '/def/vehicle/truck/iveco.sway/transmission/traxon_12.sii',
  });
  setVehiclePart(s, '_nameless.1.0.4', 'engine', { path: '/def/vehicle/truck/scania.s_2016/engine/dc16_770.sii', price: 32076, name: 'DC16 770' });
  setVehiclePart(s, '_nameless.1.0.4', 'transmission', { path: '/def/vehicle/truck/daf.xf_electric/transmission/hd2.sii', price: 10500, name: 'Electric' });
  const acc = id => s.doc.get(id);
  assert.equal(acc('_nameless.1.0.6').get('data_path'), '"/def/vehicle/truck/scania.s_2016/engine/dc16_770.sii"');
  assert.equal(acc('_nameless.1.0.6').get('refund'), '32076');
  assert.equal(acc('_nameless.1.0.7').get('data_path'), '"/def/vehicle/truck/daf.xf_electric/transmission/hd2.sii"');
  assert.throws(() => setVehiclePart(s, '_nameless.1.0.4', 'engine', { path: '/def/vehicle/truck/x/cabin/a.sii' }), /Unknown part/);
});

test('discover everything fills every map list and keeps what was there', () => {
  const s = open();
  const map = { discoverable: ['30', '5', '10'], dealers: ['berlin', 'paris'], recruitments: ['paris'], viewpoints: { vp_a: {}, vp_b: {} } };
  const gameData = { viewpoints: { vp_a: { uid: '1000' }, vp_b: { uid: '800' }, vp_c: { uid: '7' } } }; // vp_c is not on this map

  const before = discoveryStatus(s, map, gameData);
  assert.deepEqual(before.roads, { done: 1, total: 3 });
  assert.deepEqual(before.cities, { done: 1, total: 3 });
  assert.deepEqual(before.viewpoints, { done: 0, total: 2 });

  const added = discoverEverything(s, map, gameData);
  assert.deepEqual(added, { roads: 2, cities: 2, companies: 1, dealers: 1, agencies: 1, busStops: 1, viewpoints: 2 });
  const e = s.economy;
  assert.deepEqual(e.getArray('discovered_items'), ['5', '10', '20', '30']);
  assert.deepEqual(e.getArray('visited_cities'), ['berlin', 'paris', 'prague']);
  assert.deepEqual(e.getArray('visited_cities_count'), ['3', '1', '1']);
  assert.deepEqual(e.getArray('unlocked_dealers'), ['berlin', 'paris']);
  assert.deepEqual(e.getArray('unlocked_recruitments'), ['paris']);
  assert.deepEqual(e.getArray('discovered_cutscene_items'), ['800', '900', '1000']);
  assert.deepEqual(e.getArray('discovered_cutscene_items_states'), ['1', '2', '1']);
  assert.equal(s.doc.get('company.volatile.tradeaux.paris').get('discovered'), 'true');
  assert.equal(s.doc.get('bus_stop.city.berlin').get('discovered'), 'true');

  const after = discoveryStatus(s, map, gameData);
  for (const p of Object.values(after)) if (p) assert.equal(p.done, p.total);
  assert.deepEqual(discoverEverything(s, map, gameData, ['roads']), { roads: 0 });
});
