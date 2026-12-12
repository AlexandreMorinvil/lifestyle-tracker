// Copies the version in package.json, the only place it is written by hand, into every other file that states it,
// and names the service worker's cache after the version and a hash of the offline files.
//
//   npm run sync-version              update the files (run it after changing any file listed in public/sw.js)
//   npm run sync-version -- --check   only report the files that disagree; exits with 1 if any do
//
// `npm version <major|minor|patch>` runs this script through the "version" npm script, so a release updates every
// file in the same commit as package.json and its tag. tests/unit/version.test.mjs fails if a file disagrees.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Files this script writes, relative to the project root. The "version" npm script stages exactly these. */
export const SYNCED_FILES = [
  'mobile/package.json',
  'mobile/package-lock.json',
  'docs/openapi.yaml',
  'public/sw.js',
  'mobile/android/app/build.gradle',
];

const SHELL_ASSETS_RE = /const SHELL_ASSETS = \[([\s\S]*?)\];/;
const CACHE_NAME_RE = /const CACHE_NAME = '[^']*';/;

/**
 * @param {string} version
 * @returns {{ major: number, minor: number, patch: number }}
 */
export function parseVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
  if (!match) {
    throw new Error(`Version "${version}" must be MAJOR.MINOR.PATCH (pre-release versions are not supported).`);
  }
  const [major, minor, patch] = match.slice(1).map(Number);
  if (minor > 99 || patch > 99) {
    throw new Error(`Version "${version}": minor and patch must be at most 99 to fit the Android versionCode.`);
  }
  return { major, minor, patch };
}

/**
 * Android needs an integer that grows with every release: 2.1.3 -> 20103.
 * @param {string} version
 */
export function androidVersionCode(version) {
  const { major, minor, patch } = parseVersion(version);
  return major * 10000 + minor * 100 + patch;
}

/**
 * The paths listed in `SHELL_ASSETS`, as written there (`./js/app.js`).
 * @param {string} swSource Text of public/sw.js.
 * @returns {string[]}
 */
export function readShellAssets(swSource) {
  const match = SHELL_ASSETS_RE.exec(swSource);
  if (!match) throw new Error('public/sw.js: SHELL_ASSETS list not found.');
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/**
 * Short hash of the offline files' paths and contents. Line endings are normalized, so a Windows checkout with CRLF
 * gives the same hash as Linux.
 * @param {string} root
 * @param {string[]} assets Paths from `SHELL_ASSETS`.
 */
export function shellHash(root, assets) {
  const hash = crypto.createHash('sha256');
  for (const asset of assets) {
    if (asset === './') continue; // the same file as ./index.html
    const file = path.join(root, 'public', asset);
    hash.update(`${asset}\n`);
    hash.update(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    hash.update('\n');
  }
  return hash.digest('hex').slice(0, 8);
}

/**
 * @param {string} version
 * @param {string} hash
 */
export function cacheName(version, hash) {
  return `lifestyle-assistant-shell-v${version}-${hash}`;
}

/**
 * Replaces exactly one match, so a file whose layout changed fails loudly instead of being left stale.
 * @param {string} text
 * @param {RegExp} pattern
 * @param {string} replacement
 * @param {string} where
 */
function replaceOnce(text, pattern, replacement, where) {
  if (!pattern.test(text)) throw new Error(`${where}: ${pattern} not found.`);
  return text.replace(pattern, replacement);
}

/**
 * @param {string} text
 * @param {(json: any) => void} change
 */
function updateJson(text, change) {
  const json = JSON.parse(text);
  change(json);
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** @type {Record<string, (text: string, ctx: { version: string, root: string }) => string>} */
const UPDATERS = {
  'mobile/package.json': (text, { version }) =>
    updateJson(text, (json) => {
      json.version = version;
    }),
  'mobile/package-lock.json': (text, { version }) =>
    updateJson(text, (json) => {
      json.version = version;
      if (json.packages?.['']) json.packages[''].version = version;
    }),
  'docs/openapi.yaml': (text, { version }) =>
    replaceOnce(text, /(\ninfo:\n(?: {2}.*\n)*? {2}version: )[^\n]*/, `$1${version}`, 'docs/openapi.yaml'),
  'public/sw.js': (text, { version, root }) =>
    replaceOnce(
      text,
      CACHE_NAME_RE,
      `const CACHE_NAME = '${cacheName(version, shellHash(root, readShellAssets(text)))}';`,
      'public/sw.js',
    ),
  'mobile/android/app/build.gradle': (text, { version }) => {
    const where = 'mobile/android/app/build.gradle';
    const withCode = replaceOnce(text, /versionCode \d+/, `versionCode ${androidVersionCode(version)}`, where);
    return replaceOnce(withCode, /versionName "[^"]*"/, `versionName "${version}"`, where);
  },
};

/**
 * @param {string} [root]
 * @returns {string}
 */
export function readVersion(root = ROOT) {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  parseVersion(version);
  return version;
}

/**
 * Brings every synced file in line with package.json.
 * @param {{ root?: string, write?: boolean }} [options] With `write: false`, only reports.
 * @returns {{ version: string, stale: string[] }} The files that disagreed (and were rewritten when `write`).
 */
export function syncVersion({ root = ROOT, write = true } = {}) {
  const version = readVersion(root);
  /** @type {string[]} */
  const stale = [];
  for (const file of SYNCED_FILES) {
    const full = path.join(root, file);
    const before = fs.readFileSync(full, 'utf8');
    const after = UPDATERS[file](before, { version, root });
    if (after !== before) {
      stale.push(file);
      if (write) fs.writeFileSync(full, after);
    }
  }
  return { version, stale };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  try {
    const { version, stale } = syncVersion({ write: !check });
    if (check && stale.length) {
      console.error(`These files disagree with version ${version} in package.json: ${stale.join(', ')}`);
      console.error('Run: npm run sync-version');
      process.exitCode = 1;
    } else if (stale.length) {
      console.log(`Updated to ${version}: ${stale.join(', ')}`);
    } else {
      console.log(`All files already match version ${version}.`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
