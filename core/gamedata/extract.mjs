// Extracts names and economy definitions from the installed game (.scs archives).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { HashFsArchive } from './hashfs.mjs';

export const GAMES = {
  ets2: { appId: 227300, folder: 'Euro Truck Simulator 2', exe: 'eurotrucks2.exe' },
  ats: { appId: 270880, folder: 'American Truck Simulator', exe: 'amtrucks.exe' },
};

export function findSteamPath() {
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true });
    const m = /SteamPath\s+REG_SZ\s+(.+)/.exec(out);
    if (m) return m[1].trim().replace(/\//g, '\\');
  } catch { /* not installed or not Windows */ }
  for (const p of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']) if (fs.existsSync(p)) return p;
  return null;
}

export function findSteamLibraries() {
  const steam = findSteamPath();
  if (!steam) return [];
  const libs = new Set([steam]);
  try {
    const vdf = fs.readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(m[1].replace(/\\\\/g, '\\'));
  } catch { /* ignore */ }
  return [...libs];
}

export function findGameDir(game) {
  const info = GAMES[game];
  for (const lib of findSteamLibraries()) {
    const dir = path.join(lib, 'steamapps', 'common', info.folder);
    if (fs.existsSync(path.join(dir, 'def.scs'))) return dir;
  }
  return null;
}

// --- simple unit parser for definition files ---------------------------------------------------

const UNIT = /([\w.]+)\s*:\s*([\w.]+)\s*\{([\s\S]*?)\n\s*\}/g;

function parseUnits(text) {
  const units = [];
  const clean = text.replace(/\r/g, '').split('\n').map(l => l.replace(/(^|\s)(#|\/\/).*$/, '')).join('\n');
  for (const m of clean.matchAll(UNIT)) {
    const attrs = {};
    for (const line of m[3].split('\n')) {
      const lm = /^\s*([\w.]+)(\[\d*\])?\s*:\s*(.+?)\s*$/.exec(line);
      if (!lm) continue;
      let v = lm[3];
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      if (lm[2]) {
        if (!Array.isArray(attrs[lm[1]])) attrs[lm[1]] = [];
        attrs[lm[1]].push(v);
      } else attrs[lm[1]] = v;
    }
    units.push({ type: m[1], name: m[2], attrs });
  }
  return units;
}

// "770 @@hp@@ (566@@kw@@)" -> 770 ; @@dg@@ is the digit group separator
const infoNumber = (lines, unit) => {
  for (const l of [].concat(lines || [])) {
    const m = /([\d.]+(?:@@dg@@\d+)*)\s*@@(\w+)@@/g;
    for (const x of l.matchAll(m)) if (x[2] === unit) return Number(x[1].replace(/@@dg@@/g, ''));
  }
  return null;
};

function engineInfo(truck, at) {
  const kw = infoNumber(at.info, 'kw');
  const hp = infoNumber(at.info, 'hp') ?? (kw ? Math.round(kw * 1.341) : null);
  return { truck, nameKey: at.name, price: Number(at.price || 0), hp, kw: kw ?? (hp ? Math.round(hp / 1.341) : null), torque: Number(at.torque || 0) || null, electric: at.type === 'electric' };
}

function transmissionInfo(truck, at) {
  const fwd = [].concat(at.ratios_forward || []);
  return {
    truck, nameKey: at.name, price: Number(at.price || 0), gears: fwd.length, reverse: [].concat(at.ratios_reverse || []).length,
    crawls: Number(at.crawls || 0), retarder: Number(at.retarder || 0), ratio: Number(at.differential_ratio || 0) || null,
    automatic: Number(at.stall_torque_ratio || 0) > 1, electric: /electric/i.test(at.name || ''),
  };
}

function parseLocale(text, into) {
  for (const m of text.matchAll(/key\[\]\s*:\s*"([^"]+)"\s*val\[\]\s*:\s*"((?:[^"\\]|\\.)*)"/g)) into[m[1]] = m[2].replace(/\\"/g, '"');
}

function readText(archive, p) {
  const b = archive.readFile(p);
  if (!b) return '';
  let t = b.toString('utf8');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  return t;
}

function files(archive, dir, re = /\.(sii|sui)$/) {
  const l = archive.listDir(dir);
  return l ? l.files.filter(f => re.test(f)).map(f => dir + '/' + f) : [];
}

// Archives in load order: base first, DLCs after
function listArchives(gameDir) {
  const all = fs.readdirSync(gameDir).filter(f => f.toLowerCase().endsWith('.scs'));
  const skip = new Set(['base_vehicle.scs', 'base_share.scs', 'effect.scs', 'core.scs', 'base_cfg.scs', 'version.scs']);
  const base = all.filter(f => !f.startsWith('dlc_') && !skip.has(f)).sort();
  const dlc = all.filter(f => f.startsWith('dlc_')).sort();
  return [...base, ...dlc].map(f => path.join(gameDir, f));
}

export function archivesSignature(gameDir) {
  return listArchives(gameDir).map(f => {
    const s = fs.statSync(f);
    return `${path.basename(f)}:${s.size}:${Math.floor(s.mtimeMs)}`;
  }).join('|');
}

// lang: locale folder name, e.g. es_la, es_es, en_gb
export function extractGameData(gameDir, lang = 'en_gb', onProgress = () => {}) {
  const data = { gameDir, lang, cities: {}, countries: {}, companies: {}, cargoes: {}, viewpoints: {}, engines: {}, transmissions: {} };
  const locale = {}, localeFallback = {};
  const langs = [lang, lang.startsWith('es') ? 'es_es' : null, 'en_gb'].filter(Boolean);

  const archives = listArchives(gameDir);
  archives.forEach((file, idx) => {
    onProgress(idx / archives.length, path.basename(file));
    let a;
    try { a = new HashFsArchive(file); } catch { return; }

    try {
      // Cargoes
      for (const f of files(a, 'def/cargo'))
        for (const u of parseUnits(readText(a, f)))
          if (u.type === 'cargo_data') {
            const token = u.name.replace(/^cargo\./, '');
            data.cargoes[token] = {
              nameKey: u.attrs.name,
              adr: Number(u.attrs.adr_class || 0),
              fragility: Number(u.attrs.fragility || 0),
              mass: Number(u.attrs.mass || 0),
              volume: Number(u.attrs.volume || 0),
              valuable: u.attrs.valuable === 'true',
              overweight: u.attrs.overweight === 'true',
              groups: u.attrs.group || [],
              bodyTypes: u.attrs.body_types || [],
              unitRewardPerKm: Number(u.attrs.unit_reward_per_km || 0),
            };
          }

      // Companies and their cargo in / out
      const companyDir = a.listDir('def/company');
      if (companyDir) {
        for (const f of companyDir.files.filter(x => /\.(sii|sui)$/.test(x)))
          for (const u of parseUnits(readText(a, 'def/company/' + f)))
            if (u.type === 'company_permanent') {
              const token = u.name.replace(/^company\.permanent\./, '');
              const c = (data.companies[token] ||= { in: [], out: [] });
              c.name = u.attrs.name;
            }

        for (const dir of companyDir.dirs) {
          for (const kind of ['in', 'out']) {
            for (const f of files(a, `def/company/${dir}/${kind}`)) {
              for (const u of parseUnits(readText(a, f))) {
                if (u.type !== 'cargo_def' || !u.attrs.cargo) continue;
                const c = (data.companies[dir] ||= { in: [], out: [] });
                const cargo = u.attrs.cargo.replace(/^cargo\./, '');
                if (!c[kind].includes(cargo)) c[kind].push(cargo);
              }
            }
          }
        }
      }

      // Cities
      for (const f of files(a, 'def/city'))
        for (const u of parseUnits(readText(a, f)))
          if (u.type === 'city_data')
            data.cities[u.name.replace(/^city\./, '')] = { name: u.attrs.city_name, nameKey: u.attrs.city_name_localized, country: u.attrs.country };

      // Countries
      for (const f of files(a, 'def/country'))
        for (const u of parseUnits(readText(a, f)))
          if (u.type === 'country_data') {
            const token = u.name.replace(/^country\.data\./, '');
            data.countries[token] = { name: u.attrs.name, nameKey: u.attrs.name_localized, code: u.attrs.country_code };
          }

      // Tourist viewpoints (coach tourist jobs, map viewpoints). uid: the map's cutscene item
      for (const f of files(a, 'def/photo_album'))
        for (const u of parseUnits(readText(a, f)))
          if (u.type === 'photo_album_item' && u.name.startsWith('album.viewpoints.')) {
            const hex = [].concat(u.attrs.objects_uid || [])[0];
            data.viewpoints[u.name.slice('album.viewpoints.'.length)] = { nameKey: u.attrs.name, uid: /^0x[0-9a-f]+$/i.test(hex || '') ? BigInt(hex).toString() : null };
          }

      // Truck engines and transmissions (buses and cars are left out)
      for (const model of a.listDir('def/vehicle/truck')?.dirs || []) {
        for (const f of files(a, `def/vehicle/truck/${model}/engine`, /\.sii$/))
          for (const u of parseUnits(readText(a, f)))
            if (u.type === 'accessory_engine_data') data.engines['/' + f] = engineInfo(model, u.attrs);
        for (const f of files(a, `def/vehicle/truck/${model}/transmission`, /\.sii$/))
          for (const u of parseUnits(readText(a, f)))
            if (u.type === 'accessory_transmission_data') data.transmissions['/' + f] = transmissionInfo(model, u.attrs);
      }

      // Localization
      for (const [i, l] of langs.entries())
        for (const f of files(a, 'locale/' + l))
          parseLocale(readText(a, f), i === 0 ? locale : localeFallback);
    } finally {
      a.close();
    }
  });

  const tr = (key, fallback) => {
    const k = key ? key.replace(/^@@|@@$/g, '') : null;
    return (k && (locale[k] || localeFallback[k])) || fallback;
  };

  for (const c of Object.values(data.cargoes)) { c.name = tr(c.nameKey, null); delete c.nameKey; }
  for (const c of Object.values(data.cities)) { c.name = tr(c.nameKey, c.name); delete c.nameKey; }
  for (const c of Object.values(data.countries)) { c.name = tr(c.nameKey, c.name); delete c.nameKey; }
  for (const v of Object.values(data.viewpoints)) { v.name = tr(v.nameKey, null); delete v.nameKey; }
  for (const part of [...Object.values(data.engines), ...Object.values(data.transmissions)]) {
    part.name = tr(part.nameKey, null)?.replace(/@@\w+@@/g, '').trim() || null;
    delete part.nameKey;
  }

  onProgress(1, '');
  return data;
}

// Cached extraction
export function loadGameData(game, { cacheDir, lang, gameDir, onProgress } = {}) {
  gameDir ||= findGameDir(game);
  if (!gameDir) return null;

  const signature = archivesSignature(gameDir) + '#' + lang + '#v2';
  const cacheFile = cacheDir ? path.join(cacheDir, `gamedata-${game}-${lang}.json`) : null;

  if (cacheFile && fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (cached.signature === signature) return cached.data;
    } catch { /* rebuild */ }
  }

  const data = extractGameData(gameDir, lang, onProgress);
  if (cacheFile) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify({ signature, data }));
  }
  return data;
}
