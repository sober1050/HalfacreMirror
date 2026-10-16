import {
  validateResourceGraph,
  validateResourceName,
  assertResourceScope,
  assertGrantSelection,
} from './resources.js';
import { randomBytes } from 'node:crypto';
import type {
  AuditAction,
  CreateAccountInput,
  UpdateAccountInput,
  CreateRoleInput,
  UpdateRoleInput,
  ResourceInput,
  UpdateAccountRolesInput,
  UpdateAccountStatusInput,
  SessionUser,
} from '@halfacre/contracts';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { AuditCapability } from '../../audit/public.js';
import { ApiFailure, forbidden } from '../../../platform/http/errors.js';
import { hashPassword, verifyPassword, hashToken } from '../../../platform/security/password.js';
import * as repository from '../repositories/repository.js';
const SESSION_SECONDS = 12 * 60 * 60;
const DUMMY_HASH =
  'scrypt:4bed2c45c11fd3cd758df6edb1eea852:27723e9e25f48e545cfb458c52b06b3450ff02ce83552958d8e3263562648e2f110ef7867f9e0b7d601882b9c6628f53c31b2dd777f6fe13f28446e9f3a4fd05';
export class IdentityService {
  constructor(
    private readonly runtime: Runtime,
    private readonly audit: AuditCapability,
  ) {}
  async login(username: string, password: string, previous?: string) {
    return this.runtime.transactions.run(async (context) => {
      const connection = this.runtime.transactions.connection(context);
      await repository.lockSecurity(connection);
      const account = await repository.accountCredentials(connection, username);
      const valid = await verifyPassword(password, account?.passwordHash ?? DUMMY_HASH);
      if (!valid || !account || account.status !== 'active')
        throw new ApiFailure(401, 'INVALID_CREDENTIALS');
      const token = randomBytes(32).toString('hex');
      if (previous) await repository.deleteSession(connection, previous);
      const now = this.runtime.clock.now();
      await repository.createSession(
        connection,
        {
          id: await this.runtime.ids.next(),
          tokenHash: hashToken(token),
          accountId: account.id,
          createdAt: now,
          expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000),
        },
        now,
      );
      const user = await repository.userForAccount(connection, account.id);
      if (!user) throw new ApiFailure(401, 'INVALID_CREDENTIALS');
      return { token, user, seconds: SESSION_SECONDS };
    });
  }
  async changePassword(
    context: OperationContext,
    user: SessionUser,
    current: string,
    nextHash: string,
    traceId: string,
  ) {
    const connection = this.runtime.transactions.connection(context);
    const previous = await repository.accountPassword(connection, user.id);
    if (!previous || !(await verifyPassword(current, previous)))
      throw new ApiFailure(400, 'WRONG_PASSWORD');
    await repository.updateAccountRow(connection, user.id, { passwordHash: nextHash });
    await repository.deleteAccountSessions(connection, user.id);
    await this.record(context, user, traceId, 'account.password_changed', 'account', user.id, {});
  }
  private record(
    context: OperationContext,
    actor: SessionUser,
    traceId: string,
    action: AuditAction,
    targetType: 'account' | 'role' | 'resource',
    targetId: string,
    changes: Record<string, unknown>,
  ) {
    return this.audit.record(context, {
      actorId: actor.id,
      actorName: actor.displayName,
      action,
      targetType,
      targetId,
      traceId,
      changes,
    });
  }
  async createAccount(
    context: OperationContext,
    actor: SessionUser,
    input: CreateAccountInput,
    passwordHash: string,
    traceId: string,
  ) {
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
    actor: SessionUser,
    id: string,
    input: UpdateAccountInput,
    traceId: string,
  ) {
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
    actor: SessionUser,
    id: string,
    input: UpdateAccountRolesInput,
    traceId: string,
  ) {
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
    actor: SessionUser,
    id: string,
    input: UpdateAccountStatusInput,
    traceId: string,
  ) {
    const connection = this.runtime.transactions.connection(context);
    const before = await repository.assertManageableAccount(connection, actor, id);
    await repository.updateAccountRow(connection, id, input);
    await repository.assertActiveAdministrator(connection);
    if (input.status === 'disabled') await repository.deleteAccountSessions(connection, id);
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
    actor: SessionUser,
    id: string,
    passwordHash: string,
    traceId: string,
  ) {
    const connection = this.runtime.transactions.connection(context);
    await repository.assertManageableAccount(connection, actor, id);
    await repository.updateAccountRow(connection, id, { passwordHash });
    await repository.deleteAccountSessions(connection, id);
    await this.record(context, actor, traceId, 'account.password_reset', 'account', id, {});
  }
  async createRole(
    context: OperationContext,
    actor: SessionUser,
    input: CreateRoleInput,
    traceId: string,
  ) {
    if (['admin', 'teacher'].includes(input.code)) throw new ApiFailure(409, 'RESERVED_ROLE');
    const connection = this.runtime.transactions.connection(context);
    const id = await this.runtime.ids.next();
    await repository.createRoleRow(connection, { ...input, id });
    await this.record(context, actor, traceId, 'role.created', 'role', id, { after: input });
    return repository.roleWithScope(await repository.findRole(connection, id), actor);
  }
  async updateRole(
    context: OperationContext,
    actor: SessionUser,
    id: string,
    input: UpdateRoleInput,
    traceId: string,
  ) {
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
  async deleteRole(context: OperationContext, actor: SessionUser, id: string, traceId: string) {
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
    actor: SessionUser,
    id: string,
    resourceIds: string[],
    traceId: string,
  ) {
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
    actor: SessionUser,
    input: ResourceInput,
    traceId: string,
  ) {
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
    actor: SessionUser,
    id: string,
    input: ResourceInput,
    traceId: string,
  ) {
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
  async deleteResource(context: OperationContext, actor: SessionUser, id: string, traceId: string) {
    const connection = this.runtime.transactions.connection(context);
    const all = await repository.listResources(connection);
    const before = all.find((resource) => resource.id === id);
    if (!before) throw new ApiFailure(404, 'NOT_FOUND', { resource: 'resource' });
    await assertResourceScope(connection, actor, all, before, null);
    await repository.removeResource(connection, id);
    await this.record(context, actor, traceId, 'resource.deleted', 'resource', id, { before });
  }
}
export { hashPassword };
