// Manual integration check against a COPY of a real save:
// node scripts/integration.mjs <game ets2|ats> <profileDir> <saveDir> <backupRoot>
import fs from 'node:fs';
import path from 'node:path';
import { SaveSession } from '../core/session.mjs';
import { readSiiFile, SiiDocument, parseNumber } from '../core/sii.mjs';
import { loadGameData } from '../core/gamedata/extract.mjs';
import * as progress from '../core/model/progress.mjs';
import * as vehicles from '../core/model/vehicles.mjs';
import * as world from '../core/model/world.mjs';
import * as jobs from '../core/model/jobs.mjs';
import * as coaches from '../core/model/coaches.mjs';

const [, , game, profileDir, saveDir, backupRoot] = process.argv;
const t0 = Date.now();
const gameData = loadGameData(game, { lang: 'es_la', cacheDir: path.join(backupRoot, 'cache') });
const s = new SaveSession({ game, profileDir, saveDir, gameData }).load();
const originalText = s.doc.toText();
console.log(`loaded in ${Date.now() - t0} ms, blocks ${s.doc.blocks.length}`);

const pr = progress.getProgress(s);
console.log('money', pr.money, '| truck lvl', pr.truck.level, 'xp', pr.truck.xp, '| bus', pr.bus ? `lvl ${pr.bus.level} skills ${JSON.stringify(pr.bus.skills)}` : 'none');

const vs = vehicles.listVehicles(s);
console.log('vehicles', vs.length, vs.slice(0, 4).map(v => `${v.type}:${v.name}[${v.plate}] inUse=${v.inUse} worst=${v.worstWear.toFixed(3)} fuel=${v.fuel}`).join(' | '));
console.log('in use', JSON.stringify(vehicles.inUseIds(s)));

const cities = world.listCities(s);
console.log('cities', cities.length, 'visited', cities.filter(c => c.visited).length, cities.slice(0, 3).map(c => c.name + ' (' + c.country + ')').join(', '));
const garages = world.listGarages(s);
console.log('garages', garages.length, 'owned', garages.filter(g => g.status).length);
const stops = world.listBusStops(s);
console.log('bus stops', stops.length, 'discovered', stops.filter(b => b.discovered).length);

// --- edits
progress.setMoney(s, pr.money + 123456);
progress.setLevel(s, 'truck', pr.truck.level + 1);
if (pr.bus) { progress.setLevel(s, 'bus', pr.bus.level + 2); progress.setBusSkill(s, 'tight_schedule', 2); }

const usedNow = vehicles.inUseIds(s);
if (usedNow.vehicle || usedNow.trailers.length) console.log('repaired in use:', vehicles.repairInUse(s, { full: false }));
else if (vs.length) { vehicles.repairVehicle(s, vs[0].id, { full: true }); console.log('repaired', vs[0].name); }

const notOwned = garages.find(g => g.status === 0);
if (notOwned) world.setGarageStatus(s, notOwned.id, 2);
world.setCitiesVisited(s, cities.slice(0, 5).map(c => c.token), true);

// Job
const sources = jobs.sourceOptions(s);
const src = sources.find(x => x.offers > 0) || sources[0];
const cargo = jobs.cargoOptions(s, src.id)[0];
const dests = jobs.destinationOptions(s, src.id, cargo.token);
const dst = dests.find(d => d.distance && d.distance > 100) || dests[0];
const trailer = jobs.trailerOptions(s, cargo.token)[0];
console.log(`job: ${src.companyName} (${src.cityName}) [${sources.length} sources] cargo ${cargo.name} [${jobs.cargoOptions(s, src.id).length} cargoes] -> ${dst.companyName} (${dst.cityName}) ${dst.distance} km [${dests.length} dests] trailer ${trailer.name} x${trailer.units} est=${trailer.estimated}`);
const job = jobs.createJob(s, { source: src.id, cargo: cargo.token, destination: dst.id, trailerDefinition: trailer.definition, trailerVariant: trailer.variant, units: trailer.units, urgency: 1, expirationHours: 48 });
console.log('job created', JSON.stringify(job));

// Second job at a company with no offers (new slot)
const empty = sources.find(x => x.offers === 0 && jobs.cargoOptions(s, x.id).length);
if (empty) {
  const c2 = jobs.cargoOptions(s, empty.id)[0];
  const d2 = jobs.destinationOptions(s, empty.id, c2.token).find(d => d.distance);
  const t2 = jobs.trailerOptions(s, c2.token)[0];
  console.log('job (new slot)', JSON.stringify(jobs.createJob(s, { source: empty.id, cargo: c2.token, destination: d2.id, trailerDefinition: t2.definition, trailerVariant: t2.variant, units: t2.units })));
}

// Coach lines
if (pr.bus && progress.hasCoaches(s)) {
  const opts = coaches.coachOptions(s);
  const cityStops = opts.stops.filter(x => x.type === 'city');
  const from = cityStops.find(x => x.node === 'city.berlin') || cityStops[0];
  const to = ['city.hamburg', 'city.hannover', 'city.dortmund'];
  console.log('legs', JSON.stringify(coaches.routeLegs(s, from.id, to)));
  console.log('line', JSON.stringify(coaches.createLine(s, { source: from.id, type: 'regular', targets: to, bus: opts.buses[0].id, departure: 8 * 60 + 30, expirationHours: 72 })));
  const vp = opts.stops.find(x => x.node === 'viewpoints.deberlin') || opts.stops.find(x => x.type === 'viewpoint');
  console.log('tourist', JSON.stringify(coaches.createLine(s, { source: from.id, type: 'tourist', targets: [vp.node], bus: opts.buses[1].id, departure: 600 })));
}

console.log('changes:\n - ' + s.changes.map(c => c.message).join('\n - '));
console.log('dirty blocks', s.pendingBlocks);

// --- save and verify
const res = s.save({ backupRoot });
console.log('saved, backup at', res.backupDir);
const reread = readSiiFile(path.join(saveDir, 'game.sii'));
const doc2 = new SiiDocument(reread);
console.log('re-read blocks', doc2.blocks.length, 'text ok', reread === s.doc.toText());

const q = doc2.get(doc2.first('economy').get('event_queue'));
const times = q.getArray('data').map(id => parseNumber(doc2.get(id).get('time')));
console.log('event queue', times.length, 'sorted', times.every((t, i) => i === 0 || times[i - 1] <= t), 'all exist', q.getArray('data').every(id => doc2.get(id)));

// Changed lines summary
const a = originalText.split('\r\n'), b = reread.split('\r\n');
console.log('lines before', a.length, 'after', b.length);
