import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

import { listProfiles, listSaves } from '../core/profiles.mjs';
import { SaveSession, listBackups, restoreBackup } from '../core/session.mjs';
import { loadGameData, findGameDir, GAMES } from '../core/gamedata/extract.mjs';
import { Names } from '../core/names.mjs';
import * as progress from '../core/model/progress.mjs';
import * as vehicles from '../core/model/vehicles.mjs';
import * as world from '../core/model/world.mjs';
import * as jobs from '../core/model/jobs.mjs';
import * as coaches from '../core/model/coaches.mjs';
import { loadMap } from '../core/gamedata/mapdata.mjs';
import { MapService } from '../core/map/service.mjs';
import * as ptools from '../core/profile-tools.mjs';
import { createUpdater } from './updater.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let win = null;
let session = null;
let updater = null;
let installingUpdate = false;
const gameDataCache = {};

// --- settings ---------------------------------------------------------------------------------

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function defaultGameLang() {
  const l = app.getLocale().toLowerCase();
  if (l.startsWith('es')) return l === 'es-es' ? 'es_es' : 'es_la';
  if (l.startsWith('pt')) return l === 'pt-br' ? 'pt_br' : 'pt_pt';
  const other = { fr: 'fr_fr', de: 'de_de', it: 'it_it', pl: 'pl_pl' }[l.slice(0, 2)];
  return other || 'en_gb';
}

const APP_LANGS = ['es', 'en', 'pt', 'fr', 'de', 'it', 'pl'];
const defaultAppLang = () => { const l = app.getLocale().toLowerCase().slice(0, 2); return APP_LANGS.includes(l) ? l : 'en'; };

function loadSettings() {
  const defaults = {
    language: defaultAppLang(),
    gameLang: defaultGameLang(),
    theme: 'dark',
    includeBackups: false,
    lastGame: 'ets2',
    documentsDir: null,
    checkUpdates: true,
  };
  try {
    const s = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
    delete s.aiApiKey; // stored by an earlier version with an AI assistant
    return s;
  } catch {
    return defaults;
  }
}

let settings;

function saveSettings(patch) {
  settings = { ...settings, ...patch };
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  return settings;
}

// Settings sent to the window
const publicSettings = () => settings;

const documentsDir = () => settings.documentsDir || app.getPath('documents');
const backupRoot = () => path.join(app.getPath('userData'), 'backups');
const cacheDir = () => path.join(app.getPath('userData'), 'cache');

// Profile folders: the game's folder in Documents, unless the user chose one
const folderOpts = game => {
  const f = settings.gameFolders?.[game] || {};
  return { gameFolder: f.gameFolder || null, profilesRoot: f.profilesRoot || null };
};
const gameDocsFolder = game => folderOpts(game).gameFolder || path.join(documentsDir(), GAMES[game].folder);
const listGameProfiles = game => listProfiles(game, documentsDir(), { includeBackups: settings.includeBackups, ...folderOpts(game) });
function findProfile(game, id) {
  const p = listGameProfiles(game).find(x => x.id === id);
  if (!p) throw Object.assign(new Error('Profile not found'), { code: 'PROFILE_NOT_FOUND' });
  return p;
}

// --- helpers ----------------------------------------------------------------------------------

function requireSession() {
  if (!session) throw Object.assign(new Error('No save is open'), { code: 'NO_SESSION' });
  return session;
}

function gameData(game) {
  const key = game + '|' + settings.gameLang;
  if (key in gameDataCache) return gameDataCache[key];
  try {
    gameDataCache[key] = loadGameData(game, {
      lang: settings.gameLang,
      cacheDir: cacheDir(),
      onProgress: (p, file) => win?.webContents.send('progress', { stage: 'gamedata', progress: p, file }),
    });
  } catch (e) {
    console.error('Game data extraction failed', e);
    gameDataCache[key] = null;
  }
  return gameDataCache[key];
}

// Road map of the installed game (extracted once, then cached)
const mapCache = {};
function mapService(game) {
  if (!mapCache[game]) {
    mapCache[game] = (async () => {
      const gameDir = findGameDir(game);
      if (!gameDir) throw Object.assign(new Error('Game not installed'), { code: 'NO_GAME_DIR' });
      const map = await loadMap(game, {
        gameDir, cacheDir: cacheDir(),
        onProgress: p => win?.webContents.send('progress', { stage: 'map', progress: p }),
      });
      return new MapService(game, map);
    })();
    mapCache[game].catch(e => { console.error('Map extraction failed', e); delete mapCache[game]; });
  }
  return mapCache[game];
}
// The map service if it can be loaded, otherwise null (features fall back to save-based estimates)
const maybeMap = async game => { try { return await mapService(game); } catch { return null; } };

// coach stop node ("city.x" / "viewpoints.x") -> map point
const nodePoint = node => node.startsWith('viewpoints.') ? { viewpoint: node.slice(11) } : { city: node.replace(/^city\./, '') };
async function coachMapKm(s, source, targets) {
  const m = await maybeMap(s.game);
  if (!m) return [];
  const pts = [source, ...targets].map(n => nodePoint(n.replace(/^bus_stop\./, '')));
  return m.route(s, pts).legs.map(l => l.km);
}

// The game keeps the open profile in memory and, for Steam Cloud profiles, reads saves through
// Steam's cache. Writing a save while it runs leaves the game with a stale copy that fails to
// load, so writing is refused until the game is closed.
async function ensureGameClosed(game) {
  if ((await runningGames()).includes(game)) {
    const e = new Error('Close the game before writing the save');
    e.code = 'GAME_RUNNING';
    throw e;
  }
}

function runningGames() {
  return new Promise(resolve => {
    execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true }, (err, out) => {
      if (err) return resolve([]);
      const lower = out.toLowerCase();
      resolve(Object.entries(GAMES).filter(([, g]) => lower.includes(`"${g.exe}"`)).map(([k]) => k));
    });
  });
}

function sessionState() {
  if (!session) return null;
  return {
    game: session.game,
    profileDir: session.profileDir,
    saveDir: session.saveDir,
    info: session.info,
    changes: session.changes,
    dirtyBlocks: session.pendingBlocks,
    hasCoaches: progress.hasCoaches(session),
    hasGameData: !!session.gameData,
  };
}

// Road and junction ids shown on the game map (what the in-game map discovery counts)
async function discoverableItems(game) {
  const list = (await mapService(game)).map.discoverable;
  if (!list?.length) throw Object.assign(new Error('Map not available'), { code: 'MAP_UNAVAILABLE' });
  return list;
}

// Engines and transmissions of every truck in the installed game, for the open save's game
function partCatalog(s) {
  if (s.cache.parts) return s.cache.parts;
  const truck = model => s.names.vehicleFromPath(`/def/vehicle/truck/${model}/data.sii`).name;
  const list = obj => Object.entries(obj || {}).map(([p, x]) => ({ ...x, path: p, truckName: truck(x.truck) }))
    .sort((a, b) => a.truckName.localeCompare(b.truckName) || (b.hp || b.gears || 0) - (a.hp || a.gears || 0) || (a.name || '').localeCompare(b.name || ''));
  return (s.cache.parts = { engines: list(s.gameData?.engines), transmissions: list(s.gameData?.transmissions) });
}

// Version of the installed game, read from the executable's version resource (ProductVersion)
const versionCache = {};
async function installedVersion(game) {
  if (game in versionCache) return versionCache[game];
  let v = null;
  try {
    const dir = findGameDir(game);
    const exe = dir && path.join(dir, 'bin', 'win_x64', GAMES[game].exe);
    if (exe && fs.existsSync(exe)) {
      const b = await fs.promises.readFile(exe);
      const at = b.lastIndexOf(Buffer.from('ProductVersion\0', 'utf16le'));
      if (at >= 0) {
        let o = at + 30;
        while (o < b.length && b[o] === 0) o++;
        if (o % 2) o--;
        let end = o;
        while (end + 1 < b.length && (b[end] || b[end + 1])) end += 2;
        v = b.toString('utf16le', o, end).trim() || null;
      }
    }
  } catch { v = null; }
  return (versionCache[game] = v);
}

// Every API call returns { ok, data } or { ok: false, error, code }
const api = {
  // environment
  'env:info': async () => ({
    version: app.getVersion(),
    documentsDir: documentsDir(),
    backupRoot: backupRoot(),
    games: Object.fromEntries(Object.keys(GAMES).map(g => [g, { installDir: findGameDir(g), documents: gameDocsFolder(g), custom: !!settings.gameFolders?.[g] }])),
    running: await runningGames(),
    settings: publicSettings(),
  }),
  'env:running': () => runningGames(),
  'env:about': async () => ({
    version: app.getVersion(),
    installed: Object.fromEntries(await Promise.all(Object.keys(GAMES).map(async g => [g, await installedVersion(g)]))),
  }),

  // updates (GitHub Releases)
  'update:state': () => updater.state,
  'update:check': () => updater.check(),
  'update:download': () => updater.download(),
  'update:install': () => { installingUpdate = true; return updater.install(); },
  'settings:set': patch => {
    const langChanged = patch.gameLang && patch.gameLang !== settings.gameLang;
    const s = saveSettings(patch);
    if (langChanged && session) {
      session.gameData = gameData(session.game);
      session.names = new Names(session.gameData);
      session.cache = {};
    }
    return publicSettings();
  },
  'env:openFolder': dir => shell.openPath(dir),
  'env:chooseDocuments': async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: documentsDir() });
    if (r.canceled || !r.filePaths[0]) return settings;
    return saveSettings({ documentsDir: r.filePaths[0] });
  },

  // profiles and saves
  'env:chooseGameFolder': async game => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: gameDocsFolder(game), title: GAMES[game].folder });
    if (r.canceled || !r.filePaths[0]) return null;
    const picked = ptools.resolvePickedFolder(game, r.filePaths[0]);
    saveSettings({ gameFolders: { ...(settings.gameFolders || {}), [game]: picked } });
    return { ...picked, settings: publicSettings() };
  },
  'env:resetGameFolder': game => {
    const f = { ...(settings.gameFolders || {}) };
    delete f[game];
    return saveSettings({ gameFolders: f });
  },
  'profiles:list': game => listGameProfiles(game),

  // profile tools (the game rewrites these files on exit, so it must be closed)
  'profiles:settingsFiles': ({ game, id }) => ptools.profileSettingsFiles(ptools.profileConfigDir(findProfile(game, id), gameDocsFolder(game))),
  'profiles:copySettings': async ({ game, fromId, toIds, parts }) => {
    await ensureGameClosed(game);
    return ptools.copyProfileSettings({ game, from: findProfile(game, fromId), to: toIds.map(id => findProfile(game, id)), parts, gameFolder: gameDocsFolder(game), backupRoot: backupRoot() });
  },
  'profiles:devMode': ({ game, scope }) => ({
    all: ptools.getDeveloperMode('all', gameDocsFolder(game)),
    profile: scope ? ptools.getDeveloperMode(findProfile(game, scope), gameDocsFolder(game)) : null,
  }),
  'profiles:setDevMode': async ({ game, scope, enabled }) => {
    await ensureGameClosed(game);
    return ptools.setDeveloperMode(scope === 'all' ? 'all' : findProfile(game, scope), gameDocsFolder(game), enabled);
  },
  'profiles:create': async ({ game, sourceId, name, company, includeSaves }) => {
    await ensureGameClosed(game);
    return ptools.createProfile({ source: findProfile(game, sourceId), name, company, includeSaves, gameFolder: gameDocsFolder(game) });
  },
  'saves:list': profileDir => listSaves(profileDir),

  // session
  'session:open': ({ game, profileDir, saveDir }) => {
    win?.webContents.send('progress', { stage: 'gamedata', progress: 0 });
    const data = gameData(game);
    win?.webContents.send('progress', { stage: 'save', progress: 0.5 });
    session = new SaveSession({ game, profileDir, saveDir, gameData: data }).load();
    saveSettings({ lastGame: game });
    return sessionState();
  },
  'session:state': () => sessionState(),
  'session:close': () => { session = null; return null; },
  'session:reload': () => {
    const s = requireSession();
    session = new SaveSession({ game: s.game, profileDir: s.profileDir, saveDir: s.saveDir, gameData: s.gameData }).load();
    return sessionState();
  },
  // While the game runs, saving needs force (overwrite anyway) or saveAsNew (new save slot)
  'session:save': async ({ force } = {}) => {
    const s = requireSession();
    if (!force) await ensureGameClosed(s.game);
    const r = s.save({ backupRoot: backupRoot() });
    return { ...r, state: sessionState() };
  },
  'session:saveAsNew': ({ name } = {}) => {
    const s = requireSession();
    const r = s.saveAsNew({ name });
    return { ...r, state: sessionState() };
  },
  'backups:list': () => {
    const s = requireSession();
    return listBackups(backupRoot(), s.game, s.profileDir, s.saveDir);
  },
  'backups:restore': async backupDir => {
    const s = requireSession();
    await ensureGameClosed(s.game);
    restoreBackup(backupDir, s.saveDir);
    session = new SaveSession({ game: s.game, profileDir: s.profileDir, saveDir: s.saveDir, gameData: s.gameData }).load();
    return sessionState();
  },

  // progress
  'progress:get': () => progress.getProgress(requireSession()),
  'progress:setMoney': v => progress.setMoney(requireSession(), v),
  'progress:setLevel': ({ mode, level }) => progress.setLevel(requireSession(), mode, level),
  'progress:setExperience': ({ mode, xp }) => progress.setExperience(requireSession(), mode, xp),
  'progress:setTruckSkill': ({ skill, value }) => progress.setTruckSkill(requireSession(), skill, value),
  'progress:setAdr': flags => progress.setAdr(requireSession(), flags),
  'progress:setBusSkill': ({ skill, value }) => progress.setBusSkill(requireSession(), skill, value),
  'progress:maxSkills': mode => progress.maxAllSkills(requireSession(), mode),

  // vehicles
  'vehicles:list': () => vehicles.listVehicles(requireSession()),
  'vehicles:repair': ({ id, full, refuel }) => vehicles.repairVehicle(requireSession(), id, { full, refuel }),
  'vehicles:refuel': id => vehicles.refuelVehicle(requireSession(), id),
  'vehicles:repairInUse': opts => vehicles.repairInUse(requireSession(), opts),
  'vehicles:repairAll': opts => vehicles.repairAll(requireSession(), opts),
  'vehicles:parts': id => vehicles.vehicleParts(requireSession(), id),
  'vehicles:partCatalog': () => partCatalog(requireSession()),
  'vehicles:setPart': ({ id, kind, path: p }) => {
    const s = requireSession();
    const part = partCatalog(s)[kind === 'engine' ? 'engines' : 'transmissions'].find(x => x.path === p);
    if (!part) throw Object.assign(new Error('Unknown part'), { code: 'UNKNOWN_PART' });
    return vehicles.setVehiclePart(s, id, kind, part);
  },

  // world
  'world:cities': () => world.listCities(requireSession()),
  'world:setVisited': ({ tokens, visited }) => world.setCitiesVisited(requireSession(), tokens, visited),
  'world:garages': () => world.listGarages(requireSession()),
  'world:setGarage': ({ id, status }) => world.setGarageStatus(requireSession(), id, status),
  'world:setGarages': ({ ids, status }) => {
    const s = requireSession();
    let ok = 0, skipped = 0;
    for (const id of ids) {
      try { world.setGarageStatus(s, id, status); ok++; } catch { skipped++; }
    }
    return { ok, skipped };
  },
  'world:mapDiscovery': async () => { const s = requireSession(); return world.mapDiscovery(s, await discoverableItems(s.game)); },
  'world:discoverMap': async () => { const s = requireSession(); return world.discoverMap(s, await discoverableItems(s.game)); },
  'world:discoveryStatus': async () => { const s = requireSession(); return world.discoveryStatus(s, (await maybeMap(s.game))?.map, s.gameData); },
  'world:discoverAll': async ({ parts } = {}) => { const s = requireSession(); return world.discoverEverything(s, (await maybeMap(s.game))?.map, s.gameData, parts); },
  'jobs:refreshCargoMarket': ({ companyIds } = {}) => world.refreshCargoMarket(requireSession(), companyIds),
  'world:busStops': () => world.listBusStops(requireSession()),
  'world:setBusStops': ({ ids, discovered }) => world.setBusStopsDiscovered(requireSession(), ids, discovered),

  // jobs
  'jobs:sources': () => jobs.sourceOptions(requireSession()),
  'jobs:cargoes': sourceId => jobs.cargoOptions(requireSession(), sourceId),
  'jobs:destinations': async ({ sourceId, cargo }) => {
    const s = requireSession();
    const list = jobs.destinationOptions(s, sourceId, cargo);
    const m = await maybeMap(s.game);
    const src = jobs.sourceOptions(s).find(x => x.id === sourceId);
    if (!m || !src || !list.length) return list;
    const km = m.distances(s, { city: src.city, company: src.company }, list.map(d => ({ city: d.city, company: d.company })));
    return list.map((d, i) => {
      const exact = jobs.estimateRoute(s, src.city, d.city)?.exact;
      return exact || !km[i] ? { ...d, exact: !!exact } : { ...d, distance: km[i], map: true };
    }).sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));
  },
  'jobs:trailers': cargo => jobs.trailerOptions(requireSession(), cargo),
  'jobs:trucks': () => jobs.companyTruckOptions(requireSession()),
  'jobs:route': ({ from, to }) => jobs.estimateRoute(requireSession(), from, to),
  'jobs:create': params => jobs.createJob(requireSession(), params),

  // coaches
  'coaches:options': () => coaches.coachOptions(requireSession()),
  'coaches:viewpoints': sourceId => coaches.viewpointOptions(requireSession(), sourceId),
  'coaches:legs': async ({ source, targets }) => {
    const s = requireSession();
    return coaches.routeLegs(s, source, targets, await coachMapKm(s, source, targets));
  },
  'coaches:create': async params => {
    const s = requireSession();
    return coaches.createLine(s, { ...params, mapKm: await coachMapKm(s, params.source, params.targets || []) });
  },

  // game map
  'map:data': async () => { const s = requireSession(); return (await mapService(s.game)).renderData(s); },
  'map:route': async ({ points }) => { const s = requireSession(); return (await mapService(s.game)).route(s, points || []); },
  'map:order': async ({ points }) => { const s = requireSession(); return (await mapService(s.game)).order(s, points || []); },
};

ipcMain.handle('call', async (event, method, arg) => {
  const fn = api[method];
  if (!fn) return { ok: false, error: 'Unknown method ' + method, code: 'UNKNOWN_METHOD' };
  try {
    const data = await fn(arg);
    return { ok: true, data, state: method.startsWith('session:') || method.startsWith('env:') || method.startsWith('profiles:') || method.startsWith('saves:') ? undefined : sessionState() };
  } catch (e) {
    console.error(method, e);
    return { ok: false, error: e.message, code: e.code || e.message };
  }
});

// --- window -----------------------------------------------------------------------------------

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1040,
    minHeight: 700,
    backgroundColor: settings.theme === 'light' ? '#dfdbd1' : '#15161a',
    title: 'RigSave',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: settings.theme === 'light'
      ? { color: '#dfdbd1', symbolColor: '#1c1b18', height: 46 }
      : { color: '#15161a', symbolColor: '#eceae4', height: 46 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // External links open in the browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('close', e => {
    if (session && session.changes.length && !installingUpdate) {
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        buttons: settings.language === 'es' ? ['Salir sin guardar', 'Cancelar'] : ['Quit without saving', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        message: settings.language === 'es' ? 'Tienes cambios sin guardar.' : 'You have unsaved changes.',
      });
      if (choice === 1) e.preventDefault();
    }
  });
}

ipcMain.handle('window:theme', (e, theme) => {
  saveSettings({ theme });
  win?.setTitleBarOverlay?.(theme === 'light'
    ? { color: '#dfdbd1', symbolColor: '#1c1b18' }
    : { color: '#15161a', symbolColor: '#eceae4' });
  return settings;
});

// Development: isolated data folder and automated UI script (never used by normal starts)
if (process.env.TSS_USERDATA) app.setPath('userData', process.env.TSS_USERDATA);

// RigSave was first called Truck Save Studio: keep its settings and backups
function migrateOldData() {
  const now = app.getPath('userData');
  const old = path.join(app.getPath('appData'), 'Truck Save Studio');
  if (process.env.TSS_USERDATA || fs.existsSync(path.join(now, 'settings.json')) || !fs.existsSync(old)) return;
  try {
    fs.mkdirSync(now, { recursive: true });
    for (const f of ['settings.json', 'backups']) {
      const src = path.join(old, f);
      if (fs.existsSync(src)) fs.cpSync(src, path.join(now, f), { recursive: true });
    }
  } catch (e) { console.error('migration', e); }
}

function repoInfo() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'));
    const pub = [].concat(pkg.build?.publish || [])[0] || {};
    return { owner: pub.owner, repo: pub.repo };
  } catch { return {}; }
}

app.whenReady().then(async () => {
  migrateOldData();
  settings = loadSettings();
  if (process.env.TSS_DOCUMENTS) settings.documentsDir = process.env.TSS_DOCUMENTS;
  updater = createUpdater({ ...repoInfo(), send: st => win?.webContents.send('update', st) });
  createWindow();
  if (settings.checkUpdates !== false && !process.env.TSS_AUTOTEST)
    win.webContents.once('did-finish-load', () => setTimeout(() => updater.check(), 3000));

  if (process.env.TSS_AUTOTEST) {
    win.webContents.once('did-finish-load', async () => {
      const { pathToFileURL } = await import('node:url');
      const script = await import(pathToFileURL(process.env.TSS_AUTOTEST).href);
      const helpers = {
        win,
        exec: js => win.webContents.executeJavaScript(js, true),
        wait: ms => new Promise(r => setTimeout(r, ms)),
        shot: async file => {
          await win.webContents.executeJavaScript('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
          win.webContents.invalidate();
          await new Promise(r => setTimeout(r, 250));
          const img = await win.webContents.capturePage();
          fs.writeFileSync(file, img.toPNG());
        },
      };
      try {
        await script.default(helpers);
      } catch (e) {
        console.error('AUTOTEST FAILED', e);
      }
      if (!process.env.TSS_KEEP_OPEN) { session = null; app.exit(0); }
    });
  }
});

app.on('window-all-closed', () => app.quit());
