import { config } from 'dotenv';
import { resolve } from 'node:path';
/** Only executable entrypoints load process environment. */
export function loadEnvironment() {
  process.env.TZ = 'UTC';
  config({ path: resolve(process.cwd(), '.env'), quiet: true });
  config({ path: resolve(process.cwd(), '../../.env'), quiet: true });
}
