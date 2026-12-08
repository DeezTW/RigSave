import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, plainNotes } from '../core/release.mjs';

test('version comparison', () => {
  assert.equal(isNewer('1.0.1', '1.0.0'), true);
  assert.equal(isNewer('v1.10.0', '1.9.9'), true);
  assert.equal(isNewer('1.0.0', '1.0.0'), false);
  assert.equal(isNewer('0.9.0', '1.0.0'), false);
  assert.equal(isNewer('2.0.0-beta.1', '1.5.0'), true);
});

test('release notes become plain text', () => {
  assert.equal(plainNotes('<h2>Changes</h2><ul><li>Fix &amp; tweak</li></ul>'), 'Changes\n• Fix & tweak');
  assert.equal(plainNotes('## Changes\r\n- **Fix** map\r\n- New'), 'Changes\n• Fix map\n• New');
});
