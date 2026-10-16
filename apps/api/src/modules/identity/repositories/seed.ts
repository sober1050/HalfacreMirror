import { eq } from 'drizzle-orm';
import { DEFAULT_RESOURCE_TEMPLATES, passwordSchema, usernameSchema } from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import { accounts, accountRoles, roles, resources, roleResources } from '../models/schema.js';
import { hashPassword } from '../../../platform/security/password.js';
import { lockSecurity, listResources } from './repository.js';
import { enqueueProjection } from '../projection/outbox.js';

export async function seedIdentity(
  runtime: Pick<Runtime, 'transactions' | 'ids' | 'clock'>,
  username = 'admin',
  password?: string,
): Promise<'created' | 'existing'> {
  const normalizedUsername = usernameSchema.parse(username);
  return runtime.transactions.run(async (context) => {
    const tx = runtime.transactions.connection(context);
    await lockSecurity(tx);
    const createdResourceIds: string[] = [];
    const createdRoles = await tx
      .insert(roles)
      .values([
        {
          id: await runtime.ids.next(),
          code: 'admin',
          name: '系统管理员',
          description: '维护账户、角色与全部菜单权限',
          builtIn: true,
        },
        {
          id: await runtime.ids.next(),
          code: 'teacher',
          name: '教师',
          description: '使用工作台和已授权的教师工具',
          builtIn: true,
        },
      ])
      .onConflictDoNothing({ target: roles.code })
      .returning({ id: roles.id, code: roles.code });
    const [admin] = await tx.select().from(roles).where(eq(roles.code, 'admin'));
    const [teacher] = await tx.select().from(roles).where(eq(roles.code, 'teacher'));
    if (!admin?.builtIn || !teacher?.builtIn) throw new Error('内建角色状态不正确，请检查数据库。');
    // Only a fresh identity catalog receives built-in definitions. Reruns never restore deleted resources or grants.
    if (createdRoles.length === 2 && !(await listResources(tx)).length) {
      const ids = new Map<string, string>();
      for (const resource of DEFAULT_RESOURCE_TEMPLATES)
        ids.set(resource.code, await runtime.ids.next());
      createdResourceIds.push(...ids.values());
      await tx.insert(resources).values(
        DEFAULT_RESOURCE_TEMPLATES.map(({ parentCode, ...resource }) => ({
          ...resource,
          id: ids.get(resource.code)!,
          parentId: parentCode ? ids.get(parentCode)! : null,
        })),
      );
    }
    if (createdRoles.some((role) => role.code === 'teacher')) {
      const catalog = await listResources(tx);
      const allowed = new Set(
        catalog
          .filter((resource) => resource.code === 'group.workspace')
          .map((resource) => resource.id),
      );
      for (const id of allowed)
        for (const resource of catalog)
          if (resource.parentId === id && resource.type !== 'api') allowed.add(resource.id);
      if (allowed.size)
        await tx.insert(roleResources).values(
          await Promise.all(
            [...allowed].map(async (resourceId) => ({
              id: await runtime.ids.next(),
              roleId: teacher.id,
              resourceId,
            })),
          ),
        );
    }
    const [existing] = await tx
      .select()
      .from(accounts)
      .where(eq(accounts.username, normalizedUsername));
    if (existing) {
      // Reruns preserve passwords, account status and previously configured memberships.
      if (createdRoles.length || createdResourceIds.length)
        await enqueueProjection(runtime, context, {
          roleIds: createdRoles.map((role) => role.id),
          resourceIds: createdResourceIds,
        });
      return 'existing';
    }
    if (!password)
      throw new Error('首次初始化请设置 ADMIN_PASSWORD（12–128 位），不会使用默认密码。');
    const passwordHash = await hashPassword(passwordSchema.parse(password));
    const [created] = await tx
      .insert(accounts)
      .values({
        id: await runtime.ids.next(),
        username: normalizedUsername,
        displayName: '系统管理员',
        passwordHash,
        createdAt: runtime.clock.now(),
      })
      .returning({ id: accounts.id });
    await tx
      .insert(accountRoles)
      .values({ id: await runtime.ids.next(), accountId: created!.id, roleId: admin.id });
    await enqueueProjection(runtime, context, {
      accountIds: [created!.id],
      roleIds: createdRoles.map((role) => role.id),
      resourceIds: createdResourceIds,
    });
    return 'created';
  });
}
