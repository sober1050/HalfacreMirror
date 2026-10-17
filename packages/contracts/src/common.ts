import { z } from 'zod';

export const MAX_ENTITY_ID = '9223372036854775807';
export const entityIdSchema = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => value.length < 19 || value <= MAX_ENTITY_ID, {
    params: { rule: 'INVALID_ENTITY_ID' },
  })
  .meta({ description: 'Positive decimal ID, at most 9223372036854775807; never a JSON number.' });
export type EntityId = z.infer<typeof entityIdSchema>;
// Date preserves up to milliseconds; do not accept finer instants and silently truncate them.
const millisecondPrecision = /^(?!.*\.\d{4})/;
export const instantSchema = z.iso
  .datetime({ offset: true })
  .regex(millisecondPrecision)
  .meta({ format: 'date-time' });
export const utcInstantSchema = z.iso
  .datetime()
  .regex(millisecondPrecision)
  .meta({ format: 'date-time' });
export const successSchema = z.object({ ok: z.literal(true) });
export type Success = z.infer<typeof successSchema>;
export const idParamsSchema = z.object({ id: entityIdSchema });
export const textSchema = z
  .string()
  .trim()
  .refine((value) => !value.includes('\0'), { params: { rule: 'INVALID_CHARACTERS' } });
export const listSearchSchema = textSchema.max(200).optional();

export const paginationQueryShape = {
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
};

/** Ordered, unique fields from a per-endpoint allowlist; never SQL identifiers from input. */
export function sortQuerySchema(fields: readonly string[]) {
  return z
    .string()
    .max(500)
    .refine(
      (value) => {
        if (!value) return true;
        const rules = value.split(',');
        const seen = new Set<string>();
        return (
          rules.length <= 5 &&
          rules.every((rule) => {
            const [field, direction, extra] = rule.split(':');
            if (
              extra !== undefined ||
              !fields.includes(field) ||
              seen.has(field) ||
              (direction !== 'asc' && direction !== 'desc')
            )
              return false;
            seen.add(field);
            return true;
          })
        );
      },
      { params: { rule: 'INVALID_SORT' } },
    )
    .optional()
    .meta({
      description: `Up to five unique field:asc or field:desc rules, comma-separated in priority order. Fields: ${fields.join(', ')}. Empty restores the endpoint default order.`,
    });
}

/** Only call after the endpoint's sortQuerySchema has validated the query. */
export function parseSort(sort?: string): { field: string; direction: 'asc' | 'desc' }[] {
  return sort
    ? sort.split(',').map((rule) => {
        const [field, direction] = rule.split(':');
        return { field, direction: direction as 'asc' | 'desc' };
      })
    : [];
}

export type PageResult<T> = { items: T[]; total: number; page: number; pageSize: number };
export function pageResultSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().min(1).max(100),
  });
}
