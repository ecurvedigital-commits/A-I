import mongoose, { type ClientSession } from 'mongoose';
import type { z } from 'zod';
import { TASK_TRANSITIONS, type createTaskSchema, type updateTaskSchema } from '@pims/shared';
import { Project, ProjectMember, RegisterItem, Task, User } from '../models/index.ts';
import {
  canDecideTask, isAdmin, itemAccess, openProjectAccess, overseenProjectIds, projectAccess, requireAssigner, requireManager, requireTaskOwner, same, taskAccess, type Actor,
} from '../policies/permissions.ts';
import { badRequest, conflict } from '../utils/errors.ts';
import { today } from '../utils/dates.ts';
import { withTx } from '../utils/tx.ts';
import { canDeleteTask } from './deletions.ts';
import { audit, notify } from './audit.ts';
import { checkFolder } from './folders.ts';
import { folderSequence, issueNumber, prepareCounter } from './numbering.ts';
import { applyTransition } from './transition.ts';
import type { Id } from '../utils/id.ts';

const link = (id: Id) => `/tasks/${String(id)}`;
export const isOverdue = (t: { deadline?: string | null; status: string }, on = today()) => Boolean(t.deadline && t.deadline < on && t.status !== 'COMPLETED');
const withFlags = <T extends { deadline?: string | null; status: string }>(t: T) => ({ ...t, overdue: isOverdue(t) });

const withNames = { path: 'ownerId createdBy projectId', select: 'name code' };

export async function myTasks(actor: Actor) {
  const tasks = await Task.find({ ownerId: actor.id }).populate(withNames).populate('registerItemIds', 'number title entryStatus').sort('deadline createdAt').lean();
  return tasks.map(withFlags);
}
export async function projectTasks(actor: Actor, projectId: string) {
  const access = await projectAccess(actor, projectId);
  const filter = access.oversight ? { projectId } : { projectId, ownerId: actor.id };
  return (await Task.find(filter).populate(withNames).sort('deadline createdAt').lean()).map(withFlags);
}
/** Every task in all projects this person oversees. */
export async function allTasks(actor: Actor) {
  const tasks = await Task.find({ projectId: { $in: await overseenProjectIds(actor) } }).populate(withNames).sort('-createdAt').limit(1000).lean();
  return tasks.map(withFlags);
}
export async function getTask(actor: Actor, id: string) {
  const { task } = await taskAccess(actor, id);
  const full = await Task.findById(id).populate(withNames).populate('registerItemIds', 'number title entryStatus').lean();
  return {
    ...withFlags(full!),
    can: { own: same(task.ownerId, actor.id), decide: canDecideTask(actor, task), remove: canDeleteTask(actor, task) },
  };
}

async function checkItems(projectId: Id, ids: string[]) {
  const unique = [...new Set(ids)];
  if ((await RegisterItem.countDocuments({ _id: { $in: unique }, projectId, entryStatus: { $ne: 'CANCELLED' } })) !== unique.length) {
    throw badRequest('Every linked item must be an active entry in the same project.');
  }
  return unique;
}

export async function createTask(actor: Actor, data: z.output<typeof createTaskSchema>) {
  requireManager(actor);
  await openProjectAccess(actor, data.projectId);
  if (same(data.ownerId, actor.id)) throw badRequest('You cannot assign a task to yourself, because nobody may accept their own work. Ask another Senior Architect or administrator.');
  const [member, owner] = [await ProjectMember.exists({ projectId: data.projectId, userId: data.ownerId }), await User.findById(data.ownerId).lean()];
  const joins = !member && owner?.role !== 'ADMIN'; // administrators work in every project without being members
  if (!owner?.active || (joins && !isAdmin(actor))) throw badRequest('Choose an active member of this project.');
  const registerItemIds = await checkItems(data.projectId, data.registerItemIds);
  const folder = await checkFolder(actor, data.projectId, data.folder);
  const sequence = folder ? folderSequence(await Project.findById(data.projectId).orFail().lean(), folder) : null;
  if (sequence) await prepareCounter(sequence.key, sequence.start);
  return withTx(async (session) => {
    const _id = new mongoose.Types.ObjectId();
    if (joins) {
      // The person needs access to do the task. More rights are given on the Project members page.
      const flags = { canCreateRegister: true };
      await ProjectMember.updateOne({ projectId: data.projectId, userId: data.ownerId }, { $setOnInsert: { flags, createdBy: actor.id } }, { upsert: true, session });
      await audit(actor, 'MEMBER_SAVED', 'Project', data.projectId, null, { userId: data.ownerId, flags }, session);
    }
    const number = sequence ? await issueNumber(actor, sequence, { taskId: _id }, session) : undefined;
    const [task] = await Task.create([{ ...data, _id, folder, number, registerItemIds, createdBy: actor.id }], { session });
    await audit(actor, 'TASK_ASSIGNED', 'Task', task._id, null, { ...data, folder, number, registerItemIds }, session);
    await notify(actor, [data.ownerId], 'TASK', `New task: ${number ? `${number} ` : ''}${data.title}${data.deadline ? ` (due ${data.deadline})` : ''}`, link(task._id), session);
    return task.toObject();
  });
}

export async function updateTask(actor: Actor, id: string, data: z.output<typeof updateTaskSchema>) {
  const { task } = await taskAccess(actor, id);
  requireAssigner(actor, task);
  const registerItemIds = await checkItems(task.projectId, data.registerItemIds);
  await withTx(async (session) => {
    const before = await Task.findOneAndUpdate({ _id: id, status: { $ne: 'COMPLETED' } }, { $set: { ...data, registerItemIds } }, { session }).lean();
    if (!before) throw conflict('A completed task cannot be changed.');
    const { title, scope, workType, expectedDeliverable, deadline } = before;
    await audit(actor, 'TASK_UPDATED', 'Task', id, { title, scope, workType, expectedDeliverable, deadline, registerItemIds: before.registerItemIds }, { ...data, registerItemIds }, session);
    await notify(actor, [task.ownerId], 'TASK', `Your task "${data.title}" was changed.`, link(id), session);
  });
}

export async function linkItem(actor: Actor, taskId: string, itemId: string) {
  const { task } = await taskAccess(actor, taskId);
  if (!isAdmin(actor)) requireTaskOwner(actor, task);
  const { item } = await itemAccess(actor, itemId);
  if (!same(item.projectId, task.projectId) || item.entryStatus === 'CANCELLED') throw badRequest('Choose an active entry in the same project.');
  await withTx(async (session) => {
    const result = await Task.updateOne({ _id: taskId, status: { $ne: 'COMPLETED' } }, { $addToSet: { registerItemIds: itemId } }, { session });
    if (!result.matchedCount) throw conflict('A completed task cannot be changed.');
    await audit(actor, 'TASK_ITEM_LINKED', 'Task', taskId, null, { registerItemId: itemId }, session);
  });
}

export async function startTaskInTx(actor: Actor, id: Id, session: ClientSession) {
  await applyTransition(Task, 'status', id, 'TASK_STARTED', TASK_TRANSITIONS.start, actor, session, { set: { startedAt: new Date() } });
}
export async function startTask(actor: Actor, id: string) {
  const { task } = await taskAccess(actor, id);
  requireTaskOwner(actor, task);
  await withTx((session) => startTaskInTx(actor, id, session));
}
export async function submitTask(actor: Actor, id: string) {
  const { task } = await taskAccess(actor, id);
  requireTaskOwner(actor, task);
  await withTx(async (session) => {
    await applyTransition(Task, 'status', id, 'TASK_SUBMITTED', TASK_TRANSITIONS.submit, actor, session, { set: { statusReason: '' } });
    await notify(actor, [task.createdBy], 'TASK', `${actor.name} finished "${task.title}". Please accept or return it.`, link(id), session);
  });
}
export async function acceptTask(actor: Actor, id: string) {
  const { task } = await taskAccess(actor, id);
  requireAssigner(actor, task);
  await withTx(async (session) => {
    await applyTransition(Task, 'status', id, 'TASK_ACCEPTED', TASK_TRANSITIONS.accept, actor, session, { set: { completedAt: new Date(), blocked: false } });
    await notify(actor, [task.ownerId], 'TASK', `Your task "${task.title}" was accepted.`, link(id), session);
  });
}
export async function returnTask(actor: Actor, id: string, reason: string) {
  const { task } = await taskAccess(actor, id);
  requireAssigner(actor, task);
  await withTx(async (session) => {
    await applyTransition(Task, 'status', id, 'TASK_RETURNED', TASK_TRANSITIONS.return, actor, session, { set: { statusReason: reason } });
    await notify(actor, [task.ownerId], 'TASK', `Your task "${task.title}" was returned: ${reason}`, link(id), session);
  });
}
