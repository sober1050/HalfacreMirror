import { apiErrorSchema } from '@halfacre/contracts';
import { ApplicationError, type AppError } from '../common/errors';
export { normalizeError, validationError, type AppError } from '../common/errors';
let sessionGeneration = 0;
export function advanceSessionGeneration() {
  sessionGeneration += 1;
}
export class RequestError extends ApplicationError {
  constructor(
    error: AppError,
    public status: number,
  ) {
    super({ ...error, status });
    this.name = 'RequestError';
  }
}
export async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const generation = sessionGeneration;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      signal: options.signal,
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.method && options.method !== 'GET'
          ? { 'X-Requested-With': 'HalfacreMirror' }
          : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new RequestError({ code: 'NETWORK_ERROR' }, 0);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && generation === sessionGeneration && path !== '/auth/login')
      window.dispatchEvent(new Event('session-expired'));
    if (response.status === 403 && generation === sessionGeneration && !path.startsWith('/auth/'))
      window.dispatchEvent(new Event('access-changed'));
    const parsed = apiErrorSchema.safeParse(data);
    throw new RequestError(
      parsed.success ? parsed.data : { code: 'INVALID_RESPONSE' },
      response.status,
    );
  }
  if (data === null) throw new RequestError({ code: 'INVALID_RESPONSE' }, response.status);
  return data as T;
}
