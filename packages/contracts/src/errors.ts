import { z } from 'zod';

export const errorParamsSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
export const validationIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  code: z.string(),
  params: errorParamsSchema.optional(),
});
export const apiErrorSchema = z.object({
  code: z.string(),
  params: errorParamsSchema.optional(),
  issues: z.array(validationIssueSchema).optional(),
  traceId: z.string(),
});
export type ErrorParams = z.infer<typeof errorParamsSchema>;
export type ValidationIssue = z.infer<typeof validationIssueSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
const customRules = new Set([
  'INVALID_ENTITY_ID',
  'INVALID_CHARACTERS',
  'EMPTY_UPDATE',
  'INVALID_TIME_RANGE',
  'INVALID_SORT',
]);
/** Keep Zod messages and input values out of HTTP and presentation state. */
export function validationIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue): ValidationIssue => {
    const path = issue.path.filter(
      (part): part is string | number => typeof part === 'string' || typeof part === 'number',
    );
    if (issue.code === 'too_small' || issue.code === 'too_big') {
      const prefix =
        issue.origin === 'string' ? 'STRING' : issue.origin === 'array' ? 'ARRAY' : 'VALUE';
      const small = issue.code === 'too_small';
      const limit = small ? issue.minimum : issue.maximum;
      const numeric = typeof limit === 'bigint' ? limit.toString() : limit;
      return {
        path,
        code: `${prefix}_${small ? 'TOO_SHORT' : 'TOO_LONG'}`,
        params: { [small ? 'min' : 'max']: numeric },
      };
    }
    if (issue.code === 'custom') {
      const rule: unknown = issue.params?.rule;
      return {
        path,
        code: typeof rule === 'string' && customRules.has(rule) ? rule : 'INVALID_VALUE',
      };
    }
    const codes: Record<string, string> = {
      invalid_type: 'INVALID_TYPE',
      invalid_format: 'INVALID_FORMAT',
      invalid_value: 'INVALID_VALUE',
      unrecognized_keys: 'UNKNOWN_FIELDS',
      invalid_union: 'INVALID_VALUE',
      not_multiple_of: 'INVALID_VALUE',
    };
    return { path, code: codes[issue.code] ?? 'INVALID_VALUE' };
  });
}
