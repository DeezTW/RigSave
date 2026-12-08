// Save as new save, map discovery, cargo market refresh and the profile tools, on temporary folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SaveSession } from '../core/session.mjs';
import { mapDiscovery, discoverMap, refreshCargoMarket } from '../core/model/world.mjs';
import * as ptools from '../core/profile-tools.mjs';
import { listProfiles } from '../core/profiles.mjs';

process.env.TSS_NO_CLOUD = '1';

const GAME = [
  'SiiNunit', '{',
  'economy : _nameless.1.2.3 {',
  ' bank: _nameless.1.2.4',
  ' game_time: 6000',
  ' companies: 1',
  ' companies[0]: company.volatile.tradeaux.berlin',
  ' discovered_items: 2',
  ' discovered_items[0]: 30',
  ' discovered_items[1]: 1000',
  '}',
  '',
  'bank : _nameless.1.2.4 {',
  ' money_account: 100',
  '}',
  '',
  'company : company.volatile.tradeaux.berlin {',
  ' permanent_data: company.permanent.tradeaux',
  ' cargo_offer_seeds: 3',
  ' cargo_offer_seeds[0]: 5',
  ' cargo_offer_seeds[1]: 6',
  ' cargo_offer_seeds[2]: 7',
  '}',
  '',
  '}',
].join('\r\n');

const INFO = ['SiiNunit', '{', 'save_container : _nameless.9.9.9 {', ' name: "Original"', ' time: 6000', ' file_time: 1', ' version: 1', '}', '', '}'].join('\r\n');

const PROFILE = [
  'SiiNunit', '{',
  'user_profile : _nameless.5.5.5 {',
  ' profile_name: "Driver"',
  ' company_name: "Logistics"',
  ' cached_experience: 9000',
  ' cached_distance: 1234',
  ' creation_time: 1',
  ' save_time: 2',
  ' user_data: 6',
  ' user_data[0]: ""',
  ' user_data[1]: ""',
  ' user_data[2]: ""',
  ' user_data[3]: ""',
  ' user_data[4]: "77"',
  ' user_data[5]: ""',
  '}',
  '',
  '}',
].join('\r\n');

function tempGame() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tss-tools-'));
  const gameFolder = path.join(root, 'Euro Truck Simulator 2');
  const profileDir = path.join(gameFolder, 'profiles', ptools.profileFolderName('Driver'));
  const saveDir = path.join(profileDir, 'save', 'autosave');
  fs.mkdirSync(saveDir, { recursive: true });
  fs.writeFileSync(path.join(saveDir, 'game.sii'), GAME);
  fs.writeFileSync(path.join(saveDir, 'info.sii'), INFO);
  fs.writeFileSync(path.join(saveDir, 'preview.tobj'), 'x');
  fs.writeFileSync(path.join(profileDir, 'profile.sii'), PROFILE);
  fs.writeFileSync(path.join(profileDir, 'controls.sii'), 'controls A');
  fs.writeFileSync(path.join(profileDir, 'config_local.cfg'), 'uset g_lang "es"\r\n');
  fs.writeFileSync(path.join(gameFolder, 'config.cfg'), '# prism3d variable config data\r\n\r\nuset g_developer "0"\r\nuset g_lang "es"\r\n');
  return { root, gameFolder, profileDir, saveDir, backupRoot: path.join(root, 'backups') };
}

const profilesOf = gameFolder => listProfiles('ets2', null, { gameFolder });

test('save as new save leaves the original untouched and continues on the copy', () => {
  const { saveDir, profileDir } = tempGame();
  const s = new SaveSession({ game: 'ets2', profileDir, saveDir }).load();
  s.bank.set('money_account', '777');
  s.log('money', 'test');
  const r = s.saveAsNew({ name: 'My "edit"' });

  assert.equal(r.folder, '1');
  assert.match(fs.readFileSync(path.join(saveDir, 'game.sii'), 'utf8'), /money_account: 100\r\n/);
  assert.match(fs.readFileSync(path.join(r.saveDir, 'game.sii'), 'utf8'), /money_account: 777\r\n/);
  assert.match(fs.readFileSync(path.join(r.saveDir, 'info.sii'), 'utf8'), /name: "My edit"/);
  assert.ok(fs.existsSync(path.join(r.saveDir, 'preview.tobj')));
  assert.equal(s.saveDir, r.saveDir);
  assert.equal(s.changes.length, 0);
  assert.equal(s.saveAsNew({}).folder, '2', 'next free numeric folder');
});

test('discover map adds the missing road items in ascending order', () => {
  const { saveDir, profileDir } = tempGame();
  const s = new SaveSession({ game: 'ets2', profileDir, saveDir }).load();
  const discoverable = ['1000', '18446744073709551615', '200', '30'];
  assert.deepEqual(mapDiscovery(s, discoverable), { discovered: 2, total: 4 });
  assert.deepEqual(discoverMap(s, discoverable), { added: 2, total: 4 });
  assert.deepEqual(s.economy.getArray('discovered_items'), ['30', '200', '1000', '18446744073709551615']);
  assert.deepEqual(mapDiscovery(s, discoverable), { discovered: 4, total: 4 });
});

test('cargo market refresh gives every seed a new unique future value', () => {
  const { saveDir, profileDir } = tempGame();
  const s = new SaveSession({ game: 'ets2', profileDir, saveDir }).load();
  assert.deepEqual(refreshCargoMarket(s), { companies: 1, offers: 3 });
  const seeds = s.doc.get('company.volatile.tradeaux.berlin').getArray('cargo_offer_seeds').map(Number);
  assert.equal(seeds.length, 3);
  assert.equal(new Set(seeds).size, 3);
  for (const v of seeds) assert.ok(v > 6000 && v <= 6000 + 1800);
  assert.equal(s.changes.length, 1);
});

test('a picked folder resolves to the game folder or a profiles folder', () => {
  const { root, gameFolder, profileDir } = tempGame();
  assert.deepEqual(ptools.resolvePickedFolder('ets2', root), { gameFolder });
  assert.deepEqual(ptools.resolvePickedFolder('ets2', gameFolder), { gameFolder });
  assert.deepEqual(ptools.resolvePickedFolder('ets2', path.join(gameFolder, 'profiles')), { gameFolder });
  const copy = path.join(root, 'copy');
  fs.cpSync(path.dirname(profileDir), copy, { recursive: true });
  assert.deepEqual(ptools.resolvePickedFolder('ets2', copy), { profilesRoot: copy });
  assert.throws(() => ptools.resolvePickedFolder('ets2', path.join(root, 'nope')), e => e.code === 'FOLDER_NOT_FOUND');
  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  assert.throws(() => ptools.resolvePickedFolder('ets2', empty), e => e.code === 'NO_PROFILES_IN_FOLDER');

  assert.equal(profilesOf(gameFolder).length, 1);
  const custom = listProfiles('ets2', path.join(root, 'elsewhere'), { profilesRoot: copy });
  assert.equal(custom.length, 1);
  assert.equal(custom[0].rootKind, 'custom');
});

test('new profile copies controls and settings, resets progress and can copy saves', () => {
  const { gameFolder } = tempGame();
  const [source] = profilesOf(gameFolder);
  const r = ptools.createProfile({ source, name: 'Second', company: 'New Co', includeSaves: false, gameFolder });
  assert.equal(r.folder, ptools.profileFolderName('Second'));
  const p = fs.readFileSync(path.join(r.dir, 'profile.sii'), 'utf8');
  assert.match(p, /profile_name: "Second"/);
  assert.match(p, /company_name: "New Co"/);
  assert.match(p, /cached_experience: 0/);
  assert.match(p, /user_data\[4\]: "0"/);
  assert.equal(fs.readFileSync(path.join(r.dir, 'controls.sii'), 'utf8'), 'controls A');
  assert.ok(fs.existsSync(path.join(r.dir, 'config_local.cfg')));
  assert.ok(!fs.existsSync(path.join(r.dir, 'save')));

  const withSaves = ptools.createProfile({ source, name: 'Third', includeSaves: true, gameFolder });
  assert.ok(fs.existsSync(path.join(withSaves.dir, 'save', 'autosave', 'game.sii')));
  assert.match(fs.readFileSync(path.join(withSaves.dir, 'profile.sii'), 'utf8'), /cached_experience: 9000/);

  assert.throws(() => ptools.createProfile({ source, name: 'Second', gameFolder }), e => e.code === 'PROFILE_EXISTS');
  assert.throws(() => ptools.createProfile({ source, name: '  ', gameFolder }), e => e.code === 'PROFILE_NAME_INVALID');
  assert.equal(profilesOf(gameFolder).length, 3);
});

test('controls are copied to other profiles with a backup of the old files', () => {
  const { gameFolder, backupRoot } = tempGame();
  const [source] = profilesOf(gameFolder);
  ptools.createProfile({ source, name: 'Other', gameFolder });
  const other = profilesOf(gameFolder).find(p => p.name === 'Other');
  fs.writeFileSync(path.join(other.dir, 'controls.sii'), 'controls B');
  fs.writeFileSync(path.join(source.dir, 'controls.sii'), 'controls C');

  const r = ptools.copyProfileSettings({ game: 'ets2', from: source, to: [other, source], parts: { controls: true, config: false }, gameFolder, backupRoot });
  assert.deepEqual(r.files, ['controls.sii']);
  assert.equal(r.copied.length, 1, 'the source itself is skipped');
  assert.equal(fs.readFileSync(path.join(other.dir, 'controls.sii'), 'utf8'), 'controls C');
  const backups = fs.readdirSync(path.join(backupRoot, 'profile-settings', 'ets2', other.folder));
  assert.equal(fs.readFileSync(path.join(backupRoot, 'profile-settings', 'ets2', other.folder, backups[0], 'controls.sii'), 'utf8'), 'controls B');
  assert.throws(() => ptools.copyProfileSettings({ game: 'ets2', from: source, to: [other], parts: {}, gameFolder, backupRoot }), e => e.code === 'NOTHING_TO_COPY');
});

test('developer mode is switched globally or for one profile', () => {
  const { gameFolder } = tempGame();
  const [profile] = profilesOf(gameFolder);
  assert.deepEqual(ptools.getDeveloperMode('all', gameFolder), { available: true, enabled: false });
  assert.deepEqual(ptools.setDeveloperMode('all', gameFolder, true), { available: true, enabled: true });
  const cfg = fs.readFileSync(path.join(gameFolder, 'config.cfg'), 'utf8');
  assert.match(cfg, /^uset g_developer "1"\r$/m);
  assert.match(cfg, /^uset g_console "1"\r$/m);
  assert.match(cfg, /^uset g_lang "es"\r$/m, 'other settings are kept');

  assert.equal(ptools.setDeveloperMode(profile, gameFolder, true).enabled, true);
  assert.match(fs.readFileSync(path.join(profile.dir, 'config_local.cfg'), 'utf8'), /uset g_console "1"/);
  assert.equal(ptools.setDeveloperMode('all', gameFolder, false).enabled, false);

  fs.rmSync(path.join(gameFolder, 'config.cfg'));
  assert.throws(() => ptools.setDeveloperMode('all', gameFolder, true), e => e.code === 'NO_GAME_CONFIG');
});
