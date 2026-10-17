import { requestActor } from '../../platform/http/authorization.js';
import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { entityIdSchema, listClassesQuerySchema } from '@halfacre/contracts';
import type { RandomRollCallService } from './services/service.js';

export function registerRoutes(app: FastifyInstance, service: RandomRollCallService) {
  registerRoute(app, 'get__api_random_roll_call_classes', async (request) => {
    const user = requestActor(request);
    return service.listClasses(user.id, listClassesQuerySchema.parse(request.query));
  });
  registerRoute(app, 'get__api_random_roll_call_classes_classId_students', async (request) => {
    const user = requestActor(request);
    const { classId } = z.object({ classId: entityIdSchema }).parse(request.params);
    z.strictObject({}).parse(request.query);
    return service.listStudents(user.id, classId);
  });
}
