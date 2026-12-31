import { z } from 'zod';
import { IMPORTANCE, LIMITS } from '../../shared/constants.ts';
import { isDay } from '../../shared/dates.ts';
import { isSafeId } from '../../shared/ids.ts';
import { badRequest } from './errors.ts';

/** Checks a request body and explains the first thing that is wrong with it. */
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue?.path.join('.');
  throw badRequest(field ? `${field}: ${issue?.message}` : (issue?.message ?? 'The request is not valid.'));
}

export const id = z.string().refine(isSafeId, 'is not a valid id');
export const importance = z.enum(IMPORTANCE);
export const title = z.string().trim().min(1, 'cannot be empty').max(LIMITS.title);
export const notes = z.string().max(LIMITS.notes);
export const day = z.string().refine(isDay, 'must be a date like 2027-01-31');
/** As many as someone can select at once. The size limit of a request is the only bound. */
export const ids = z.array(id).min(1);
export const tags = z.array(z.string().max(100)).max(100);
export const timestamp = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'must be a date and time')
  .transform((value) => new Date(value).toISOString());
