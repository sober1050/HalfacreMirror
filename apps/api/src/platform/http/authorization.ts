import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { SessionUser } from '@halfacre/contracts';
import type { OperationContext } from '../database/context.js';
import { requestToken } from './session.js';

export type AccessRequirement = { method: string; url: string } | null;
export interface HttpAuthorization {
  read(token: string | undefined, requirement?: AccessRequirement): Promise<SessionUser>;
  mutate<T>(
    token: string | undefined,
    requirement: AccessRequirement,
    action: (context: OperationContext, user: SessionUser) => Promise<T>,
  ): Promise<T>;
}
declare module 'fastify' {
  interface FastifyInstance {
    authorization: HttpAuthorization;
  }
  interface FastifyRequest {
    actor: SessionUser | null;
    operationContext: OperationContext | null;
    prepared: unknown;
  }
}
export function registerAuthorization(app: FastifyInstance, authorization: HttpAuthorization) {
  app.decorate('authorization', authorization);
  app.decorateRequest('actor', null);
  app.decorateRequest('operationContext', null);
  app.decorateRequest('prepared', null);
}
export function requestActor(request: FastifyRequest): SessionUser {
  if (!request.actor) throw new Error('AUTHORIZATION_CONTEXT_REQUIRED');
  return request.actor;
}
export function requestMutation<T>(
  request: FastifyRequest,
  action: (context: OperationContext, user: SessionUser) => Promise<T>,
): Promise<T> {
  if (!request.operationContext) throw new Error('MUTATION_CONTEXT_REQUIRED');
  return action(request.operationContext, requestActor(request));
}
export async function authorizeRequest<T>(
  app: FastifyInstance,
  request: FastifyRequest,
  access: 'public' | 'session' | 'resource',
  write: boolean,
  action: () => Promise<T>,
): Promise<T> {
  if (access === 'public') return action();
  const requirement =
    access === 'session'
      ? null
      : {
          method: request.method === 'HEAD' ? 'GET' : request.method,
          url: request.routeOptions.url!,
        };
  const token = requestToken(request);
  if (write)
    return app.authorization.mutate(token, requirement, async (context, user) => {
      request.operationContext = context;
      request.actor = user;
      try {
        return await action();
      } finally {
        request.operationContext = null;
      }
    });
  request.actor = await app.authorization.read(token, requirement);
  return action();
}
