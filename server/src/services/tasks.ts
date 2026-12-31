import mongoose, { type ClientSession } from 'mongoose';
import type { z } from 'zod';
import { APPROVED_TOKEN, TASK_TRANSITIONS, type createTaskSchema, type updateTaskSchema } from '@pims/shared';
import { Counter, Project, RegisterItem, Task, Token, User } from '../models/index.ts';
import {
  canDecideTask, canEditTask, isAdmin, isManager, isTaskWorker, itemAccess, openProjectAccess, overseenProjectIds, projectAccess, requireAssigner, requireManager, requireTaskWorker,
  same, taskAccess, workerFilter, type Actor,
} from '../policies/permissions.ts';
import { badRequest, conflict, forbidden } from '../utils/errors.ts';
import { today } from '../utils/dates.ts';
import { withTx } from '../utils/tx.ts';
import { canDeleteTask } from './deletions.ts';
import { audit, notify } from './audit.ts';
import { checkFolder, requireStage } from './folders.ts';
import { folderSequence, issueNumber, nextTaskNo, prepareCounter, TASK_COUNTER, tokenCounter } from './numbering.ts';
import { checkTeam, joinProject } from './taskTeam.ts';
import { checkRows, createTokens, lockTask, requireNoTokens, taskTokens, withProgress, withTokens } from './tokens.ts';
import { applyTransition } from './transition.ts';
import type { Id } from '../utils/id.ts';

const link = (id: Id) => `/tasks/${String(id)}`;
export const isOverdue = (t: { deadline?: string | null; status: string }, on = today()) => Boolean(t.deadline && t.deadline < on && t.status !== 'COMPLETED');
const withFlags = <T extends { deadline?: string | null; status: string }>(t: T) => ({ ...t, overdue: isOverdue(t) });

const withNames = { path: 'ownerId draftsmanIds createdBy projectId', select: 'name code' };

export async function myTasks(actor: Actor) {
  const tasks = await Task.find(workerFilter(actor.id)).populate(withNames).populate('registerItemIds', 'number title entryStatus').sort('deadline createdAt').lean();
  return withProgress(tasks.map(withFlags));
}
export async function projectTasks(actor: Actor, projectId: string) {
  const access = await projectAccess(actor, projectId);
  const filter = access.oversight ? { projectId } : { projectId, ...workerFilter(actor.id) };
  return withProgress((await Task.find(filter).populate(withNames).sort('deadline createdAt').lean()).map(withFlags));
}
/** An administrator or Architect: every task in the projects they oversee. A draftsman: only the tasks assigned to them. */
export async function allTasks(actor: Actor) {
  if (!isManager(actor)) return withTokens(await myTasks(actor));
  const tasks = await Task.find({ projectId: { $in: await overseenProjectIds(actor) } }).populate(withNames).sort('-createdAt').limit(1000).lean();
  return withTokens(await withProgress(tasks.map(withFlags)));
}
export async function getTask(actor: Actor, id: string) {
  const { task } = await taskAccess(actor, id);
  const full = await Task.findById(id).populate(withNames).populate('registerItemIds', 'number title entryStatus').lean();
  const [withCounts] = await withProgress([withFlags(full!)]);
  const leads = isManager(actor);
  return {
    ...withCounts,
    tokens: await taskTokens(actor, task),
    can: {
      own: isTaskWorker(actor, task), decide: canDecideTask(actor, task), edit: canEditTask(actor, task) && (task.status !== 'COMPLETED' || isAdmin(actor)), remove: canDeleteTask(actor),
      addToken: leads || (isTaskWorker(actor, task) && task.status !== 'COMPLETED'), assignTokens: leads,
    },
  };
}

async function checkItems(projectId: Id, ids: string[]) {
  const unique = [...new Set(ids)];
  if ((await RegisterItem.countDocuments({ _id: { $in: unique }, projectId, entryStatus: { $ne: 'CANCELLED' } })) !== unique.length) {
    throw badRequest('Every linked item must be an active entry in the same project.');
  }
  return unique;
}

/** Creates the task with its tokens in one step: either everything is saved or nothing is. */
export async function createTask(actor: Actor, { tokens: rows, ...data }: z.output<typeof createTaskSchema>) {
  requireManager(actor);
  await openProjectAccess(actor, data.projectId);
  if (same(data.ownerId, actor.id) && !data.draftsmanIds.length && !rows.length) {
    throw badRequest('You cannot assign a task to yourself alone, because nobody may accept their own work. Add draftsmen or tokens, or choose another Architect.');
  }
  const tokens = await checkRows(actor, rows, 'Token');
  const { draftsmanIds, joins } = await checkTeam(actor, data.projectId, { ...data, assignees: tokens.map((t) => t.assignedTo) });
  const registerItemIds = await checkItems(data.projectId, data.registerItemIds);
  const folder = await checkFolder(actor, data.projectId, data.folder);
  await requireStage(actor, data.projectId, folder);
  const sequence = folder ? folderSequence(await Project.findById(data.projectId).orFail().lean(), folder) : null;
  if (sequence) await prepareCounter(sequence.key, sequence.start);
  await prepareCounter(TASK_COUNTER, 1);
  return withTx(async (session) => {
    const _id = new mongoose.Types.ObjectId();
    await joinProject(actor, data.projectId, joins, session);
    const taskNo = await nextTaskNo(session);
    const number = sequence ? await issueNumber(actor, sequence, { taskId: _id }, session) : undefined;
    const [task] = await Task.create([{ ...data, _id, taskNo, draftsmanIds, folder, number, registerItemIds, createdBy: actor.id }], { session });
    await audit(actor, 'TASK_ASSIGNED', 'Task', task._id, null, { ...data, taskNo, draftsmanIds, folder, number, registerItemIds }, session);
    await notify(actor, [data.ownerId, ...draftsmanIds], 'TASK', `New task: ${number ?? taskNo} ${data.title}${data.deadline ? ` (due ${data.deadline})` : ''}`, link(task._id), session);
    await Counter.create([{ key: tokenCounter(_id), lastSerial: 0, createdBy: actor.id }], { session });
    await createTokens(actor, task, tokens, session);
    return task.toObject();
  });
}

export async function updateTask(actor: Actor, id: string, data: z.output<typeof updateTaskSchema>) {
  const { task } = await taskAccess(actor, id);
  if (!canEditTask(actor, task)) throw forbidden('Only the Architect who created this task or an administrator can change it.');
  const registerItemIds = await checkItems(task.projectId, data.registerItemIds);
  const ownerId = data.ownerId ?? String(task.ownerId);
  const { draftsmanIds, joins } = await checkTeam(actor, task.projectId, { ownerId, draftsmanIds: data.draftsmanIds ?? task.draftsmanIds }, task);
  await withTx(async (session) => {
    const before = await lockTask(id, session);
    if (before.status === 'COMPLETED' && !isAdmin(actor)) throw conflict('A completed task cannot be changed.');
    if (before.status === 'SUBMITTED' && !same(before.ownerId, ownerId)) throw conflict('This task is waiting to be accepted. Accept or return it before you choose another Architect.');
    const left = await Token.findOne({ taskId: id, status: { $nin: APPROVED_TOKEN }, assignedTo: { $nin: [ownerId, ...draftsmanIds] } }).session(session).lean();
    if (left) throw conflict(`${left.tokenNo} is still open for a person you removed. Give it to somebody else first.`);
    await joinProject(actor, task.projectId, joins, session);
    await Task.updateOne({ _id: id }, { $set: { ...data, ownerId, draftsmanIds, registerItemIds } }, { session });
    const { title, scope, workType, expectedDeliverable, deadline, priority } = before;
    await audit(actor, 'TASK_UPDATED', 'Task', id, { title, scope, workType, expectedDeliverable, deadline, priority, ownerId: before.ownerId, draftsmanIds: before.draftsmanIds, registerItemIds: before.registerItemIds }, { ...data, ownerId, draftsmanIds, registerItemIds }, session);
    await notify(actor, [ownerId, ...draftsmanIds], 'TASK', `Your task "${data.title}" was changed.`, link(id), session);
  });
}

export async function linkItem(actor: Actor, taskId: string, itemId: string) {
  const { task } = await taskAccess(actor, taskId);
  if (!isAdmin(actor)) requireTaskWorker(actor, task);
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
  requireTaskWorker(actor, task);
  await withTx((session) => startTaskInTx(actor, id, session));
}
export async function submitTask(actor: Actor, id: string) {
  const { task } = await taskAccess(actor, id);
  requireTaskWorker(actor, task);
  await withTx(async (session) => {
    await requireNoTokens(id, session);
    await applyTransition(Task, 'status', id, 'TASK_SUBMITTED', TASK_TRANSITIONS.submit, actor, session, { set: { statusReason: '', submittedBy: actor.id } });
    // Nobody accepts their own work, so an administrator does it when the person who assigned the task also did it.
    const deciders = same(task.createdBy, actor.id) ? await User.find({ role: 'ADMIN', active: true }).session(session).distinct('_id') : [task.createdBy];
    await notify(actor, deciders, 'TASK', `${actor.name} finished "${task.title}". Please accept or return it.`, link(id), session);
  });
}
export async function acceptTask(actor: Actor, id: string) {
  const { task } = await taskAccess(actor, id);
  requireAssigner(actor, task);
  await withTx(async (session) => {
    await requireNoTokens(id, session);
    await applyTransition(Task, 'status', id, 'TASK_ACCEPTED', TASK_TRANSITIONS.accept, actor, session, { set: { completedAt: new Date(), blocked: false } });
    await notify(actor, [task.ownerId, ...(task.draftsmanIds ?? [])], 'TASK', `Your task "${task.title}" was accepted.`, link(id), session);
  });
}
export async function returnTask(actor: Actor, id: string, reason: string) {
  const { task } = await taskAccess(actor, id);
  requireAssigner(actor, task);
  await withTx(async (session) => {
    await requireNoTokens(id, session);
    await applyTransition(Task, 'status', id, 'TASK_RETURNED', TASK_TRANSITIONS.return, actor, session, { set: { statusReason: reason } });
    await notify(actor, [task.ownerId, ...(task.draftsmanIds ?? [])], 'TASK', `Your task "${task.title}" was returned: ${reason}`, link(id), session);
  });
}
