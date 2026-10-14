import { validationIssues, type ApiError } from '@halfacre/contracts';

export type AppError = Omit<ApiError, 'traceId'> & { traceId?: string; status?: number };
export class ApplicationError extends Error implements AppError {
  code: string;
  params?: AppError['params'];
  issues?: AppError['issues'];
  traceId?: string;
  status?: number;
  constructor(error: AppError, options?: ErrorOptions) {
    super(error.code, options);
    Object.assign(this, error);
    this.code = error.code;
    this.name = 'ApplicationError';
  }
}
export function normalizeError(error: unknown): AppError {
  if (error instanceof ApplicationError)
    return {
      code: error.code,
      ...(error.params ? { params: error.params } : {}),
      ...(error.issues ? { issues: error.issues } : {}),
      ...(error.traceId ? { traceId: error.traceId } : {}),
      ...(error.status !== undefined ? { status: error.status } : {}),
    };
  return { code: 'REQUEST_FAILED' };
}
export function validationError(error: Parameters<typeof validationIssues>[0]): AppError {
  return { code: 'VALIDATION_FAILED', issues: validationIssues(error) };
}
