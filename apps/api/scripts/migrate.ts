import { cliFailure } from '../src/platform/observability/diagnostics.js';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { readConfig } from '../src/platform/config/index.js';
import { loadEnvironment } from '../src/platform/config/environment.js';
import { migrateDatabase } from '../src/platform/database/migrate.js';
try {
  loadEnvironment();
  const bundled = fileURLToPath(new URL('./migrations/', import.meta.url));
  await migrateDatabase(
    readConfig().databaseUrl,
    existsSync(bundled) ? bundled : fileURLToPath(new URL('../migrations/', import.meta.url)),
  );
  console.log('MIGRATIONS_COMPLETE');
} catch (error) {
  cliFailure(error);
}
