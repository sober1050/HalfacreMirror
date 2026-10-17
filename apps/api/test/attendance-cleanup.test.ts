import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { createDatabase } from '../src/platform/database/client.js';
import { migrateDatabase } from '../src/platform/database/migrate.js';
import {
  cleanupAttendanceFixture,
  type AttendanceFixture,
} from '../../../tests/browser/attendance-cleanup.js';

const url = process.env.TEST_DATABASE_URL;
describe('owned attendance fixture cleanup', { skip: !url }, () => {
  let database: ReturnType<typeof createDatabase>;
  let sequence = 880000000000000000n;
  const next = () => String(sequence++);
  before(async () => {
    assert.ok(new URL(url!).pathname.endsWith('_test'));
    await migrateDatabase(url!);
    database = createDatabase(url!);
  });
  after(async () => {
    await database.pool.end();
  });
  const create = async () => {
    const f: AttendanceFixture = {
      ownerId: next(),
      classId: next(),
      className: `fixture-${randomUUID()}`,
      sessionIds: [next()],
    };
    await database.pool.query('INSERT INTO classes(id,owner_id,name) VALUES ($1,$2,$3)', [
      f.classId,
      f.ownerId,
      f.className,
    ]);
    const studentId = next();
    await database.pool.query("INSERT INTO students(id,class_id,name) VALUES ($1,$2,'fixture')", [
      studentId,
      f.classId,
    ]);
    await database.pool.query(
      'INSERT INTO attendance_sessions(id,owner_id,class_id,class_name) VALUES ($1,$2,$3,$4)',
      [f.sessionIds[0], f.ownerId, f.classId, f.className],
    );
    await database.pool.query(
      "INSERT INTO attendance_entries(id,session_id,student_id,student_number,name,sort_order) VALUES ($1,$2,$3,'001','fixture',1)",
      [next(), f.sessionIds[0], studentId],
    );
    await database.pool.query(
      'INSERT INTO attendance_start_requests(id,owner_id,request_id,class_id,session_id) VALUES ($1,$2,$3,$4,$5)',
      [next(), f.ownerId, randomUUID(), f.classId, f.sessionIds[0]],
    );
    return f;
  };
  const counts = async (f: AttendanceFixture) =>
    (
      await database.pool.query(
        `SELECT
    (SELECT count(*)::int FROM attendance_entries WHERE session_id=ANY($1::bigint[])) AS entries,
    (SELECT count(*)::int FROM attendance_start_requests WHERE session_id=ANY($1::bigint[])) AS requests,
    (SELECT count(*)::int FROM attendance_sessions WHERE id=ANY($1::bigint[])) AS sessions,
    (SELECT count(*)::int FROM students WHERE class_id=$2) AS students,
    (SELECT count(*)::int FROM classes WHERE id=$2) AS classes`,
        [f.sessionIds, f.classId],
      )
    ).rows[0];
  it('removes all owned rows before the isolated database is dropped and leaves unrelated rows', async () => {
    const f = await create(),
      other = await create();
    const client = await database.pool.connect();
    try {
      await cleanupAttendanceFixture(client, f);
      assert.deepEqual(await counts(f), {
        entries: 0,
        requests: 0,
        sessions: 0,
        students: 0,
        classes: 0,
      });
      assert.deepEqual(await counts(other), {
        entries: 1,
        requests: 1,
        sessions: 1,
        students: 1,
        classes: 1,
      });
      await cleanupAttendanceFixture(client, f);
      await cleanupAttendanceFixture(client, other);
    } finally {
      client.release();
    }
  });
  it('locates lost responses and cleans recorded or mapped IDs after a missing parent', async () => {
    const lost = await create();
    const missing = await create();
    await database.pool.query('DELETE FROM attendance_sessions WHERE id=ANY($1::bigint[])', [
      missing.sessionIds,
    ]);
    await database.pool.query(
      'DELETE FROM attendance_start_requests WHERE session_id=ANY($1::bigint[])',
      [missing.sessionIds],
    );
    const client = await database.pool.connect();
    try {
      await cleanupAttendanceFixture(client, { ...lost, sessionIds: [] });
      await cleanupAttendanceFixture(client, missing);
      assert.deepEqual(await counts(lost), {
        entries: 0,
        requests: 0,
        sessions: 0,
        students: 0,
        classes: 0,
      });
      assert.deepEqual(await counts(missing), {
        entries: 0,
        requests: 0,
        sessions: 0,
        students: 0,
        classes: 0,
      });
    } finally {
      client.release();
    }
  });
  it('rolls back partial deletion and rejects foreign recorded IDs', async () => {
    const f = await create(),
      other = await create();
    const client = await database.pool.connect();
    try {
      await assert.rejects(
        cleanupAttendanceFixture(
          {
            query: async (text, values) => {
              if (text.startsWith('DELETE FROM attendance_entries'))
                throw new Error('INJECTED_CLEANUP_FAILURE');
              return client.query(text, values);
            },
          },
          f,
        ),
        /INJECTED_CLEANUP_FAILURE/,
      );
      assert.deepEqual(await counts(f), {
        entries: 1,
        requests: 1,
        sessions: 1,
        students: 1,
        classes: 1,
      });
      await assert.rejects(
        cleanupAttendanceFixture(client, {
          ...f,
          sessionIds: [...f.sessionIds, ...other.sessionIds],
        }),
        /OWNERSHIP_MISMATCH/,
      );
      assert.deepEqual(await counts(other), {
        entries: 1,
        requests: 1,
        sessions: 1,
        students: 1,
        classes: 1,
      });
      await cleanupAttendanceFixture(client, f);
      await cleanupAttendanceFixture(client, other);
    } finally {
      client.release();
    }
  });
  it('holds the same security lock through entity deletion so late writers see no class', async () => {
    const f = await create();
    const cleanup = await database.pool.connect(),
      writer = await database.pool.connect();
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const operation = cleanupAttendanceFixture(
      {
        query: async (text, values) => {
          if (text.startsWith('DELETE FROM students')) {
            entered();
            await gate;
          }
          return cleanup.query(text, values);
        },
      },
      f,
    );
    try {
      await reached;
      await writer.query('BEGIN');
      const locked = writer.query('SELECT pg_advisory_xact_lock(184371, 1)');
      release();
      await operation;
      await locked;
      assert.equal(
        (await writer.query('SELECT id FROM classes WHERE id=$1', [f.classId])).rowCount,
        0,
      );
      await writer.query('ROLLBACK');
      assert.deepEqual(await counts(f), {
        entries: 0,
        requests: 0,
        sessions: 0,
        students: 0,
        classes: 0,
      });
    } finally {
      release();
      try {
        await operation;
      } finally {
        try {
          await writer.query('ROLLBACK');
        } finally {
          cleanup.release();
          writer.release();
        }
      }
    }
  });
});
