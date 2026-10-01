import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { randomBytes } from 'node:crypto';
import { eq, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  MENU_DEFINITIONS,
  loginSchema,
  listAccountsQuerySchema,
  listRolesQuerySchema,
  createAccountSchema,
  updateAccountSchema,
  createRoleSchema,
  updateRoleSchema,
  grantMenusSchema,
  resetPasswordSchema,
  changePasswordSchema,
  classSchema,
  studentSchema,
  importStudentsSchema,
  listClassesQuerySchema,
  listStudentsQuerySchema,
  startAttendanceSchema,
  listAttendanceQuerySchema,
  updateAttendanceEntrySchema,
  type Permission,
  type RandomRollCallStudent,
  type SessionUser,
} from '@halfacre/contracts';
import type { AppConfig } from './config.js';
import { createDatabase, type Transaction } from './db/client.js';
import { accounts, accountRoles, roles, roleMenus, sessions } from './db/schema.js';
import { ApiFailure, forbidden, notFound } from './errors.js';
import { hashPassword, verifyPassword, hashToken } from './password.js';
import * as classStore from './classes.js';
import * as attendanceStore from './attendance.js';
import {
  assertActiveAdministrator,
  assertAssignableRoles,
  assertManageableAccount,
  assertManageableRole,
  authenticate,
  findAccount,
  findRole,
  listAccounts,
  listRoles,
  lockSecurity,
  replaceAccountRoles,
  userForAccount,
} from './store.js';

const SESSION_SECONDS = 12 * 60 * 60;
const COOKIE_NAME = 'hm_session';
const success = { ok: true } as const;
const idSchema = z.object({ id: z.string().uuid() });
const studentIdSchema = idSchema.extend({ studentId: z.string().uuid() });
const attendanceEntryIdSchema = idSchema.extend({ entryId: z.string().uuid() });
const randomRollCallClassIdSchema = z.object({ classId: z.string().uuid() });

export function buildApp(config: AppConfig, options: { logger?: boolean } = {}) {
  const { db, pool } = createDatabase(config.databaseUrl);
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 16 * 1024,
    requestTimeout: 15_000,
  });
  app.register(cookie);
  app.register(rateLimit, { global: false });
  app.addHook('onClose', async () => {
    await pool.end();
  });
  app.addHook('onRequest', async (request, reply) => {
    reply
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('X-Frame-Options', 'DENY');
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)) {
      if (request.headers['x-requested-with'] !== 'HalfacreMirror') forbidden('请求缺少安全标识。');
      if (request.headers.origin !== config.appOrigin) forbidden('请求来源不受信任。');
    }
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiFailure)
      return reply.status(error.status).send({ code: error.code, message: error.message });
    if (error instanceof z.ZodError)
      return reply
        .status(400)
        .send({ code: 'INVALID_INPUT', message: error.issues[0]?.message ?? '提交内容不正确。' });
    const known = error as { code?: string; statusCode?: number; cause?: { code?: string } };
    if (known.code === '23505' || known.cause?.code === '23505')
      return reply
        .status(409)
        .send({ code: 'ALREADY_EXISTS', message: '登录名或角色标识已存在。' });
    if (known.statusCode === 429)
      return reply
        .status(429)
        .send({ code: 'RATE_LIMITED', message: '登录尝试过于频繁，请稍后重试。' });
    if (known.statusCode && known.statusCode >= 400 && known.statusCode < 500)
      return reply
        .status(known.statusCode)
        .send({ code: 'INVALID_REQUEST', message: '请求格式不正确。' });
    request.log.error(error);
    return reply
      .status(500)
      .send({ code: 'INTERNAL_ERROR', message: '服务暂时不可用，请稍后重试。' });
  });
  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ code: 'NOT_FOUND', message: '接口不存在。' }),
  );

  function requestToken(request: FastifyRequest): string | undefined {
    const token = request.cookies[COOKIE_NAME];
    return token && /^[a-f0-9]{64}$/.test(token) ? hashToken(token) : undefined;
  }
  function clearSession(reply: FastifyReply) {
    reply.clearCookie(COOKIE_NAME, {
      path: '/',
      httpOnly: true,
      secure: config.production,
      sameSite: 'strict',
    });
  }
  function requirePermission(user: SessionUser, ...permissions: Permission[]) {
    if (!permissions.some((permission) => user.permissions.includes(permission))) forbidden();
  }
  async function readUser(request: FastifyRequest, ...permissions: Permission[]) {
    const user = await authenticate(db, requestToken(request));
    if (permissions.length) requirePermission(user, ...permissions);
    return user;
  }
  async function mutate<T>(
    request: FastifyRequest,
    permissions: Permission[],
    action: (tx: Transaction, user: SessionUser) => Promise<T>,
  ): Promise<T> {
    return db.transaction(async (tx) => {
      await lockSecurity(tx);
      const user = await authenticate(tx, requestToken(request));
      if (permissions.length) requirePermission(user, ...permissions);
      return action(tx, user);
    });
  }

  // Register routes after plugins so rate-limit's onRoute hook sees route config.
  app.after(() => {
    app.get('/api/health', async () => {
      await db.execute(sql`SELECT 1`);
      return { ok: true };
    });
    app.post(
      '/api/auth/login',
      { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const input = loginSchema.parse(request.body);
        // A real dummy hash ensures unknown users pay the same scrypt verification cost.
        const dummyHash =
          'scrypt:4bed2c45c11fd3cd758df6edb1eea852:27723e9e25f48e545cfb458c52b06b3450ff02ce83552958d8e3263562648e2f110ef7867f9e0b7d601882b9c6628f53c31b2dd777f6fe13f28446e9f3a4fd05';
        const result = await db.transaction(async (tx) => {
          await lockSecurity(tx);
          const [account] = await tx
            .select()
            .from(accounts)
            .where(eq(accounts.username, input.username));
          const valid = await verifyPassword(input.password, account?.passwordHash ?? dummyHash);
          if (!valid || !account || account.status !== 'active')
            throw new ApiFailure(401, 'INVALID_CREDENTIALS', '登录名或密码不正确。');
          const token = randomBytes(32).toString('hex');
          await tx.delete(sessions).where(lt(sessions.expiresAt, new Date()));
          // Rotating a browser's login also invalidates its preceding server session.
          const previous = requestToken(request);
          if (previous) await tx.delete(sessions).where(eq(sessions.tokenHash, previous));
          await tx.insert(sessions).values({
            tokenHash: hashToken(token),
            accountId: account.id,
            expiresAt: new Date(Date.now() + SESSION_SECONDS * 1000),
          });
          const user = await userForAccount(tx, account.id);
          if (!user) throw new ApiFailure(401, 'INVALID_CREDENTIALS', '登录名或密码不正确。');
          return { token, user };
        });
        reply.setCookie(COOKIE_NAME, result.token, {
          path: '/',
          httpOnly: true,
          secure: config.production,
          sameSite: 'strict',
          maxAge: SESSION_SECONDS,
        });
        return result.user;
      },
    );
    app.get('/api/auth/me', (request) => readUser(request));
    app.post('/api/auth/logout', async (request, reply) => {
      const tokenHash = requestToken(request);
      if (tokenHash) await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
      clearSession(reply);
      return success;
    });
    app.post(
      '/api/auth/change-password',
      { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const input = changePasswordSchema.parse(request.body);
        await readUser(request);
        const nextHash = await hashPassword(input.newPassword);
        await mutate(request, [], async (tx, user) => {
          const [account] = await tx.select().from(accounts).where(eq(accounts.id, user.id));
          if (!account || !(await verifyPassword(input.currentPassword, account.passwordHash)))
            throw new ApiFailure(400, 'WRONG_PASSWORD', '当前密码不正确。');
          await tx.update(accounts).set({ passwordHash: nextHash }).where(eq(accounts.id, user.id));
          await tx.delete(sessions).where(eq(sessions.accountId, user.id));
        });
        clearSession(reply);
        return success;
      },
    );

    app.get('/api/classes', async (request) => {
      const user = await readUser(request, 'classes.read');
      return classStore.listClasses(db, user.id, listClassesQuerySchema.parse(request.query));
    });
    app.get('/api/classes/:id', async (request) => {
      const user = await readUser(request, 'classes.read');
      const { id } = idSchema.parse(request.params);
      return classStore.findClass(db, user.id, id);
    });
    app.post('/api/classes', async (request, reply) => {
      const result = await mutate(request, ['classes.manage'], (tx, user) =>
        classStore.createClass(tx, user.id, classSchema.parse(request.body)),
      );
      return reply.status(201).send(result);
    });
    app.patch('/api/classes/:id', async (request) =>
      mutate(request, ['classes.manage'], (tx, user) => {
        const { id } = idSchema.parse(request.params);
        return classStore.updateClass(tx, user.id, id, classSchema.parse(request.body));
      }),
    );
    app.delete('/api/classes/:id', async (request) =>
      mutate(request, ['classes.manage'], async (tx, user) => {
        const { id } = idSchema.parse(request.params);
        await classStore.deleteClass(tx, user.id, id);
        return success;
      }),
    );
    app.get('/api/classes/:id/students', async (request) => {
      const user = await readUser(request, 'classes.read');
      const { id } = idSchema.parse(request.params);
      return classStore.listStudents(db, user.id, id, listStudentsQuerySchema.parse(request.query));
    });
    app.get('/api/classes/:id/students/:studentId', async (request) => {
      const user = await readUser(request, 'classes.read');
      const { id, studentId } = studentIdSchema.parse(request.params);
      return classStore.findStudent(db, user.id, id, studentId);
    });
    app.post('/api/classes/:id/students', async (request, reply) => {
      const result = await mutate(request, ['classes.manage'], (tx, user) => {
        const { id } = idSchema.parse(request.params);
        return classStore.createStudent(tx, user.id, id, studentSchema.parse(request.body));
      });
      return reply.status(201).send(result);
    });
    app.post(
      '/api/classes/:id/students/import',
      { bodyLimit: 2 * 1024 * 1024 },
      async (request, reply) => {
        const result = await mutate(request, ['classes.manage'], (tx, user) => {
          const { id } = idSchema.parse(request.params);
          const parsed = importStudentsSchema.safeParse(request.body);
          if (!parsed.success) {
            const issue = parsed.error.issues[0];
            const index = issue?.path[1];
            const prefix = typeof index === 'number' ? `第 ${index + 1} 条学生信息：` : '';
            throw new ApiFailure(
              400,
              'INVALID_INPUT',
              `${prefix}${issue?.message ?? '请检查导入内容。'}`,
            );
          }
          return classStore.importStudents(tx, user.id, id, parsed.data.students);
        });
        return reply.status(201).send(result);
      },
    );
    app.patch('/api/classes/:id/students/:studentId', async (request) =>
      mutate(request, ['classes.manage'], (tx, user) => {
        const { id, studentId } = studentIdSchema.parse(request.params);
        return classStore.updateStudent(
          tx,
          user.id,
          id,
          studentId,
          studentSchema.parse(request.body),
        );
      }),
    );
    app.delete('/api/classes/:id/students/:studentId', async (request) =>
      mutate(request, ['classes.manage'], async (tx, user) => {
        const { id, studentId } = studentIdSchema.parse(request.params);
        await classStore.deleteStudent(tx, user.id, id, studentId);
        return success;
      }),
    );

    app.get('/api/random-roll-call/classes', async (request) => {
      const user = await readUser(request, 'random-roll-call.use');
      return classStore.listClasses(db, user.id, listClassesQuerySchema.parse(request.query));
    });
    app.get('/api/random-roll-call/classes/:classId/students', async (request) => {
      const user = await readUser(request, 'random-roll-call.use');
      const { classId } = randomRollCallClassIdSchema.parse(request.params);
      z.strictObject({}).parse(request.query);
      const students = await classStore.listStudents(db, user.id, classId, {});
      return students.map(({ id, name, studentNumber }): RandomRollCallStudent => ({
        id,
        name,
        studentNumber,
      }));
    });

    app.get('/api/attendance/classes', async (request) => {
      const user = await readUser(request, 'attendance.read');
      return classStore.listClasses(db, user.id, listClassesQuerySchema.parse(request.query));
    });
    app.get('/api/attendance', async (request) => {
      const user = await readUser(request, 'attendance.read');
      return attendanceStore.listAttendance(
        db,
        user.id,
        listAttendanceQuerySchema.parse(request.query),
      );
    });
    app.post('/api/attendance', async (request, reply) => {
      const result = await mutate(request, ['attendance.manage'], (tx, user) =>
        attendanceStore.startAttendance(tx, user.id, startAttendanceSchema.parse(request.body)),
      );
      return reply.status(201).send(result);
    });
    app.get('/api/attendance/:id', async (request) => {
      const user = await readUser(request, 'attendance.read');
      const { id } = idSchema.parse(request.params);
      return attendanceStore.findAttendance(db, user.id, id);
    });
    app.patch('/api/attendance/:id/entries/:entryId', async (request) =>
      mutate(request, ['attendance.manage'], (tx, user) => {
        const { id, entryId } = attendanceEntryIdSchema.parse(request.params);
        return attendanceStore.updateAttendanceEntry(
          tx,
          user.id,
          id,
          entryId,
          updateAttendanceEntrySchema.parse(request.body),
        );
      }),
    );
    app.post('/api/attendance/:id/complete', async (request) =>
      mutate(request, ['attendance.manage'], (tx, user) => {
        const { id } = idSchema.parse(request.params);
        z.strictObject({}).parse(request.body ?? {});
        return attendanceStore.completeAttendance(tx, user.id, id);
      }),
    );

    app.get('/api/accounts', async (request) => {
      await readUser(request, 'accounts.read');
      return listAccounts(db, listAccountsQuerySchema.parse(request.query));
    });
    app.post('/api/accounts', async (request, reply) => {
      const input = createAccountSchema.parse(request.body);
      // Validate authentication before expensive password derivation.
      await readUser(request, 'accounts.manage');
      const passwordHash = await hashPassword(input.password);
      const result = await mutate(request, ['accounts.manage'], async (tx, actor) => {
        await assertAssignableRoles(tx, actor, input.roleIds);
        const [created] = await tx
          .insert(accounts)
          .values({ username: input.username, displayName: input.displayName, passwordHash })
          .returning({ id: accounts.id });
        await replaceAccountRoles(tx, created!.id, input.roleIds);
        return findAccount(tx, created!.id);
      });
      return reply.status(201).send(result);
    });
    app.patch('/api/accounts/:id', async (request) => {
      const { id } = idSchema.parse(request.params);
      const input = updateAccountSchema.parse(request.body);
      return mutate(request, ['accounts.manage'], async (tx, actor) => {
        await assertManageableAccount(tx, actor, id);
        await assertAssignableRoles(tx, actor, input.roleIds);
        await tx
          .update(accounts)
          .set({ displayName: input.displayName, status: input.status })
          .where(eq(accounts.id, id));
        await replaceAccountRoles(tx, id, input.roleIds);
        await assertActiveAdministrator(tx);
        if (input.status === 'disabled')
          await tx.delete(sessions).where(eq(sessions.accountId, id));
        return findAccount(tx, id);
      });
    });
    app.post('/api/accounts/:id/reset-password', async (request) => {
      const { id } = idSchema.parse(request.params);
      const input = resetPasswordSchema.parse(request.body);
      await readUser(request, 'accounts.manage');
      const passwordHash = await hashPassword(input.password);
      return mutate(request, ['accounts.manage'], async (tx, actor) => {
        await assertManageableAccount(tx, actor, id);
        await tx.update(accounts).set({ passwordHash }).where(eq(accounts.id, id));
        await tx.delete(sessions).where(eq(sessions.accountId, id));
        return success;
      });
    });

    app.get('/api/roles', async (request) => {
      await readUser(request, 'roles.read', 'accounts.manage');
      return listRoles(db, listRolesQuerySchema.parse(request.query));
    });
    app.post('/api/roles', async (request, reply) => {
      const input = createRoleSchema.parse(request.body);
      const result = await mutate(request, ['roles.manage'], async (tx) => {
        if (['admin', 'teacher'].includes(input.code))
          throw new ApiFailure(409, 'RESERVED_ROLE', '该角色标识为系统保留。');
        const [created] = await tx.insert(roles).values(input).returning({ id: roles.id });
        await tx.insert(roleMenus).values({ roleId: created!.id, menuId: 'workspace' });
        return findRole(tx, created!.id);
      });
      return reply.status(201).send(result);
    });
    app.patch('/api/roles/:id', async (request) => {
      const { id } = idSchema.parse(request.params);
      const input = updateRoleSchema.parse(request.body);
      return mutate(request, ['roles.manage'], async (tx, actor) => {
        const role = await findRole(tx, id);
        if (role.builtIn) forbidden('内建角色的名称与说明不可修改。');
        assertManageableRole(actor, role);
        await tx.update(roles).set(input).where(eq(roles.id, id));
        return findRole(tx, id);
      });
    });
    app.delete('/api/roles/:id', async (request) => {
      const { id } = idSchema.parse(request.params);
      return mutate(request, ['roles.manage'], async (tx, actor) => {
        const role = await findRole(tx, id);
        if (role.builtIn) forbidden('内建角色不可删除。');
        assertManageableRole(actor, role);
        const [assigned] = await tx
          .select()
          .from(accountRoles)
          .where(eq(accountRoles.roleId, id))
          .limit(1);
        if (assigned)
          throw new ApiFailure(409, 'ROLE_IN_USE', '请先解除该角色关联的账户，再删除角色。');
        const deleted = await tx.delete(roles).where(eq(roles.id, id)).returning({ id: roles.id });
        if (!deleted.length) notFound('角色');
        return success;
      });
    });
    app.get('/api/menus', async (request) => {
      await readUser(request);
      return MENU_DEFINITIONS;
    });
    app.put('/api/roles/:id/menus', async (request) => {
      const { id } = idSchema.parse(request.params);
      const input = grantMenusSchema.parse(request.body);
      return mutate(request, ['roles.grant'], async (tx, actor) => {
        const role = await findRole(tx, id);
        if (role.code === 'admin') forbidden('内建管理员角色始终拥有全部菜单。');
        assertManageableRole(actor, role);
        if (!actor.isAdmin && input.menuIds.some((menuId) => !actor.menuIds.includes(menuId)))
          forbidden('不能授予自己未拥有的菜单。');
        const requested = [...new Set(['workspace' as const, ...input.menuIds])];
        await tx.delete(roleMenus).where(eq(roleMenus.roleId, id));
        await tx.insert(roleMenus).values(requested.map((menuId) => ({ roleId: id, menuId })));
        return findRole(tx, id);
      });
    });
  });
  return app;
}
