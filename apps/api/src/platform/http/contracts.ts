import { z } from 'zod';
import * as c from '@halfacre/contracts';
import type {
  FastifyInstance,
  HTTPMethods,
  RouteHandlerMethod,
  RouteShorthandOptions,
} from 'fastify';
declare module 'fastify' {
  interface FastifyContextConfig {
    contractId?: string;
  }
}
const path = z.object({ id: c.entityIdSchema });
const studentPath = path.extend({ studentId: c.entityIdSchema });
const entryPath = path.extend({ entryId: c.entityIdSchema });
export interface RouteContract {
  method: string;
  url: string;
  response: z.ZodType;
  status?: number;
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
  public?: boolean;
}
export const routeContracts: RouteContract[] = [
  ...['/api/health', '/api/health/live', '/api/health/ready'].map((url) => ({
    method: 'GET',
    url,
    response: c.successSchema,
    public: true,
  })),
  {
    method: 'POST',
    url: '/api/auth/login',
    body: c.loginSchema,
    response: c.sessionUserSchema,
    public: true,
  },
  { method: 'GET', url: '/api/auth/me', response: c.sessionUserSchema },
  { method: 'POST', url: '/api/auth/logout', response: c.successSchema },
  {
    method: 'POST',
    url: '/api/auth/change-password',
    body: c.changePasswordSchema,
    response: c.successSchema,
  },
  {
    method: 'GET',
    url: '/api/accounts',
    query: c.listAccountsQuerySchema,
    response: z.array(c.accountSchema),
  },
  {
    method: 'GET',
    url: '/api/accounts/page',
    query: c.listAccountsPageQuerySchema,
    response: c.accountsPageSchema,
  },
  {
    method: 'POST',
    url: '/api/accounts',
    body: c.createAccountSchema,
    response: c.accountSchema,
    status: 201,
  },
  {
    method: 'PATCH',
    url: '/api/accounts/:id',
    params: path,
    body: c.updateAccountSchema,
    response: c.accountSchema,
  },
  {
    method: 'POST',
    url: '/api/accounts/:id/reset-password',
    params: path,
    body: c.resetPasswordSchema,
    response: c.successSchema,
  },
  {
    method: 'GET',
    url: '/api/roles',
    query: c.listRolesQuerySchema,
    response: z.array(c.roleSchema),
  },
  {
    method: 'GET',
    url: '/api/roles/page',
    query: c.listRolesPageQuerySchema,
    response: c.rolesPageSchema,
  },
  {
    method: 'POST',
    url: '/api/roles',
    body: c.createRoleSchema,
    response: c.roleSchema,
    status: 201,
  },
  {
    method: 'PATCH',
    url: '/api/roles/:id',
    params: path,
    body: c.updateRoleSchema,
    response: c.roleSchema,
  },
  { method: 'DELETE', url: '/api/roles/:id', params: path, response: c.successSchema },
  {
    method: 'PUT',
    url: '/api/roles/:id/menus',
    params: path,
    body: c.grantMenusSchema,
    response: c.roleSchema,
  },
  { method: 'GET', url: '/api/menus', response: z.array(c.menuDefinitionSchema) },
  {
    method: 'GET',
    url: '/api/classes',
    query: c.listClassesQuerySchema,
    response: z.array(c.classroomSchema),
  },
  {
    method: 'POST',
    url: '/api/classes',
    body: c.classSchema,
    response: c.classroomSchema,
    status: 201,
  },
  { method: 'GET', url: '/api/classes/:id', params: path, response: c.classroomSchema },
  {
    method: 'PATCH',
    url: '/api/classes/:id',
    params: path,
    body: c.classSchema,
    response: c.classroomSchema,
  },
  { method: 'DELETE', url: '/api/classes/:id', params: path, response: c.successSchema },
  {
    method: 'GET',
    url: '/api/classes/:id/students',
    params: path,
    query: c.listStudentsQuerySchema,
    response: z.array(c.studentResponseSchema),
  },
  {
    method: 'GET',
    url: '/api/classes/:id/students/page',
    params: path,
    query: c.listStudentsPageQuerySchema,
    response: c.studentsPageSchema,
  },
  {
    method: 'POST',
    url: '/api/classes/:id/students',
    params: path,
    body: c.studentSchema,
    response: c.studentResponseSchema,
    status: 201,
  },
  {
    method: 'POST',
    url: '/api/classes/:id/students/import',
    params: path,
    body: c.importStudentsSchema,
    response: c.importStudentsResultSchema,
    status: 201,
  },
  {
    method: 'GET',
    url: '/api/classes/:id/students/:studentId',
    params: studentPath,
    response: c.studentResponseSchema,
  },
  {
    method: 'PATCH',
    url: '/api/classes/:id/students/:studentId',
    params: studentPath,
    body: c.studentSchema,
    response: c.studentResponseSchema,
  },
  {
    method: 'DELETE',
    url: '/api/classes/:id/students/:studentId',
    params: studentPath,
    response: c.successSchema,
  },
  {
    method: 'GET',
    url: '/api/attendance/classes',
    query: c.listClassesQuerySchema,
    response: z.array(c.classroomSchema),
  },
  {
    method: 'GET',
    url: '/api/attendance',
    query: c.listAttendanceQuerySchema,
    response: z.array(c.attendanceRecordSchema),
  },
  {
    method: 'GET',
    url: '/api/attendance/page',
    query: c.listAttendancePageQuerySchema,
    response: c.attendancePageSchema,
  },
  {
    method: 'GET',
    url: '/api/attendance/:id/entries/page',
    params: path,
    query: c.listAttendanceEntriesQuerySchema,
    response: c.attendanceEntriesPageSchema,
  },
  {
    method: 'POST',
    url: '/api/attendance',
    body: c.startAttendanceSchema,
    response: c.attendanceDetailSchema,
    status: 201,
  },
  { method: 'GET', url: '/api/attendance/:id', params: path, response: c.attendanceDetailSchema },
  {
    method: 'PATCH',
    url: '/api/attendance/:id/entries/:entryId',
    params: entryPath,
    body: c.updateAttendanceEntrySchema,
    response: c.attendanceDetailSchema,
  },
  {
    method: 'POST',
    url: '/api/attendance/:id/complete',
    params: path,
    body: z.strictObject({}),
    response: c.attendanceDetailSchema,
  },
  {
    method: 'GET',
    url: '/api/random-roll-call/classes',
    query: c.listClassesQuerySchema,
    response: z.array(c.classroomSchema),
  },
  {
    method: 'GET',
    url: '/api/random-roll-call/classes/:classId/students',
    params: z.object({ classId: c.entityIdSchema }),
    query: z.strictObject({}),
    response: z.array(c.randomRollCallStudentSchema),
  },
  {
    method: 'GET',
    url: '/api/audit/events',
    query: c.listAuditEventsQuerySchema,
    response: c.auditEventsResultSchema,
  },
];
export function jsonSchema(schema: z.ZodType, input = false) {
  const { $schema: _, ...result } = z.toJSONSchema(schema, {
    target: 'draft-7',
    io: input ? 'input' : 'output',
  });
  void _;
  return result;
}
export function contractId(route: RouteContract) {
  return `${route.method.toLowerCase()}_${route.url.replace(/[^a-zA-Z0-9]+/g, '_')}`;
}
export function registerRoute(app: FastifyInstance, id: string, handler: RouteHandlerMethod): void;
export function registerRoute(
  app: FastifyInstance,
  id: string,
  options: RouteShorthandOptions,
  handler: RouteHandlerMethod,
): void;
export function registerRoute(
  app: FastifyInstance,
  id: string,
  options: RouteShorthandOptions | RouteHandlerMethod,
  handler?: RouteHandlerMethod,
) {
  const contract = routeContracts.find((route) => contractId(route) === id);
  if (!contract) throw new Error(`UNKNOWN_ROUTE_CONTRACT:${id}`);
  const configuration = typeof options === 'function' ? {} : options;
  app.route({
    ...configuration,
    method: contract.method as HTTPMethods,
    url: contract.url,
    config: { ...configuration.config, contractId: id },
    schema: {
      response: {
        [contract.status ?? 200]: jsonSchema(contract.response),
        '4xx': jsonSchema(c.apiErrorSchema),
        '5xx': jsonSchema(c.apiErrorSchema),
      },
    },
    handler: typeof options === 'function' ? options : handler!,
  });
}
export function registerResponseContracts(app: FastifyInstance) {
  const registered = new Set<string>();
  app.addHook('onRoute', (route) => {
    if (route.url === '/api/metrics' && (route.method === 'GET' || route.method === 'HEAD')) return;
    const method = route.method === 'HEAD' ? 'GET' : route.method;
    const contract = routeContracts.find(
      (item) => item.method === method && item.url === route.url,
    );
    const id = (route.config as { contractId?: string } | undefined)?.contractId;
    if (!contract || id !== contractId(contract))
      throw new Error(`ROUTE_CONTRACT_REQUIRED:${route.url}`);
    if (route.method !== 'HEAD') registered.add(id);
  });
  app.addHook('onReady', async () => {
    for (const route of routeContracts)
      if (!registered.has(contractId(route)))
        throw new Error(`ROUTE_CONTRACT_NOT_REGISTERED:${contractId(route)}`);
  });
  app.addHook('preSerialization', async (request, reply, payload) => {
    const contract = routeContracts.find(
      (item) => item.method === request.method && item.url === request.routeOptions.url,
    );
    if (contract && reply.statusCode < 400) {
      const result = contract.response.safeParse(payload);
      if (!result.success) throw new Error('RESPONSE_CONTRACT_VIOLATION', { cause: result.error });
      return result.data;
    }
    return payload;
  });
}
export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of routeContracts) {
    const url = route.url.replace(/:([A-Za-z]+)/g, '{$1}');
    const parameters: unknown[] = [];
    for (const [schema, location] of [
      [route.params, 'path'],
      [route.query, 'query'],
    ] as const) {
      if (!schema) continue;
      const object = jsonSchema(schema, true) as {
        properties?: Record<string, unknown>;
        required?: string[];
      };
      for (const [name, value] of Object.entries(object.properties ?? {}))
        parameters.push({
          name,
          in: location,
          required: location === 'path' || object.required?.includes(name) || false,
          schema: value,
        });
    }
    (paths[url] ??= {})[route.method.toLowerCase()] = {
      operationId: contractId(route),
      security: route.public ? [] : [{ session: [] }],
      parameters,
      ...(route.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: jsonSchema(route.body, true) } },
            },
          }
        : {}),
      responses: {
        [route.status ?? 200]: {
          description: 'Success',
          content: { 'application/json': { schema: jsonSchema(route.response) } },
        },
        default: {
          description: 'Error',
          content: { 'application/json': { schema: jsonSchema(c.apiErrorSchema) } },
        },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'HalfacreMirror API', version: '1.0.0' },
    components: {
      securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'hm_session' } },
    },
    paths,
  };
}
