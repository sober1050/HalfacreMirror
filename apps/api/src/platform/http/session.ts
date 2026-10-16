import type { FastifyRequest, FastifyReply } from 'fastify';
import { hashToken } from '../security/password.js';
export const COOKIE_NAME = 'hm_access';
export const REFRESH_COOKIE_NAME = 'hm_refresh';
function cookieToken(request: FastifyRequest, name: string) {
  const token = request.cookies[name];
  return token && /^[a-f0-9]{64}$/.test(token) ? hashToken(token) : undefined;
}
export function requestToken(request: FastifyRequest) {
  return cookieToken(request, COOKIE_NAME);
}
export const requestRefreshToken = (request: FastifyRequest) =>
  cookieToken(request, REFRESH_COOKIE_NAME);
export const requestTokens = (request: FastifyRequest) => ({
  access: requestToken(request),
  refresh: requestRefreshToken(request),
});
export function expectedSession(request: FastifyRequest) {
  const value = request.headers['x-expected-session'];
  return typeof value === 'string' ? value : '';
}
export function setSession(
  reply: FastifyReply,
  production: boolean,
  issued: import('./actor.js').IssuedSession,
) {
  const common = { httpOnly: true, secure: production, sameSite: 'strict' as const };
  const seconds = (value: string) =>
    Math.max(0, Math.floor((Date.parse(value) - Date.now()) / 1000));
  reply.setCookie(COOKIE_NAME, issued.accessToken, {
    ...common,
    path: '/api',
    maxAge: seconds(issued.snapshot.session.accessExpiresAt),
  });
  reply.setCookie(REFRESH_COOKIE_NAME, issued.refreshToken, {
    ...common,
    path: '/api/auth',
    maxAge: seconds(issued.snapshot.session.refreshExpiresAt),
  });
  reply.clearCookie('hm_session', { ...common, path: '/' });
}
export function clearSession(reply: FastifyReply, production: boolean) {
  for (const [name, path] of [
    [COOKIE_NAME, '/api'],
    [REFRESH_COOKIE_NAME, '/api/auth'],
    ['hm_session', '/'],
  ])
    reply.clearCookie(name!, { path, httpOnly: true, secure: production, sameSite: 'strict' });
}
