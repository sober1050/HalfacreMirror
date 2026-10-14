import type { FastifyRequest, FastifyReply } from 'fastify';
import { hashToken } from '../security/password.js';
export const COOKIE_NAME = 'hm_session';
export function requestToken(request: FastifyRequest) {
  const token = request.cookies[COOKIE_NAME];
  return token && /^[a-f0-9]{64}$/.test(token) ? hashToken(token) : undefined;
}
export function clearSession(reply: FastifyReply, production: boolean) {
  reply.clearCookie(COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    secure: production,
    sameSite: 'strict',
  });
}
