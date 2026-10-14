import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { DatabaseIdGenerator, slot, slotId } from '../identifiers/index.js';
import { BASELINE_NAME } from './baseline.js';

export async function migrateDatabase(
  databaseUrl: string,
  directory = fileURLToPath(new URL('../../../migrations/', import.meta.url)),
): Promise<void> {
  const client = new pg.Client({ connectionString: databaseUrl, options: '-c timezone=UTC' });
  let ids: DatabaseIdGenerator | undefined;
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(184371, 2)');
    const files = (await readdir(directory)).filter((name) => /^\d+.*\.sql$/.test(name)).sort();
    const sources = await Promise.all(
      files.map(async (name) => {
        const source = await readFile(`${directory}/${name}`, 'utf8');
        return { name, source, checksum: createHash('sha256').update(source).digest('hex') };
      }),
    );
    const first = sources[0];
    if (first?.name !== BASELINE_NAME) throw new Error('INVALID_MIGRATION_BASELINE');
    const tables = await client.query<{ table_name: string }>(
      "SELECT c.relname AS table_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f')",
    );
    if (!tables.rows.length) {
      await client.query('BEGIN');
      await client.query(first.source);
      const initial = slot(Date.now());
      const registered = initial + 1n;
      await client.query(
        'INSERT INTO identifier_nodes(id, node_id, reserved_through) VALUES ($1, 0, $2)',
        [slotId(initial, 0), registered.toString()],
      );
      await client.query('INSERT INTO schema_migrations(id, name, checksum) VALUES ($1, $2, $3)', [
        slotId(registered, 0),
        first.name,
        first.checksum,
      ]);
      await client.query('COMMIT');
    } else {
      const column = await client.query(
        "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations' AND column_name='id' AND data_type='bigint'",
      );
      if (!column.rows.length) throw new Error('OLD_DATABASE_REQUIRES_NEW_DATABASE');
      const baseline = await client.query(
        'SELECT checksum FROM schema_migrations WHERE name = $1',
        [BASELINE_NAME],
      );
      if (baseline.rows[0]?.checksum !== first.checksum)
        throw new Error('DATABASE_BASELINE_MISMATCH');
    }
    const applied = await client.query<{ name: string; checksum: string }>(
      'SELECT name, checksum FROM schema_migrations',
    );
    for (const row of applied.rows) {
      if (sources.find((source) => source.name === row.name)?.checksum !== row.checksum)
        throw new Error(`MIGRATION_CHECKSUM_MISMATCH:${row.name}`);
    }
    const pending = sources.filter(
      (source) => !applied.rows.some((row) => row.name === source.name),
    );
    if (!pending.length) return;
    ids = await DatabaseIdGenerator.open(
      databaseUrl,
      Number(process.env.SNOWFLAKE_MIGRATION_NODE_ID ?? 1),
    );
    for (const migration of pending) {
      const id = await ids.next();
      await client.query('BEGIN');
      await client.query(migration.source);
      await client.query('INSERT INTO schema_migrations(id,name,checksum) VALUES ($1,$2,$3)', [
        id,
        migration.name,
        migration.checksum,
      ]);
      await client.query('COMMIT');
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await ids?.close();
    await client.end();
  }
}
