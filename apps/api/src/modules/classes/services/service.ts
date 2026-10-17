import type {
  ClassInput,
  ListClassesQuery,
  ListStudentsQuery,
  ListStudentsPageQuery,
  StudentInput,
} from '@halfacre/contracts';
import { MAX_CLASS_STUDENTS } from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import { ApiFailure } from '../../../platform/http/errors.js';
import type { ClassDeletionEffects } from '../public.js';
import * as repository from '../repositories/repository.js';
export class ClassesService {
  constructor(
    private readonly runtime: Runtime,
    private readonly effects: ClassDeletionEffects,
  ) {}
  listClasses(ownerId: string, query: ListClassesQuery) {
    return repository.listClasses(this.runtime.transactions.connection(), ownerId, query);
  }
  findClass(ownerId: string, classId: string) {
    return repository.findClass(this.runtime.transactions.connection(), ownerId, classId);
  }
  listStudents(ownerId: string, classId: string, query: ListStudentsQuery) {
    return repository.listStudents(this.runtime.transactions.connection(), ownerId, classId, query);
  }
  listStudentsPage(ownerId: string, classId: string, query: ListStudentsPageQuery) {
    return repository.listStudentsPage(
      this.runtime.transactions.connection(),
      ownerId,
      classId,
      query,
    );
  }
  findStudent(ownerId: string, classId: string, studentId: string) {
    return repository.findStudent(
      this.runtime.transactions.connection(),
      ownerId,
      classId,
      studentId,
    );
  }
  async getOwnedRoster(context: OperationContext | undefined, ownerId: string, classId: string) {
    const connection = this.runtime.transactions.connection(context);
    const classroom = await repository.findClass(connection, ownerId, classId);
    const students = await repository.listStudents(connection, ownerId, classId, {});
    return { classroom, students };
  }
  create(context: OperationContext, ownerId: string, input: ClassInput) {
    return repository.createClass(
      this.runtime.transactions.connection(context),
      ownerId,
      input,
      this.runtime.ids,
    );
  }
  updateClass(context: OperationContext, ownerId: string, classId: string, input: ClassInput) {
    return repository.updateClass(
      this.runtime.transactions.connection(context),
      ownerId,
      classId,
      input,
    );
  }
  private async assertStudentCapacity(
    context: OperationContext,
    ownerId: string,
    classId: string,
    additional: number,
  ) {
    const classroom = await repository.findClass(
      this.runtime.transactions.connection(context),
      ownerId,
      classId,
    );
    if (classroom.studentCount + additional > MAX_CLASS_STUDENTS)
      throw new ApiFailure(409, 'CLASS_STUDENT_LIMIT_EXCEEDED', { max: MAX_CLASS_STUDENTS });
  }
  async createStudent(
    context: OperationContext,
    ownerId: string,
    classId: string,
    input: StudentInput,
  ) {
    await this.assertStudentCapacity(context, ownerId, classId, 1);
    return repository.createStudent(
      this.runtime.transactions.connection(context),
      classId,
      input,
      this.runtime.ids,
    );
  }
  updateStudent(
    context: OperationContext,
    ownerId: string,
    classId: string,
    studentId: string,
    input: StudentInput,
  ) {
    return repository.updateStudent(
      this.runtime.transactions.connection(context),
      ownerId,
      classId,
      studentId,
      input,
    );
  }
  async importStudents(
    context: OperationContext,
    ownerId: string,
    classId: string,
    students: StudentInput[],
  ) {
    await this.assertStudentCapacity(context, ownerId, classId, students.length);
    return repository.importStudents(
      this.runtime.transactions.connection(context),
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
