import type pg from 'pg';
export const BASELINE_NAME = '0001_platform.sql';
export const BASELINE_CHECKSUM = '29a37df079550e3ccea09421b7eba4941d41c29ef7c210c344c92244651bd6ce';
export async function assertCurrentDatabase(
  client: Pick<pg.Pool, 'query'> | Pick<pg.Client, 'query'>,
) {
  const columns = await client.query<{ data_type: string }>(
    "SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations' AND column_name='id'",
  );
  if (columns.rows[0]?.data_type !== 'bigint') throw new Error('DATABASE_BASELINE_REQUIRED');
  const result = await client.query(
    "SELECT name FROM schema_migrations WHERE name IN ('0001_platform.sql', '0002_business.sql', '0003_audit.sql')",
  );
  const baseline = await client.query('SELECT checksum FROM schema_migrations WHERE name=$1', [
    BASELINE_NAME,
  ]);
  if (baseline.rows[0]?.checksum !== BASELINE_CHECKSUM)
    throw new Error('DATABASE_BASELINE_MISMATCH');
  if (result.rows.length !== 3) throw new Error('DATABASE_BASELINE_REQUIRED');
  const foreignKeys = await client.query(
    "SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE c.contype='f' AND n.nspname='public' LIMIT 1",
  );
  if (foreignKeys.rows.length) throw new Error('DATABASE_FOREIGN_KEYS_FORBIDDEN');
}
