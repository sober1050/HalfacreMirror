import type { AuthenticatedActor, IdentitySync } from '../../platform/http/actor.js';
export type { AuthenticatedActor } from '../../platform/http/actor.js';
import type { OperationContext } from '../../platform/database/context.js';
export type PermissionRequirement = { method: string; url: string } | null;
export interface IdentityCapability {
  read(tokenHash?: string, requirement?: PermissionRequirement): Promise<AuthenticatedActor>;
  mutate<T>(
    tokenHash: string | undefined,
    requirement: PermissionRequirement,
    action: (context: OperationContext, user: AuthenticatedActor) => Promise<T>,
    onSync?: (sync: IdentitySync) => void,
  ): Promise<T>;
}
