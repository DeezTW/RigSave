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

// full: also removes permanent (unfixable) wear, like a brand new vehicle
export function repairVehicle(session, id, { full = false, refuel = true } = {}) {
  const b = session.doc.get(id);
  if (!b || !['vehicle', 'trailer'].includes(b.type)) throw new Error('Vehicle not found: ' + id);

  for (const f of wearFields(b)) {
    if (f.key.endsWith('_unfixable') && !full) continue;
    if (f.items) b.setArray(f.key, f.items.map(() => '0'));
    else b.set(f.key, '0');
  }
  if (b.has('cargo_damage')) b.set('cargo_damage', '0');
  if (refuel && b.has('fuel_relative')) b.set('fuel_relative', '1');

  const info = vehicleInfo(session, b);
  session.log('vehicles', `${full ? 'Restaurado como nuevo' : 'Reparado'}${refuel && b.has('fuel_relative') ? ' y repostado' : ''}: ${info.name}${info.plate ? ' (' + info.plate + ')' : ''}`);
}

export function refuelVehicle(session, id) {
  const b = session.doc.get(id);
  if (!b || !b.has('fuel_relative')) throw new Error('This vehicle has no fuel tank');
  b.set('fuel_relative', '1');
  const info = vehicleInfo(session, b);
  session.log('vehicles', `Repostado: ${info.name}${info.plate ? ' (' + info.plate + ')' : ''}`);
}

export function repairInUse(session, options = {}) {
  const ids = inUseIds(session);
  const list = [ids.vehicle, ...ids.trailers].filter(Boolean);
  if (!list.length) throw new Error('NO_VEHICLE_IN_USE');
  for (const id of list) repairVehicle(session, id, options);
  return list.length;
}

export function repairAll(session, options = {}) {
  const list = listVehicles(session);
  for (const v of list) repairVehicle(session, v.id, options);
  return list.length;
}
