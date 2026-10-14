import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { safeDiagnostics } from '../observability/diagnostics.js';

export function createDatabase(
  databaseUrl: string,
  reportIdleError?: (diagnostics: ReturnType<typeof safeDiagnostics>) => void,
) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10, options: '-c timezone=UTC' });
  // pg removes the failed idle client; always observe its error event to avoid an uncaught exception.
  pool.on('error', (error) => {
    reportIdleError?.(safeDiagnostics(error));
  });
  return { db: drizzle(pool), pool };
}
export type Database = ReturnType<typeof createDatabase>['db'];
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Connection = Database | Transaction;
