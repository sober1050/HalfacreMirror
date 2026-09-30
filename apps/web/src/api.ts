import type { ApiError } from '@halfacre/contracts';

let sessionGeneration = 0;
export function advanceSessionGeneration() {
  sessionGeneration += 1;
}

export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
  ) {
    super(message);
    this.name = 'RequestError';
  }
}

export async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const requestGeneration = sessionGeneration;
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
    throw new RequestError('暂时无法连接服务，请检查网络后重试。', 0, 'NETWORK_ERROR');
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (
      response.status === 401 &&
      requestGeneration === sessionGeneration &&
      path !== '/auth/login'
    )
      window.dispatchEvent(new Event('session-expired'));
    const error = data as Partial<ApiError> | null;
    throw new RequestError(
      error?.message ?? '操作暂时未完成，请稍后重试。',
      response.status,
      error?.code ?? 'REQUEST_FAILED',
    );
  }
  return data as T;
}

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : '操作暂时未完成，请稍后重试。';
