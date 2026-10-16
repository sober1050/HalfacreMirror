export interface AppConfig {
  databaseUrl: string;
  redisUrl: string;
  redisKeyPrefix: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  sessionAbsoluteTtlSeconds: number;
  rotationReceiptTtlSeconds: number;
  rotationReceiptKey: string;
  appOrigin: string;
  production: boolean;
  port: number;
  host: string;
  nodeId?: number;
  trustedProxyCidrs?: string[];
}

export function readDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
  return env.DATABASE_URL;
}

function positiveSeconds(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = env[name] ?? String(fallback);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error('INVALID_AUTH_TTL');
  // Redis expiry and JS dates must remain representable across all deployment targets.
  if (Number(value) > 315360000) throw new Error('INVALID_AUTH_TTL');
  return Number(value);
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const production = env.NODE_ENV === 'production';
  const databaseUrl = readDatabaseUrl(env);
  if (production && !env.APP_ORIGIN) throw new Error('APP_ORIGIN_REQUIRED');
  const appOrigin = new URL(env.APP_ORIGIN ?? 'http://localhost:5173').origin;
  if (production && !appOrigin.startsWith('https://')) throw new Error('HTTPS_ORIGIN_REQUIRED');
  const port = Number(env.PORT ?? 3001);
  const nodeId = Number(env.SNOWFLAKE_NODE_ID ?? 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('INVALID_PORT');
  if (!Number.isInteger(nodeId) || nodeId < 10 || nodeId > 1023)
    throw new Error('INVALID_API_NODE_ID');
  if (!env.REDIS_URL) throw new Error('REDIS_URL_REQUIRED');
  const redisUrl = new URL(env.REDIS_URL);
  if (!['redis:', 'rediss:'].includes(redisUrl.protocol)) throw new Error('INVALID_REDIS_URL');
  const redisKeyPrefix = env.REDIS_KEY_PREFIX ?? 'halfacre';
  if (!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,99}$/.test(redisKeyPrefix))
    throw new Error('INVALID_REDIS_KEY_PREFIX');
  const rotationReceiptKey = env.AUTH_ROTATION_RECEIPT_KEY;
  if (!rotationReceiptKey) throw new Error('AUTH_ROTATION_RECEIPT_KEY_REQUIRED');
  if (
    Buffer.from(rotationReceiptKey, 'base64').length !== 32 ||
    Buffer.from(rotationReceiptKey, 'base64').toString('base64') !== rotationReceiptKey
  )
    throw new Error('INVALID_AUTH_ROTATION_RECEIPT_KEY');
  const accessTokenTtlSeconds = positiveSeconds(env, 'AUTH_ACCESS_TOKEN_TTL_SECONDS', 900);
  const refreshTokenTtlSeconds = positiveSeconds(env, 'AUTH_REFRESH_TOKEN_TTL_SECONDS', 604800);
  const sessionAbsoluteTtlSeconds = positiveSeconds(
    env,
    'AUTH_SESSION_ABSOLUTE_TTL_SECONDS',
    2592000,
  );
  const rotationReceiptTtlSeconds = positiveSeconds(env, 'AUTH_ROTATION_RECEIPT_TTL_SECONDS', 30);
  if (
    accessTokenTtlSeconds >= refreshTokenTtlSeconds ||
    refreshTokenTtlSeconds > sessionAbsoluteTtlSeconds ||
    rotationReceiptTtlSeconds >= accessTokenTtlSeconds
  )
    throw new Error('INVALID_AUTH_TTL_ORDER');
  return {
    databaseUrl,
    redisUrl: env.REDIS_URL,
    redisKeyPrefix,
    accessTokenTtlSeconds,
    refreshTokenTtlSeconds,
    sessionAbsoluteTtlSeconds,
    rotationReceiptTtlSeconds,
    rotationReceiptKey,
    appOrigin,
    production,
    port,
    host: env.HOST ?? '127.0.0.1',
    nodeId,
    trustedProxyCidrs: env.TRUSTED_PROXY_CIDRS?.split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  };
}
