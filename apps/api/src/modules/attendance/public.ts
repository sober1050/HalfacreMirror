import type { OperationContext } from '../../platform/database/context.js';
export interface AttendanceCapability {
  classDeleted(context: OperationContext, ownerId: string, classId: string): Promise<void>;
  studentDeleted(context: OperationContext, ownerId: string, studentId: string): Promise<void>;
}
