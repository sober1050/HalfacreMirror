import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  entityIdSchema,
  listClassesQuerySchema,
  startAttendanceSchema,
  listAttendanceQuerySchema,
  listAttendancePageQuerySchema,
  listAttendanceEntriesQuerySchema,
  updateAttendanceEntrySchema,
} from '@halfacre/contracts';
import type { Runtime } from '../../platform/database/runtime.js';
import type { IdentityCapability } from '../identity/public.js';
import type { ClassesCapability } from '../classes/public.js';
import type { AttendanceCapability } from './public.js';
import { requestToken } from '../../platform/http/session.js';
import { AttendanceService } from './services/service.js';
import { detachClass, detachStudent } from './repositories/repository.js';
const path = z.object({ id: entityIdSchema });
export function createAttendanceModule(runtime: Runtime, classes: ClassesCapability) {
  const service = new AttendanceService(runtime, classes);
  const capability: AttendanceCapability = {
    classDeleted: (context, owner, classId) =>
      detachClass(runtime.transactions.connection(context), owner, classId),
    studentDeleted: (context, owner, studentId) =>
      detachStudent(runtime.transactions.connection(context), owner, studentId),
  };
  return {
    capability,
    register(app: FastifyInstance, identity: IdentityCapability) {
      registerRoute(app, 'get__api_attendance_classes', async (request) => {
        const user = await identity.read(requestToken(request), { anyOf: ['attendance.read'] });
        return classes.listOwnedClasses(user.id, listClassesQuerySchema.parse(request.query));
      });
      registerRoute(app, 'get__api_attendance', async (request) => {
        const user = await identity.read(requestToken(request), { anyOf: ['attendance.read'] });
        return service.list(user.id, listAttendanceQuerySchema.parse(request.query));
      });
      registerRoute(app, 'get__api_attendance_page', async (request) => {
        const user = await identity.read(requestToken(request), { anyOf: ['attendance.read'] });
        return service.listPage(user.id, listAttendancePageQuerySchema.parse(request.query));
      });
      registerRoute(app, 'get__api_attendance_id_entries_page', async (request) => {
        const user = await identity.read(requestToken(request), { anyOf: ['attendance.read'] });
        return service.listEntries(
          user.id,
          path.parse(request.params).id,
          listAttendanceEntriesQuerySchema.parse(request.query),
        );
      });
      registerRoute(app, 'get__api_attendance_id', async (request) => {
        const user = await identity.read(requestToken(request), { anyOf: ['attendance.read'] });
        return service.find(user.id, path.parse(request.params).id);
      });
      registerRoute(app, 'post__api_attendance', async (request, reply) =>
        reply
          .status(201)
          .send(
            await identity.mutate(
              requestToken(request),
              { anyOf: ['attendance.manage'] },
              (context, user) =>
                service.start(context, user.id, startAttendanceSchema.parse(request.body)),
            ),
          ),
      );
      registerRoute(app, 'patch__api_attendance_id_entries_entryId', (request) =>
        identity.mutate(
          requestToken(request),
          { anyOf: ['attendance.manage'] },
          (context, user) => {
            const { id, entryId } = path.extend({ entryId: entityIdSchema }).parse(request.params);
            return service.update(
              context,
              user.id,
              id,
              entryId,
              updateAttendanceEntrySchema.parse(request.body),
            );
          },
        ),
      );
      registerRoute(app, 'post__api_attendance_id_complete', (request) =>
        identity.mutate(
          requestToken(request),
          { anyOf: ['attendance.manage'] },
          (context, user) => {
            z.strictObject({}).parse(request.body ?? {});
            return service.complete(context, user.id, path.parse(request.params).id);
          },
        ),
      );
    },
  };
}
