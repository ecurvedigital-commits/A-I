import type { ClientSession } from 'mongoose';
import type { Id } from '../utils/id.ts';
import { AuditLog, Notification } from '../models/index.ts';
import type { Actor } from '../policies/permissions.ts';

export async function audit(
  actor: Actor | null, action: string, entity: string, entityId: Id, before: unknown, after: unknown, session?: ClientSession,
) {
  const userId = actor?.id ?? null;
  await AuditLog.insertMany([{ userId, createdBy: userId, action, entity, entityId, before, after }], { session });
}

export async function notify(
  actor: Actor | null, userIds: unknown[], type: string, message: string, link: string, session?: ClientSession,
) {
  const unique = [...new Set(userIds.filter(Boolean).map(String))].filter((id) => id !== actor?.id);
  if (!unique.length) return;
  await Notification.insertMany(unique.map((userId) => ({ userId, type, message, link, createdBy: actor?.id ?? null })), { session });
}
