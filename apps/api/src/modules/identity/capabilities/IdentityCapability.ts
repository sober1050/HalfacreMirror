import type { IdentityCapability as Contract, PermissionRequirement } from '../public.js';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { SessionUser } from '@halfacre/contracts';
import { authenticate, lockSecurity } from '../repositories/repository.js';
import { forbidden } from '../../../platform/http/errors.js';
function authorize(user: SessionUser, requirement: PermissionRequirement) {
  if (
    requirement.administrator &&
    !user.roles.some((role) => role.builtIn && role.code === 'admin')
  )
    forbidden();
  if (
    requirement.anyOf?.length &&
    !requirement.anyOf.some((permission) => user.permissions.includes(permission))
  )
    forbidden();
  if (requirement.allOf?.some((permission) => !user.permissions.includes(permission))) forbidden();
}
export class IdentityCapability implements Contract {
  constructor(private readonly runtime: Runtime) {}
  async read(tokenHash?: string, requirement: PermissionRequirement = {}) {
    const user = await authenticate(
      this.runtime.transactions.connection(),
      tokenHash,
      this.runtime.clock.now(),
    );
    authorize(user, requirement);
    return user;
  }
  mutate<T>(
    tokenHash: string | undefined,
    requirement: PermissionRequirement,
    action: (context: OperationContext, user: SessionUser) => Promise<T>,
  ): Promise<T> {
    return this.runtime.transactions.run(async (context) => {
      const connection = this.runtime.transactions.connection(context);
      // ponytail: preserve the proven global lock; narrow it only after contention measurement.
      await lockSecurity(connection);
      const user = await authenticate(connection, tokenHash, this.runtime.clock.now());
      authorize(user, requirement);
      return action(context, user);
    });
  }
}
