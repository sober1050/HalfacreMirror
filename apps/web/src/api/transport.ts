import { apiErrorSchema } from '@halfacre/contracts';
import { ApplicationError, type AppError } from '../common/errors';
export class RequestError extends ApplicationError {
  constructor(
    error: AppError,
    public status: number,
  ) {
    super({ ...error, status });
    this.name = 'RequestError';
  }
}
export async function rawRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      signal: options.signal,
      headers: {
        ...(options.expectedSession ? { 'X-Expected-Session': options.expectedSession } : {}),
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
    const parsed = apiErrorSchema.safeParse(data);
    throw new RequestError(
      parsed.success ? parsed.data : { code: 'INVALID_RESPONSE' },
      response.status,
    );
  }
  if (data === null) throw new RequestError({ code: 'INVALID_RESPONSE' }, response.status);
  const revision = response.headers.get('X-Identity-Revision');
  if (
    response.headers.get('X-Identity-Sync') === 'pending' &&
    revision &&
    /^[0-9]+$/.test(revision)
  ) {
    window.dispatchEvent(
      new CustomEvent('identity-sync-pending', {
        detail: { revision, sessionId: options.expectedSession },
      }),
    );
  }
  return data as T;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  expectedSession?: string;
}
