export interface AppConfig {
  databaseUrl: string;
  appOrigin: string;
  production: boolean;
  port: number;
  host: string;
  nodeId?: number;
  trustedProxyCidrs?: string[];
}
export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const production = env.NODE_ENV === 'production';
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
  if (production && !env.APP_ORIGIN) throw new Error('APP_ORIGIN_REQUIRED');
  const appOrigin = new URL(env.APP_ORIGIN ?? 'http://localhost:5173').origin;
  if (production && !appOrigin.startsWith('https://')) throw new Error('HTTPS_ORIGIN_REQUIRED');
  const port = Number(env.PORT ?? 3001);
  const nodeId = Number(env.SNOWFLAKE_NODE_ID ?? 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('INVALID_PORT');
  if (!Number.isInteger(nodeId) || nodeId < 10 || nodeId > 1023)
    throw new Error('INVALID_API_NODE_ID');
  return {
    databaseUrl: env.DATABASE_URL,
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
