import type { IdentityCapability as Contract, PermissionRequirement } from '../public.js';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { AuthenticatedActor } from '../public.js';
import type { IdentitySync } from '../../../platform/http/actor.js';
import { IdentityProjection } from '../projection/index.js';
import { SessionStore, type CookieTokens } from '../sessions/store.js';
import { lockSecurity } from '../repositories/repository.js';
export class IdentityCapability implements Contract {
  constructor(
    private readonly runtime: Runtime,
    private readonly sessions: SessionStore,
    private readonly projection: IdentityProjection,
  ) {}
  async read(tokenHash?: string, requirement: PermissionRequirement = null) {
    return (await this.sessions.read(tokenHash, requirement)).actor;
  }
  refresh(tokenHash: string | undefined, rotationId: string, expected: string) {
    return this.sessions.refresh(tokenHash, rotationId, expected);
  }
  logout(tokens: CookieTokens, expected: string) {
    return this.sessions.logout(tokens, expected);
  }
  snapshot(tokenHash?: string, expected = '') {
    return this.sessions.snapshot(tokenHash, expected);
  }
  async listOwnSessions(tokenHash?: string, expected = '') {
    const { actor } = await this.sessions.read(tokenHash, null, expected);
    return this.sessions.list(actor.id, actor.sessionId);
  }
  revokeOwnSessions(tokenHash: string | undefined, target: string, expected = '') {
    return this.sessions.revokeOwn(tokenHash, target, expected);
  }
  async mutate<T>(
    tokenHash: string | undefined,
    requirement: PermissionRequirement,
    action: (context: OperationContext, user: AuthenticatedActor) => Promise<T>,
    onSync?: (sync: IdentitySync) => void,
  ): Promise<T> {
    let revision: string | undefined;
    const result = await this.runtime.transactions.run(async (context) => {
      const connection = this.runtime.transactions.connection(context);
      await lockSecurity(connection);
      const identity = await this.sessions.read(tokenHash, requirement);
      const value = await action(context, identity.actor);
      revision = this.projection.enqueuedRevision(context);
      return value;
    });
    if (revision) {
      let applied = false;
      try {
        applied = BigInt(await this.projection.publishPending()) >= BigInt(revision);
      } catch {
        /* Durable retry publishes later; the database operation has committed. */
      }
      onSync?.({ revision, applied });
    }
    return result;
  }
}
