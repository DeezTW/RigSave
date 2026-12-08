// Profile utilities: game folder selection, copying controls / settings between profiles,
// developer console, and creating profiles from an existing one.
import fs from 'node:fs';
import path from 'node:path';
import { readSiiFile, SiiDocument } from './sii.mjs';
import { GAMES } from './gamedata/extract.mjs';

const err = (code, message) => Object.assign(new Error(message || code), { code });

// --- game documents folder ------------------------------------------------------------------------

const looksLikeGameFolder = dir => ['profiles', 'steam_profiles', 'config.cfg'].some(n => fs.existsSync(path.join(dir, n)));
const hasProfiles = dir => {
  try { return fs.readdirSync(dir, { withFileTypes: true }).some(e => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'profile.sii'))); }
  catch { return false; }
};

// Accepts the game folder itself, the Documents folder above it, a profiles folder or a profile folder.
// Returns { gameFolder } or { profilesRoot } (a folder that directly holds profile folders).
export function resolvePickedFolder(game, picked) {
  if (!picked || !fs.existsSync(picked)) throw err('FOLDER_NOT_FOUND');
  const name = GAMES[game].folder;
  const candidates = [picked, path.join(picked, name)];
  for (const c of candidates) if (fs.existsSync(c) && looksLikeGameFolder(c)) return { gameFolder: c };
  if (/^(steam_)?profiles$/i.test(path.basename(picked)) && looksLikeGameFolder(path.dirname(picked))) return { gameFolder: path.dirname(picked) };
  if (hasProfiles(picked)) return { profilesRoot: picked };
  if (fs.existsSync(path.join(picked, 'profile.sii')) && hasProfiles(path.dirname(picked))) return { profilesRoot: path.dirname(picked) };
  throw err('NO_PROFILES_IN_FOLDER');
}

// Folder holding controls.sii / config_local.cfg of a profile. Steam Cloud profiles keep them
// in Documents/<game>/steam_profiles/<folder>; local profiles in the profile folder itself.
export function profileConfigDir(profile, gameFolder) {
  if (profile.rootKind === 'cloud' || profile.rootKind === 'steam') return path.join(gameFolder, 'steam_profiles', profile.folder);
  return profile.dir;
}

// --- copy controls / settings ---------------------------------------------------------------------

const CONTROL_FILES = name => name === 'controls.sii' || /^gearbox_layout.*\.sii$/i.test(name);
const CONFIG_FILES = name => name === 'config_local.cfg' || name === 'config.cfg';

export function profileSettingsFiles(dir) {
  try {
    const files = fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isFile());
    return { controls: files.filter(CONTROL_FILES), config: files.filter(CONFIG_FILES) };
  } catch { return { controls: [], config: [] }; }
}

// from / to: profile objects as listed by profiles:list. Overwritten files are backed up first.
export function copyProfileSettings({ from, to, parts, gameFolder, backupRoot, game }) {
  const src = profileConfigDir(from, gameFolder);
  const avail = profileSettingsFiles(src);
  const files = [...(parts.controls ? avail.controls : []), ...(parts.config ? avail.config : [])];
  if (!files.length) throw err('NOTHING_TO_COPY');
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').replace(/\..+/, '');
  const results = [];
  for (const target of to) {
    if (target.dir === from.dir) continue;
    const dst = profileConfigDir(target, gameFolder);
    fs.mkdirSync(dst, { recursive: true });
    const backup = path.join(backupRoot, 'profile-settings', game, target.folder, stamp);
    for (const f of files) {
      const out = path.join(dst, f);
      if (fs.existsSync(out)) { fs.mkdirSync(backup, { recursive: true }); fs.copyFileSync(out, path.join(backup, f)); }
      fs.copyFileSync(path.join(src, f), out);
    }
    results.push({ profile: target.name, files: files.length });
  }
  return { copied: results, files };
}

// --- developer console / free camera --------------------------------------------------------------

const DEV_VARS = ['g_developer', 'g_console'];

function readVars(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const out = {};
    for (const m of text.matchAll(/^uset\s+(\w+)\s+"([^"]*)"/gm)) out[m[1]] = m[2];
    return out;
  } catch { return null; }
}

function writeVars(file, vars) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '# prism3d variable config data\r\n\r\n';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  for (const [k, v] of Object.entries(vars)) {
    const re = new RegExp(`^uset\\s+${k}\\s+"[^"]*"`, 'm');
    const line = `uset ${k} "${v}"`;
    if (re.test(text)) text = text.replace(re, line);
    else text = text.replace(/\s*$/, '') + eol + line + eol;
  }
  fs.writeFileSync(file, text, 'utf8');
}

// scope: 'all' (global config.cfg) or a profile object (its config_local.cfg)
const devFile = (scope, gameFolder) => scope === 'all'
  ? path.join(gameFolder, 'config.cfg')
  : path.join(profileConfigDir(scope, gameFolder), 'config_local.cfg');

export function getDeveloperMode(scope, gameFolder) {
  const vars = readVars(devFile(scope, gameFolder));
  if (!vars) return { available: false, enabled: false };
  return { available: true, enabled: DEV_VARS.every(k => vars[k] === '1') };
}

export function setDeveloperMode(scope, gameFolder, enabled) {
  const file = devFile(scope, gameFolder);
  if (scope === 'all' && !fs.existsSync(file)) throw err('NO_GAME_CONFIG');
  const v = enabled ? '1' : '0';
  writeVars(file, Object.fromEntries(DEV_VARS.map(k => [k, v])));
  return getDeveloperMode(scope, gameFolder);
}

// --- new profile ----------------------------------------------------------------------------------

export const profileFolderName = name => Buffer.from(name, 'utf8').toString('hex').toUpperCase();

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name), b = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(a, b); else if (e.isFile()) fs.copyFileSync(a, b);
  }
}

// Creates a local profile from `source`. Without saves the progress figures are reset and the
// game starts that profile as a new career; controls and settings are always copied.
export function createProfile({ source, name, company, includeSaves, gameFolder }) {
  const clean = String(name || '').replace(/["\\\r\n]/g, '').trim();
  if (!clean || clean.length > 30) throw err('PROFILE_NAME_INVALID');
  const root = path.join(gameFolder, 'profiles');
  const dir = path.join(root, profileFolderName(clean));
  if (fs.existsSync(dir)) throw err('PROFILE_EXISTS');

  const doc = new SiiDocument(readSiiFile(path.join(source.dir, 'profile.sii')));
  const p = doc.first('user_profile');
  if (!p) throw err('PROFILE_INVALID');
  const now = String(Math.floor(Date.now() / 1000));
  p.set('profile_name', `"${clean}"`);
  if (company && String(company).trim()) p.set('company_name', `"${String(company).replace(/["\\\r\n]/g, '').trim().slice(0, 40)}"`);
  p.set('creation_time', now);
  p.set('save_time', now);
  if (!includeSaves) {
    p.set('cached_experience', '0');
    p.set('cached_distance', '0');
    for (const k of ['cached_stats', 'cached_discovery']) { const a = p.getArray(k); if (a.length) p.setArray(k, a.map(() => '0')); }
    const ud = p.getArray('user_data');
    if (ud.length > 4) { ud[4] = '"0"'; p.setArray('user_data', ud); }
  }

  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.writeFileSync(path.join(dir, 'profile.sii'), doc.toText(), 'utf8');
    const cfgDir = profileConfigDir(source, gameFolder);
    const files = profileSettingsFiles(cfgDir);
    for (const f of [...files.controls, ...files.config]) fs.copyFileSync(path.join(cfgDir, f), path.join(dir, f));
    if (includeSaves && fs.existsSync(path.join(source.dir, 'save'))) copyDir(path.join(source.dir, 'save'), path.join(dir, 'save'));
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return { dir, folder: path.basename(dir), name: clean };
}
