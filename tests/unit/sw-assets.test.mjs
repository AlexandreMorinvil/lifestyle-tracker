// The service worker pre-caches SHELL_ASSETS for offline use. A client file missing from the list is not available
// offline; a listed file that does not exist makes the service worker's install fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readShellAssets } from '../../scripts/sync-version.mjs';

const PUBLIC = path.join(ROOT, 'public');
const FIXED_FILES = ['./index.html', './app.css', './manifest.webmanifest', './icon.svg'];
const SCRIPT_DIRS = ['js', 'shared'];

const assets = readShellAssets(fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8'));

/**
 * Every .js file under public/<dir>, as `./dir/sub/file.js`.
 * @param {string} dir
 * @returns {string[]}
 */
function scriptsUnder(dir) {
  return fs
    .readdirSync(path.join(PUBLIC, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.js'))
    .map((f) => `./${dir}/${f.split(path.sep).join('/')}`);
}

test('SHELL_ASSETS lists every client script and the fixed shell files', () => {
  const expected = [...FIXED_FILES, ...SCRIPT_DIRS.flatMap(scriptsUnder)];
  const missing = expected.filter((f) => !assets.includes(f));
  assert.deepEqual(missing, [], 'add these to SHELL_ASSETS in public/sw.js, then run: npm run sync-version');
});

test('every file in SHELL_ASSETS exists', () => {
  const absent = assets.filter((a) => a !== './' && !fs.existsSync(path.join(PUBLIC, a)));
  assert.deepEqual(absent, [], 'remove these from SHELL_ASSETS in public/sw.js or restore the files');
});

test('SHELL_ASSETS has no duplicates and includes the start page', () => {
  assert.equal(new Set(assets).size, assets.length);
  assert.ok(assets.includes('./'));
});
