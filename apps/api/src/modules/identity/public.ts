import type { Permission, SessionUser } from '@halfacre/contracts';
import type { OperationContext } from '../../platform/database/context.js';
export interface PermissionRequirement {
  anyOf?: Permission[];
  allOf?: Permission[];
  administrator?: boolean;
}
export interface IdentityCapability {
  read(tokenHash?: string, requirement?: PermissionRequirement): Promise<SessionUser>;
  mutate<T>(
    tokenHash: string | undefined,
    requirement: PermissionRequirement,
    action: (context: OperationContext, user: SessionUser) => Promise<T>,
  ): Promise<T>;
}
