import { requestToken } from './session.js';
import { authorizeRequest } from './authorization.js';
import { z } from 'zod';
import * as c from '@halfacre/contracts';
import type {
  FastifyInstance,
  HTTPMethods,
  RouteHandlerMethod,
  FastifyRequest,
  RouteShorthandOptions,
} from 'fastify';
declare module 'fastify' {
  interface FastifyContextConfig {
    contractId?: string;
    [authorizationRegistration]?: boolean;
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
  bodyRequired?: boolean;
  query?: z.ZodType;
  params?: z.ZodType;
  access: 'public' | 'session' | 'resource';
  credential?: 'access' | 'refresh' | 'logout';
  execution?: 'database' | 'redis';
  acceptsPending?: boolean;
  identitySync?: boolean;
}
export const routeContracts: RouteContract[] = [
  ...['/api/health', '/api/health/live', '/api/health/ready'].map((url) => ({
    method: 'GET',
    url,
    response: c.successSchema,
    access: 'public' as const,
  })),
  {
    method: 'POST',
    url: '/api/auth/login',
    body: c.loginSchema,
    response: c.sessionSnapshotSchema,
    access: 'public' as const,
  },
  { method: 'GET', url: '/api/auth/me', response: c.sessionSnapshotSchema, access: 'session' },
  {
    method: 'POST',
    url: '/api/auth/refresh',
    body: c.refreshSessionSchema,
    response: c.sessionSnapshotSchema,
    access: 'session',
    credential: 'refresh',
    execution: 'redis',
  },
  {
    method: 'GET',
    url: '/api/auth/sessions',
    response: c.sessionDevicesSchema,
    access: 'session',
    execution: 'redis',
  },
  {
    method: 'DELETE',
    url: '/api/auth/sessions/:id',
    params: path,
    response: c.successSchema,
    access: 'session',
    execution: 'redis',
  },
  {
    method: 'POST',
    url: '/api/auth/logout-all',
    response: c.successSchema,
    access: 'session',
    execution: 'redis',
  },
  {
    method: 'GET',
    url: '/api/accounts/:id/sessions',
    params: path,
    response: c.sessionDevicesSchema,
    access: 'resource',
  },
  {
    method: 'DELETE',
    url: '/api/accounts/:id/sessions/:sessionId',
    params: path.extend({ sessionId: c.entityIdSchema }),
    response: c.operationResultSchema,
    access: 'resource',
    acceptsPending: true,
    identitySync: true,
  },
  {
    method: 'POST',
    url: '/api/accounts/:id/logout-all',
    params: path,
    response: c.operationResultSchema,
    access: 'resource',
    acceptsPending: true,
    identitySync: true,
  },
  {
    method: 'POST',
    url: '/api/auth/logout',
    response: c.successSchema,
    access: 'session',
    credential: 'logout',
    execution: 'redis',
  },
  {
    method: 'POST',
    url: '/api/auth/change-password',
    access: 'session',
    body: c.changePasswordSchema,
    response: c.successSchema,
    identitySync: true,
  },
  {
    method: 'GET',
    url: '/api/accounts',
    access: 'resource',
    query: c.listAccountsQuerySchema,
    response: z.array(c.accountSchema),
  },
  {
    method: 'GET',
    url: '/api/accounts/page',
    access: 'resource',
    query: c.listAccountsPageQuerySchema,
    response: c.accountsPageSchema,
  },
  {
    method: 'POST',
    url: '/api/accounts',
    access: 'resource',
    body: c.createAccountSchema,
    response: c.accountSchema,
    identitySync: true,
    status: 201,
  },
  {
    method: 'PATCH',
    url: '/api/accounts/:id',
    access: 'resource',
    params: path,
    body: c.updateAccountSchema,
    response: c.accountSchema,
    identitySync: true,
  },
  {
    method: 'POST',
    url: '/api/accounts/:id/reset-password',
    access: 'resource',
    params: path,
    body: c.resetPasswordSchema,
    response: c.successSchema,
    identitySync: true,
  },
  {
    method: 'GET',
    url: '/api/roles',
    access: 'resource',
    query: c.listRolesQuerySchema,
    response: z.array(c.roleSchema),
  },
  {
    method: 'GET',
    url: '/api/roles/page',
    access: 'resource',
    query: c.listRolesPageQuerySchema,
    response: c.rolesPageSchema,
  },
  {
    method: 'POST',
    url: '/api/roles',
    access: 'resource',
    body: c.createRoleSchema,
    response: c.roleSchema,
    identitySync: true,
    status: 201,
  },
  {
    method: 'PATCH',
    url: '/api/roles/:id',
    access: 'resource',
    params: path,
    body: c.updateRoleSchema,
    response: c.roleSchema,
    identitySync: true,
  },
  {
    method: 'DELETE',
    url: '/api/roles/:id',
    access: 'resource',
    params: path,
    response: c.successSchema,
    identitySync: true,
  },
  {
    method: 'PUT',
    url: '/api/roles/:id/resources',
    access: 'resource',
    params: path,
    body: c.grantResourcesSchema,
    response: c.roleSchema,
    identitySync: true,
  },
  { method: 'GET', url: '/api/resources', access: 'resource', response: c.resourceTreeSchema },
  {
    method: 'GET',
    url: '/api/resource-bindings',
    access: 'resource',
    response: c.resourceBindingsSchema,
  },
  {
    method: 'POST',
    url: '/api/resources',
    access: 'resource',
    body: c.createResourceSchema,
    response: c.resourceSchema,
    identitySync: true,
    status: 201,
  },
  {
    method: 'PATCH',
    url: '/api/resources/:id',
    access: 'resource',
    params: path,
    body: c.updateResourceSchema,
    response: c.resourceSchema,
    identitySync: true,
  },
  {
    method: 'DELETE',
    url: '/api/resources/:id',
    access: 'resource',
    params: path,
    response: c.successSchema,
    identitySync: true,
  },
  {
    method: 'PUT',
    url: '/api/accounts/:id/roles',
    access: 'resource',
    params: path,
    body: c.updateAccountRolesSchema,
    response: c.accountSchema,
    identitySync: true,
  },
  {
    method: 'PUT',
    url: '/api/accounts/:id/status',
    access: 'resource',
    params: path,
    body: c.updateAccountStatusSchema,
    response: c.accountSchema,
    identitySync: true,
  },
  {
    method: 'GET',
    url: '/api/classes',
    access: 'resource',
    query: c.listClassesQuerySchema,
    response: z.array(c.classroomSchema),
  },
  {
    method: 'POST',
    url: '/api/classes',
    access: 'resource',
    body: c.classSchema,
    response: c.classroomSchema,
    status: 201,
  },
  {
    method: 'GET',
    url: '/api/classes/:id',
    access: 'resource',
    params: path,
    response: c.classroomSchema,
  },
  {
    method: 'PATCH',
    url: '/api/classes/:id',
    access: 'resource',
    params: path,
    body: c.classSchema,
    response: c.classroomSchema,
  },
  {
    method: 'DELETE',
    url: '/api/classes/:id',
    access: 'resource',
    params: path,
    response: c.successSchema,
  },
  {
    method: 'GET',
    url: '/api/classes/:id/students',
    access: 'resource',
    params: path,
    query: c.listStudentsQuerySchema,
    response: z.array(c.studentResponseSchema),
  },
  {
    method: 'GET',
    url: '/api/classes/:id/students/page',
    access: 'resource',
    params: path,
    query: c.listStudentsPageQuerySchema,
    response: c.studentsPageSchema,
  },
  {
    method: 'POST',
    url: '/api/classes/:id/students',
    access: 'resource',
    params: path,
    body: c.studentSchema,
    response: c.studentResponseSchema,
    status: 201,
  },
  {
    method: 'POST',
    url: '/api/classes/:id/students/import',
    access: 'resource',
    params: path,
    body: c.importStudentsSchema,
    response: c.importStudentsResultSchema,
    status: 201,
  },
  {
    method: 'GET',
    url: '/api/classes/:id/students/:studentId',
    access: 'resource',
    params: studentPath,
    response: c.studentResponseSchema,
  },
  {
    method: 'PATCH',
    url: '/api/classes/:id/students/:studentId',
    access: 'resource',
    params: studentPath,
    body: c.studentSchema,
    response: c.studentResponseSchema,
  },
  {
    method: 'DELETE',
    url: '/api/classes/:id/students/:studentId',
    access: 'resource',
    params: studentPath,
    response: c.successSchema,
  },
  {
    method: 'GET',
    url: '/api/attendance/classes',
    access: 'resource',
    query: c.listClassesQuerySchema,
    response: z.array(c.classroomSchema),
  },
  {
    method: 'GET',
    url: '/api/attendance',
    access: 'resource',
    query: c.listAttendanceQuerySchema,
    response: z.array(c.attendanceRecordSchema),
  },
  {
    method: 'GET',
    url: '/api/attendance/page',
    access: 'resource',
    query: c.listAttendancePageQuerySchema,
    response: c.attendancePageSchema,
  },
  {
    method: 'GET',
    url: '/api/attendance/:id/entries/page',
    access: 'resource',
    params: path,
    query: c.listAttendanceEntriesQuerySchema,
    response: c.attendanceEntriesPageSchema,
  },
  {
    method: 'POST',
    url: '/api/attendance',
    access: 'resource',
    body: c.startAttendanceSchema,
    response: c.attendanceDetailSchema,
    status: 201,
  },
  {
    method: 'GET',
    url: '/api/attendance/:id',
    access: 'resource',
    params: path,
    response: c.attendanceDetailSchema,
  },
  {
    method: 'PATCH',
    url: '/api/attendance/:id/entries/:entryId',
    access: 'resource',
    params: entryPath,
    body: c.updateAttendanceEntrySchema,
    response: c.attendanceDetailSchema,
  },
  {
    method: 'POST',
    url: '/api/attendance/:id/complete',
    access: 'resource',
    params: path,
    body: z.strictObject({}),
    bodyRequired: false,
    response: c.attendanceDetailSchema,
  },
  {
    method: 'GET',
    url: '/api/random-roll-call/classes',
    access: 'resource',
    query: c.listClassesQuerySchema,
    response: z.array(c.classroomSchema),
  },
  {
    method: 'GET',
    url: '/api/random-roll-call/classes/:classId/students',
    access: 'resource',
    params: z.object({ classId: c.entityIdSchema }),
    query: z.strictObject({}),
    response: z.array(c.randomRollCallStudentSchema),
  },
  {
    method: 'GET',
    url: '/api/audit/events',
    access: 'resource',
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
const authorizationRegistration = Symbol('authorized-route-registration');
type RegistrationOptions = RouteShorthandOptions & {
  prepare?: (request: FastifyRequest) => Promise<unknown>;
};
export function registerRoute(app: FastifyInstance, id: string, handler: RouteHandlerMethod): void;
export function registerRoute(
  app: FastifyInstance,
  id: string,
  options: RegistrationOptions,
  handler: RouteHandlerMethod,
): void;
export function registerRoute(
  app: FastifyInstance,
  id: string,
  options: RegistrationOptions | RouteHandlerMethod,
  handler?: RouteHandlerMethod,
) {
  const contract = routeContracts.find((route) => contractId(route) === id);
  if (!contract) throw new Error(`UNKNOWN_ROUTE_CONTRACT:${id}`);
  if (!contract.access) throw new Error(`ROUTE_ACCESS_REQUIRED:${id}`);
  if (contract.access === 'resource' && !c.API_NAMES[c.endpointKey(contract.method, contract.url)])
    throw new Error(`ROUTE_FUNCTION_NAME_REQUIRED:${id}`);
  const configuration = typeof options === 'function' ? {} : options;
  app.route({
    ...configuration,
    method: contract.method as HTTPMethods,
    url: contract.url,
    config: { ...configuration.config, contractId: id, [authorizationRegistration]: true },
    schema: {
      response: {
        [contract.status ?? 200]: jsonSchema(contract.response),
        ...(contract.acceptsPending ? { 202: jsonSchema(contract.response) } : {}),
        '4xx': jsonSchema(c.apiErrorSchema),
        '5xx': jsonSchema(c.apiErrorSchema),
      },
    },
    handler: async function (request, reply) {
      const execute = typeof options === 'function' ? options : handler!;
      if (configuration.prepare) {
        if (contract.access === 'public') throw new Error('PUBLIC_ROUTE_PREPARATION_FORBIDDEN');
        request.actor = await app.authorization.read(
          requestToken(request),
          contract.access === 'session' ? null : { method: contract.method, url: contract.url },
        );
        request.prepared = await configuration.prepare(request);
      }
      const result = await authorizeRequest(
        app,
        request,
        contract.access,
        contract.execution !== 'redis' && !['GET', 'HEAD'].includes(contract.method),
        async () => execute.call(this, request, reply),
        contract.credential,
      );
      if (request.identitySync) {
        reply.header('X-Identity-Revision', request.identitySync.revision);
        reply.header('X-Identity-Sync', request.identitySync.applied ? 'applied' : 'pending');
      }
      if (contract.acceptsPending) {
        if (request.identitySync?.applied) return { ok: true };
        reply.code(202);
      }
      return result;
    },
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
    if (
      !contract ||
      id !== contractId(contract) ||
      !(route.config as Record<symbol, unknown> | undefined)?.[authorizationRegistration]
    )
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
  const schemas: Record<string, ReturnType<typeof jsonSchema>> = {};
  const componentRef = (name: string) =>
    `#/components/schemas/${name.replaceAll('~', '~0').replaceAll('/', '~1')}`;
  const convert = (schema: z.ZodType, name: string, input = false) => {
    const { definitions = {}, ...result } = jsonSchema(schema, input) as ReturnType<
      typeof jsonSchema
    > & {
      definitions?: Record<string, ReturnType<typeof jsonSchema>>;
    };
    let referencesRoot = false;
    const relocate = (value: unknown) => {
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        if (
          key === '$ref' &&
          typeof child === 'string' &&
          (child === '#' || child.startsWith('#/'))
        ) {
          let ref: string;
          if (child.startsWith('#/definitions/')) {
            const [definition, ...tail] = child.slice('#/definitions/'.length).split('/');
            const decoded = definition!.replaceAll('~1', '/').replaceAll('~0', '~');
            ref = componentRef(`${name}__${decoded}`) + (tail.length ? `/${tail.join('/')}` : '');
          } else {
            referencesRoot = true;
            ref = componentRef(name) + child.slice(1);
          }
          (value as Record<string, unknown>)[key] = ref;
        } else relocate(child);
      }
    };
    // Each conversion has its own reference scope; Fastify keeps the standalone schemas.
    relocate(result);
    for (const [definition, value] of Object.entries(definitions)) {
      relocate(value);
      schemas[`${name}__${definition}`] = value;
    }
    if (referencesRoot) schemas[name] = result;
    return result;
  };
  const errorContent = { 'application/json': { schema: convert(c.apiErrorSchema, 'error') } };
  for (const route of routeContracts) {
    const id = contractId(route);
    const url = route.url.replace(/:([A-Za-z]+)/g, '{$1}');
    const parameters: unknown[] = [];
    for (const [schema, location] of [
      [route.params, 'path'],
      [route.query, 'query'],
    ] as const) {
      if (!schema) continue;
      const object = convert(schema, `${id}_${location}`, true) as {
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
    if (route.access !== 'public')
      parameters.push({
        name: 'X-Expected-Session',
        in: 'header',
        required: false,
        schema: { type: 'string' },
        description:
          'Send the known terminal sid to prevent acting on a different session. May be omitted during initial recovery; a mismatched sid returns 409 SESSION_CHANGED before the operation executes.',
      });
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(route.method)) {
      parameters.push(
        {
          name: 'X-Requested-With',
          in: 'header',
          required: true,
          schema: { type: 'string', enum: ['HalfacreMirror'] },
          description: 'Required for every write request; missing or invalid values return 403.',
        },
        {
          name: 'Origin',
          in: 'header',
          required: true,
          schema: { type: 'string' },
          description:
            'Must equal the application origin derived from APP_ORIGIN; missing or mismatched values return 403. Browsers send this header automatically; non-browser clients must set it explicitly.',
        },
      );
    }
    const content = { 'application/json': { schema: convert(route.response, `${id}_response`) } };
    const headers = route.identitySync
      ? {
          'X-Identity-Revision': {
            schema: { type: 'string', pattern: '^[0-9]+$' },
            description: 'Committed identity projection revision, serialized as a decimal string.',
          },
          'X-Identity-Sync': {
            schema: { type: 'string', enum: ['applied', 'pending'] },
            description:
              'Returned when the transaction enqueues an identity projection. pending means the database committed and durable Redis synchronization will retry; clients must not retry the business write. The success status remains unchanged unless this operation declares 202.',
          },
        }
      : undefined;
    (paths[url] ??= {})[route.method.toLowerCase()] = {
      operationId: id,
      security:
        route.access === 'public'
          ? []
          : route.credential === 'refresh'
            ? [{ refresh: [] }]
            : route.credential === 'logout'
              ? [{}, { session: [] }, { refresh: [] }]
              : [{ session: [] }],
      parameters,
      ...(route.body
        ? {
            requestBody: {
              required: route.bodyRequired ?? true,
              content: { 'application/json': { schema: convert(route.body, `${id}_body`, true) } },
            },
          }
        : {}),
      responses: {
        [route.status ?? 200]: {
          description: 'Success',
          content,
          ...(headers ? { headers } : {}),
        },
        ...(route.acceptsPending
          ? {
              202: {
                description:
                  'Committed revocation awaiting Redis synchronization; do not repeat the write.',
                content,
                ...(headers ? { headers } : {}),
              },
            }
          : {}),
        ...(route.access !== 'public'
          ? {
              409: {
                description:
                  'SESSION_CHANGED when the supplied terminal sid differs, or another business conflict; inspect code.',
                content: errorContent,
              },
            }
          : {}),
        default: {
          description: 'Error',
          content: errorContent,
        },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'HalfacreMirror API', version: '1.0.0' },
    components: {
      schemas,
      securitySchemes: {
        session: { type: 'apiKey', in: 'cookie', name: 'hm_access' },
        refresh: { type: 'apiKey', in: 'cookie', name: 'hm_refresh' },
      },
    },
    paths,
  };
}
