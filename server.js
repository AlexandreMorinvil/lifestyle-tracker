// @ts-check
// Lifestyle Assistant server – zero npm dependencies (Node 22+ built-in node:sqlite).
// Run: node server.js
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/server/index.js';
import { createConfig, validateConfig } from './src/server/config.js';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Validate before opening the database, so a misconfiguration fails loudly and touches nothing.
  const { errors, warnings } = validateConfig(createConfig());
  for (const w of warnings) console.warn(`Warning: ${w}`);
  if (errors.length) {
    for (const e of errors) console.error(`Configuration error: ${e}`);
    process.exit(1);
  }

  const { server, config, legacyDbMigration, migration, close } = createApp();

  server.listen(config.port, config.host, () => {
    console.log(
      `Lifestyle Assistant v${config.appVersion} running at http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`,
    );
    console.log(`SQLite database: ${config.dbFile}`);
    console.log(`API Bearer auth: ${config.apiToken ? 'enabled' : 'disabled (set API_TOKEN to enable)'}`);
    if (legacyDbMigration?.migrated) {
      console.log(
        `Migrated ${legacyDbMigration.importedEntries} entries and ${legacyDbMigration.importedSettings} settings section(s) from legacy habits.db (${legacyDbMigration.mode})`,
      );
    }
    if (migration.migrated) {
      console.log(
        `Migrated ${migration.importedEntries} entries from legacy data.json (backup saved in ${config.backupDir})`,
      );
    }
  });

  const shutdown = () => {
    close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

export { createApp };
