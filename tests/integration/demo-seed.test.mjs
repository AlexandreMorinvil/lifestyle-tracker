import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generateDemoDocument, seedDataDir } from '../../scripts/seed-demo.mjs';
import { createApp } from '../../src/server/index.js';
import { makeTempDir } from '../helpers/server.mjs';

test('seedDataDir imports the demo data into a data folder', async () => {
  const dir = makeTempDir('lifestyle-demo-test-');
  try {
    const result = await seedDataDir(dir);
    assert.equal(result.importedEntries, Object.keys(generateDemoDocument().entries).length);

    const app = createApp({ dataDir: dir, env: {} });
    try {
      const doc = app.repo.getFullDocument();
      assert.deepEqual(doc.entries, generateDemoDocument().entries);
      assert.equal(doc.settings.profile.name, 'Alex');
      assert.equal(doc.updatedAt, '2026-06-29T12:00:00.000Z');
    } finally {
      app.events.closeAll();
      app.db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
