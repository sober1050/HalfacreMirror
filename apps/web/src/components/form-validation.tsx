import type { FormRule } from 'antd';
import { validationError } from '../common/errors';
import { ErrorContent } from './ErrorContent';

type FieldSchema = {
  safeParse: (
    value: unknown,
  ) => { success: true } | { success: false; error: Parameters<typeof validationError>[0] };
};

/** Reuse contract rules; translate the machine error when Ant renders it. */
export function contractRule(schema: FieldSchema, required = false): FormRule {
  return {
    required,
    validator: (_rule, value: unknown) => {
      let parsed = schema.safeParse(value);
      // Preserve nullable/default contracts; empty text still gets the string rule's error.
      if (!parsed.success && value == null) parsed = schema.safeParse('');
      return parsed.success
        ? Promise.resolve()
        : Promise.reject(<ErrorContent error={validationError(parsed.error)} />);
    },
  };
}
