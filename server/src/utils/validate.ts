import type { Request } from 'express';
import type { z } from 'zod';
import { objectId } from '@pims/shared';
import { badRequest } from './errors.ts';

export function body<T extends z.ZodType>(req: Request, schema: T): z.output<T> {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw badRequest(details[0]?.message ?? 'Please check the form.', details);
  }
  return result.data;
}
export function id(value: unknown): string {
  const result = objectId.safeParse(value);
  if (!result.success) throw badRequest('The record id is not valid.');
  return result.data;
}
export const queryText = (value: unknown): string => (typeof value === 'string' ? value : '');
