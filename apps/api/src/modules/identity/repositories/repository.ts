import type { IdGenerator } from '../../../platform/identifiers/index.js';
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';
import {
  parseSort,
  effectiveResourceIds,
  actionKeys as allActionKeys,
  type Account,
  type ListAccountsPageQuery,
  type ListAccountsQuery,
  type ListRolesPageQuery,
  type ListRolesQuery,
  type Resource,
  type ResourceNode,
  type Role,
  type SessionUser,
  type RoleSummary,
  type PageResult,
} from '@halfacre/contracts';
import type { Connection } from '../../../platform/database/client.js';
import {
  accounts,
  accountRoles,
  roleResources,
  resources,
  roles,
  sessions,
} from '../models/schema.js';
import { ApiFailure, forbidden, notFound } from '../../../platform/http/errors.js';

// Serialize security mutations so concurrent role changes cannot remove the final admin.
// Every permission-sensitive write re-reads the actor after taking this lock.
export async function lockSecurity(connection: Connection): Promise<void> {
  await connection.execute(sql`SELECT pg_advisory_xact_lock(184371, 1)`);
}

function literalSearchPattern(search: string): string {
  // Use an explicit escape character so user input stays a literal substring.
  return `%${search.replace(/[!%_]/g, '!$&')}%`;
}

function roleFilters(query: ListRolesQuery, ids?: string[]) {
  return and(
    ids ? inArray(roles.id, ids) : undefined,
    query.search
      ? sql`concat_ws(' ', ${roles.name}, ${roles.code}, ${roles.description}) ILIKE ${literalSearchPattern(query.search)} ESCAPE '!'`
      : undefined,
  );
}

// Preserve the outer reference when Drizzle qualifies scalar SELECT expressions.
const roleAccountCount =
  sql<number>`(select count(*) from ${accountRoles} where ${accountRoles.roleId} = ${sql.identifier('roles')}.${sql.identifier('id')})`.mapWith(
    Number,
  );

async function hydrateRoles(
  connection: Connection,
  rows: (typeof roles.$inferSelect & { accountCount: number })[],
): Promise<Role[]> {
  const selectedIds = rows.map((row) => row.id);
  if (!selectedIds.length) return [];
  const links = await connection
    .select()
    .from(roleResources)
    .where(inArray(roleResources.roleId, selectedIds));
  const all = rows.some((row) => row.builtIn && row.code === 'admin')
    ? await listResources(connection)
    : [];
  return rows.map((row) => ({
    ...row,
    manageable: false,
    assignable: false,
    resourceIds:
      row.builtIn && row.code === 'admin'
        ? all.map((resource) => resource.id)
        : links.filter((link) => link.roleId === row.id).map((link) => link.resourceId),
  }));
}

export async function listRoles(
  connection: Connection,
  query: ListRolesQuery = {},
  ids?: string[],
): Promise<Role[]> {
  const rows = await connection
    .select({ ...getTableColumns(roles), accountCount: roleAccountCount })
    .from(roles)
    .where(roleFilters(query, ids))
    .orderBy(asc(roles.code), asc(roles.id));
  return hydrateRoles(connection, rows);
}

export async function listRolesPage(
  connection: Connection,
  query: ListRolesPageQuery,
): Promise<PageResult<Role>> {
  const where = roleFilters(query);
  const [result] = await connection.select({ total: count() }).from(roles).where(where);
  const total = result?.total ?? 0;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const fields: Record<string, SQLWrapper> = {
    role: roles.name,
    description: sql`case when ${roles.builtIn} then '' else ${roles.description} end`,
    accounts: roleAccountCount,
  };
  const sorts = parseSort(query.sort);
  const order = sorts.length
    ? sorts.map(({ field, direction }) => (direction === 'asc' ? asc : desc)(fields[field]!))
    : [asc(roles.code)];
  const rows = await connection
    .select({ ...getTableColumns(roles), accountCount: roleAccountCount })
    .from(roles)
    .where(where)
    .orderBy(...order, asc(roles.id))
    .limit(query.pageSize)
    .offset((page - 1) * query.pageSize);
  return { items: await hydrateRoles(connection, rows), total, page, pageSize: query.pageSize };
}
export async function findRole(connection: Connection, id: string): Promise<Role> {
  return (await listRoles(connection, {}, [id]))[0] ?? notFound('role');
}

function accountFilters(query: ListAccountsQuery, id?: string) {
  return and(
    id ? eq(accounts.id, id) : undefined,
    query.search
      ? sql`concat_ws(' ', ${accounts.username}, ${accounts.displayName}) ILIKE ${literalSearchPattern(query.search)} ESCAPE '!'`
      : undefined,
    query.status ? eq(accounts.status, query.status) : undefined,
  );
}

const accountSelection = {
  id: accounts.id,
  username: accounts.username,
  displayName: accounts.displayName,
  status: accounts.status,
  createdAt: accounts.createdAt,
};

async function hydrateAccounts(
  connection: Connection,
  rows: Omit<typeof accounts.$inferSelect, 'passwordHash'>[],
): Promise<Account[]> {
  if (!rows.length) return [];
  const links = await connection
    .select({
      accountId: accountRoles.accountId,
      roleId: roles.id,
      roleName: roles.name,
      roleCode: roles.code,
      roleBuiltIn: roles.builtIn,
    })
    .from(accountRoles)
    .innerJoin(roles, eq(roles.id, accountRoles.roleId))
    .where(
      inArray(
        accountRoles.accountId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(roles.code));
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    manageable: false,
    roleIds: links.filter((link) => link.accountId === row.id).map((link) => link.roleId),
    roles: links
      .filter((link) => link.accountId === row.id)
      .map((link): RoleSummary => ({
        id: link.roleId,
        code: link.roleCode,
        name: link.roleName,
        builtIn: link.roleBuiltIn,
      })),
  }));
}

export async function listAccounts(
  connection: Connection,
  query: ListAccountsQuery = {},
  id?: string,
): Promise<Account[]> {
  const rows = await connection
    .select(accountSelection)
    .from(accounts)
    .where(accountFilters(query, id))
    .orderBy(asc(accounts.createdAt), asc(accounts.id));
  return hydrateAccounts(connection, rows);
}

export async function listAccountsPage(
  connection: Connection,
  query: ListAccountsPageQuery,
): Promise<PageResult<Account>> {
  const where = accountFilters(query);
  const [result] = await connection.select({ total: count() }).from(accounts).where(where);
  const total = result?.total ?? 0;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.pageSize)));
  const fields: Record<string, SQLWrapper> = {
    teacher: accounts.displayName,
    roles: sql`(select count(*) from ${accountRoles} inner join ${roles} on ${roles.id} = ${accountRoles.roleId} where ${accountRoles.accountId} = ${accounts.id})`,
    status: accounts.status,
    createdAt: accounts.createdAt,
  };
  const sorts = parseSort(query.sort);
  const order = sorts.length
    ? sorts.map(({ field, direction }) => (direction === 'asc' ? asc : desc)(fields[field]!))
    : [asc(accounts.createdAt)];
  const rows = await connection
    .select(accountSelection)
    .from(accounts)
    .where(where)
    .orderBy(...order, asc(accounts.id))
    .limit(query.pageSize)
    .offset((page - 1) * query.pageSize);
  return { items: await hydrateAccounts(connection, rows), total, page, pageSize: query.pageSize };
}
export async function findAccount(connection: Connection, id: string): Promise<Account> {
  return (await listAccounts(connection, {}, id))[0] ?? notFound('account');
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
    .select({ id: roles.id, code: roles.code, name: roles.name, builtIn: roles.builtIn })
    .from(accountRoles)
    .innerJoin(roles, eq(roles.id, accountRoles.roleId))
    .where(eq(accountRoles.accountId, id))
    .orderBy(asc(roles.code));
  const isAdmin = assigned.some((role) => role.builtIn && role.code === 'admin');
  const links = assigned.length
    ? await connection
        .select()
        .from(roleResources)
        .where(
          inArray(
            roleResources.roleId,
            assigned.map((role) => role.id),
          ),
        )
    : [];
  const all = await listResources(connection);
  const grantedIds = new Set(
    isAdmin ? all.map((resource) => resource.id) : links.map((link) => link.resourceId),
  );
  const effectiveIds = isAdmin ? grantedIds : effectiveResourceIds(all, [...grantedIds]);
  const tree = resourceTree(all, effectiveIds, effectiveIds, isAdmin, true);
  const actionKeys = all
    .filter(
      (resource) =>
        resource.type === 'button' && resource.actionKey && effectiveIds.has(resource.id),
    )
    .map((resource) => resource.actionKey!);
  return {
    ...account,
    roles: assigned,
    isAdmin,
    resourceIds: [...grantedIds],
    resources: tree,
    actionKeys: isAdmin ? [...allActionKeys] : actionKeys,
  };
}
export async function authenticate(
  connection: Connection,
  tokenHash: string | undefined,
  now: Date,
): Promise<SessionUser> {
  if (!tokenHash) throw new ApiFailure(401, 'UNAUTHENTICATED');
  const [session] = await connection
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)));
  const user = session ? await userForAccount(connection, session.accountId) : null;
  if (!user) throw new ApiFailure(401, 'UNAUTHENTICATED');
  return user;
}
export async function assertAssignableRoles(
  connection: Connection,
  actor: SessionUser,
  ids: string[],
): Promise<Role[]> {
  const uniqueIds = [...new Set(ids)];
  const selected = await listRoles(connection, {}, uniqueIds);
  if (selected.length !== uniqueIds.length) throw new ApiFailure(400, 'INVALID_ROLES');
  for (const role of selected) assertManageableRole(actor, role);
  return selected;
}
export function assertManageableRole(actor: SessionUser, role: Role): void {
  if (
    !actor.isAdmin &&
    ((role.builtIn && role.code === 'admin') ||
      role.resourceIds.some((id) => !manageableResourceIds(actor).has(id)))
  )
    forbidden();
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
    .where(and(eq(accounts.status, 'active'), eq(roles.code, 'admin'), eq(roles.builtIn, true)))
    .limit(1);
  if (!admin) throw new ApiFailure(409, 'LAST_ADMIN');
}
export async function replaceAccountRoles(
  connection: Connection,
  accountId: string,
  roleIds: string[],
  ids: IdGenerator,
): Promise<void> {
  await connection.delete(accountRoles).where(eq(accountRoles.accountId, accountId));
  if (roleIds.length)
    await connection.insert(accountRoles).values(
      await Promise.all(
        [...new Set(roleIds)].map(async (roleId) => ({
          id: await ids.next(),
          accountId,
          roleId,
        })),
      ),
    );
}

export async function accountCredentials(connection: Connection, username: string) {
  return (await connection.select().from(accounts).where(eq(accounts.username, username)))[0];
}
export async function accountPassword(connection: Connection, id: string) {
  return (
    await connection
      .select({ passwordHash: accounts.passwordHash })
      .from(accounts)
      .where(eq(accounts.id, id))
  )[0]?.passwordHash;
}
export async function createAccountRow(
  connection: Connection,
  input: typeof accounts.$inferInsert,
) {
  await connection.insert(accounts).values(input);
}
export async function updateAccountRow(
  connection: Connection,
  id: string,
  input: Partial<Pick<typeof accounts.$inferInsert, 'displayName' | 'status' | 'passwordHash'>>,
) {
  await connection.update(accounts).set(input).where(eq(accounts.id, id));
}
export async function deleteAccountSessions(connection: Connection, id: string) {
  await connection.delete(sessions).where(eq(sessions.accountId, id));
}
export async function deleteSession(connection: Connection, tokenHash: string) {
  await connection.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}
export async function createSession(
  connection: Connection,
  input: typeof sessions.$inferInsert,
  now: Date,
) {
  await connection.delete(sessions).where(sql`${sessions.expiresAt} <= ${now}`);
  await connection.insert(sessions).values(input);
}
export async function createRoleRow(connection: Connection, input: typeof roles.$inferInsert) {
  await connection.insert(roles).values(input);
}
export async function updateRoleRow(
  connection: Connection,
  id: string,
  input: Pick<typeof roles.$inferInsert, 'name' | 'description'>,
) {
  await connection.update(roles).set(input).where(eq(roles.id, id));
}
export async function removeRole(connection: Connection, id: string) {
  const assigned = await connection
    .select({ id: accountRoles.id })
    .from(accountRoles)
    .where(eq(accountRoles.roleId, id))
    .limit(1);
  if (assigned.length) throw new ApiFailure(409, 'ROLE_IN_USE');
  await connection.delete(roleResources).where(eq(roleResources.roleId, id));
  await connection.delete(roles).where(eq(roles.id, id));
}
export async function replaceRoleResources(
  connection: Connection,
  roleId: string,
  resourceIds: string[],
  ids: IdGenerator,
) {
  await connection.delete(roleResources).where(eq(roleResources.roleId, roleId));
  if (resourceIds.length)
    await connection.insert(roleResources).values(
      await Promise.all(
        [...new Set(resourceIds)].map(async (resourceId) => ({
          id: await ids.next(),
          roleId,
          resourceId,
        })),
      ),
    );
}
export async function listResources(connection: Connection): Promise<Resource[]> {
  return connection.select().from(resources).orderBy(asc(resources.sortOrder), asc(resources.id));
}
export function flattenResources(nodes: ResourceNode[]): ResourceNode[] {
  return nodes.flatMap((node) => [node, ...flattenResources(node.children)]);
}
export function grantedResourceIds(user: SessionUser): Set<string> {
  return new Set(user.resourceIds);
}

export function effectiveOwnedResourceIds(user: SessionUser): Set<string> {
  return new Set(
    flattenResources(user.resources)
      .filter((resource) => resource.granted)
      .map((resource) => resource.id),
  );
}
export function manageableResourceIds(user: SessionUser): Set<string> {
  return new Set([...user.resourceIds, ...effectiveOwnedResourceIds(user)]);
}

export function resourceTree(
  all: Resource[],
  granted: Set<string>,
  owned: Set<string>,
  admin: boolean,
  filter = false,
): ResourceNode[] {
  const build = (parentId: string | null, seen: Set<string>): ResourceNode[] =>
    all
      .filter((resource) => resource.parentId === parentId && !seen.has(resource.id))
      .flatMap((resource) => {
        const next = new Set(seen).add(resource.id);
        const children = build(resource.id, next);
        const isGranted = granted.has(resource.id);
        if (filter && !isGranted && !children.length) return [];
        return [
          {
            ...resource,
            children,
            granted: isGranted,
            grantable: resource.type !== 'api' && (admin || owned.has(resource.id)),
            manageable:
              admin ||
              (owned.has(resource.id) &&
                all
                  .filter((child) => child.parentId === resource.id)
                  .every((child) => owned.has(child.id)) &&
                children.every((child) => child.manageable)),
          },
        ];
      });
  return build(null, new Set());
}
export async function createResourceRow(
  connection: Connection,
  input: typeof resources.$inferInsert,
) {
  await connection.insert(resources).values(input);
}
export async function updateResourceRow(
  connection: Connection,
  id: string,
  input: Omit<typeof resources.$inferInsert, 'id'>,
) {
  await connection.update(resources).set(input).where(eq(resources.id, id));
}
export async function resourceRoleIds(connection: Connection, ids: string[]) {
  if (!ids.length) return [];
  return [
    ...new Set(
      (
        await connection
          .select({ roleId: roleResources.roleId })
          .from(roleResources)
          .where(inArray(roleResources.resourceId, ids))
      ).map((row) => row.roleId),
    ),
  ];
}
export async function removeResource(connection: Connection, id: string) {
  const children = await connection
    .select({ id: resources.id })
    .from(resources)
    .where(eq(resources.parentId, id))
    .limit(1);
  if (children.length) throw new ApiFailure(409, 'RESOURCE_HAS_CHILDREN');
  await connection.delete(resources).where(eq(resources.id, id));
}

export function roleWithScope(role: Role, actor: SessionUser): Role {
  const scope =
    actor.isAdmin ||
    (!(role.builtIn && role.code === 'admin') &&
      role.resourceIds.every((id) => manageableResourceIds(actor).has(id)));
  return { ...role, manageable: scope, assignable: scope };
}
export async function accountsWithScope(
  connection: Connection,
  values: Account[],
  actor: SessionUser,
): Promise<Account[]> {
  const knownRoles = await listRoles(connection);
  return values.map((account) => ({
    ...account,
    manageable:
      actor.isAdmin ||
      account.roleIds.every((id) => {
        const role = knownRoles.find((candidate) => candidate.id === id);
        return role !== undefined && roleWithScope(role, actor).manageable;
      }),
  }));
}
export async function accountWithScope(
  connection: Connection,
  account: Account,
  actor: SessionUser,
): Promise<Account> {
  return (await accountsWithScope(connection, [account], actor))[0]!;
}
