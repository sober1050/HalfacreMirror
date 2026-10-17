// Test-only capability; identifiers are recorded from this fixture's authenticated setup/responses.
export interface AttendanceFixture {
  ownerId: string;
  classId: string;
  className: string;
  sessionIds: string[];
}
export interface CleanupClient {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export async function cleanupAttendanceFixture(client: CleanupClient, fixture: AttendanceFixture) {
  const { ownerId, classId, className, sessionIds } = fixture;
  if (![ownerId, classId, ...sessionIds].every((id) => /^[1-9]\d*$/.test(id)) || !className)
    throw new Error('FIXTURE_OWNERSHIP_REQUIRED');
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL statement_timeout = 15000');
    await client.query('SELECT pg_advisory_xact_lock(184371, 1)');
    const classroom = await client.query('SELECT owner_id, name FROM classes WHERE id=$1', [
      classId,
    ]);
    if (classroom.rows.some((row) => row.owner_id !== ownerId || row.name !== className))
      throw new Error('FIXTURE_OWNERSHIP_MISMATCH');
    // A lost HTTP response is located from owned rows. Recorded IDs also cover a missing parent.
    const found = await client.query(
      `SELECT id FROM attendance_sessions WHERE owner_id=$1 AND class_id=$2 AND class_name=$3
      UNION SELECT session_id AS id FROM attendance_start_requests WHERE owner_id=$1 AND class_id=$2`,
      [ownerId, classId, className],
    );
    const ids = [...new Set([...sessionIds, ...found.rows.map((row) => String(row.id))])];
    const foreign = await client.query(
      `SELECT id FROM attendance_sessions WHERE id=ANY($1::bigint[]) AND
      (owner_id<>$2 OR class_name<>$3 OR (class_id IS NOT NULL AND class_id<>$4))
      UNION SELECT id FROM attendance_start_requests WHERE session_id=ANY($1::bigint[]) AND (owner_id<>$2 OR class_id<>$4)`,
      [ids, ownerId, className, classId],
    );
    if (foreign.rows.length) throw new Error('FIXTURE_OWNERSHIP_MISMATCH');
    await client.query('DELETE FROM attendance_start_requests WHERE session_id=ANY($1::bigint[])', [
      ids,
    ]);
    await client.query('DELETE FROM attendance_entries WHERE session_id=ANY($1::bigint[])', [ids]);
    await client.query('DELETE FROM attendance_sessions WHERE id=ANY($1::bigint[])', [ids]);
    // Keep the security lock through class deletion: a late start can no longer recreate rows.
    await client.query('DELETE FROM students WHERE class_id=$1', [classId]);
    await client.query('DELETE FROM classes WHERE id=$1 AND owner_id=$2 AND name=$3', [
      classId,
      ownerId,
      className,
    ]);
    const remaining = await client.query(
      `SELECT id FROM attendance_start_requests WHERE session_id=ANY($1::bigint[])
      UNION ALL SELECT id FROM attendance_entries WHERE session_id=ANY($1::bigint[])
      UNION ALL SELECT id FROM attendance_sessions WHERE id=ANY($1::bigint[])
      UNION ALL SELECT id FROM students WHERE class_id=$2
      UNION ALL SELECT id FROM classes WHERE id=$2`,
      [ids, classId],
    );
    if (remaining.rows.length) throw new Error('FIXTURE_CLEANUP_INCOMPLETE');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
