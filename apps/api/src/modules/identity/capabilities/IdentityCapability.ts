import type { IdentityCapability as Contract, PermissionRequirement } from '../public.js';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { SessionUser, ResourceNode } from '@halfacre/contracts';
import { authenticate, lockSecurity } from '../repositories/repository.js';
import { forbidden } from '../../../platform/http/errors.js';
export function authorize(user: SessionUser, requirement: PermissionRequirement) {
  if (!requirement || user.isAdmin) return;
  const permits = (nodes: ResourceNode[]): boolean =>
    nodes.some(
      (node) =>
        (node.granted &&
          node.type === 'api' &&
          node.method === requirement.method &&
          node.url === requirement.url) ||
        permits(node.children),
    );
  if (!permits(user.resources)) forbidden();
}
export class IdentityCapability implements Contract {
  constructor(private readonly runtime: Runtime) {}
  async read(tokenHash?: string, requirement: PermissionRequirement = null) {
    return this.runtime.transactions.readSnapshot(async (context) => {
      const user = await authenticate(
        this.runtime.transactions.connection(context),
        tokenHash,
        this.runtime.clock.now(),
      );
      authorize(user, requirement);
      return user;
    });
  }
  mutate<T>(
    tokenHash: string | undefined,
    requirement: PermissionRequirement,
    action: (context: OperationContext, user: SessionUser) => Promise<T>,
  ): Promise<T> {
    return this.runtime.transactions.run(async (context) => {
      const connection = this.runtime.transactions.connection(context);
      await lockSecurity(connection);
      const user = await authenticate(connection, tokenHash, this.runtime.clock.now());
      authorize(user, requirement);
      return action(context, user);
    });
  }
}
