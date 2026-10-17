import type { RoleSummary, SessionSnapshot } from '@halfacre/contracts';
export interface AuthenticatedActor {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly roles: ReadonlyArray<Readonly<RoleSummary>>;
  readonly isAdmin: boolean;
  readonly sessionId: string;
}

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  snapshot: SessionSnapshot;
}
export interface IdentitySync {
  revision: string;
  applied: boolean;
}
