import type { ClientSession } from 'mongoose';
import { APPROVED_TOKEN } from '@pims/shared';
import {
  Annotation, Counter, FileRef, IssuedNumber, Notification, Project, ProjectMember, RegisterItem, ReportEntry, Review, Revision, Task, Token, Transmittal, User,
} from '../models/index.ts';
import { isAdmin, itemAccess, requireAdmin, same, taskAccess, type Actor } from '../policies/permissions.ts';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';
import { deleteLockedCopy } from './files.ts';
import { tokenCounter } from './numbering.ts';
import { lockTask, syncTask, tokenAccess } from './tokens.ts';
import { removeImagesOf } from './workDone.ts';

/*
 * Deleting is for mistakes and test data. Work that is part of the permanent record cannot be deleted:
 * hours in daily reports, reviews of a single entry, and issued transmittals.
 * Nothing on the file server is touched, and used numbers stay on record so they are never given out again.
 */
export const canDeleteTask = isAdmin;
export const canDeleteItem = (actor: Actor, item: { createdBy?: unknown; entryStatus: string }) =>
  isAdmin(actor) || (same(item.createdBy, actor.id) && (item.entryStatus === 'PROVISIONAL' || item.entryStatus === 'RETURNED'));

const removeMessages = (links: string[], session: ClientSession) => Notification.deleteMany({ link: { $in: links } }, { session });

export async function deleteTask(actor: Actor, id: string) {
  await taskAccess(actor, id);
  if (!canDeleteTask(actor)) throw forbidden('Only an administrator can delete a task.');
  const tokenIds = await withTx(async (session) => {
    if (await ReportEntry.exists({ taskId: id }).session(session)) throw conflict('This task is on a daily report, so it cannot be deleted. The reported hours would be lost.');
    const before = await Task.findByIdAndDelete(id, { session }).lean();
    if (!before) throw notFound('Task');
    const tokens = await Token.find({ taskId: id }).session(session).lean();
    await Token.deleteMany({ taskId: id }, { session });
    await Counter.deleteOne({ key: tokenCounter(id) }, { session });
    await IssuedNumber.updateMany({ taskId: id, status: 'ACTIVE' }, { $set: { status: 'CANCELLED' } }, { session });
    await removeMessages([`/tasks/${id}`], session);
    await audit(actor, 'TASK_DELETED', 'Task', id, { ...before, tokens }, null, session);
    return tokens.map((t) => t._id);
  });
  await removeImagesOf(tokenIds);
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
  const { reviewIds, tokenIds } = await withTx(async (session) => {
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
    const tokens = await Token.find({ taskId: { $in: tasks } }).session(session).distinct('_id');
    await Token.deleteMany({ taskId: { $in: tasks } }, { session });
    await Counter.deleteMany({ key: { $in: tasks.map(tokenCounter) } }, { session });
    await Task.deleteMany({ projectId: id }, { session });
    await Transmittal.deleteMany({ projectId: id }, { session });
    await ProjectMember.deleteMany({ projectId: id }, { session });
    await Project.deleteOne({ _id: id }, { session });
    const links = (page: string, ids: unknown[]) => ids.map((x) => `/${page}/${String(x)}`);
    await removeMessages([...links('tasks', tasks), ...links('items', items), ...links('reviews', reviews), ...links('transmittals', transmittals)], session);
    const { code, name, folderPath } = project;
    await audit(actor, 'PROJECT_DELETED', 'Project', id, { code, name, folderPath, tasks: tasks.length, registerItems: items.length, reviews: reviews.length }, null, session);
    return { reviewIds: reviews, tokenIds: tokens };
  });
  for (const reviewId of reviewIds) await deleteLockedCopy(reviewId);
  await removeImagesOf(tokenIds);
}

/**
 * Deletes an account: the person cannot log in, leaves every project, and the username is free again.
 * The record itself stays hidden in the database, so finished work, reports and the audit log keep the name.
 */
export async function deleteUser(actor: Actor, id: string) {
  requireAdmin(actor);
  if (same(actor.id, id)) throw badRequest('You cannot delete your own account.');
  await withTx(async (session) => {
    const before = await User.findOneAndUpdate({ _id: id, deletedAt: null }, { $set: { deletedAt: new Date(), active: false, username: `~deleted-${id}` } }, { session }).lean();
    if (!before) throw notFound('User');
    const token = await Token.findOne({ assignedTo: id, status: { $nin: APPROVED_TOKEN } }).session(session).lean();
    if (token) throw conflict(`${before.name} still has the open token ${token.tokenNo}. Finish it or give it to somebody else first.`);
    const task = await Task.findOne({ $or: [{ ownerId: id }, { draftsmanIds: id }, { createdBy: id }], status: { $ne: 'COMPLETED' } }).session(session).lean();
    if (task) throw conflict(`${before.name} is still responsible for the open task ${task.taskNo ?? ''} "${task.title}". Finish it or give it to somebody else first.`);
    if (await Review.exists({ reviewerId: id, outcome: 'OPEN' }).session(session)) throw conflict(`${before.name} still has an open review. Finish it or give it to another reviewer first.`);
    const projectIds = await ProjectMember.find({ userId: id }).session(session).distinct('projectId');
    await ProjectMember.deleteMany({ userId: id }, { session });
    await Notification.deleteMany({ userId: id }, { session });
    const { name, username, role, active } = before;
    await audit(actor, 'USER_DELETED', 'User', id, { name, username, role, active, projectIds }, null, session);
  });
}

/** The number stays used: the counter never goes back. */
export async function deleteToken(actor: Actor, id: string) {
  requireAdmin(actor);
  const { task } = await tokenAccess(actor, id);
  await withTx(async (session) => {
    await lockTask(task._id, session);
    const before = await Token.findByIdAndDelete(id, { session }).lean();
    if (!before) throw notFound('Token');
    await audit(actor, 'TOKEN_DELETED', 'Token', id, before, null, session);
    await syncTask(actor, task._id, session);
  });
  await removeImagesOf([id]);
}
