import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';

loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

export interface AppConfig {
  databaseUrl: string;
  appOrigin: string;
  production: boolean;
  port: number;
  host: string;
}

export function readConfig(): AppConfig {
  const production = process.env.NODE_ENV === 'production';
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('请设置 DATABASE_URL，再运行数据库迁移。');
  if (production && !process.env.APP_ORIGIN) throw new Error('生产环境必须设置 APP_ORIGIN。');
  const appOrigin = new URL(process.env.APP_ORIGIN ?? 'http://localhost:5173').origin;
  if (production && !appOrigin.startsWith('https://'))
    throw new Error('生产环境 APP_ORIGIN 必须使用 HTTPS。');
  const port = Number(process.env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须是合法端口。');
  return { databaseUrl, appOrigin, production, port, host: process.env.HOST ?? '127.0.0.1' };
}
