import type { FastifyInstance } from 'fastify';
import type { ClassesCapability } from '../classes/public.js';
import { RandomRollCallService } from './services/service.js';
import { registerRoutes } from './routes.js';
export function createRandomRollCallModule(classes: ClassesCapability) {
  const service = new RandomRollCallService(classes);
  return {
    register: (app: FastifyInstance) => registerRoutes(app, service),
  };
}
