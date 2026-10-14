import type { ListClassesQuery } from '@halfacre/contracts';
import type { ClassesCapability as Contract } from '../public.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { Runtime } from '../../../platform/database/runtime.js';
import { findClass, listClasses, listStudents } from '../repositories/repository.js';
export class ClassesCapability implements Contract {
  constructor(private readonly runtime: Runtime) {}
  listOwnedClasses(ownerId: string, query: ListClassesQuery) {
    return listClasses(this.runtime.transactions.connection(), ownerId, query);
  }
  async getOwnedRoster(context: OperationContext | undefined, ownerId: string, classId: string) {
    const connection = this.runtime.transactions.connection(context);
    const classroom = await findClass(connection, ownerId, classId);
    const students = await listStudents(connection, ownerId, classId, {});
    return { classroom, students };
  }
}
