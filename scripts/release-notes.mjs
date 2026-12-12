// Prints one version's section of CHANGELOG.md, to use as GitHub release notes:
//
//   node scripts/release-notes.mjs 2.1.0 > notes.md     (without a version: the one in package.json)
//   gh release create v2.1.0 --title v2.1.0 --notes-file notes.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, readVersion } from './sync-version.mjs';

/**
 * The body of the `## [version]` section, without its heading, or null when there is none.
 * @param {string} changelog Text of CHANGELOG.md.
 * @param {string} version
 * @returns {string | null}
 */
export function releaseNotes(changelog, version) {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const heading = `## [${version}]`;
  const start = lines.findIndex((line) => line === heading || line.startsWith(`${heading} `));
  if (start === -1) return null;
  let end = start + 1;
  // The section ends at the next version heading or at the link definitions at the bottom.
  while (end < lines.length && !lines[end].startsWith('## ') && !/^\[[^\]]+\]: /.test(lines[end])) end++;
  return lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = process.argv[2] || readVersion();
  const notes = releaseNotes(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), version);
  if (!notes) {
    console.error(`CHANGELOG.md has no section for ${version}.`);
    process.exit(1);
  }
  console.log(notes);
}
