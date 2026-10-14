import { eq } from 'drizzle-orm';
import { grantableMenuIds as menuIds, passwordSchema, usernameSchema } from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import { accounts, accountRoles, roles, roleMenus } from '../models/schema.js';
import { hashPassword } from '../../../platform/security/password.js';
import { lockSecurity } from './repository.js';

export async function seedIdentity(
  runtime: Runtime,
  username = 'admin',
  password?: string,
): Promise<'created' | 'existing'> {
  const normalizedUsername = usernameSchema.parse(username);
  return runtime.transactions.run(async (context) => {
    const tx = runtime.transactions.connection(context);
    await lockSecurity(tx);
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
      .returning({ code: roles.code });
    const [admin] = await tx.select().from(roles).where(eq(roles.code, 'admin'));
    const [teacher] = await tx.select().from(roles).where(eq(roles.code, 'teacher'));
    if (!admin?.builtIn || !teacher?.builtIn) throw new Error('内建角色状态不正确，请检查数据库。');
    await tx
      .insert(roleMenus)
      .values(
        await Promise.all(
          menuIds.map(async (menuId) => ({
            id: await runtime.ids.next(),
            roleId: admin.id,
            menuId,
          })),
        ),
      )
      .onConflictDoNothing();
    await tx
      .insert(roleMenus)
      .values({ id: await runtime.ids.next(), roleId: teacher.id, menuId: 'workspace' })
      .onConflictDoNothing();
    if (createdRoles.some((role) => role.code === 'teacher'))
      await tx.insert(roleMenus).values([
        { id: await runtime.ids.next(), roleId: teacher.id, menuId: 'classes' },
        { id: await runtime.ids.next(), roleId: teacher.id, menuId: 'attendance' },
        { id: await runtime.ids.next(), roleId: teacher.id, menuId: 'random-roll-call' },
      ]);
    const [existing] = await tx
      .select()
      .from(accounts)
      .where(eq(accounts.username, normalizedUsername));
    if (existing) {
      // Reruns preserve passwords, account status and previously configured memberships.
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
    return 'created';
  });
}
