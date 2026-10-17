import { getTableColumns, type InferInsertModel } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { Connection } from './client.js';

/** Insert plain rows sequentially; the caller owns the connection and transaction. */
export async function insertInBatches<Table extends PgTable>(
  connection: Connection,
  table: Table,
  rows: readonly InferInsertModel<Table>[],
  batchSize: number,
): Promise<void> {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new RangeError('INVALID_BATCH_SIZE');
  // Count all columns conservatively, including defaults, against PostgreSQL's bind limit.
  const maximum = Math.floor(65_535 / Object.keys(getTableColumns(table)).length);
  if (batchSize > maximum) throw new RangeError('BATCH_INSERT_PARAMETER_LIMIT_EXCEEDED');
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    await connection.insert(table).values(rows.slice(offset, offset + batchSize));
  }
}
