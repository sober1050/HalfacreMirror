import { cliFailure } from '../src/platform/observability/diagnostics.js';
import { readConfig } from '../src/platform/config/index.js';
import { loadEnvironment } from '../src/platform/config/environment.js';
import { seedDatabase } from '../src/bootstrap/seed.js';
try {
  loadEnvironment();
  const result = await seedDatabase(
    readConfig().databaseUrl,
    process.env.ADMIN_USERNAME ?? 'admin',
    process.env.ADMIN_PASSWORD,
  );
  console.log(result === 'created' ? 'SEED_CREATED' : 'SEED_EXISTING_PRESERVED');
} catch (error) {
  cliFailure(error);
}
