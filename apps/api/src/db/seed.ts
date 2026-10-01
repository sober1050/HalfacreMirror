import { eq } from 'drizzle-orm';
import { menuIds, passwordSchema, usernameSchema } from '@halfacre/contracts';
import { createDatabase } from './client.js';
import { accounts, accountRoles, roles, roleMenus } from './schema.js';
import { hashPassword } from '../password.js';
import { lockSecurity } from '../store.js';

export async function seedDatabase(
  databaseUrl: string,
  username = 'admin',
  password?: string,
): Promise<'created' | 'existing'> {
  const normalizedUsername = usernameSchema.parse(username);
  const { db, pool } = createDatabase(databaseUrl);
  try {
    return await db.transaction(async (tx) => {
      await lockSecurity(tx);
      const createdRoles = await tx
        .insert(roles)
        .values([
          {
            code: 'admin',
            name: '系统管理员',
            description: '维护账户、角色与全部菜单权限',
            builtIn: true,
          },
          {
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
      if (!admin?.builtIn || !teacher?.builtIn)
        throw new Error('内建角色状态不正确，请检查数据库。');
      await tx
        .insert(roleMenus)
        .values(menuIds.map((menuId) => ({ roleId: admin.id, menuId })))
        .onConflictDoNothing();
      await tx
        .insert(roleMenus)
        .values({ roleId: teacher.id, menuId: 'workspace' })
        .onConflictDoNothing();
      if (createdRoles.some((role) => role.code === 'teacher'))
        await tx.insert(roleMenus).values([
          { roleId: teacher.id, menuId: 'classes' },
          { roleId: teacher.id, menuId: 'attendance' },
          { roleId: teacher.id, menuId: 'random-roll-call' },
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
        .values({ username: normalizedUsername, displayName: '系统管理员', passwordHash })
        .returning({ id: accounts.id });
      await tx.insert(accountRoles).values({ accountId: created!.id, roleId: admin.id });
      return 'created';
    });
  } finally {
    await pool.end();
  }
}
