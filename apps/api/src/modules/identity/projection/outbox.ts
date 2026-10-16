import { eq, inArray, sql } from 'drizzle-orm';
import type { Resource } from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import {
  accounts,
  accountRoles,
  roles,
  roleResources,
  resources,
  identityProjectionState,
  identityOutbox,
} from '../models/schema.js';
import { lockSecurity } from '../repositories/repository.js';
import {
  endpointKey,
  endpointParents,
  type ProjectionChange,
  type ProjectionDelta,
} from './payload.js';

export async function ensureProjectionState(
  runtime: Pick<Runtime, 'transactions' | 'ids'>,
  context: OperationContext,
) {
  const connection = runtime.transactions.connection(context);
  let [state] = await connection.select().from(identityProjectionState);
  if (!state) {
    [state] = await connection
      .insert(identityProjectionState)
      .values({ id: await runtime.ids.next(), scope: 'identity', revision: '0' })
      .returning();
  }
  return state!;
}

/** Called in the same security transaction as the business write. Payloads never reread future state. */
export async function enqueueProjection(
  runtime: Pick<Runtime, 'transactions' | 'ids' | 'clock'>,
  context: OperationContext,
  change: ProjectionChange,
): Promise<string> {
  const connection = runtime.transactions.connection(context);
  await lockSecurity(connection);
  const state = await ensureProjectionState(runtime, context);
  const delta: ProjectionDelta = {
    accounts: {},
    roles: {},
    resources: {},
    endpoints: {},
    revocations: change.revocations ?? [],
  };
  const accountIds = [...new Set(change.accountIds ?? [])];
  if (accountIds.length) {
    const rows = await connection
      .select({
        id: accounts.id,
        username: accounts.username,
        displayName: accounts.displayName,
        status: accounts.status,
        credentialRevision: accounts.credentialRevision,
      })
      .from(accounts)
      .where(inArray(accounts.id, accountIds));
    const links = await connection
      .select()
      .from(accountRoles)
      .where(inArray(accountRoles.accountId, accountIds));
    for (const id of accountIds) {
      const row = rows.find((item) => item.id === id);
      delta.accounts[id] = row
        ? {
            ...row,
            roleIds: links.filter((item) => item.accountId === id).map((item) => item.roleId),
          }
        : null;
    }
  }
  const roleIds = [...new Set(change.roleIds ?? [])];
  if (roleIds.length) {
    const rows = await connection
      .select({ id: roles.id, code: roles.code, name: roles.name, builtIn: roles.builtIn })
      .from(roles)
      .where(inArray(roles.id, roleIds));
    const links = await connection
      .select()
      .from(roleResources)
      .where(inArray(roleResources.roleId, roleIds));
    for (const id of roleIds) {
      const row = rows.find((item) => item.id === id);
      delta.roles[id] = row
        ? {
            ...row,
            resourceIds: links.filter((item) => item.roleId === id).map((item) => item.resourceId),
          }
        : null;
    }
  }
  const resourceIds = new Set(change.resourceIds ?? []);
  if (resourceIds.size) {
    const catalog: Resource[] = await connection.select().from(resources);
    for (const id of resourceIds)
      delta.resources[id] = catalog.find((item) => item.id === id) ?? null;
    const affected = new Set<string>();
    for (const resource of [...(change.previousResources ?? []), ...catalog]) {
      if (
        resourceIds.has(resource.id) ||
        (resource.parentId && resourceIds.has(resource.parentId))
      ) {
        const key = endpointKey(resource);
        if (resource.type === 'api' && key) affected.add(key);
      }
    }
    for (const key of affected) {
      const parents = endpointParents(catalog, key);
      delta.endpoints[key] = parents.length ? parents : null;
    }
  }
  const [next] = await connection
    .update(identityProjectionState)
    .set({ revision: sql`${identityProjectionState.revision} + 1` })
    .where(eq(identityProjectionState.id, state.id))
    .returning();
  await connection.insert(identityOutbox).values({
    id: await runtime.ids.next(),
    revision: next!.revision,
    payload: delta,
    createdAt: runtime.clock.now(),
  });
  return next!.revision;
}
