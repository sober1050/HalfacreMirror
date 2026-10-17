import {
  getSessionGeneration,
  getSessionSnapshot,
  isAuthenticationFailure,
  recoverSession,
  verifySession,
} from './session-coordinator';
import { rawRequest, RequestError, type RequestOptions } from './transport';
export { normalizeError, validationError, type AppError } from '../common/errors';
export { RequestError } from './transport';
export { advanceSessionGeneration } from './session-coordinator';

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const generation = getSessionGeneration();
  const expected = getSessionSnapshot()?.session.id;
  const send = () => rawRequest<T>(path, { ...options, expectedSession: expected });
  try {
    const result = await send();
    if (generation !== getSessionGeneration())
      throw new RequestError({ code: 'SESSION_CHANGED' }, 409);
    return result;
  } catch (cause) {
    if (options.signal?.aborted || generation !== getSessionGeneration()) throw cause;
    if (cause instanceof RequestError && cause.status === 403 && !path.startsWith('/auth/'))
      window.dispatchEvent(new Event('access-changed'));
    if (cause instanceof RequestError && cause.code === 'SESSION_CHANGED') {
      await recoverSession();
      throw cause;
    }
    if (!isAuthenticationFailure(cause) || path === '/auth/login' || path === '/auth/refresh')
      throw cause;
    await recoverSession(expected);
    options.signal?.throwIfAborted();
    if (generation !== getSessionGeneration() && expected)
      throw new RequestError({ code: 'SESSION_CHANGED' }, 409);
    try {
      const result = await send();
      if (expected && getSessionSnapshot()?.session.id !== expected)
        throw new RequestError({ code: 'SESSION_CHANGED' }, 409);
      return result;
    } catch (retryFailure) {
      if (options.signal?.aborted || generation !== getSessionGeneration()) throw retryFailure;
      if (
        retryFailure instanceof RequestError &&
        retryFailure.status === 403 &&
        !path.startsWith('/auth/')
      )
        window.dispatchEvent(new Event('access-changed'));
      if (
        retryFailure instanceof RequestError &&
        retryFailure.code === 'SESSION_CHANGED' &&
        generation === getSessionGeneration()
      ) {
        await recoverSession();
      }
      if (isAuthenticationFailure(retryFailure) && generation === getSessionGeneration())
        await verifySession(expected);
      throw retryFailure;
    }
  }
}
