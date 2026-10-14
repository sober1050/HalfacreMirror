import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

// Reuse the workspace's existing TS runtime for NodeNext contracts and Bundler imports.
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const result = spawnSync(
  process.execPath,
  ['--import', require.resolve('tsx'), '--test', ...process.argv.slice(2)],
  { stdio: 'inherit' },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
