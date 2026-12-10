// Trucks, buses, cars and trailers: state, repair and refuel.
import { parseNumber, unquote } from '../sii.mjs';

const isRef = v => v && v !== 'null' && v !== 'nil';

function wearFields(block) {
  return block.fields.filter(f => /_wear(_unfixable)?$/.test(f.key));
}

// Wear as 0..1 per part (fixable + unfixable)
function wearSummary(block) {
  const parts = {};
  for (const f of wearFields(block)) {
    const values = f.items ? f.items.map(v => parseNumber(v)) : [parseNumber(f.value)];
    if (!values.length) continue;
    const part = f.key.replace(/_wear(_unfixable)?$/, '').replace(/^trailer_/, '');
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    const p = (parts[part] ||= { fixable: 0, unfixable: 0 });
    if (f.key.endsWith('_unfixable')) p.unfixable = avg;
    else p.fixable = avg;
  }
  return parts;
}

function vehicleInfo(session, block) {
  const accessories = block.getArray('accessories');
  let model = { kind: block.type === 'trailer' ? 'trailer' : 'unknown', name: '' };

  for (const a of accessories) {
    const acc = session.doc.get(a);
    const dataPath = acc && unquote(acc.get('data_path'));
    if (dataPath && /\/data\.sii$/.test(dataPath)) {
      model = session.names.vehicleFromPath(dataPath);
      break;
    }
  }

  if (block.type === 'trailer' && !model.name) {
    const def = session.doc.get(block.get('trailer_definition'));
    model = { kind: 'trailer', name: session.names.trailerDef(def ? unquote(def.get('source_name')) : '') };
  }

  const [plateRaw = '', plateRegion = ''] = unquote(block.get('license_plate') || '').split('|');
  const plate = plateRaw
    .replace(/<[^>]+>/g, '').replace(/\\x[0-9a-f]{2}/gi, '').trim();

  const wear = wearSummary(block);
  const parts = Object.values(wear);
  const worst = parts.length ? Math.max(...parts.map(p => p.fixable + p.unfixable)) : 0;
  const worstFixable = parts.length ? Math.max(...parts.map(p => p.fixable)) : 0;

  return {
    id: block.id,
    type: block.type === 'trailer' ? 'trailer' : model.kind === 'car' ? 'car' : model.kind === 'bus' ? 'bus' : 'truck',
    name: model.name || (block.type === 'trailer' ? 'Remolque' : 'Vehículo'),
    brand: model.brand || '',
    plate,
    plateRegion: plateRegion.trim(),
    odometer: parseNumber(block.get('odometer')),
    fuel: block.has('fuel_relative') ? parseNumber(block.get('fuel_relative')) : null,
    cargoDamage: block.has('cargo_damage') ? parseNumber(block.get('cargo_damage')) : null,
    wear,
    worstWear: worst,
    worstFixable,
    slaveTrailer: isRef(block.get('slave_trailer')) ? block.get('slave_trailer') : null,
  };
}

// Vehicle and trailer the player drives now
export function inUseIds(session) {
  const p = session.player;
  const result = { vehicle: null, trailers: [], mode: null, source: null };
  if (!p) return result;

  const addTrailerChain = id => {
    let guard = 0;
    while (isRef(id) && guard++ < 5) {
      result.trailers.push(id);
      id = session.doc.get(id)?.get('slave_trailer');
    }
  };

  // 1.61+ (player_vehicles)
  const assigned = session.doc.get(p.get('assigned_vehicles'));
  if (assigned && (isRef(assigned.get('vehicle')) || isRef(assigned.get('trailer')))) {
    result.vehicle = isRef(assigned.get('vehicle')) ? assigned.get('vehicle') : null;
    addTrailerChain(assigned.get('trailer'));
    result.mode = p.get('assigned_vehicles_mode');
    result.source = 'assigned';
  }

  // Older saves
  if (!result.vehicle && isRef(p.get('assigned_truck'))) {
    result.vehicle = p.get('assigned_truck');
    result.mode = 'truck';
    result.source = 'assigned';
  }
  if (!result.trailers.length && isRef(p.get('assigned_trailer'))) addTrailerChain(p.get('assigned_trailer'));

  // Quick job: company truck and trailer
  const job = session.doc.get(p.get('current_job'));
  if (job) {
    if (!result.vehicle && isRef(job.get('company_truck'))) { result.vehicle = job.get('company_truck'); result.source = 'job'; }
    if (!result.trailers.length && isRef(job.get('company_trailer'))) addTrailerChain(job.get('company_trailer'));
  }

  result.vehicle = result.vehicle && session.doc.get(result.vehicle) ? result.vehicle : null;
  result.trailers = result.trailers.filter(t => session.doc.get(t));
  return result;
}

export function listVehicles(session) {
  const p = session.player;
  const ids = new Map();
  const add = (id, role) => {
    if (!isRef(id) || !session.doc.get(id)) return;
    if (!ids.has(id)) ids.set(id, new Set());
    ids.get(id).add(role);
  };

  if (p) {
    for (const id of p.getArray('trucks')) add(id, 'owned');
    for (const id of p.getArray('buses')) add(id, 'owned');
    for (const id of p.getArray('cars')) add(id, 'owned');
    for (const id of p.getArray('trailers')) add(id, 'owned');

    for (const pv of p.getArray('my_vehicles')) {
      const b = session.doc.get(pv);
      if (b) { add(b.get('vehicle'), 'owned'); add(b.get('trailer'), 'owned'); }
    }
  }

  const inUse = inUseIds(session);
  if (inUse.vehicle) add(inUse.vehicle, 'inUse');
  for (const t of inUse.trailers) add(t, 'inUse');

  const job = p && session.doc.get(p.get('current_job'));
  if (job) { add(job.get('company_truck'), 'job'); add(job.get('company_trailer'), 'job'); }

  // Owned trailers can be chained
  for (const id of [...ids.keys()]) {
    const slave = session.doc.get(id)?.get('slave_trailer');
    if (isRef(slave)) add(slave, [...ids.get(id)][0]);
  }

  return [...ids.entries()]
    .map(([id, roles]) => ({ ...vehicleInfo(session, session.doc.get(id)), roles: [...roles], inUse: roles.has('inUse') }))
    .filter(v => ['vehicle', 'trailer'].includes(session.doc.get(v.id).type))
    .sort((a, b) => (b.inUse - a.inUse) || a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
}

// Tyres are replaced at a service, so a normal repair also clears their permanent wear.
// full: also removes the rest of the permanent (unfixable) wear, like a brand new vehicle.
const TYRES = /wheels?_wear_unfixable$/;
const label = info => `${info.name}${info.plate ? ' (' + info.plate + ')' : ''}`;

// repair: false only refuels (the vehicle is left as it is)
export function repairVehicle(session, id, { full = false, refuel = true, repair = true } = {}) {
  const b = session.doc.get(id);
  if (!b || !['vehicle', 'trailer'].includes(b.type)) throw new Error('Vehicle not found: ' + id);

  if (repair) {
    for (const f of wearFields(b)) {
      if (f.key.endsWith('_unfixable') && !full && !TYRES.test(f.key)) continue;
      if (f.items) b.setArray(f.key, f.items.map(() => '0'));
      else b.set(f.key, '0');
    }
    if (b.has('cargo_damage')) b.set('cargo_damage', '0');
  }
  const fuel = refuel && b.has('fuel_relative');
  if (fuel) b.set('fuel_relative', '1');
  if (!repair && !fuel) return false;

  const info = vehicleInfo(session, b);
  const what = !repair ? 'Repostado' : (full ? 'Restaurado como nuevo' : 'Reparado') + (fuel ? ' y repostado' : '');
  session.log('vehicles', `${what}: ${label(info)}`);
  return true;
}

export function refuelVehicle(session, id) {
  const b = session.doc.get(id);
  if (!b || !b.has('fuel_relative')) throw new Error('This vehicle has no fuel tank');
  repairVehicle(session, id, { repair: false, refuel: true });
}

export function repairInUse(session, options = {}) {
  const ids = inUseIds(session);
  const list = [ids.vehicle, ...ids.trailers].filter(Boolean);
  if (!list.length) throw new Error('NO_VEHICLE_IN_USE');
  let n = 0;
  for (const id of list) if (repairVehicle(session, id, options)) n++;
  return n;
}

export function repairAll(session, options = {}) {
  let n = 0;
  for (const v of listVehicles(session)) if (repairVehicle(session, v.id, options)) n++;
  return n;
}

// --- engine and transmission ------------------------------------------------------------------------
// A truck's engine and transmission are accessories whose data_path points to a definition in
// /def/vehicle/truck/<model>/engine|transmission/. The game loads any truck's definition from its
// path (with its own sounds), so a part from another truck can be fitted by changing the path.

const PART_PATH = { engine: /^\/def\/vehicle\/[^/]+\/[^/]+\/engine\/[^/]+\.sii$/, transmission: /^\/def\/vehicle\/[^/]+\/[^/]+\/transmission\/[^/]+\.sii$/ };

function partAccessory(session, block, kind) {
  for (const a of block.getArray('accessories')) {
    const acc = session.doc.get(a);
    const p = acc && unquote(acc.get('data_path') || '');
    if (p && PART_PATH[kind].test(p)) return { acc, path: p };
  }
  return null;
}

export function vehicleParts(session, id) {
  const b = session.doc.get(id);
  if (!b || b.type !== 'vehicle') return { engine: null, transmission: null };
  return { engine: partAccessory(session, b, 'engine')?.path || null, transmission: partAccessory(session, b, 'transmission')?.path || null };
}

// part: { path, price, name } from the game data catalog
export function setVehiclePart(session, id, kind, part) {
  const b = session.doc.get(id);
  if (!b || b.type !== 'vehicle') throw new Error('Vehicle not found: ' + id);
  if (!PART_PATH[kind] || !part?.path || !PART_PATH[kind].test(part.path)) throw Object.assign(new Error('Unknown part'), { code: 'UNKNOWN_PART' });
  const found = partAccessory(session, b, kind);
  if (!found) throw Object.assign(new Error('This vehicle has no ' + kind), { code: 'NO_PART' });
  if (found.path === part.path) return false;
  found.acc.set('data_path', `"${part.path}"`);
  if (found.acc.has('refund') && part.price > 0) found.acc.set('refund', String(Math.round(part.price)));
  const info = vehicleInfo(session, b);
  session.log('vehicles', `${kind === 'engine' ? 'Motor' : 'Transmisión'} de ${label(info)}: ${part.name || part.path}`);
  return true;
}
