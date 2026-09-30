export class ApiFailure extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export function forbidden(message = '你没有执行此操作的权限。'): never {
  throw new ApiFailure(403, 'FORBIDDEN', message);
}
export function notFound(entity: string): never {
  throw new ApiFailure(404, 'NOT_FOUND', `${entity}不存在。`);
}
