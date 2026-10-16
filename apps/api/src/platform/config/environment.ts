import { existsSync } from 'node:fs';
/** Only executable entrypoints load process environment. */
export function loadEnvironment() {
  process.env.TZ = 'UTC';
  for (const path of ['.env', '../../.env']) {
    if (existsSync(path)) process.loadEnvFile(path);
  }
}
