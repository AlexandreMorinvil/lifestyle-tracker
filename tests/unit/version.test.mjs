import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ROOT,
  SYNCED_FILES,
  androidVersionCode,
  cacheName,
  parseVersion,
  readShellAssets,
  readVersion,
  shellHash,
  syncVersion,
} from '../../scripts/sync-version.mjs';
import { releaseNotes } from '../../scripts/release-notes.mjs';
import { APP_VERSION, createConfig } from '../../src/server/config.js';

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

test('every file that states the version agrees with package.json', () => {
  const { version, stale } = syncVersion({ write: false });
  assert.equal(version, pkg.version);
  assert.deepEqual(stale, [], 'run: npm run sync-version');
});

test('the server reports the package.json version', () => {
  assert.equal(APP_VERSION, pkg.version);
  assert.equal(createConfig({ env: {} }).appVersion, pkg.version);
});

test('the "version" npm script syncs and stages exactly the synced files', () => {
  const script = pkg.scripts.version;
  assert.match(script, /^node scripts\/sync-version\.mjs && git add /);
  assert.deepEqual(script.split('git add ')[1].trim().split(/\s+/), SYNCED_FILES);
});

test('parseVersion accepts MAJOR.MINOR.PATCH only', () => {
  assert.deepEqual(parseVersion('2.1.3'), { major: 2, minor: 1, patch: 3 });
  for (const bad of ['2.1', '2.1.0-beta.1', 'v2.1.0', '', '2.100.0', '2.0.100']) {
    assert.throws(() => parseVersion(bad), undefined, bad);
  }
});

test('the Android versionCode grows with every release', () => {
  assert.equal(androidVersionCode('2.0.0'), 20000);
  assert.equal(androidVersionCode('2.1.3'), 20103);
  const order = ['1.99.99', '2.0.0', '2.0.1', '2.1.0', '3.0.0'].map(androidVersionCode);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
});

test('the shell hash depends on file contents but not on line endings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'la-shell-'));
  try {
    fs.mkdirSync(path.join(dir, 'public'));
    const file = path.join(dir, 'public', 'a.js');
    fs.writeFileSync(file, 'one\ntwo\n');
    const lf = shellHash(dir, ['./', './a.js']);
    fs.writeFileSync(file, 'one\r\ntwo\r\n');
    assert.equal(shellHash(dir, ['./a.js']), lf);
    fs.writeFileSync(file, 'one\ntwo!\n');
    assert.notEqual(shellHash(dir, ['./a.js']), lf);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('syncVersion rewrites every synced file for a new version, as `npm version` would', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'la-version-'));
  try {
    // Copy the synced files and the offline shell they hash into a scratch project, then bump its version.
    const swSource = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
    const copies = [
      ...SYNCED_FILES,
      ...readShellAssets(swSource)
        .filter((a) => a !== './')
        .map((a) => `public/${a}`),
    ];
    for (const rel of copies) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.copyFileSync(path.join(ROOT, rel), path.join(dir, rel));
    }
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...pkg, version: '7.8.9' }, null, 2));

    assert.deepEqual(syncVersion({ root: dir }).stale, SYNCED_FILES);
    assert.deepEqual(syncVersion({ root: dir, write: false }).stale, [], 'a second run changes nothing');

    const read = (/** @type {string} */ rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
    assert.equal(readVersion(dir), '7.8.9');
    assert.equal(JSON.parse(read('mobile/package.json')).version, '7.8.9');
    const lock = JSON.parse(read('mobile/package-lock.json'));
    assert.equal(lock.version, '7.8.9');
    assert.equal(lock.packages[''].version, '7.8.9');
    assert.match(read('docs/openapi.yaml'), /\ninfo:\n(?: {2}.*\n)*? {2}version: 7\.8\.9\n/);
    assert.match(read('mobile/android/app/build.gradle'), /versionCode 70809\n\s+versionName "7\.8\.9"/);
    const hash = shellHash(dir, readShellAssets(swSource));
    assert.ok(read('public/sw.js').includes(`const CACHE_NAME = '${cacheName('7.8.9', hash)}';`));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CHANGELOG.md has a section for the current version', () => {
  const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  assert.ok(releaseNotes(changelog, pkg.version), `add a "## [${pkg.version}] - <date>" section to CHANGELOG.md`);
  assert.ok(changelog.includes('\n## [Unreleased]\n'), 'keep an "## [Unreleased]" section at the top');
});

test('releaseNotes returns one section, without the next one or the link definitions', () => {
  const changelog = [
    '# Changelog',
    '',
    '## [Unreleased]',
    '',
    '## [1.1.0] - 2026-01-02',
    '',
    '### Fixed',
    '',
    '- B',
    '',
    '## [1.0.0] - 2026-01-01',
    '',
    '- A',
    '',
    '[1.1.0]: https://example.test/compare/v1.0.0...v1.1.0',
  ].join('\r\n');
  assert.equal(releaseNotes(changelog, '1.1.0'), '### Fixed\n\n- B');
  assert.equal(releaseNotes(changelog, '1.0.0'), '- A');
  assert.equal(releaseNotes(changelog, '1.0'), null);
  assert.equal(releaseNotes(changelog, '9.9.9'), null);
});
