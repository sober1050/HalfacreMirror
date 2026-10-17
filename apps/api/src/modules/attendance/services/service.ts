import type {
  StartAttendanceInput,
  UpdateAttendanceEntryInput,
  ListAttendanceQuery,
  ListAttendancePageQuery,
  ListAttendanceEntriesQuery,
  ListClassesQuery,
} from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { ClassesCapability } from '../../classes/public.js';
import { ApiFailure } from '../../../platform/http/errors.js';
import * as repository from '../repositories/repository.js';
export class AttendanceService {
  constructor(
    private readonly runtime: Runtime,
    private readonly classes: ClassesCapability,
  ) {}
  listClasses(ownerId: string, query: ListClassesQuery) {
    return this.classes.listOwnedClasses(ownerId, query);
  }
  classDeleted(context: OperationContext, ownerId: string, classId: string) {
    return repository.detachClass(this.runtime.transactions.connection(context), ownerId, classId);
  }
  studentDeleted(context: OperationContext, ownerId: string, studentId: string) {
    return repository.detachStudent(
      this.runtime.transactions.connection(context),
      ownerId,
      studentId,
    );
  }
  list(ownerId: string, query: ListAttendanceQuery) {
    return repository.listAttendance(this.runtime.transactions.connection(), ownerId, query);
  }
  listPage(ownerId: string, query: ListAttendancePageQuery) {
    return repository.listAttendancePage(this.runtime.transactions.connection(), ownerId, query);
  }
  listEntries(ownerId: string, id: string, query: ListAttendanceEntriesQuery) {
    return repository.listAttendanceEntries(
      this.runtime.transactions.connection(),
      ownerId,
      id,
      query,
    );
  }
  find(ownerId: string, id: string) {
    return repository.findAttendance(this.runtime.transactions.connection(), ownerId, id);
  }
  async start(context: OperationContext, ownerId: string, input: StartAttendanceInput) {
    const connection = this.runtime.transactions.connection(context);
    const previous = await repository.findStartRequest(connection, ownerId, input.requestId);
    if (previous) {
      if (previous.classId !== input.classId)
        throw new ApiFailure(409, 'ATTENDANCE_REQUEST_CONFLICT');
      return repository.findAttendance(connection, ownerId, previous.sessionId);
    }
    const { classroom, students } = await this.classes.getOwnedRoster(
      context,
      ownerId,
      input.classId,
    );
    const active = await repository.findActiveSession(connection, ownerId, input.classId);
    let sessionId = active?.id;
    if (!sessionId) {
      if (!students.length) throw new ApiFailure(400, 'EMPTY_CLASS');
      sessionId = await this.runtime.ids.next();
      const id = sessionId;
      const entries = await Promise.all(
        students.map(async (student, sortOrder) => ({
          id: await this.runtime.ids.next(),
          sessionId: id,
          studentId: student.id,
          name: student.name,
          studentNumber: student.studentNumber,
          sortOrder,
        })),
      );
      await repository.insertSnapshot(
        connection,
        {
          id,
          ownerId,
          classId: classroom.id,
          className: classroom.name,
          startedAt: this.runtime.clock.now(),
        },
        entries,
      );
    }
    await repository.saveStartRequest(connection, {
      id: await this.runtime.ids.next(),
      ownerId,
      requestId: input.requestId,
      classId: input.classId,
      sessionId,
    });
    return repository.findAttendance(connection, ownerId, sessionId);
  }
  async update(
    context: OperationContext,
    ownerId: string,
    id: string,
    entryId: string,
    input: UpdateAttendanceEntryInput,
  ) {
    const connection = this.runtime.transactions.connection(context);
    const previous = await repository.findOwnedEntry(connection, ownerId, id, entryId);
    const status = input.status ?? previous.status;
    if (status !== 'absent' && input.absenceReason)
      throw new ApiFailure(400, 'INVALID_ABSENCE_REASON');
    const absenceReason =
      status === 'absent' ? (input.absenceReason ?? previous.absenceReason) : '';
    await repository.updateEntry(connection, ownerId, id, entryId, { status, absenceReason });
    return repository.findAttendance(connection, ownerId, id);
  }
  async complete(context: OperationContext, ownerId: string, id: string) {
    const connection = this.runtime.transactions.connection(context);
    const record = await repository.findAttendance(connection, ownerId, id);
    if (record.pendingCount) throw new ApiFailure(409, 'ATTENDANCE_INCOMPLETE');
    if (!record.completedAt)
      await repository.markComplete(connection, ownerId, id, this.runtime.clock.now());
    return repository.findAttendance(connection, ownerId, id);
  }
}
