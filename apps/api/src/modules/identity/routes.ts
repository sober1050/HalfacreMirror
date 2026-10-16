import { requestActor, requestMutation } from '../../platform/http/authorization.js';
import { endpointBindings } from './services/resources.js';
import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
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
import { requestToken, clearSession, COOKIE_NAME } from '../../platform/http/session.js';
import { IdentityService, hashPassword } from './services/service.js';
import {
  listAccounts,
  listAccountsPage,
  listRoles,
  listRolesPage,
  deleteSession,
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
) {
  registerRoute(
    app,
    'post__api_auth_login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const input = loginSchema.parse(request.body);
      const result = await service.login(input.username, input.password, requestToken(request));
      reply.setCookie(COOKIE_NAME, result.token, {
        path: '/',
        httpOnly: true,
        secure: runtime.config.production,
        sameSite: 'strict',
        maxAge: result.seconds,
      });
      return result.user;
    },
  );
  registerRoute(app, 'get__api_auth_me', (request) => requestActor(request));
  registerRoute(app, 'post__api_auth_logout', async (request, reply) => {
    const token = requestToken(request);
    if (token) await deleteSession(runtime.transactions.connection(), token);
    clearSession(reply, runtime.config.production);
    return { ok: true };
  });
  registerRoute(
    app,
    'post__api_auth_change_password',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      prepare: async (request) =>
        hashPassword(changePasswordSchema.parse(request.body).newPassword),
    },
    async (request, reply) => {
      const input = changePasswordSchema.parse(request.body);
      requestActor(request);
      const nextHash = request.prepared as string;
      await requestMutation(request, (context, user) =>
        service.changePassword(context, user, input.currentPassword, nextHash, request.id),
      );
      clearSession(reply, runtime.config.production);
      return { ok: true };
    },
  );
  registerRoute(app, 'get__api_accounts', async (request) => {
    const connection = runtime.transactions.connection();
    return accountsWithScope(
      connection,
      await listAccounts(connection, listAccountsQuerySchema.parse(request.query)),
      requestActor(request),
    );
  });
  registerRoute(app, 'get__api_accounts_page', async (request) => {
    const connection = runtime.transactions.connection();
    const result = await listAccountsPage(
      connection,
      listAccountsPageQuerySchema.parse(request.query),
    );
    return {
      ...result,
      items: await accountsWithScope(connection, result.items, requestActor(request)),
    };
  });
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
  registerRoute(app, 'get__api_roles', async (request) =>
    (
      await listRoles(runtime.transactions.connection(), listRolesQuerySchema.parse(request.query))
    ).map((role) => roleWithScope(role, requestActor(request))),
  );
  registerRoute(app, 'get__api_roles_page', async (request) => {
    const result = await listRolesPage(
      runtime.transactions.connection(),
      listRolesPageQuerySchema.parse(request.query),
    );
    return {
      ...result,
      items: result.items.map((role) => roleWithScope(role, requestActor(request))),
    };
  });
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
  registerRoute(app, 'get__api_resources', async (request) => {
    const actor = requestActor(request);
    const all = await listResources(runtime.transactions.connection());
    const owned = effectiveOwnedResourceIds(actor);
    return resourceTree(all, owned, owned, actor.isAdmin);
  });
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
