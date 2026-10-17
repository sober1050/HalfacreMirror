import { spawnSync } from 'node:child_process';
const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test'))
  throw new Error('TEST_DATABASE_URL_REQUIRED_AND_MUST_END_IN_TEST');
if (!process.env.TEST_REDIS_URL || !process.env.REDIS_KEY_PREFIX?.startsWith('halfacre-test-'))
  throw new Error('ISOLATED_TEST_REDIS_REQUIRED');
const result = spawnSync(
  process.execPath,
  [
    '--import',
    'tsx',
    '--test',
    '--test-concurrency=1',
    'test/integration.test.ts',
    'test/list-pagination.test.ts',
    'test/identity-projection.test.ts',
    'test/sessions.test.ts',
    'test/attendance-cleanup.test.ts',
  ],
  { stdio: 'inherit', env: process.env },
);
process.exitCode = result.status ?? 1;
