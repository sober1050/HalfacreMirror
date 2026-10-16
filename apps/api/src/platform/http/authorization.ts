import type { FastifyInstance, FastifyRequest } from 'fastify';
import { refreshSessionSchema } from '@halfacre/contracts';
import type { AuthenticatedActor, IdentitySync, IssuedSession } from './actor.js';
import type { OperationContext } from '../database/context.js';
import { requestToken, requestRefreshToken, requestTokens, expectedSession } from './session.js';
import { ApiFailure } from './errors.js';

export type AccessRequirement = { method: string; url: string } | null;
export interface HttpAuthorization {
  read(token: string | undefined, requirement?: AccessRequirement): Promise<AuthenticatedActor>;
  refresh(token: string | undefined, rotationId: string, expected: string): Promise<IssuedSession>;
  logout(tokens: { access?: string; refresh?: string }, expected: string): Promise<void>;
  mutate<T>(
    token: string | undefined,
    requirement: AccessRequirement,
    action: (context: OperationContext, user: AuthenticatedActor) => Promise<T>,
    onSync?: (sync: IdentitySync) => void,
  ): Promise<T>;
}
declare module 'fastify' {
  interface FastifyInstance {
    authorization: HttpAuthorization;
  }
  interface FastifyRequest {
    actor: AuthenticatedActor | null;
    identitySync: IdentitySync | null;
    operationContext: OperationContext | null;
    prepared: unknown;
  }
}
export function registerAuthorization(app: FastifyInstance, authorization: HttpAuthorization) {
  app.decorate('authorization', authorization);
  app.decorateRequest('actor', null);
  app.decorateRequest('identitySync', null);
  app.decorateRequest('operationContext', null);
  app.decorateRequest('prepared', null);
}
export function requestActor(request: FastifyRequest): AuthenticatedActor {
  if (!request.actor) throw new Error('AUTHORIZATION_CONTEXT_REQUIRED');
  return request.actor;
}
export function requestMutation<T>(
  request: FastifyRequest,
  action: (context: OperationContext, user: AuthenticatedActor) => Promise<T>,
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
  credential: 'access' | 'refresh' | 'logout' = 'access',
): Promise<T> {
  if (access === 'public') return action();
  const expected = expectedSession(request);
  if (credential === 'refresh') {
    request.prepared = await app.authorization.refresh(
      requestRefreshToken(request),
      refreshSessionSchema.parse(request.body).rotationId,
      expected,
    );
    return action();
  }
  if (credential === 'logout') {
    await app.authorization.logout(requestTokens(request), expected);
    return action();
  }
  const requirement =
    access === 'session'
      ? null
      : {
          method: request.method === 'HEAD' ? 'GET' : request.method,
          url: request.routeOptions.url!,
        };
  const token = requestToken(request);
  const checkExpected = (actor: AuthenticatedActor) => {
    if (expected && actor.sessionId !== expected) throw new ApiFailure(409, 'SESSION_CHANGED');
  };
  if (write)
    return app.authorization.mutate(
      token,
      requirement,
      async (context, user) => {
        request.operationContext = context;
        request.actor = user;
        checkExpected(user);
        try {
          return await action();
        } finally {
          request.operationContext = null;
        }
      },
      (sync) => {
        request.identitySync = sync;
      },
    );
  request.actor = await app.authorization.read(token, requirement);
  checkExpected(request.actor);
  return action();
}
