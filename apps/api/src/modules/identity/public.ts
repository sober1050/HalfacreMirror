import type { SessionDevice, SessionSnapshot } from '@halfacre/contracts';
import type { AuthenticatedActor, IdentitySync, IssuedSession } from '../../platform/http/actor.js';
export type { AuthenticatedActor } from '../../platform/http/actor.js';
import type { OperationContext } from '../../platform/database/context.js';
export type PermissionRequirement = { method: string; url: string } | null;
export interface IdentityCapability {
  snapshot(tokenHash?: string, expectedSid?: string): Promise<SessionSnapshot>;
  listOwnSessions(tokenHash?: string, expectedSid?: string): Promise<SessionDevice[]>;
  revokeOwnSessions(
    tokenHash: string | undefined,
    target: string,
    expectedSid?: string,
  ): Promise<void>;
  refresh(
    refreshHash: string | undefined,
    rotationId: string,
    expectedSid: string,
  ): Promise<IssuedSession>;
  logout(tokens: { access?: string; refresh?: string }, expectedSid: string): Promise<void>;
  read(tokenHash?: string, requirement?: PermissionRequirement): Promise<AuthenticatedActor>;
  mutate<T>(
    tokenHash: string | undefined,
    requirement: PermissionRequirement,
    action: (context: OperationContext, user: AuthenticatedActor) => Promise<T>,
    onSync?: (sync: IdentitySync) => void,
  ): Promise<T>;
}
