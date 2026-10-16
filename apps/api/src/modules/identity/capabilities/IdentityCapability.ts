import type { IdentityCapability as Contract, PermissionRequirement } from '../public.js';
import type { Runtime } from '../../../platform/database/runtime.js';
import type { OperationContext } from '../../../platform/database/context.js';
import type { AuthenticatedActor } from '../public.js';
import type { IdentitySync } from '../../../platform/http/actor.js';
import { IdentityProjection } from '../projection/index.js';
import { SessionStore, type CookieTokens } from '../sessions/store.js';
import { lockSecurity, userForAccount } from '../repositories/repository.js';
import { forbidden } from '../../../platform/http/errors.js';
export class IdentityCapability implements Contract {
  constructor(
    private readonly runtime: Runtime,
    readonly sessions: SessionStore,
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
      let actor = identity.actor;
      if (requirement && /^\/api\/(accounts|roles|resources)(?:\/|$)/.test(requirement.url)) {
        const current = await userForAccount(connection, actor.id);
        if (!current) forbidden();
        actor = { ...current, sessionId: identity.session.id };
      }
      const value = await action(context, actor);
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
