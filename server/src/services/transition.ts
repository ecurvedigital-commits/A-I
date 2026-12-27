import type { ClientSession, Model } from 'mongoose';
import type { Transition } from '@pims/shared';
import { conflict, notFound } from '../utils/errors.ts';
import type { Actor } from '../policies/permissions.ts';
import { audit } from './audit.ts';
import type { Id } from '../utils/id.ts';

const words = (s: unknown) => String(s).toLowerCase().replaceAll('_', ' ');

/**
 * The only way a status changes. The allowed "from" statuses are part of the database query,
 * so if two people act at the same moment only the first one succeeds.
 */
export async function applyTransition(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: Model<any>, field: string, id: Id, action: string, rule: Transition<string>,
  actor: Actor, session: ClientSession, extra: { set?: Record<string, unknown>; inc?: Record<string, number> } = {},
) {
  const update: Record<string, unknown> = { $set: { ...extra.set, [field]: rule.to } };
  if (extra.inc) update.$inc = extra.inc;
  const before = await model.findOneAndUpdate({ _id: id, [field]: { $in: rule.from } }, update, { returnDocument: 'before', session }).lean() as Record<string, unknown> | null;
  if (!before) {
    const current = await model.findById(id).session(session).lean() as Record<string, unknown> | null;
    if (!current) throw notFound();
    throw conflict(`This step is not possible, because the status is now "${words(current[field])}".`);
  }
  await audit(actor, action, model.modelName, id, { [field]: before[field] }, { [field]: rule.to, ...extra.set }, session);
}
