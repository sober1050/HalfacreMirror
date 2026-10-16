import type { ActionKey, ResourceNode, RoleSummary, SessionSnapshot } from '@halfacre/contracts';
export interface AuthenticatedActor {
  id: string;
  username: string;
  displayName: string;
  roles: RoleSummary[];
  isAdmin: boolean;
  resourceIds: string[];
  resources: ResourceNode[];
  actionKeys: ActionKey[];
  sessionId?: string;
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
