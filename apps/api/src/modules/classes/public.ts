import type { Classroom, ListClassesQuery, Student } from '@halfacre/contracts';
import type { OperationContext } from '../../platform/database/context.js';
export interface ClassesCapability {
  listOwnedClasses(ownerId: string, query: ListClassesQuery): Promise<Classroom[]>;
  getOwnedRoster(
    context: OperationContext | undefined,
    ownerId: string,
    classId: string,
  ): Promise<{ classroom: Classroom; students: Student[] }>;
}
/** Deletion effects owned by consumers; bootstrap connects the implementation. */
export interface ClassDeletionEffects {
  classDeleted(context: OperationContext, ownerId: string, classId: string): Promise<void>;
  studentDeleted(context: OperationContext, ownerId: string, studentId: string): Promise<void>;
}
