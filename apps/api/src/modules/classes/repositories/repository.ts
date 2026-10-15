import type { IdGenerator } from '../../../platform/identifiers/index.js';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  parseSort,
  type ClassInput,
  type Classroom,
  type ListClassesQuery,
  type ListStudentsQuery,
  type ListStudentsPageQuery,
  type PageResult,
  type Student,
  type StudentInput,
  type ImportStudentsResult,
} from '@halfacre/contracts';
import type { Connection } from '../../../platform/database/client.js';
import { classes, students } from '../models/schema.js';
import { notFound } from '../../../platform/http/errors.js';

const ownedClass = (ownerId: string, id?: string) =>
  and(eq(classes.ownerId, ownerId), id ? eq(classes.id, id) : undefined);
const literalPattern = (value: string) => `%${value.replace(/[!%_]/g, '!$&')}%`;
const classFields = {
  id: classes.id,
  name: classes.name,
  createdAt: classes.createdAt,
  studentCount: count(students.id),
};
const presentClass = (row: Omit<Classroom, 'createdAt'> & { createdAt: Date }): Classroom => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
});
const presentStudent = (row: typeof students.$inferSelect): Student => ({
  id: row.id,
  classId: row.classId,
  studentNumber: row.studentNumber,
  name: row.name,
  notes: row.notes,
  createdAt: row.createdAt.toISOString(),
});

export async function listClasses(
  connection: Connection,
  ownerId: string,
  query: ListClassesQuery,
): Promise<Classroom[]> {
  const rows = await connection
    .select(classFields)
    .from(classes)
    .leftJoin(students, eq(students.classId, classes.id))
    .where(
      and(
        ownedClass(ownerId),
        query.search
          ? sql`${classes.name} ILIKE ${literalPattern(query.search)} ESCAPE '!'`
          : undefined,
      ),
    )
    .groupBy(classes.id)
    .orderBy(asc(classes.createdAt), asc(classes.id));
  return rows.map(presentClass);
}

export async function findClass(
  connection: Connection,
  ownerId: string,
  id: string,
): Promise<Classroom> {
  const [row] = await connection
    .select(classFields)
    .from(classes)
    .leftJoin(students, eq(students.classId, classes.id))
    .where(ownedClass(ownerId, id))
    .groupBy(classes.id);
  return row ? presentClass(row) : notFound('class');
}

export async function createClass(
  connection: Connection,
  ownerId: string,
  input: ClassInput,
  ids: IdGenerator,
) {
  const [row] = await connection
    .insert(classes)
    .values({ id: await ids.next(), name: input.name, ownerId })
    .returning({ id: classes.id });
  return findClass(connection, ownerId, row!.id);
}

export async function updateClass(
  connection: Connection,
  ownerId: string,
  id: string,
  input: ClassInput,
) {
  const [row] = await connection
    .update(classes)
    .set({ name: input.name })
    .where(ownedClass(ownerId, id))
    .returning({ id: classes.id });
  if (!row) notFound('class');
  return findClass(connection, ownerId, id);
}

export async function deleteClass(connection: Connection, ownerId: string, id: string) {
  await findClass(connection, ownerId, id);
  await connection.delete(students).where(eq(students.classId, id));
  const [row] = await connection
    .delete(classes)
    .where(ownedClass(ownerId, id))
    .returning({ id: classes.id });
  if (!row) notFound('class');
}

// Scope every student statement by both its parent and the authenticated owner.
function studentScope(connection: Connection, ownerId: string, classId: string, id?: string) {
  return and(
    eq(students.classId, classId),
    id ? eq(students.id, id) : undefined,
    inArray(
      students.classId,
      connection.select({ id: classes.id }).from(classes).where(ownedClass(ownerId)),
    ),
  );
}

export async function listStudents(
  connection: Connection,
  ownerId: string,
  classId: string,
  query: ListStudentsQuery,
) {
  await findClass(connection, ownerId, classId);
  const rows = await connection
    .select()
    .from(students)
    .where(
      and(
        studentScope(connection, ownerId, classId),
        query.search
          ? sql`concat_ws(' ', ${students.studentNumber}, ${students.name}, ${students.notes}) ILIKE ${literalPattern(query.search)} ESCAPE '!'`
          : undefined,
      ),
    )
    .orderBy(asc(students.createdAt), asc(students.sortOrder));
  return rows.map(presentStudent);
}

export async function listStudentsPage(
  connection: Connection,
  ownerId: string,
  classId: string,
  query: ListStudentsPageQuery,
): Promise<PageResult<Student>> {
  await findClass(connection, ownerId, classId);
  const where = and(
    studentScope(connection, ownerId, classId),
    query.search
      ? sql`concat_ws(' ', ${students.studentNumber}, ${students.name}, ${students.notes}) ILIKE ${literalPattern(query.search)} ESCAPE '!'`
      : undefined,
  );
  const [rowCount] = await connection.select({ count: count() }).from(students).where(where);
  const total = rowCount?.count ?? 0;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const sortColumns = {
    studentNumber: students.studentNumber,
    name: students.name,
    notes: students.notes,
  };
  const order = parseSort(query.sort).map(({ field, direction }) => {
    const column = sortColumns[field as keyof typeof sortColumns];
    return direction === 'desc' ? desc(column) : asc(column);
  });
  const rows = await connection
    .select()
    .from(students)
    .where(where)
    .orderBy(
      ...(order.length ? order : [asc(students.createdAt), asc(students.sortOrder)]),
      asc(students.id),
    )
    .limit(query.pageSize)
    .offset((page - 1) * query.pageSize);
  return { items: rows.map(presentStudent), total, page, pageSize: query.pageSize };
}

export async function findStudent(
  connection: Connection,
  ownerId: string,
  classId: string,
  id: string,
) {
  const [row] = await connection
    .select()
    .from(students)
    .where(studentScope(connection, ownerId, classId, id));
  return row ? presentStudent(row) : notFound('student');
}

export async function createStudent(
  connection: Connection,
  ownerId: string,
  classId: string,
  input: StudentInput,
  ids: IdGenerator,
) {
  await findClass(connection, ownerId, classId);
  const [row] = await connection
    .insert(students)
    .values({ ...input, id: await ids.next(), classId })
    .returning();
  return presentStudent(row!);
}

export async function importStudents(
  connection: Connection,
  ownerId: string,
  classId: string,
  input: StudentInput[],
  ids: IdGenerator,
): Promise<ImportStudentsResult> {
  await findClass(connection, ownerId, classId);
  await connection
    .insert(students)
    .values(
      await Promise.all(
        input.map(async (student) => ({ ...student, id: await ids.next(), classId })),
      ),
    );
  return { importedCount: input.length };
}

export async function updateStudent(
  connection: Connection,
  ownerId: string,
  classId: string,
  id: string,
  input: StudentInput,
) {
  const [row] = await connection
    .update(students)
    .set(input)
    .where(studentScope(connection, ownerId, classId, id))
    .returning();
  return row ? presentStudent(row) : notFound('student');
}

export async function deleteStudent(
  connection: Connection,
  ownerId: string,
  classId: string,
  id: string,
) {
  const [row] = await connection
    .delete(students)
    .where(studentScope(connection, ownerId, classId, id))
    .returning({ id: students.id });
  if (!row) notFound('student');
}
