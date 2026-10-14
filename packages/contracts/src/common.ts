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
export const instantSchema = z.iso.datetime({ offset: true });
export const utcInstantSchema = z.iso.datetime();
export const successSchema = z.object({ ok: z.literal(true) });
export type Success = z.infer<typeof successSchema>;
export const idParamsSchema = z.object({ id: entityIdSchema });
export const textSchema = z
  .string()
  .trim()
  .refine((value) => !value.includes('\0'), { params: { rule: 'INVALID_CHARACTERS' } });
export const listSearchSchema = textSchema.pipe(z.string().max(200)).optional();
