// Lifestyle Assistant server – zero npm dependencies (Node 22+ built-in node:sqlite).
// Run: node server.js
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, isValidLegacyDoc } from './src/server/index.js';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, config, migration, close } = createApp();

  server.listen(config.port, config.host, () => {
    console.log(`Lifestyle Assistant v${config.appVersion} running at http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
    console.log(`SQLite database: ${config.dbFile}`);
    console.log(`API Bearer auth: ${config.apiToken ? 'enabled' : 'disabled (set API_TOKEN to enable)'}`);
    if (migration.migrated) {
      console.log(`Migrated ${migration.importedEntries} entries from legacy data.json (backup saved in ${config.backupDir})`);
    }
  });

  const shutdown = () => {
    close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

export { createApp, isValidLegacyDoc as isValidDoc };
