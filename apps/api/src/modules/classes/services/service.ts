import type { ClassInput, StudentInput } from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { ClassDeletionEffects } from '../public.js';
import * as repository from '../repositories/repository.js';
export class ClassesService {
  constructor(
    private readonly runtime: Runtime,
    private readonly effects: ClassDeletionEffects,
  ) {}
  create(context: OperationContext, ownerId: string, input: ClassInput) {
    return repository.createClass(
      this.runtime.transactions.connection(context),
      ownerId,
      input,
      this.runtime.ids,
    );
  }
  createStudent(context: OperationContext, ownerId: string, classId: string, input: StudentInput) {
    return repository.createStudent(
      this.runtime.transactions.connection(context),
      ownerId,
      classId,
      input,
      this.runtime.ids,
    );
  }
  importStudents(
    context: OperationContext,
    ownerId: string,
    classId: string,
    students: StudentInput[],
  ) {
    return repository.importStudents(
      this.runtime.transactions.connection(context),
      ownerId,
      classId,
      students,
      this.runtime.ids,
    );
  }
  async deleteClass(context: OperationContext, ownerId: string, classId: string) {
    const connection = this.runtime.transactions.connection(context);
    await repository.findClass(connection, ownerId, classId);
    await this.effects.classDeleted(context, ownerId, classId);
    await repository.deleteClass(connection, ownerId, classId);
  }
  async deleteStudent(
    context: OperationContext,
    ownerId: string,
    classId: string,
    studentId: string,
  ) {
    const connection = this.runtime.transactions.connection(context);
    await repository.findStudent(connection, ownerId, classId, studentId);
    await this.effects.studentDeleted(context, ownerId, studentId);
    await repository.deleteStudent(connection, ownerId, classId, studentId);
  }
}
