import { customType } from 'drizzle-orm/pg-core';
/** PostgreSQL bigint stays a decimal string throughout repositories and JSON. */
export const entityId = customType<{ data: string; driverData: string }>({
  dataType: () => 'bigint',
  fromDriver: (value) => String(value),
  toDriver: (value) => value,
});
