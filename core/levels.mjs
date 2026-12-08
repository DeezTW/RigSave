// Experience needed for each next level (def/economy_data.sii, def/bus_economy_data.sii).
// After the last entry, every level needs the last value.
export const XP_TABLES = {
  ets2: [200, 500, 700, 900, 1000, 1100, 1300, 1600, 1700, 2100, 2300, 2600, 2700, 2900, 3000, 3100, 3400, 3700, 4000, 4300,
    4600, 4700, 4900, 5200, 5700, 5900, 6000, 6200, 6600, 6800],
  ats: [200, 500, 700, 900, 1100, 1300, 1500, 1700, 1900, 2100, 2300, 2500, 2700, 2900, 3100, 3300, 3500, 3700, 4000, 4300,
    4600, 4900, 5200, 5500, 5800, 6100, 6400, 6700, 7000, 7300],
};

// Highest level that can be set; real saves can be higher, levels are shown uncapped
export const MAX_LEVEL = 999;
const DISPLAY_LIMIT = 100000;

const step = (table, i) => (i < table.length ? table[i] : table[table.length - 1]);

// Total experience at the start of a level
export function xpForLevel(level, table) {
  level = Math.max(0, Math.min(MAX_LEVEL, Math.floor(level)));
  let xp = 0;
  for (let i = 0; i < level; i++) xp += step(table, i);
  return xp;
}

export function levelInfo(xp, table) {
  xp = Math.max(0, Number(xp) || 0);
  let level = 0, start = 0;
  for (;;) {
    const next = start + step(table, level);
    if (xp < next || level >= DISPLAY_LIMIT) return { level, xp, levelStart: start, nextLevelXp: next, progress: (xp - start) / (next - start) };
    start = next;
    level++;
  }
}

// Official level names (lvl_name / bus_lvl_name), limits from xp level data
export const LEVEL_NAME_LIMITS = [0, 5, 10, 15, 20, 25, 30, 40, 50, 100];
export function levelNameIndex(level) {
  let idx = 0;
  LEVEL_NAME_LIMITS.forEach((l, i) => { if (level >= l) idx = i; });
  return idx;
}
