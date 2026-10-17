import { requestActor, requestMutation } from '../../platform/http/authorization.js';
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
import type { ClassesService } from './services/service.js';
const path = z.object({ id: entityIdSchema });
const studentPath = path.extend({ studentId: entityIdSchema });
export function registerRoutes(app: FastifyInstance, service: ClassesService) {
  registerRoute(app, 'get__api_classes', async (request) => {
    const user = requestActor(request);
    return service.listClasses(user.id, listClassesQuerySchema.parse(request.query));
  });
  registerRoute(app, 'get__api_classes_id', async (request) => {
    const user = requestActor(request);
    return service.findClass(user.id, path.parse(request.params).id);
  });
  registerRoute(
    app,
    'post__api_classes',
    async (request, reply) => (
      reply.code(201),
      await requestMutation(request, (context, user) =>
        service.create(context, user.id, classSchema.parse(request.body)),
      )
    ),
  );
  registerRoute(app, 'patch__api_classes_id', (request) =>
    requestMutation(request, (context, user) =>
      service.updateClass(
        context,
        user.id,
        path.parse(request.params).id,
        classSchema.parse(request.body),
      ),
    ),
  );
  registerRoute(app, 'delete__api_classes_id', (request) =>
    requestMutation(request, async (context, user) => {
      await service.deleteClass(context, user.id, path.parse(request.params).id);
      return { ok: true };
    }),
  );
  registerRoute(app, 'get__api_classes_id_students', async (request) => {
    const user = requestActor(request);
    return service.listStudents(
      user.id,
      path.parse(request.params).id,
      listStudentsQuerySchema.parse(request.query),
    );
  });
  registerRoute(app, 'get__api_classes_id_students_page', async (request) => {
    const user = requestActor(request);
    return service.listStudentsPage(
      user.id,
      path.parse(request.params).id,
      listStudentsPageQuerySchema.parse(request.query),
    );
  });
  registerRoute(app, 'get__api_classes_id_students_studentId', async (request) => {
    const user = requestActor(request);
    const { id, studentId } = studentPath.parse(request.params);
    return service.findStudent(user.id, id, studentId);
  });
  registerRoute(
    app,
    'post__api_classes_id_students',
    async (request, reply) => (
      reply.code(201),
      await requestMutation(request, (context, user) =>
        service.createStudent(
          context,
          user.id,
          path.parse(request.params).id,
          studentSchema.parse(request.body),
        ),
      )
    ),
  );
  registerRoute(
    app,
    'post__api_classes_id_students_import',
    { bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => (
      reply.code(201),
      await requestMutation(request, (context, user) =>
        service.importStudents(
          context,
          user.id,
          path.parse(request.params).id,
          importStudentsSchema.parse(request.body).students,
        ),
      )
    ),
  );
  registerRoute(app, 'patch__api_classes_id_students_studentId', (request) =>
    requestMutation(request, (context, user) => {
      const { id, studentId } = studentPath.parse(request.params);
      return service.updateStudent(
        context,
        user.id,
        id,
        studentId,
        studentSchema.parse(request.body),
      );
    }),
  );
  registerRoute(app, 'delete__api_classes_id_students_studentId', (request) =>
    requestMutation(request, async (context, user) => {
      const { id, studentId } = studentPath.parse(request.params);
      await service.deleteStudent(context, user.id, id, studentId);
      return { ok: true };
    }),
  );
}
