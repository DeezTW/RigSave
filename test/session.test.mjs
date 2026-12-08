import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SaveSession, listBackups } from '../core/session.mjs';

const GAME = [
  'SiiNunit', '{',
  'economy : _nameless.1.2.3 {',
  ' bank: _nameless.1.2.4',
  ' game_time: 600',
  ' experience_points: 48',
  '}',
  '',
  'bank : _nameless.1.2.4 {',
  ' money_account: 100',
  '}',
  '',
  '}',
].join('\r\n');

function tempSave() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tss-'));
  const saveDir = path.join(root, 'profiles', 'ABC', 'save', '1');
  fs.mkdirSync(saveDir, { recursive: true });
  fs.writeFileSync(path.join(saveDir, 'game.sii'), GAME);
  return { root, saveDir, profileDir: path.join(root, 'profiles', 'ABC'), backupRoot: path.join(root, 'backups') };
}

test('save writes a verified file, keeps a backup and lists it with the real time', () => {
  const { saveDir, profileDir, backupRoot } = tempSave();
  const s = new SaveSession({ game: 'ets2', profileDir, saveDir }).load();
  s.bank.set('money_account', '5000');
  s.log('money', 'test');
  const before = Date.now();
  s.save({ backupRoot });

  const written = fs.readFileSync(path.join(saveDir, 'game.sii'), 'utf8');
  assert.match(written, / money_account: 5000\r\n/);
  assert.ok(!fs.existsSync(path.join(saveDir, 'game.sii.tss-tmp')));

  const list = listBackups(backupRoot, 'ets2', profileDir, saveDir);
  assert.equal(list.length, 1);
  assert.equal(fs.readFileSync(path.join(list[0].dir, 'game.sii'), 'utf8'), GAME);
  assert.ok(Math.abs(list[0].created - before) < 5000, 'backup time is the time it was made');
  assert.equal(list[0].changes.length, 1);
});

test('save refuses when the game changed the file after opening', () => {
  const { saveDir, profileDir, backupRoot } = tempSave();
  const s = new SaveSession({ game: 'ets2', profileDir, saveDir }).load();
  const f = path.join(saveDir, 'game.sii');
  const t = new Date(Date.now() + 60000);
  fs.utimesSync(f, t, t);
  assert.throws(() => s.save({ backupRoot }), e => e.code === 'MODIFIED');
});
