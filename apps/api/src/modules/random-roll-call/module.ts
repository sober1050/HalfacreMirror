import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { entityIdSchema, listClassesQuerySchema } from '@halfacre/contracts';
import type { IdentityCapability } from '../identity/public.js';
import type { ClassesCapability } from '../classes/public.js';
import { requestToken } from '../../platform/http/session.js';
export function createRandomRollCallModule(classes: ClassesCapability) {
  return {
    register(app: FastifyInstance, identity: IdentityCapability) {
      registerRoute(app, 'get__api_random_roll_call_classes', async (request) => {
        const user = await identity.read(requestToken(request), {
          anyOf: ['random-roll-call.use'],
        });
        return classes.listOwnedClasses(user.id, listClassesQuerySchema.parse(request.query));
      });
      registerRoute(app, 'get__api_random_roll_call_classes_classId_students', async (request) => {
        const user = await identity.read(requestToken(request), {
          anyOf: ['random-roll-call.use'],
        });
        const { classId } = z.object({ classId: entityIdSchema }).parse(request.params);
        z.strictObject({}).parse(request.query);
        const { students } = await classes.getOwnedRoster(undefined, user.id, classId);
        return students.map(({ id, name, studentNumber }) => ({ id, name, studentNumber }));
      });
    },
  };
}
