import { registerRoute } from '../../platform/http/contracts.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  MENU_DEFINITIONS,
  loginSchema,
  changePasswordSchema,
  createAccountSchema,
  updateAccountSchema,
  resetPasswordSchema,
  createRoleSchema,
  updateRoleSchema,
  grantMenusSchema,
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
} from './repositories/repository.js';
const path = z.object({ id: entityIdSchema });
export function registerRoutes(
  app: FastifyInstance,
  runtime: Runtime,
  identity: IdentityCapability,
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
  registerRoute(app, 'get__api_auth_me', (request) => identity.read(requestToken(request)));
  registerRoute(app, 'post__api_auth_logout', async (request, reply) => {
    const token = requestToken(request);
    if (token) await deleteSession(runtime.transactions.connection(), token);
    clearSession(reply, runtime.config.production);
    return { ok: true };
  });
  registerRoute(
    app,
    'post__api_auth_change_password',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const input = changePasswordSchema.parse(request.body);
      await identity.read(requestToken(request));
      const nextHash = await hashPassword(input.newPassword);
      await identity.mutate(requestToken(request), {}, (context, user) =>
        service.changePassword(context, user, input.currentPassword, nextHash, request.id),
      );
      clearSession(reply, runtime.config.production);
      return { ok: true };
    },
  );
  registerRoute(app, 'get__api_accounts', async (request) => {
    await identity.read(requestToken(request), { anyOf: ['accounts.read'] });
    return listAccounts(
      runtime.transactions.connection(),
      listAccountsQuerySchema.parse(request.query),
    );
  });
  registerRoute(app, 'get__api_accounts_page', async (request) => {
    await identity.read(requestToken(request), { anyOf: ['accounts.read'] });
    return listAccountsPage(
      runtime.transactions.connection(),
      listAccountsPageQuerySchema.parse(request.query),
    );
  });
  registerRoute(app, 'post__api_accounts', async (request, reply) => {
    const input = createAccountSchema.parse(request.body);
    await identity.read(requestToken(request), { anyOf: ['accounts.manage'] });
    const passwordHash = await hashPassword(input.password);
    return reply
      .status(201)
      .send(
        await identity.mutate(
          requestToken(request),
          { anyOf: ['accounts.manage'] },
          (context, actor) =>
            service.createAccount(context, actor, input, passwordHash, request.id),
        ),
      );
  });
  registerRoute(app, 'patch__api_accounts_id', (request) =>
    identity.mutate(requestToken(request), { anyOf: ['accounts.manage'] }, (context, actor) =>
      service.updateAccount(
        context,
        actor,
        path.parse(request.params).id,
        updateAccountSchema.parse(request.body),
        request.id,
      ),
    ),
  );
  registerRoute(app, 'post__api_accounts_id_reset_password', async (request) => {
    const input = resetPasswordSchema.parse(request.body);
    await identity.read(requestToken(request), { anyOf: ['accounts.manage'] });
    const passwordHash = await hashPassword(input.password);
    await identity.mutate(requestToken(request), { anyOf: ['accounts.manage'] }, (context, actor) =>
      service.resetPassword(
        context,
        actor,
        path.parse(request.params).id,
        passwordHash,
        request.id,
      ),
    );
    return { ok: true };
  });
  registerRoute(app, 'get__api_roles', async (request) => {
    await identity.read(requestToken(request), { anyOf: ['roles.read', 'accounts.manage'] });
    return listRoles(runtime.transactions.connection(), listRolesQuerySchema.parse(request.query));
  });
  registerRoute(app, 'get__api_roles_page', async (request) => {
    await identity.read(requestToken(request), { anyOf: ['roles.read', 'accounts.manage'] });
    return listRolesPage(
      runtime.transactions.connection(),
      listRolesPageQuerySchema.parse(request.query),
    );
  });
  registerRoute(app, 'post__api_roles', async (request, reply) =>
    reply
      .status(201)
      .send(
        await identity.mutate(
          requestToken(request),
          { anyOf: ['roles.manage'] },
          (context, actor) =>
            service.createRole(context, actor, createRoleSchema.parse(request.body), request.id),
        ),
      ),
  );
  registerRoute(app, 'patch__api_roles_id', (request) =>
    identity.mutate(requestToken(request), { anyOf: ['roles.manage'] }, (context, actor) =>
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
    await identity.mutate(requestToken(request), { anyOf: ['roles.manage'] }, (context, actor) =>
      service.deleteRole(context, actor, path.parse(request.params).id, request.id),
    );
    return { ok: true };
  });
  registerRoute(app, 'put__api_roles_id_menus', (request) =>
    identity.mutate(requestToken(request), { anyOf: ['roles.grant'] }, (context, actor) =>
      service.grantMenus(
        context,
        actor,
        path.parse(request.params).id,
        grantMenusSchema.parse(request.body).menuIds,
        request.id,
      ),
    ),
  );
  registerRoute(app, 'get__api_menus', async (request) => {
    const user = await identity.read(requestToken(request));
    return MENU_DEFINITIONS.filter((menu) => !menu.adminOnly || user.isAdmin);
  });
}
