import { DailyReport, Notification } from '../models/index.ts';
import { isManager, type Actor } from '../policies/permissions.ts';
import { today } from '../utils/dates.ts';
import { notFound } from '../utils/errors.ts';
import { myItems, verificationQueue } from './registers.ts';
import { hurdleQueue } from './reports.ts';
import { reviewQueues } from './reviews.ts';
import { myTasks } from './tasks.ts';

export async function myWork(actor: Actor) {
  const tasks = await myTasks(actor);
  const reviews = await reviewQueues(actor);
  const report = await DailyReport.findOne({ userId: actor.id, date: today() }).lean();
  return {
    activeTasks: tasks.filter((t) => t.status === 'ACTIVE'),
    pendingTasks: tasks.filter((t) => t.status === 'PENDING'),
    submittedTasks: tasks.filter((t) => t.status === 'SUBMITTED'),
    submittedReviews: reviews.submitted.filter((r) => r.outcome === 'OPEN'),
    toReview: reviews.toReview, standards: reviews.standards,
    registers: await myItems(actor),
    today: { date: today(), status: report?.status ?? 'NOT_STARTED' },
    toVerify: isManager(actor) ? (await verificationQueue(actor)).length : 0,
    hurdles: isManager(actor) ? (await hurdleQueue(actor)).length : 0,
  };
}

// --- Inbox ---
export async function inbox(actor: Actor) {
  return {
    unread: await Notification.countDocuments({ userId: actor.id, readAt: null }),
    items: await Notification.find({ userId: actor.id }).sort('-createdAt').limit(100).lean(),
  };
}
export async function markRead(actor: Actor, id: string) {
  const done = await Notification.updateOne({ _id: id, userId: actor.id }, { $set: { readAt: new Date() } });
  if (!done.matchedCount) throw notFound('Notification');
}
export const markAllRead = (actor: Actor) => Notification.updateMany({ userId: actor.id, readAt: null }, { $set: { readAt: new Date() } });
