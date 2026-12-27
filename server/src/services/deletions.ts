import type { ClientSession } from 'mongoose';
import {
  Annotation, Counter, FileRef, IssuedNumber, Notification, Project, ProjectMember, RegisterItem, ReportEntry, Review, Revision, Task, Transmittal,
} from '../models/index.ts';
import { isAdmin, itemAccess, requireAdmin, same, taskAccess, type Actor } from '../policies/permissions.ts';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';
import { deleteLockedCopy } from './files.ts';

/*
 * Deleting is for mistakes and test data. Work that is part of the permanent record cannot be deleted:
 * hours in daily reports, reviews of a single entry, and issued transmittals.
 * Nothing on the file server is touched, and used numbers stay on record so they are never given out again.
 */
export const canDeleteTask = (actor: Actor, task: { createdBy?: unknown }) => isAdmin(actor) || same(task.createdBy, actor.id);
export const canDeleteItem = (actor: Actor, item: { createdBy?: unknown; entryStatus: string }) =>
  isAdmin(actor) || (same(item.createdBy, actor.id) && (item.entryStatus === 'PROVISIONAL' || item.entryStatus === 'RETURNED'));

const removeMessages = (links: string[], session: ClientSession) => Notification.deleteMany({ link: { $in: links } }, { session });

export async function deleteTask(actor: Actor, id: string) {
  const { task } = await taskAccess(actor, id);
  if (!canDeleteTask(actor, task)) throw forbidden('Only the person who assigned this task or an administrator can delete it.');
  await withTx(async (session) => {
    if (await ReportEntry.exists({ taskId: id }).session(session)) throw conflict('This task is on a daily report, so it cannot be deleted. The reported hours would be lost.');
    const before = await Task.findByIdAndDelete(id, { session }).lean();
    if (!before) throw notFound('Task');
    await IssuedNumber.updateMany({ taskId: id, status: 'ACTIVE' }, { $set: { status: 'CANCELLED' } }, { session });
    await removeMessages([`/tasks/${id}`], session);
    await audit(actor, 'TASK_DELETED', 'Task', id, before, null, session);
  });
}

export async function deleteItem(actor: Actor, id: string) {
  const { item } = await itemAccess(actor, id);
  if (!canDeleteItem(actor, item)) throw forbidden('Only an administrator can delete this entry.');
  await withTx(async (session) => {
    if (await Review.exists({ registerItemId: id }).session(session)) throw conflict('This entry was already sent for review, so it cannot be deleted. Cancel it instead.');
    if (await ReportEntry.exists({ registerItemId: id }).session(session)) throw conflict('This entry is on a daily report, so it cannot be deleted. Cancel it instead.');
    const before = await RegisterItem.findByIdAndDelete(id, { session }).lean();
    if (!before) throw notFound('Register item');
    await Revision.deleteMany({ registerItemId: id }, { session });
    await FileRef.deleteMany({ registerItemId: id }, { session });
    await Task.updateMany({ registerItemIds: id }, { $pull: { registerItemIds: id } }, { session });
    await IssuedNumber.updateMany({ registerItemId: id, status: 'ACTIVE' }, { $set: { status: 'CANCELLED' } }, { session });
    await removeMessages([`/items/${id}`], session);
    await audit(actor, 'REGISTER_DELETED', 'RegisterItem', id, before, null, session);
  });
}

/** Deletes a project with its tasks, register entries, reviews and draft transmittals. The code must be typed as a check. */
export async function deleteProject(actor: Actor, id: string, typedCode: string) {
  requireAdmin(actor);
  const reviewIds = await withTx(async (session) => {
    const project = await Project.findById(id).session(session).lean();
    if (!project) throw notFound('Project');
    if (typedCode.trim().toUpperCase() !== project.code) throw badRequest(`Type the project code ${project.code} to delete this project.`);
    if (await Transmittal.exists({ projectId: id, status: 'ISSUED' }).session(session)) {
      throw conflict('This project has issued transmittals, so it cannot be deleted. Set its status to Closed instead.');
    }
    const tasks = await Task.find({ projectId: id }).session(session).distinct('_id');
    if (await ReportEntry.exists({ taskId: { $in: tasks } }).session(session)) {
      throw conflict('Hours were reported on this project, so it cannot be deleted. Set its status to Closed instead.');
    }
    const items = await RegisterItem.find({ projectId: id }).session(session).distinct('_id');
    const reviews = await Review.find({ projectId: id }).session(session).distinct('_id');
    const transmittals = await Transmittal.find({ projectId: id }).session(session).distinct('_id');

    await Annotation.deleteMany({ reviewId: { $in: reviews } }, { session });
    await Review.deleteMany({ projectId: id }, { session });
    await FileRef.deleteMany({ registerItemId: { $in: items } }, { session });
    await Revision.deleteMany({ registerItemId: { $in: items } }, { session });
    await RegisterItem.deleteMany({ projectId: id }, { session });
    await IssuedNumber.updateMany({ $or: [{ registerItemId: { $in: items } }, { taskId: { $in: tasks } }], status: 'ACTIVE' }, { $set: { status: 'CANCELLED' } }, { session });
    await Counter.deleteMany({ key: { $regex: `^${id}(:|$)` } }, { session });
    await Task.deleteMany({ projectId: id }, { session });
    await Transmittal.deleteMany({ projectId: id }, { session });
    await ProjectMember.deleteMany({ projectId: id }, { session });
    await Project.deleteOne({ _id: id }, { session });
    const links = (page: string, ids: unknown[]) => ids.map((x) => `/${page}/${String(x)}`);
    await removeMessages([...links('tasks', tasks), ...links('items', items), ...links('reviews', reviews), ...links('transmittals', transmittals)], session);
    const { code, name, folderPath } = project;
    await audit(actor, 'PROJECT_DELETED', 'Project', id, { code, name, folderPath, tasks: tasks.length, registerItems: items.length, reviews: reviews.length }, null, session);
    return reviews;
  });
  for (const reviewId of reviewIds) await deleteLockedCopy(reviewId);
}
