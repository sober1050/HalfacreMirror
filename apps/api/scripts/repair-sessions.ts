import { parseArgs } from 'node:util';
import { repairSessionIndexes } from '../src/modules/identity/module.js';
import { createRedis, closeRedis } from '../src/platform/redis/index.js';
import { cliFailure } from '../src/platform/observability/diagnostics.js';

// Explicit environment only: maintenance must never pick up a nearby development .env.
try {
  const { values } = parseArgs({
    options: { apply: { type: 'boolean', default: false } },
    allowPositionals: false,
  });
  if (!process.env.REDIS_URL || !process.env.REDIS_KEY_PREFIX)
    throw new Error('EXPLICIT_REDIS_CONFIGURATION_REQUIRED');
  const url = new URL(process.env.REDIS_URL);
  if (!['redis:', 'rediss:'].includes(url.protocol)) throw new Error('INVALID_REDIS_URL');
  const redis = await createRedis(process.env.REDIS_URL);
  try {
    const result = await repairSessionIndexes(redis, process.env.REDIS_KEY_PREFIX, values.apply);
    console.log(JSON.stringify(result));
    if (result.skipped) process.exitCode = 2;
  } finally {
    await closeRedis(redis);
  }
} catch (error) {
  cliFailure(error);
}
