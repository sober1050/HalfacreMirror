import { safeDiagnostics, cliFailure } from './platform/observability/diagnostics.js';
import { buildApp } from './app.js';
import { readConfig } from './platform/config/index.js';
import { loadEnvironment } from './platform/config/environment.js';
let app: Awaited<ReturnType<typeof buildApp>> | undefined;
try {
  loadEnvironment();
  const config = readConfig();
  app = await buildApp(config, { logger: true });
  const current = app;
  let closing = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => {
      if (closing) return;
      closing = true;
      void current.close().catch((error: unknown) => {
        current.log.error(safeDiagnostics(error));
        process.exitCode = 1;
      });
    });
  await app.listen({ port: config.port, host: config.host });
} catch (error) {
  if (app) {
    app.log.error(safeDiagnostics(error));
    await app.close();
  } else cliFailure(error);
  process.exitCode = 1;
}
