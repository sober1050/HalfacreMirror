import type { FastifyInstance } from 'fastify';
import type { Runtime } from '../../platform/database/runtime.js';
import type { ClassesCapability } from '../classes/public.js';
import type { AttendanceCapability } from './public.js';
import { AttendanceService } from './services/service.js';
import { registerRoutes } from './routes.js';
export function createAttendanceModule(runtime: Runtime, classes: ClassesCapability) {
  const service = new AttendanceService(runtime, classes);
  const capability: AttendanceCapability = {
    classDeleted: (context, owner, classId) => service.classDeleted(context, owner, classId),
    studentDeleted: (context, owner, studentId) =>
      service.studentDeleted(context, owner, studentId),
  };
  return {
    capability,
    register: (app: FastifyInstance) => registerRoutes(app, service),
  };
}
