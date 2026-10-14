import type { FastifyInstance } from 'fastify';
import type { Runtime } from '../../platform/database/runtime.js';
import type { IdentityCapability } from '../identity/public.js';
import type { ClassDeletionEffects } from './public.js';
import { ClassesCapability } from './capabilities/ClassesCapability.js';
import { ClassesService } from './services/service.js';
import { registerRoutes } from './routes.js';
export function createClassesModule(runtime: Runtime, effects: ClassDeletionEffects) {
  const service = new ClassesService(runtime, effects);
  return {
    capability: new ClassesCapability(runtime),
    register: (app: FastifyInstance, identity: IdentityCapability) =>
      registerRoutes(app, runtime, identity, service),
  };
}
