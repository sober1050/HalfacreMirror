import { randomBytes, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  root,
  run,
  startService,
  unusedPort,
  waitUntilReady,
  withTestDatabase,
  withTestRedis,
} from './test-environment.mjs';

const [mode, ...requested] = process.argv.slice(2);
if (!['integration', 'browser'].includes(mode))
  throw new Error('用法：node scripts/test-isolated.mjs integration|browser [浏览器测试文件]');
const abort = new AbortController();
const interrupt = () => abort.abort(new Error('验收收到停止信号。'));
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);
try {
  await withTestRedis(
    (redisUrl, redisKeyPrefix) =>
      withTestDatabase(
        async (databaseUrl) => {
          const env = {
            ...process.env,
            TZ: 'UTC',
            NODE_ENV: 'test',
            DATABASE_URL: databaseUrl,
            TEST_DATABASE_URL: databaseUrl,
            REDIS_URL: redisUrl,
            TEST_REDIS_URL: redisUrl,
            TEST_REDIS_OWNED: '1',
            REDIS_KEY_PREFIX: redisKeyPrefix,
            AUTH_ACCESS_TOKEN_TTL_SECONDS: '900',
            AUTH_REFRESH_TOKEN_TTL_SECONDS: '604800',
            AUTH_SESSION_ABSOLUTE_TTL_SECONDS: '2592000',
            AUTH_ROTATION_RECEIPT_TTL_SECONDS: '30',
            AUTH_ROTATION_RECEIPT_KEY: randomBytes(32).toString('base64'),
            ADMIN_USERNAME: 'admin',
            ADMIN_PASSWORD: `Test-${randomUUID()}!`,
            SNOWFLAKE_NODE_ID: '10',
            SNOWFLAKE_MIGRATION_NODE_ID: '1',
            SNOWFLAKE_SEED_NODE_ID: '2',
          };
          if (mode === 'integration') {
            await run('pnpm', ['--filter', '@halfacre/api', 'test:integration'], {
              env,
              signal: abort.signal,
            });
            return;
          }
          const apiPort = await unusedPort();
          let webPort = await unusedPort();
          while (webPort === apiPort) webPort = await unusedPort();
          Object.assign(env, {
            HOST: '127.0.0.1',
            PORT: String(apiPort),
            APP_ORIGIN: `http://127.0.0.1:${webPort}`,
            PLAYWRIGHT_ISOLATED: '1',
          });
          await run(process.execPath, ['apps/api/dist/migrate.js'], { env, signal: abort.signal });
          await run(process.execPath, ['apps/api/dist/seed.js'], { env, signal: abort.signal });
          const require = createRequire(join(root, 'apps/web/package.json'));
          const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
          const { default: react } = await import(
            pathToFileURL(require.resolve('@vitejs/plugin-react')).href
          );
          const web = await createServer({
            configFile: false,
            root: join(root, 'apps/web'),
            cacheDir: join(root, 'node_modules/.cache/vite-browser-isolated'),
            plugins: [react()],
            // Workbook code first loads on demand; discovering xlsx then would reload the export page.
            optimizeDeps: { include: ['xlsx'] },
            server: {
              host: '127.0.0.1',
              port: webPort,
              strictPort: true,
              proxy: { '/api': `http://127.0.0.1:${apiPort}` },
            },
          });
          try {
            await web.listen();
            const files = requested.length
              ? requested
              : (await readdir(join(root, 'tests/browser')))
                  .filter((file) => file.endsWith('.spec.ts'))
                  .sort()
                  .map((file) => `tests/browser/${file}`);
            for (const file of files) {
              // Fresh owned API processes keep each file's rate-limit window independent.
              // Production limits stay enabled; restart also exercises node watermarks.
              const api = startService(process.execPath, ['apps/api/dist/index.js'], env);
              try {
                await waitUntilReady(
                  async () => {
                    api.check();
                    return (
                      await fetch(`http://127.0.0.1:${apiPort}/api/health/ready`, {
                        signal: AbortSignal.timeout(1_000),
                      })
                    ).ok;
                  },
                  { signal: abort.signal },
                );
                await run(
                  'pnpm',
                  [
                    'exec',
                    'playwright',
                    'test',
                    file,
                    '--output',
                    `test-results/${basename(file, '.spec.ts')}`,
                  ],
                  { env, signal: abort.signal },
                );
              } finally {
                await api.stop();
              }
            }
          } finally {
            await web.close();
          }
        },
        { signal: abort.signal },
      ),
    { signal: abort.signal },
  );
} finally {
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', interrupt);
}
