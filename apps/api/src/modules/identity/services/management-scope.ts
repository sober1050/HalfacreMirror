import type { ActionKey, ResourceNode } from '@halfacre/contracts';
import type { AuthenticatedActor } from '../public.js';

/** Database scope reconstructed inside a management snapshot or the current locked transaction. */
export interface ManagementScope extends Omit<AuthenticatedActor, 'sessionId'> {
  resourceIds: string[];
  resources: ResourceNode[];
  actionKeys: ActionKey[];
}
