import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import {
  MENU_DEFINITIONS,
  menuIds,
  type Account,
  type ListAccountsQuery,
  type ListRolesQuery,
  type MenuId,
  type Role,
  type SessionUser,
} from '@halfacre/contracts';
import type { Connection } from './db/client.js';
import { accounts, accountRoles, roleMenus, roles, sessions } from './db/schema.js';
import { ApiFailure, forbidden, notFound } from './errors.js';

// Serialize security mutations so concurrent role changes cannot remove the final admin.
// Every permission-sensitive write re-reads the actor after taking this lock.
export async function lockSecurity(connection: Connection): Promise<void> {
  await connection.execute(sql`SELECT pg_advisory_xact_lock(184371, 1)`);
}

function literalSearchPattern(search: string): string {
  // Use an explicit escape character so user input stays a literal substring.
  return `%${search.replace(/[!%_]/g, '!$&')}%`;
}

export async function listRoles(
  connection: Connection,
  query: ListRolesQuery = {},
): Promise<Role[]> {
  const rows = await connection
    .select()
    .from(roles)
    .where(
      query.search
        ? sql`concat_ws(' ', ${roles.name}, ${roles.code}, ${roles.description}) ILIKE ${literalSearchPattern(query.search)} ESCAPE '!'`
        : undefined,
    )
    .orderBy(asc(roles.code));
  const menus = await connection.select().from(roleMenus);
  const links = await connection.select().from(accountRoles);
  return rows.map((row) => ({
    ...row,
    menuIds:
      row.code === 'admin'
        ? [...menuIds]
        : menuIds.filter(
            (id) =>
              id === 'workspace' ||
              menus.some((menu) => menu.roleId === row.id && menu.menuId === id),
          ),
    accountCount: links.filter((link) => link.roleId === row.id).length,
  }));
}
export async function findRole(connection: Connection, id: string): Promise<Role> {
  return (await listRoles(connection)).find((role) => role.id === id) ?? notFound('角色');
}

export async function listAccounts(
  connection: Connection,
  query: ListAccountsQuery = {},
): Promise<Account[]> {
  const rows = await connection
    .select({
      id: accounts.id,
      username: accounts.username,
      displayName: accounts.displayName,
      status: accounts.status,
      createdAt: accounts.createdAt,
    })
    .from(accounts)
    .where(
      and(
        query.search
          ? sql`concat_ws(' ', ${accounts.username}, ${accounts.displayName}) ILIKE ${literalSearchPattern(query.search)} ESCAPE '!'`
          : undefined,
        query.status ? eq(accounts.status, query.status) : undefined,
      ),
    )
    .orderBy(asc(accounts.createdAt));
  const links = await connection
    .select({ accountId: accountRoles.accountId, roleId: roles.id, roleName: roles.name })
    .from(accountRoles)
    .innerJoin(roles, eq(roles.id, accountRoles.roleId))
    .orderBy(asc(roles.code));
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    roleIds: links.filter((link) => link.accountId === row.id).map((link) => link.roleId),
    roleNames: links.filter((link) => link.accountId === row.id).map((link) => link.roleName),
  }));
}
export async function findAccount(connection: Connection, id: string): Promise<Account> {
  return (await listAccounts(connection)).find((account) => account.id === id) ?? notFound('账户');
}
export async function userForAccount(
  connection: Connection,
  id: string,
): Promise<SessionUser | null> {
  const [account] = await connection
    .select({ id: accounts.id, username: accounts.username, displayName: accounts.displayName })
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.status, 'active')));
  if (!account) return null;
  const assigned = await connection
    .select({ id: roles.id, code: roles.code, name: roles.name })
    .from(accountRoles)
    .innerJoin(roles, eq(roles.id, accountRoles.roleId))
    .where(eq(accountRoles.accountId, id))
    .orderBy(asc(roles.code));
  const isAdmin = assigned.some((role) => role.code === 'admin');
  const granted = assigned.length
    ? await connection
        .select()
        .from(roleMenus)
        .where(
          inArray(
            roleMenus.roleId,
            assigned.map((role) => role.id),
          ),
        )
    : [];
  const allowed = new Set<MenuId>(['workspace', ...granted.map((row) => row.menuId)]);
  const visibleMenus = menuIds.filter((id) => isAdmin || allowed.has(id));
  const permissions = [
    ...new Set(
      MENU_DEFINITIONS.filter((menu) => visibleMenus.includes(menu.id)).flatMap(
        (menu) => menu.permissions,
      ),
    ),
  ];
  return { ...account, roles: assigned, isAdmin, menuIds: visibleMenus, permissions };
}
export async function authenticate(
  connection: Connection,
  tokenHash?: string,
): Promise<SessionUser> {
  if (!tokenHash) throw new ApiFailure(401, 'UNAUTHENTICATED', '请先登录。');
  const [session] = await connection
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())));
  const user = session ? await userForAccount(connection, session.accountId) : null;
  if (!user) throw new ApiFailure(401, 'UNAUTHENTICATED', '登录已失效，请重新登录。');
  return user;
}
export async function assertAssignableRoles(
  connection: Connection,
  actor: SessionUser,
  ids: string[],
): Promise<Role[]> {
  const uniqueIds = [...new Set(ids)];
  const selected = (await listRoles(connection)).filter((role) => uniqueIds.includes(role.id));
  if (selected.length !== uniqueIds.length)
    throw new ApiFailure(400, 'INVALID_ROLES', '包含不存在的角色。');
  for (const role of selected) assertManageableRole(actor, role);
  return selected;
}
export function assertManageableRole(actor: SessionUser, role: Role): void {
  if (
    !actor.isAdmin &&
    (role.code === 'admin' || role.menuIds.some((id) => !actor.menuIds.includes(id)))
  )
    forbidden('不能操作权限高于自己的角色。');
}
export async function assertManageableAccount(
  connection: Connection,
  actor: SessionUser,
  id: string,
): Promise<Account> {
  const target = await findAccount(connection, id);
  await assertAssignableRoles(connection, actor, target.roleIds);
  return target;
}
export async function assertActiveAdministrator(connection: Connection): Promise<void> {
  const [admin] = await connection
    .select({ id: accounts.id })
    .from(accounts)
    .innerJoin(accountRoles, eq(accountRoles.accountId, accounts.id))
    .innerJoin(roles, eq(roles.id, accountRoles.roleId))
    .where(and(eq(accounts.status, 'active'), eq(roles.code, 'admin')))
    .limit(1);
  if (!admin) throw new ApiFailure(409, 'LAST_ADMIN', '至少需要保留一个启用的管理员账户。');
}
export async function replaceAccountRoles(
  connection: Connection,
  accountId: string,
  roleIds: string[],
): Promise<void> {
  await connection.delete(accountRoles).where(eq(accountRoles.accountId, accountId));
  if (roleIds.length)
    await connection
      .insert(accountRoles)
      .values([...new Set(roleIds)].map((roleId) => ({ accountId, roleId })));
}
