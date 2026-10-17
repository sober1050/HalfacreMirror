/** Never copy arbitrary Error fields, messages, SQL, bindings or request bodies into logs. */
export function safeDiagnostics(error: unknown, traceId?: string) {
  const candidate = error as {
    name?: unknown;
    code?: unknown;
    cause?: { code?: unknown };
    stack?: unknown;
  } | null;
  const code = candidate?.code ?? candidate?.cause?.code;
  return {
    errorType:
      typeof candidate?.name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,60}$/.test(candidate.name)
        ? candidate.name
        : 'Error',
    ...(typeof code === 'string' && /^[A-Z0-9]{5}$/.test(code) ? { databaseCode: code } : {}),
    ...(traceId ? { traceId } : {}),
    frames:
      typeof candidate?.stack === 'string'
        ? candidate.stack
            .split('\n')
            .filter((line) => /^\s+at\s+/.test(line))
            .slice(0, 20)
        : [],
  };
}
export function cliFailure(error: unknown) {
  // Our own stable diagnostic codes are useful; arbitrary driver messages are never printed.
  const message = error instanceof Error ? error.message : '';
  const allowed = [
    'DATABASE_URL_REQUIRED',
    'APP_ORIGIN_REQUIRED',
    'REDIS_URL_REQUIRED',
    'EXPLICIT_REDIS_CONFIGURATION_REQUIRED',
    'IDENTITY_PROJECTION_UNINITIALIZED',
    'IDENTITY_EPOCH_CHANGED',
    'INVALID_REDIS_URL',
    'INVALID_REDIS_KEY_PREFIX',
    'AUTH_ROTATION_RECEIPT_KEY_REQUIRED',
    'INVALID_AUTH_ROTATION_RECEIPT_KEY',
    'INVALID_AUTH_TTL',
    'INVALID_AUTH_TTL_ORDER',
    'HTTPS_ORIGIN_REQUIRED',
    'INVALID_PORT',
    'INVALID_API_NODE_ID',
    'DATABASE_BASELINE_REQUIRED',
    'DATABASE_BASELINE_MISMATCH',
    'DATABASE_FOREIGN_KEYS_FORBIDDEN',
    'OLD_DATABASE_REQUIRES_NEW_DATABASE',
    'ID_NODE_OCCUPIED',
    'ID_NODE_UNAVAILABLE',
    'ID_CLOCK_ROLLBACK',
    'ID_RESTART_CLOCK_ROLLBACK',
  ];
  const code = allowed.includes(message) ? message : 'COMMAND_FAILED';
  console.error(JSON.stringify({ code, ...safeDiagnostics(error) }));
  process.exitCode = 1;
}
