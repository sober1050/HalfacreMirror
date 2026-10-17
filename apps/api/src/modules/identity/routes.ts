import { requestActor, requestMutation } from '../../platform/http/authorization.js';
import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import type { IssuedSession } from '../../platform/http/actor.js';
import { z } from 'zod';
import {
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
import {
  requestToken,
  requestTokens,
  expectedSession,
  clearSession,
  setSession,
} from '../../platform/http/session.js';
import { hashPassword, type IdentityService } from './services/service.js';
const path = z.object({ id: entityIdSchema });
export function registerRoutes(
  app: FastifyInstance,
  production: boolean,
  service: IdentityService,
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
      setSession(reply, production, result);
      return result.snapshot;
    },
  );
  registerRoute(app, 'get__api_auth_me', (request) =>
    service.sessionSnapshot(requestToken(request), expectedSession(request)),
  );
  registerRoute(
    app,
    'post__api_auth_refresh',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const issued = request.prepared as IssuedSession;
      setSession(reply, production, issued);
      return issued.snapshot;
    },
  );
  registerRoute(app, 'post__api_auth_logout', async (_request, reply) => {
    clearSession(reply, production);
    return { ok: true };
  });
  registerRoute(app, 'get__api_auth_sessions', (request) =>
    service.listOwnSessions(requestActor(request)),
  );
  registerRoute(app, 'delete__api_auth_sessions_id', async (request) => {
    await service.revokeOwnSessions(
      requestToken(request),
      path.parse(request.params).id,
      expectedSession(request),
    );
    return { ok: true };
  });
  registerRoute(app, 'post__api_auth_logout_all', async (request, reply) => {
    await service.revokeOwnSessions(requestToken(request), 'all', expectedSession(request));
    clearSession(reply, production);
    return { ok: true };
  });
  registerRoute(app, 'get__api_accounts_id_sessions', (request) =>
    service.listAccountSessions(requestActor(request), path.parse(request.params).id),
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
    service.listAccounts(requestActor(request), listAccountsQuerySchema.parse(request.query)),
  );
  registerRoute(app, 'get__api_accounts_page', (request) =>
    service.listAccountsPage(
      requestActor(request),
      listAccountsPageQuerySchema.parse(request.query),
    ),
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
    service.listRoles(requestActor(request), listRolesQuerySchema.parse(request.query)),
  );
  registerRoute(app, 'get__api_roles_page', (request) =>
    service.listRolesPage(requestActor(request), listRolesPageQuerySchema.parse(request.query)),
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
    service.listResources(requestActor(request)),
  );
  registerRoute(app, 'get__api_resource_bindings', async () => service.resourceBindings());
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
