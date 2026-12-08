// Discovery of game profiles and saves.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readSiiFile, SiiDocument, unquote, parseNumber } from './sii.mjs';
import { GAMES, findSteamPath } from './gamedata/extract.mjs';

export function defaultDocumentsDir() {
  return path.join(os.homedir(), 'Documents');
}

function hexToText(hex) {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2) return hex;
  try { return Buffer.from(hex, 'hex').toString('utf8'); } catch { return hex; }
}

// Folders that contain profile folders
// gameFolder: the game's folder in Documents chosen by the user (overrides documentsDir)
// profilesRoot: a folder chosen by the user that directly holds profile folders
export function profileRoots(game, documentsDir, { includeBackups = false, gameFolder = null, profilesRoot = null } = {}) {
  const roots = [];
  const base = gameFolder || path.join(documentsDir || defaultDocumentsDir(), GAMES[game].folder);
  if (profilesRoot && fs.existsSync(profilesRoot)) roots.push({ kind: 'custom', dir: profilesRoot, label: path.basename(profilesRoot) });

  if (fs.existsSync(base)) {
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const n = entry.name;
      if (n === 'profiles') roots.push({ kind: 'local', dir: path.join(base, n), label: 'Local' });
      else if (n === 'steam_profiles') roots.push({ kind: 'steam', dir: path.join(base, n), label: 'Steam' });
      else if (includeBackups && /^(steam_)?profiles\(.+\)\.bak$/.test(n))
        roots.push({ kind: 'backup', dir: path.join(base, n), label: n.replace(/^(steam_)?profiles\((.+)\)\.bak$/, (m, s, v) => `${s ? 'Steam' : 'Local'} · ${v}`) });
    }
  }

  // Steam Cloud copies
  const steam = process.env.TSS_NO_CLOUD ? null : findSteamPath();
  if (steam) {
    const userdata = path.join(steam, 'userdata');
    if (fs.existsSync(userdata)) {
      for (const user of fs.readdirSync(userdata)) {
        const dir = path.join(userdata, user, String(GAMES[game].appId), 'remote', 'profiles');
        if (fs.existsSync(dir) && dir !== profilesRoot) roots.push({ kind: 'cloud', dir, label: 'Steam Cloud' });
      }
    }
  }
  return roots;
}

function readProfileInfo(profileDir) {
  const info = { name: hexToText(path.basename(profileDir)) };
  try {
    const doc = new SiiDocument(readSiiFile(path.join(profileDir, 'profile.sii')));
    const p = doc.first('user_profile');
    if (p) {
      info.name = p.getString('profile_name') || info.name;
      info.company = p.getString('company_name');
      info.experience = parseNumber(p.get('cached_experience'));
      info.distance = parseNumber(p.get('cached_distance'));
      info.saveTime = parseNumber(p.get('save_time'));
      info.brand = p.get('brand');
      info.logo = p.get('logo');
    }
  } catch (e) {
    info.error = e.message;
  }
  return info;
}

export function listProfiles(game, documentsDir, options = {}) {
  const profiles = [];
  for (const root of profileRoots(game, documentsDir, options)) {
    let entries = [];
    try { entries = fs.readdirSync(root.dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const dir = path.join(root.dir, e.name);
      if (!fs.existsSync(path.join(dir, 'profile.sii'))) continue;
      profiles.push({ id: dir, dir, folder: e.name, rootKind: root.kind, rootLabel: root.label, ...readProfileInfo(dir) });
    }
  }
  profiles.sort((a, b) => (b.saveTime || 0) - (a.saveTime || 0));
  return profiles;
}

// Kind of save from folder name
function saveKind(folder) {
  if (folder === 'autosave') return 'autosave';
  if (folder === 'quicksave') return 'quicksave';
  if (/^autosave_drive/.test(folder)) return 'autosave_drive';
  if (/^autosave_job/.test(folder)) return 'autosave_job';
  if (/^multiplayer_backup/.test(folder)) return 'multiplayer';
  if (/^\d+$/.test(folder)) return 'manual';
  return 'other';
}

export function listSaves(profileDir) {
  const saves = [];
  const saveRoot = path.join(profileDir, 'save');
  let entries = [];
  try { entries = fs.readdirSync(saveRoot, { withFileTypes: true }); } catch { return saves; }

  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const dir = path.join(saveRoot, e.name);
    const gamePath = path.join(dir, 'game.sii');
    if (!fs.existsSync(gamePath)) continue;

    const stat = fs.statSync(gamePath);
    const save = { id: dir, dir, folder: e.name, kind: saveKind(e.name), size: stat.size, modified: stat.mtimeMs };

    try {
      const doc = new SiiDocument(readSiiFile(path.join(dir, 'info.sii')));
      const c = doc.first('save_container');
      if (c) {
        save.name = unquote(c.get('name')) || '';
        save.gameTime = parseNumber(c.get('time'));
        save.fileTime = parseNumber(c.get('file_time'));
        save.version = parseNumber(c.get('version'));
        save.money = parseNumber(c.get('info_money_account'), null);
        save.experience = parseNumber(c.get('info_players_experience'), null);
        save.dependencies = c.getArray('dependencies').map(unquote);
      }
    } catch (err) {
      save.infoError = err.message;
    }
    save.empty = stat.size === 0;
    saves.push(save);
  }

  saves.sort((a, b) => (b.fileTime || b.modified / 1000) - (a.fileTime || a.modified / 1000));
  return saves;
}
