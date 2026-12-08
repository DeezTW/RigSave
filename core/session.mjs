// An opened save game: document, change log, safe writing with backups.
import fs from 'node:fs';
import path from 'node:path';
import { readSiiFile, SiiDocument, unquote, parseNumber } from './sii.mjs';
import { Names } from './names.mjs';
import { XP_TABLES } from './levels.mjs';

export class SaveError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class SaveSession {
  constructor({ game, profileDir, saveDir, gameData = null }) {
    this.game = game;
    this.profileDir = profileDir;
    this.saveDir = saveDir;
    this.gamePath = path.join(saveDir, 'game.sii');
    this.names = new Names(gameData);
    this.gameData = gameData;
    this.changes = [];
    this.cache = {};
  }

  load() {
    const stat = fs.statSync(this.gamePath);
    if (stat.size === 0) throw new SaveError('EMPTY', 'game.sii is empty (corrupted save)');

    this.loadedMtime = stat.mtimeMs;
    this.doc = new SiiDocument(readSiiFile(this.gamePath));
    if (!this.economy) throw new SaveError('INVALID', 'Save has no economy block');

    try {
      const info = new SiiDocument(readSiiFile(path.join(this.saveDir, 'info.sii'))).first('save_container');
      this.info = info ? { name: unquote(info.get('name')), version: parseNumber(info.get('version')), time: parseNumber(info.get('time')) } : {};
    } catch {
      this.info = {};
    }
    return this;
  }

  get economy() { return this.doc.first('economy'); }
  get bank() { return this.doc.get(this.economy.get('bank')); }
  get player() { return this.doc.get(this.economy.get('player')); }
  get xpTable() { return XP_TABLES[this.game] || XP_TABLES.ets2; }
  get gameTime() { return parseNumber(this.economy.get('game_time')); }

  log(area, message) {
    this.changes.push({ area, message, time: Date.now() });
    this.cache = {};
  }

  get pendingBlocks() { return this.doc.dirtyCount; }

  backupDirFor(backupRoot) {
    const profileFolder = path.basename(this.profileDir);
    const saveFolder = path.basename(this.saveDir);
    return path.join(backupRoot, this.game, profileFolder, saveFolder);
  }

  save({ backupRoot }) {
    const stat = fs.statSync(this.gamePath);
    if (Math.abs(stat.mtimeMs - this.loadedMtime) > 1)
      throw new SaveError('MODIFIED', 'The save was changed by the game after it was opened. Reload it to avoid losing progress.');

    // Backup of the original files
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').replace(/\..+/, '');
    const backupDir = path.join(this.backupDirFor(backupRoot), stamp);
    fs.mkdirSync(backupDir, { recursive: true });
    fs.copyFileSync(this.gamePath, path.join(backupDir, 'game.sii'));
    const infoPath = path.join(this.saveDir, 'info.sii');
    if (fs.existsSync(infoPath)) fs.copyFileSync(infoPath, path.join(backupDir, 'info.sii'));
    fs.writeFileSync(path.join(backupDir, 'changes.json'), JSON.stringify(this.changes, null, 1));

    writeVerified(this.gamePath, this.doc);
    for (const b of this.doc.blocks) b.commit();
    this.loadedMtime = fs.statSync(this.gamePath).mtimeMs;
    const saved = this.changes;
    this.changes = [];
    return { backupDir, changes: saved };
  }

  // Writes the edited save as a new manual save next to the original, which is left untouched.
  // The session then continues on the new save. Used while the game is running.
  saveAsNew({ name } = {}) {
    const root = path.dirname(this.saveDir);
    let n = 1;
    while (fs.existsSync(path.join(root, String(n)))) n++;
    const dir = path.join(root, String(n));
    fs.mkdirSync(dir);
    try {
      for (const e of fs.readdirSync(this.saveDir, { withFileTypes: true }))
        if (e.isFile() && e.name !== 'game.sii' && e.name !== 'info.sii' && !e.name.endsWith('.tss-tmp'))
          fs.copyFileSync(path.join(this.saveDir, e.name), path.join(dir, e.name));
      writeVerified(path.join(dir, 'game.sii'), this.doc);

      const label = String(name || '').replace(/["\\\r\n]/g, '').trim().slice(0, 60) || 'RigSave';
      let info;
      try { info = new SiiDocument(readSiiFile(path.join(this.saveDir, 'info.sii'))); } catch { info = null; }
      const c = info?.first('save_container');
      if (c) {
        c.set('name', `"${label}"`);
        c.set('file_time', String(Math.floor(Date.now() / 1000)));
        fs.writeFileSync(path.join(dir, 'info.sii'), info.toText(), 'utf8');
      }
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }

    for (const b of this.doc.blocks) b.commit();
    this.saveDir = dir;
    this.gamePath = path.join(dir, 'game.sii');
    this.loadedMtime = fs.statSync(this.gamePath).mtimeMs;
    this.info = { ...this.info, name: String(name || '').trim() || 'RigSave' };
    const saved = this.changes;
    this.changes = [];
    return { saveDir: dir, folder: String(n), changes: saved };
  }
}

// Writes a document to a temporary file, reads it back and checks it is complete, then replaces the target
function writeVerified(target, doc) {
  const text = doc.toText();
  const tmp = target + '.tss-tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  try {
    const written = fs.readFileSync(tmp, 'utf8');
    const check = new SiiDocument(written);
    if (written !== text || check.blocks.length !== doc.blocks.length || !check.first('economy') || !/}\s*$/.test(written))
      throw new Error('verification mismatch');
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw new SaveError('WRITE_CHECK', 'The written save could not be verified: ' + e.message);
  }
  fs.renameSync(tmp, target);
}

export function listBackups(backupRoot, game, profileDir, saveDir) {
  const dir = path.join(backupRoot, game, path.basename(profileDir), path.basename(saveDir));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'game.sii')))
    .map(e => {
      const d = path.join(dir, e.name);
      let changes = [];
      try { changes = JSON.parse(fs.readFileSync(path.join(d, 'changes.json'), 'utf8')); } catch { /* none */ }
      // The folder name is the UTC time of the backup (YYYY-MM-DD-HH-MM-SS)
      const m = e.name.match(/^(\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d\d)$/);
      const created = m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : fs.statSync(d).mtimeMs;
      return { id: e.name, dir: d, created, changes };
    })
    .sort((a, b) => b.created - a.created);
}

export function restoreBackup(backupDir, saveDir) {
  for (const f of ['game.sii', 'info.sii']) {
    const src = path.join(backupDir, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(saveDir, f));
  }
}
