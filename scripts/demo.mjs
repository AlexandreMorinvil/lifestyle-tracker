// Starts the app with fictional demo data in a temporary data folder, so anyone can try it in one command:
//   npm run demo            then open http://127.0.0.1:4321
// PORT and HOST work as for `npm start`. The folder is deleted when the server stops; your own data is never touched.
// The demo data ends on 2026-06-30: see scripts/seed-demo.mjs for --end to move it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server/index.js';
import { createConfig, validateConfig } from '../src/server/config.js';
import { DEMO_DEFAULTS, seedDataDir } from './seed-demo.mjs';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifestyle-demo-'));
// Ignore any database location from the environment, so the demo can never open your real data.
const env = { ...process.env, DATA_DIR: dataDir };
delete env.DB_FILE;
delete env.LEGACY_DB_FILE;

const { errors } = validateConfig(createConfig({ env }));
if (errors.length) {
  for (const e of errors) console.error(`Configuration error: ${e}`);
  process.exit(1);
}

const seeded = await seedDataDir(dataDir);
const { server, config, close } = createApp({ env });

server.listen(config.port, config.host, () => {
  console.log(`Demo data: ${seeded.importedEntries} days of a fictional user, ending ${DEMO_DEFAULTS.endDate}`);
  console.log(`Temporary data folder: ${dataDir}`);
  console.log(`Lifestyle Assistant demo running at http://${config.host}:${config.port}  (Ctrl+C to stop)`);
});

let stopping = false;
const shutdown = () => {
  if (stopping) return;
  stopping = true;
  close().finally(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
