import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  classSchema,
  studentSchema,
  importStudentsSchema,
  listClassesQuerySchema,
  listStudentsQuerySchema,
  listStudentsPageQuerySchema,
  entityIdSchema,
} from '@halfacre/contracts';
import type { Runtime } from '../../platform/database/runtime.js';
import type { IdentityCapability } from '../identity/public.js';
import { requestToken } from '../../platform/http/session.js';
import type { ClassesService } from './services/service.js';
import * as repository from './repositories/repository.js';
const path = z.object({ id: entityIdSchema });
const studentPath = path.extend({ studentId: entityIdSchema });
export function registerRoutes(
  app: FastifyInstance,
  runtime: Runtime,
  identity: IdentityCapability,
  service: ClassesService,
) {
  registerRoute(app, 'get__api_classes', async (request) => {
    const user = await identity.read(requestToken(request), { anyOf: ['classes.read'] });
    return repository.listClasses(
      runtime.transactions.connection(),
      user.id,
      listClassesQuerySchema.parse(request.query),
    );
  });
  registerRoute(app, 'get__api_classes_id', async (request) => {
    const user = await identity.read(requestToken(request), { anyOf: ['classes.read'] });
    return repository.findClass(
      runtime.transactions.connection(),
      user.id,
      path.parse(request.params).id,
    );
  });
  registerRoute(app, 'post__api_classes', async (request, reply) =>
    reply
      .status(201)
      .send(
        await identity.mutate(
          requestToken(request),
          { anyOf: ['classes.manage'] },
          (context, user) => service.create(context, user.id, classSchema.parse(request.body)),
        ),
      ),
  );
  registerRoute(app, 'patch__api_classes_id', (request) =>
    identity.mutate(requestToken(request), { anyOf: ['classes.manage'] }, (context, user) =>
      repository.updateClass(
        runtime.transactions.connection(context),
        user.id,
        path.parse(request.params).id,
        classSchema.parse(request.body),
      ),
    ),
  );
  registerRoute(app, 'delete__api_classes_id', (request) =>
    identity.mutate(requestToken(request), { anyOf: ['classes.manage'] }, async (context, user) => {
      await service.deleteClass(context, user.id, path.parse(request.params).id);
      return { ok: true };
    }),
  );
  registerRoute(app, 'get__api_classes_id_students', async (request) => {
    const user = await identity.read(requestToken(request), { anyOf: ['classes.read'] });
    return repository.listStudents(
      runtime.transactions.connection(),
      user.id,
      path.parse(request.params).id,
      listStudentsQuerySchema.parse(request.query),
    );
  });
  registerRoute(app, 'get__api_classes_id_students_page', async (request) => {
    const user = await identity.read(requestToken(request), { anyOf: ['classes.read'] });
    return repository.listStudentsPage(
      runtime.transactions.connection(),
      user.id,
      path.parse(request.params).id,
      listStudentsPageQuerySchema.parse(request.query),
    );
  });
  registerRoute(app, 'get__api_classes_id_students_studentId', async (request) => {
    const user = await identity.read(requestToken(request), { anyOf: ['classes.read'] });
    const { id, studentId } = studentPath.parse(request.params);
    return repository.findStudent(runtime.transactions.connection(), user.id, id, studentId);
  });
  registerRoute(app, 'post__api_classes_id_students', async (request, reply) =>
    reply
      .status(201)
      .send(
        await identity.mutate(
          requestToken(request),
          { anyOf: ['classes.manage'] },
          (context, user) =>
            service.createStudent(
              context,
              user.id,
              path.parse(request.params).id,
              studentSchema.parse(request.body),
            ),
        ),
      ),
  );
  registerRoute(
    app,
    'post__api_classes_id_students_import',
    { bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) =>
      reply
        .status(201)
        .send(
          await identity.mutate(
            requestToken(request),
            { anyOf: ['classes.manage'] },
            (context, user) =>
              service.importStudents(
                context,
                user.id,
                path.parse(request.params).id,
                importStudentsSchema.parse(request.body).students,
              ),
          ),
        ),
  );
  registerRoute(app, 'patch__api_classes_id_students_studentId', (request) =>
    identity.mutate(requestToken(request), { anyOf: ['classes.manage'] }, (context, user) => {
      const { id, studentId } = studentPath.parse(request.params);
      return repository.updateStudent(
        runtime.transactions.connection(context),
        user.id,
        id,
        studentId,
        studentSchema.parse(request.body),
      );
    }),
  );
  registerRoute(app, 'delete__api_classes_id_students_studentId', (request) =>
    identity.mutate(requestToken(request), { anyOf: ['classes.manage'] }, async (context, user) => {
      const { id, studentId } = studentPath.parse(request.params);
      await service.deleteStudent(context, user.id, id, studentId);
      return { ok: true };
    }),
  );
}
