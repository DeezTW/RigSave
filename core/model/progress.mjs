// Money, experience and skills (truck and coach modes).
import { parseNumber } from '../sii.mjs';
import { levelInfo, xpForLevel, levelNameIndex } from '../levels.mjs';

export const TRUCK_SKILLS = ['long_dist', 'heavy', 'fragile', 'urgent', 'mechanical'];
export const TRUCK_SKILL_MAX = 6;
export const ADR_CLASSES = [1, 2, 3, 4, 6, 8];

// Coach skills (def/skills.sii), the economy field "ecodriving" is the coach Ecodriving skill
export const BUS_SKILLS = ['long_duty', 'tight_schedule', 'satisfaction_decrease', 'low_acceleration', 'satisfaction_increase', 'ecodriving'];
export const BUS_SKILL_MAX = 3;

const SKILL_LABELS = {
  long_dist: 'Larga distancia', heavy: 'Mercancía de gran valor', fragile: 'Carga frágil', urgent: 'Entrega justo a tiempo', mechanical: 'Ecodriving',
  long_duty: 'Jornadas más largas', tight_schedule: 'Horarios estrictos', satisfaction_decrease: 'Servicio prémium',
  low_acceleration: 'Conducción suave', satisfaction_increase: 'Elección del pasajero', ecodriving: 'Ecodriving (autocar)',
};

// ATS saves also contain bus fields, Coaches DLC has bus terminals
export function hasCoaches(session) {
  return session.economy.has('bus_experience_points') && session.economy.getArray('bus_stops').length > 0;
}

export function getProgress(session) {
  const e = session.economy;
  const table = session.xpTable;

  const truckXp = parseNumber(e.get('experience_points'));
  const truck = { ...levelInfo(truckXp, table), skills: {}, adr: [] };
  truck.nameIndex = levelNameIndex(truck.level);
  for (const s of TRUCK_SKILLS) truck.skills[s] = parseNumber(e.get(s));
  const adr = parseNumber(e.get('adr'));
  truck.adr = ADR_CLASSES.map((c, i) => (adr & (1 << i)) !== 0);
  truck.pointsUsed = TRUCK_SKILLS.reduce((n, s) => n + truck.skills[s], 0) + truck.adr.filter(Boolean).length;

  let bus = null;
  if (hasCoaches(session)) {
    const busXp = parseNumber(e.get('bus_experience_points'));
    bus = { ...levelInfo(busXp, table), skills: {} };
    bus.nameIndex = levelNameIndex(bus.level);
    for (const s of BUS_SKILLS) bus.skills[s] = parseNumber(e.get(s));
    bus.pointsUsed = BUS_SKILLS.reduce((n, s) => n + bus.skills[s], 0);
  }

  return {
    game: session.game,
    money: parseNumber(session.bank?.get('money_account')),
    loanLimit: parseNumber(session.bank?.get('loan_limit')),
    gameTime: session.gameTime,
    truck,
    bus,
  };
}

export function setMoney(session, value) {
  value = Math.round(Number(value));
  if (!Number.isFinite(value)) throw new Error('Invalid amount');
  const before = parseNumber(session.bank.get('money_account'));
  session.bank.set('money_account', String(value));
  session.log('money', `Dinero: ${before.toLocaleString('es')} → ${value.toLocaleString('es')}`);
}

export function setExperience(session, mode, xp) {
  const key = mode === 'bus' ? 'bus_experience_points' : 'experience_points';
  if (!session.economy.has(key)) throw new Error('This save has no ' + mode + ' progress');
  xp = Math.max(0, Math.round(Number(xp)));
  const before = parseNumber(session.economy.get(key));
  session.economy.set(key, String(xp));
  const lvl = levelInfo(xp, session.xpTable).level;
  session.log(mode, `${mode === 'bus' ? 'Autocar' : 'Camión'}: experiencia ${before} → ${xp} (nivel ${lvl})`);
}

export function setLevel(session, mode, level) {
  setExperience(session, mode, xpForLevel(level, session.xpTable));
}

export function setTruckSkill(session, skill, value) {
  if (!TRUCK_SKILLS.includes(skill)) throw new Error('Unknown skill ' + skill);
  value = Math.max(0, Math.min(TRUCK_SKILL_MAX, Math.round(value)));
  session.economy.set(skill, String(value));
  session.log('truck', `${SKILL_LABELS[skill]}: nivel ${value}`);
}

export function setAdr(session, flags) {
  let bits = 0;
  flags.forEach((on, i) => { if (on) bits |= 1 << i; });
  session.economy.set('adr', String(bits));
  session.log('truck', `ADR: ${ADR_CLASSES.filter((c, i) => flags[i]).join(', ') || 'ninguna'}`);
}

export function setBusSkill(session, skill, value) {
  if (!BUS_SKILLS.includes(skill)) throw new Error('Unknown skill ' + skill);
  if (!hasCoaches(session)) throw new Error('This save has no coach progress');
  value = Math.max(0, Math.min(BUS_SKILL_MAX, Math.round(value)));
  session.economy.set(skill, String(value));
  session.log('bus', `${SKILL_LABELS[skill]}: nivel ${value}`);
}

export function maxAllSkills(session, mode) {
  if (mode === 'bus') {
    for (const s of BUS_SKILLS) session.economy.set(s, String(BUS_SKILL_MAX));
    session.log('bus', 'Todas las habilidades de autocar al máximo');
  } else {
    for (const s of TRUCK_SKILLS) session.economy.set(s, String(TRUCK_SKILL_MAX));
    session.economy.set('adr', String((1 << ADR_CLASSES.length) - 1));
    session.log('truck', 'Todas las habilidades de camión al máximo');
  }
}
