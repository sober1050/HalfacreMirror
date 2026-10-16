import { requestActor, requestMutation } from '../../platform/http/authorization.js';
import { endpointBindings } from './services/resources.js';
import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Connection } from '../../platform/database/client.js';
import type { AuthenticatedActor } from './public.js';
import type { IssuedSession } from '../../platform/http/actor.js';
import { forbidden } from '../../platform/http/errors.js';
import { SessionStore } from './sessions/store.js';
import { z } from 'zod';
import {
  PAGE_BINDINGS,
  ACTION_BINDINGS,
  createResourceSchema,
  updateResourceSchema,
  updateAccountRolesSchema,
  updateAccountStatusSchema,
  loginSchema,
  changePasswordSchema,
  createAccountSchema,
  updateAccountSchema,
  resetPasswordSchema,
  createRoleSchema,
  updateRoleSchema,
  grantResourcesSchema,
  listAccountsQuerySchema,
  listRolesQuerySchema,
  listAccountsPageQuerySchema,
  listRolesPageQuerySchema,
  entityIdSchema,
} from '@halfacre/contracts';
import type { Runtime } from '../../platform/database/runtime.js';
import type { IdentityCapability } from './public.js';
import {
  requestToken,
  requestTokens,
  expectedSession,
  clearSession,
  setSession,
} from '../../platform/http/session.js';
import { IdentityService, hashPassword } from './services/service.js';
import {
  listAccounts,
  listAccountsPage,
  listRoles,
  listRolesPage,
  userForAccount,
  assertManageableAccount,
  listResources,
  accountsWithScope,
  roleWithScope,
  resourceTree,
  effectiveOwnedResourceIds,
} from './repositories/repository.js';
const path = z.object({ id: entityIdSchema });
export function registerRoutes(
  app: FastifyInstance,
  runtime: Runtime,
  _identity: IdentityCapability,
  service: IdentityService,
  sessions: SessionStore,
) {
  registerRoute(
    app,
    'post__api_auth_login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const input = loginSchema.parse(request.body);
      const result = await service.login(
        input.username,
        input.password,
        requestTokens(request),
        request.headers['user-agent'] ?? '',
      );
      setSession(reply, runtime.config.production, result);
      return result.snapshot;
    },
  );
  async function managementRead<T>(
    request: FastifyRequest,
    action: (connection: Connection, actor: AuthenticatedActor) => Promise<T>,
  ) {
    return runtime.transactions.readSnapshot(async (context) => {
      const connection = runtime.transactions.connection(context);
      const actor = await userForAccount(connection, requestActor(request).id);
      if (!actor) forbidden();
      return action(connection, { ...actor, sessionId: requestActor(request).sessionId });
    });
  }
  registerRoute(app, 'get__api_auth_me', (request) =>
    sessions.snapshot(requestToken(request), expectedSession(request)),
  );
  registerRoute(
    app,
    'post__api_auth_refresh',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const issued = request.prepared as IssuedSession;
      setSession(reply, runtime.config.production, issued);
      return issued.snapshot;
    },
  );
  registerRoute(app, 'post__api_auth_logout', async (_request, reply) => {
    clearSession(reply, runtime.config.production);
    return { ok: true };
  });
  registerRoute(app, 'get__api_auth_sessions', (request) =>
    sessions.list(requestActor(request).id, requestActor(request).sessionId),
  );
  registerRoute(app, 'delete__api_auth_sessions_id', async (request) => {
    await sessions.revokeOwn(
      requestToken(request),
      path.parse(request.params).id,
      expectedSession(request),
    );
    return { ok: true };
  });
  registerRoute(app, 'post__api_auth_logout_all', async (request, reply) => {
    await sessions.revokeOwn(requestToken(request), 'all', expectedSession(request));
    clearSession(reply, runtime.config.production);
    return { ok: true };
  });
  registerRoute(app, 'get__api_accounts_id_sessions', (request) =>
    managementRead(request, async (connection, actor) => {
      const id = path.parse(request.params).id;
      await assertManageableAccount(connection, actor, id);
      return sessions.list(id, actor.sessionId);
    }),
  );
  registerRoute(app, 'delete__api_accounts_id_sessions_sessionId', (request) =>
    requestMutation(request, (context, actor) => {
      const params = path.extend({ sessionId: entityIdSchema }).parse(request.params);
      return service.revokeSessions(context, actor, params.id, params.sessionId, request.id);
    }),
  );
  registerRoute(app, 'post__api_accounts_id_logout_all', (request) =>
    requestMutation(request, (context, actor) =>
      service.revokeSessions(context, actor, path.parse(request.params).id, undefined, request.id),
    ),
  );
  registerRoute(
    app,
    'post__api_auth_change_password',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      prepare: async (request) =>
        hashPassword(changePasswordSchema.parse(request.body).newPassword),
    },
    async (request) => {
      const input = changePasswordSchema.parse(request.body);
      requestActor(request);
      const nextHash = request.prepared as string;
      await requestMutation(request, (context, user) =>
        service.changePassword(context, user, input.currentPassword, nextHash, request.id),
      );
      return { ok: true };
    },
  );
  registerRoute(app, 'get__api_accounts', (request) =>
    managementRead(request, async (connection, actor) =>
      accountsWithScope(
        connection,
        await listAccounts(connection, listAccountsQuerySchema.parse(request.query)),
        actor,
      ),
    ),
  );
  registerRoute(app, 'get__api_accounts_page', (request) =>
    managementRead(request, async (connection, actor) => {
      const result = await listAccountsPage(
        connection,
        listAccountsPageQuerySchema.parse(request.query),
      );
      return { ...result, items: await accountsWithScope(connection, result.items, actor) };
    }),
  );
  registerRoute(
    app,
    'post__api_accounts',
    { prepare: async (request) => hashPassword(createAccountSchema.parse(request.body).password) },
    async (request, reply) => {
      const input = createAccountSchema.parse(request.body);
      requestActor(request);
      const passwordHash = request.prepared as string;
      return (
        reply.code(201),
        await requestMutation(request, (context, actor) =>
          service.createAccount(context, actor, input, passwordHash, request.id),
        )
      );
    },
  );
  registerRoute(app, 'patch__api_accounts_id', (request) =>
    requestMutation(request, (context, actor) =>
      service.updateAccount(
        context,
        actor,
        path.parse(request.params).id,
        updateAccountSchema.parse(request.body),
        request.id,
      ),
    ),
  );
  registerRoute(
    app,
    'post__api_accounts_id_reset_password',
    { prepare: async (request) => hashPassword(resetPasswordSchema.parse(request.body).password) },
    async (request) => {
      requestActor(request);
      const passwordHash = request.prepared as string;
      await requestMutation(request, (context, actor) =>
        service.resetPassword(
          context,
          actor,
          path.parse(request.params).id,
          passwordHash,
          request.id,
        ),
      );
      return { ok: true };
    },
  );
  registerRoute(app, 'get__api_roles', (request) =>
    managementRead(request, async (connection, actor) =>
      (await listRoles(connection, listRolesQuerySchema.parse(request.query))).map((role) =>
        roleWithScope(role, actor),
      ),
    ),
  );
  registerRoute(app, 'get__api_roles_page', (request) =>
    managementRead(request, async (connection, actor) => {
      const result = await listRolesPage(connection, listRolesPageQuerySchema.parse(request.query));
      return { ...result, items: result.items.map((role) => roleWithScope(role, actor)) };
    }),
  );
  registerRoute(
    app,
    'post__api_roles',
    async (request, reply) => (
      reply.code(201),
      await requestMutation(request, (context, actor) =>
        service.createRole(context, actor, createRoleSchema.parse(request.body), request.id),
      )
    ),
  );
  registerRoute(app, 'patch__api_roles_id', (request) =>
    requestMutation(request, (context, actor) =>
      service.updateRole(
        context,
        actor,
        path.parse(request.params).id,
        updateRoleSchema.parse(request.body),
        request.id,
      ),
    ),
  );
  registerRoute(app, 'delete__api_roles_id', async (request) => {
    await requestMutation(request, (context, actor) =>
      service.deleteRole(context, actor, path.parse(request.params).id, request.id),
    );
    return { ok: true };
  });
  registerRoute(app, 'put__api_roles_id_resources', { bodyLimit: 256 * 1024 }, (request) =>
    requestMutation(request, (context, actor) =>
      service.grantResources(
        context,
        actor,
        path.parse(request.params).id,
        grantResourcesSchema.parse(request.body).resourceIds,
        request.id,
      ),
    ),
  );
  registerRoute(app, 'put__api_accounts_id_roles', (request) =>
    requestMutation(request, (context, actor) =>
      service.updateAccountRoles(
        context,
        actor,
        path.parse(request.params).id,
        updateAccountRolesSchema.parse(request.body),
        request.id,
      ),
    ),
  );
  registerRoute(app, 'put__api_accounts_id_status', (request) =>
    requestMutation(request, (context, actor) =>
      service.updateAccountStatus(
        context,
        actor,
        path.parse(request.params).id,
        updateAccountStatusSchema.parse(request.body),
        request.id,
      ),
    ),
  );
  registerRoute(app, 'get__api_resources', (request) =>
    managementRead(request, async (connection, actor) => {
      const all = await listResources(connection);
      const owned = effectiveOwnedResourceIds(actor);
      return resourceTree(all, owned, owned, actor.isAdmin);
    }),
  );
  registerRoute(app, 'get__api_resource_bindings', async () => ({
    pages: PAGE_BINDINGS,
    actions: ACTION_BINDINGS,
    endpoints: endpointBindings(),
  }));
  registerRoute(app, 'post__api_resources', (request, reply) =>
    requestMutation(
      request,
      async (context, actor) => (
        reply.code(201),
        await service.createResource(
          context,
          actor,
          createResourceSchema.parse(request.body),
          request.id,
        )
      ),
    ),
  );
  registerRoute(app, 'patch__api_resources_id', (request) =>
    requestMutation(request, (context, actor) =>
      service.updateResource(
        context,
        actor,
        path.parse(request.params).id,
        updateResourceSchema.parse(request.body),
        request.id,
      ),
    ),
  );
  registerRoute(app, 'delete__api_resources_id', (request) =>
    requestMutation(request, async (context, actor) => {
      await service.deleteResource(context, actor, path.parse(request.params).id, request.id);
      return { ok: true };
    }),
  );
}
