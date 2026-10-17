import { IdentityProjection } from '../projection/index.js';
import { SessionStore, type CookieTokens } from '../sessions/store.js';
import { PAGE_BINDINGS, ACTION_BINDINGS, type Resource } from '@halfacre/contracts';
import type { AuthenticatedActor } from '../public.js';
import type { ManagementScope } from './management-scope.js';
import {
  validateResourceGraph,
  validateResourceName,
  assertResourceScope,
  assertGrantSelection,
  endpointBindings,
} from './resources.js';
import type {
  AuditAction,
  CreateAccountInput,
  UpdateAccountInput,
  CreateRoleInput,
  UpdateRoleInput,
  ResourceInput,
  UpdateAccountRolesInput,
  UpdateAccountStatusInput,
  ListAccountsQuery,
  ListAccountsPageQuery,
  ListRolesQuery,
  ListRolesPageQuery,
} from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { Connection } from '../../../platform/database/client.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { AuditCapability } from '../../audit/public.js';
import { ApiFailure, forbidden } from '../../../platform/http/errors.js';
import { hashPassword, verifyPassword } from '../../../platform/security/password.js';
import * as repository from '../repositories/repository.js';
const DUMMY_HASH =
  'scrypt:4bed2c45c11fd3cd758df6edb1eea852:27723e9e25f48e545cfb458c52b06b3450ff02ce83552958d8e3263562648e2f110ef7867f9e0b7d601882b9c6628f53c31b2dd777f6fe13f28446e9f3a4fd05';
export class IdentityService {
  constructor(
    private readonly runtime: Runtime,
    private readonly audit: AuditCapability,
    private readonly projection: IdentityProjection,
    private readonly sessions: SessionStore,
  ) {}
  private managementRead<T>(
    actor: AuthenticatedActor,
    action: (connection: Connection, current: ManagementScope) => Promise<T>,
  ) {
    return this.runtime.transactions.readSnapshot(async (context) => {
      const connection = this.runtime.transactions.connection(context);
      const current = await repository.userForAccount(connection, actor.id);
      if (!current) forbidden();
      return action(connection, current);
    });
  }
  private async managementScope(context: OperationContext, actor: AuthenticatedActor) {
    const current = await repository.userForAccount(
      this.runtime.transactions.connection(context),
      actor.id,
    );
    if (!current) forbidden();
    return current;
  }
  sessionSnapshot(tokenHash: string | undefined, expectedSession: string) {
    return this.sessions.snapshot(tokenHash, expectedSession);
  }
  listOwnSessions(actor: AuthenticatedActor) {
    return this.sessions.list(actor.id, actor.sessionId);
  }
  revokeOwnSessions(tokenHash: string | undefined, target: string, expectedSession: string) {
    return this.sessions.revokeOwn(tokenHash, target, expectedSession);
  }
  listAccountSessions(actor: AuthenticatedActor, accountId: string) {
    return this.managementRead(actor, async (connection, current) => {
      await repository.assertManageableAccount(connection, current, accountId);
      return this.sessions.list(accountId, actor.sessionId);
    });
  }
  listAccounts(actor: AuthenticatedActor, query: ListAccountsQuery) {
    return this.managementRead(actor, async (connection, current) =>
      repository.accountsWithScope(
        connection,
        await repository.listAccounts(connection, query),
        current,
      ),
    );
  }
  listAccountsPage(actor: AuthenticatedActor, query: ListAccountsPageQuery) {
    return this.managementRead(actor, async (connection, current) => {
      const result = await repository.listAccountsPage(connection, query);
      return {
        ...result,
        items: await repository.accountsWithScope(connection, result.items, current),
      };
    });
  }
  listRoles(actor: AuthenticatedActor, query: ListRolesQuery) {
    return this.managementRead(actor, async (connection, current) =>
      (await repository.listRoles(connection, query)).map((role) =>
        repository.roleWithScope(role, current),
      ),
    );
  }
  listRolesPage(actor: AuthenticatedActor, query: ListRolesPageQuery) {
    return this.managementRead(actor, async (connection, current) => {
      const result = await repository.listRolesPage(connection, query);
      return {
        ...result,
        items: result.items.map((role) => repository.roleWithScope(role, current)),
      };
    });
  }
  listResources(actor: AuthenticatedActor) {
    return this.managementRead(actor, async (connection, current) => {
      const all = await repository.listResources(connection);
      const owned = repository.effectiveOwnedResourceIds(current);
      return repository.resourceTree(all, owned, owned, current.isAdmin);
    });
  }
  resourceBindings() {
    return { pages: PAGE_BINDINGS, actions: ACTION_BINDINGS, endpoints: endpointBindings() };
  }
  async login(username: string, password: string, previous: CookieTokens, userAgent: string) {
    const account = await this.runtime.transactions.run(async (context) => {
      const connection = this.runtime.transactions.connection(context);
      await repository.lockSecurity(connection);
      const account = await repository.accountCredentials(connection, username);
      const valid = await verifyPassword(password, account?.passwordHash ?? DUMMY_HASH);
      if (!valid || !account || account.status !== 'active')
        throw new ApiFailure(401, 'INVALID_CREDENTIALS');
      return {
        id: account.id,
        credentialRevision: account.credentialRevision,
        sessionId: await this.runtime.ids.next(),
      };
    });
    await this.projection.publishPending().catch(() => undefined);
    return this.sessions.create(
      account.id,
      account.credentialRevision,
      account.sessionId,
      previous,
      userAgent,
    );
  }
  async changePassword(
    context: OperationContext,
    user: AuthenticatedActor,
    current: string,
    nextHash: string,
    traceId: string,
  ) {
    const connection = this.runtime.transactions.connection(context);
    const previous = await repository.accountPassword(connection, user.id);
    if (!previous || !(await verifyPassword(current, previous)))
      throw new ApiFailure(400, 'WRONG_PASSWORD');
    await repository.updateAccountRow(connection, user.id, { passwordHash: nextHash });
    await repository.invalidateAccountCredentials(connection, user.id);
    await this.record(context, user, traceId, 'account.password_changed', 'account', user.id, {});
  }
  private async record(
    context: OperationContext,
    actor: Pick<AuthenticatedActor, 'id' | 'displayName'>,
    traceId: string,
    action: AuditAction,
    targetType: 'account' | 'role' | 'resource',
    targetId: string,
    changes: Record<string, unknown>,
  ) {
    await this.audit.record(context, {
      actorId: actor.id,
      actorName: actor.displayName,
      action,
      targetType,
      targetId,
      traceId,
      changes,
    });
    return this.projection.enqueue(context, {
      accountIds: targetType === 'account' ? [targetId] : [],
      roleIds: targetType === 'role' ? [targetId] : [],
      resourceIds: targetType === 'resource' ? [targetId] : [],
      previousResources:
        targetType === 'resource' && changes.before ? [changes.before as Resource] : [],
    });
  }
  async createAccount(
    context: OperationContext,
    requester: AuthenticatedActor,
    input: CreateAccountInput,
    passwordHash: string,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    await repository.assertAssignableRoles(connection, actor, input.roleIds);
    const id = await this.runtime.ids.next();
    await repository.createAccountRow(connection, {
      id,
      username: input.username,
      displayName: input.displayName,
      passwordHash,
      createdAt: this.runtime.clock.now(),
    });
    await repository.replaceAccountRoles(connection, id, input.roleIds, this.runtime.ids);
    const account = await repository.findAccount(connection, id);
    await this.record(context, actor, traceId, 'account.created', 'account', id, {
      after: {
        username: account.username,
        displayName: account.displayName,
        roleIds: account.roleIds,
      },
    });
    return repository.accountWithScope(connection, account, actor);
  }
  async updateAccount(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    input: UpdateAccountInput,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const before = await repository.assertManageableAccount(connection, actor, id);
    await repository.updateAccountRow(connection, id, { displayName: input.displayName });
    await this.record(context, actor, traceId, 'account.updated', 'account', id, {
      before: { displayName: before.displayName },
      after: input,
    });
    return repository.accountWithScope(
      connection,
      await repository.findAccount(connection, id),
      actor,
    );
  }
  async updateAccountRoles(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    input: UpdateAccountRolesInput,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const before = await repository.assertManageableAccount(connection, actor, id);
    await repository.assertAssignableRoles(connection, actor, input.roleIds);
    await repository.replaceAccountRoles(connection, id, input.roleIds, this.runtime.ids);
    await repository.assertActiveAdministrator(connection);
    await this.record(context, actor, traceId, 'account.updated', 'account', id, {
      before: { roleIds: before.roleIds },
      after: input,
    });
    return repository.accountWithScope(
      connection,
      await repository.findAccount(connection, id),
      actor,
    );
  }
  async updateAccountStatus(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    input: UpdateAccountStatusInput,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const before = await repository.assertManageableAccount(connection, actor, id);
    await repository.updateAccountRow(connection, id, input);
    await repository.assertActiveAdministrator(connection);
    if (input.status === 'disabled') await repository.invalidateAccountCredentials(connection, id);
    await this.record(context, actor, traceId, 'account.updated', 'account', id, {
      before: { status: before.status },
      after: input,
    });
    return repository.accountWithScope(
      connection,
      await repository.findAccount(connection, id),
      actor,
    );
  }
  async resetPassword(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    passwordHash: string,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    await repository.assertManageableAccount(connection, actor, id);
    await repository.updateAccountRow(connection, id, { passwordHash });
    await repository.invalidateAccountCredentials(connection, id);
    await this.record(context, actor, traceId, 'account.password_reset', 'account', id, {});
  }
  async createRole(
    context: OperationContext,
    requester: AuthenticatedActor,
    input: CreateRoleInput,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    if (['admin', 'teacher'].includes(input.code)) throw new ApiFailure(409, 'RESERVED_ROLE');
    const connection = this.runtime.transactions.connection(context);
    const id = await this.runtime.ids.next();
    await repository.createRoleRow(connection, { ...input, id });
    await this.record(context, actor, traceId, 'role.created', 'role', id, { after: input });
    return repository.roleWithScope(await repository.findRole(connection, id), actor);
  }
  async updateRole(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    input: UpdateRoleInput,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const role = await repository.findRole(connection, id);
    if (role.builtIn) forbidden();
    repository.assertManageableRole(actor, role);
    await repository.updateRoleRow(connection, id, input);
    await this.record(context, actor, traceId, 'role.updated', 'role', id, {
      before: { name: role.name, description: role.description },
      after: input,
    });
    return repository.roleWithScope(await repository.findRole(connection, id), actor);
  }
  async deleteRole(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const role = await repository.findRole(connection, id);
    if (role.builtIn) forbidden();
    repository.assertManageableRole(actor, role);
    await repository.removeRole(connection, id);
    await this.record(context, actor, traceId, 'role.deleted', 'role', id, {
      before: { code: role.code, name: role.name },
    });
  }
  async grantResources(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    resourceIds: string[],
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const role = await repository.findRole(connection, id);
    repository.assertManageableRole(actor, role);
    if (
      (role.builtIn && role.code === 'admin') ||
      (!actor.isAdmin &&
        resourceIds.some((resourceId) => !repository.grantedResourceIds(actor).has(resourceId)))
    )
      forbidden();
    assertGrantSelection(await repository.listResources(connection), resourceIds);
    await repository.replaceRoleResources(connection, id, resourceIds, this.runtime.ids);
    await this.record(context, actor, traceId, 'role.resources_changed', 'role', id, {
      before: { resourceIds: role.resourceIds },
      after: { resourceIds },
    });
    return repository.roleWithScope(await repository.findRole(connection, id), actor);
  }
  async createResource(
    context: OperationContext,
    requester: AuthenticatedActor,
    input: ResourceInput,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const all = await repository.listResources(connection);
    const created = { ...input, id: await this.runtime.ids.next() };
    validateResourceName(created);
    validateResourceGraph([...all, created]);
    await assertResourceScope(connection, actor, all, null, created);
    await repository.createResourceRow(connection, created);
    await this.record(context, actor, traceId, 'resource.created', 'resource', created.id, {
      after: created,
    });
    return created;
  }
  async updateResource(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    input: ResourceInput,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const all = await repository.listResources(connection);
    const before = all.find((resource) => resource.id === id);
    if (!before) throw new ApiFailure(404, 'NOT_FOUND', { resource: 'resource' });
    const after = { ...input, id };
    validateResourceName(after);
    validateResourceGraph(all.map((resource) => (resource.id === id ? after : resource)));
    await assertResourceScope(connection, actor, all, before, after);
    await repository.updateResourceRow(connection, id, input);
    await this.record(context, actor, traceId, 'resource.updated', 'resource', id, {
      before,
      after,
    });
    return after;
  }
  async deleteResource(
    context: OperationContext,
    requester: AuthenticatedActor,
    id: string,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    const all = await repository.listResources(connection);
    const before = all.find((resource) => resource.id === id);
    if (!before) throw new ApiFailure(404, 'NOT_FOUND', { resource: 'resource' });
    await assertResourceScope(connection, actor, all, before, null);
    await repository.removeResource(connection, id);
    await this.record(context, actor, traceId, 'resource.deleted', 'resource', id, { before });
  }
  async revokeSessions(
    context: OperationContext,
    requester: AuthenticatedActor,
    accountId: string,
    sessionId: string | undefined,
    traceId: string,
  ) {
    const actor = await this.managementScope(context, requester);
    const connection = this.runtime.transactions.connection(context);
    await repository.assertManageableAccount(connection, actor, accountId);
    if (sessionId) await this.sessions.assertOwned(accountId, sessionId);
    const operationId = await this.runtime.ids.next();
    await this.audit.record(context, {
      actorId: actor.id,
      actorName: actor.displayName,
      traceId,
      action: 'account.sessions_revocation_requested',
      targetType: 'account',
      targetId: accountId,
      changes: {
        operationId,
        scope: sessionId ? 'terminal' : 'all',
        ...(sessionId ? { sessionId } : {}),
      },
    });
    await this.projection.enqueue(context, { revocations: [{ accountId, sessionId }] });
    return { operationId, status: 'pending' as const };
  }
}
export { hashPassword };
