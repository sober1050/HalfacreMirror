export class ApiFailure extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly params?: Record<string, string | number | boolean>,
  ) {
    super(code);
  }
}
export function forbidden(): never {
  throw new ApiFailure(403, 'FORBIDDEN');
}
export function notFound(resource: string): never {
  throw new ApiFailure(404, 'NOT_FOUND', { resource });
}
