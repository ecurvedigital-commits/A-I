import type { ClientSession } from 'mongoose';
import type { z } from 'zod';
import { APPROVED_TOKEN, isApprovedToken, isHandedIn, shortTokenNo, TASK_TRANSITIONS, TOKEN_TRANSITIONS, type addTokenSchema, type editTokensSchema, type tokenSchema, type tokenSheetSchema } from '@pims/shared';
import { AuditLog, Code, Counter, ProjectMember, Task, Token, User } from '../models/index.ts';
import {
  canCompleteToken, canDecideToken, isAdmin, isTaskWorker, requireCompleter, isManager, openProjectAccess, overseenProjectIds, requireManager, requireTaskWorker, same, taskAccess, workerFilter, type Actor,
} from '../policies/permissions.ts';
import { today } from '../utils/dates.ts';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.ts';
import { dateOnly } from '@pims/shared';
import { withTx } from '../utils/tx.ts';
import type { Id } from '../utils/id.ts';
import { audit, notify } from './audit.ts';
import { listColumns, withoutHidden } from './columns.ts';
import { nextTokenNo, prepareCounter, tokenCounter } from './numbering.ts';
import { checkTeam, joinProject } from './taskTeam.ts';
import { applyTransition } from './transition.ts';

type TokenInput = z.output<typeof tokenSchema>;
type Sheet = z.output<typeof tokenSheetSchema>;
type SheetCodes = Partial<Omit<Sheet['rows'][number], 'taskId' | 'title' | 'dueDate' | 'assignedTo'>>;
type TokenChange = z.output<typeof editTokensSchema>['rows'][number];
const link = (taskId: Id) => `/tasks/${String(taskId)}`;

// --- Progress ---
/** Adds { approved, total } to each task. A task without tokens has a total of 0. */
export async function withProgress<T extends { _id: Id }>(tasks: T[]) {
  const counts = await Token.aggregate<{ _id: Id; total: number; approved: number }>([
    { $match: { taskId: { $in: tasks.map((t) => t._id) } } },
    { $group: { _id: '$taskId', total: { $sum: 1 }, approved: { $sum: { $cond: [{ $in: ['$status', APPROVED_TOKEN] }, 1, 0] } } } },
  ]);
  const byTask = new Map(counts.map((c) => [String(c._id), { approved: c.approved, total: c.total }]));
  return tasks.map((t) => ({ ...t, progress: byTask.get(String(t._id)) ?? { approved: 0, total: 0 } }));
}

/**
 * Must be the first step of every token change. All changes of one task then run one after the other,
 * so two people approving the last two tokens at the same moment still complete the task.
 */
export async function lockTask(taskId: Id, session: ClientSession) {
  const task = await Task.findByIdAndUpdate(taskId, { $inc: { tokenVersion: 1 } }, { returnDocument: 'after', session }).lean();
  if (!task) throw notFound('Task');
  return task;
}
/** The status of a task with tokens follows from them: completed only when every token is marked completed.
 * Approved tokens alone leave the task open, but do not reopen a task that was completed before. */
export async function syncTask(actor: Actor, taskId: Id, session: ClientSession) {
  const statuses = (await Token.find({ taskId }).select('status').session(session).lean()).map((t) => t.status);
  if (!statuses.length) return;
  const task = await Task.findById(taskId).session(session).orFail().lean();
  const approved = statuses.every(isApprovedToken);
  if (statuses.every((s) => s === 'COMPLETED')) {
    if (task.status !== 'COMPLETED') {
      await applyTransition(Task, 'status', taskId, 'TASK_COMPLETED', TASK_TRANSITIONS.tokensCompleted, actor, session, { set: { completedAt: new Date(), blocked: false } });
    }
  } else if ((task.status === 'COMPLETED' && !approved) || task.status === 'SUBMITTED' || (task.status === 'PENDING' && statuses.some((s) => s !== 'PENDING'))) {
    await applyTransition(Task, 'status', taskId, task.status === 'COMPLETED' ? 'TASK_REOPENED' : 'TASK_STARTED', TASK_TRANSITIONS.tokensOpen, actor, session,
      { set: { startedAt: task.startedAt ?? new Date(), completedAt: null } });
  }
}
/** The last step of a task: once every token is approved, a draftsman of the task completes them all, and the task with them. */
export async function completeTask(actor: Actor, taskId: string) {
  const { task } = await taskAccess(actor, taskId);
  requireCompleter(actor.role === 'DRAFTSMAN' && isTaskWorker(actor, task));
  await withTx(async (session) => {
    const current = await lockTask(taskId, session);
    if (current.status === 'COMPLETED') throw conflict('This task is already completed.');
    const tokens = await Token.find({ taskId }).session(session).lean();
    if (!tokens.length || !tokens.every((t) => isApprovedToken(t.status))) throw conflict('Every token must be approved before the task can be completed.');
    for (const t of tokens.filter((x) => x.status === 'APPROVED')) await applyTransition(Token, 'status', t._id, 'TOKEN_COMPLETED', TOKEN_TRANSITIONS.complete, actor, session);
    await syncTask(actor, taskId, session);
    await notify(actor, [task.ownerId, task.createdBy, ...(task.draftsmanIds ?? [])], 'TASK', `The task "${task.title}" is completed.`, link(taskId), session);
  });
}
/** Submitting, accepting and returning a whole task is only for tasks without tokens. */
export async function requireNoTokens(taskId: Id, session: ClientSession) {
  if (await Token.exists({ taskId }).session(session)) throw conflict('This task has tokens, so its status follows from them.');
}

/** A draftsman can correct their own token until it is approved. For everybody else, handed-in work is approved or sent back, not changed. Only an administrator can still correct it; the audit log keeps the old values. */
const canEdit = (actor: Actor, t: { status: string; assignedTo: unknown }) => isAdmin(actor) || (isManager(actor) ? !isHandedIn(t.status) : same(t.assignedTo, actor.id) && !isApprovedToken(t.status));
/** What the person who assigned the work has filled in here is not changed by the draftsman. */
const ASSIGNED = ['title', 'description', 'dueDate', 'priority'] as const;

// --- Reading ---
/** Adds what this person may do with each token. Only for tokens in projects the person may see. */
function withRights<T extends { assignedTo: unknown; createdBy?: unknown; status: string; dueDate?: string | null }>(actor: Actor, tokens: T[]) {
  return tokens.map((t) => {
    const assignedTo = (t.assignedTo as unknown as { _id: Id } | null)?._id;
    const mine = same(assignedTo, actor.id);
    return {
      ...t, overdue: isLate(t), own: same((t.createdBy as { _id?: Id } | null)?._id ?? t.createdBy, actor.id),
      can: {
        start: mine && (t.status === 'PENDING' || t.status === 'REWORK'), submit: mine && t.status === 'IN_PROGRESS',
        decide: t.status === 'SUBMITTED' && canDecideToken(actor, { assignedTo }), complete: t.status === 'APPROVED' && canCompleteToken(actor, { assignedTo }),
        edit: canEdit(actor, { status: t.status, assignedTo }), remove: isAdmin(actor),
      },
    };
  });
}
export async function taskTokens(actor: Actor, task: { _id: Id; projectId: unknown; createdBy?: unknown }) {
  const tokens = withRights(actor, await Token.find({ taskId: task._id }).populate('assignedTo createdBy', 'name').sort('createdAt tokenNo').lean());
  const approval = await approvalsIn([task]);
  return withoutHidden(actor, tokens.map((t) => ({ ...t, ...approval.get(String(t._id)) })));
}
/** Who approved each token of these tasks, or who can. */
async function approvalsIn(tasks: { _id: Id; projectId: unknown; createdBy?: unknown }[]) {
  const listed = await withTokens(tasks);
  return new Map(listed.flatMap((task) => task.tokens).map(({ _id, approvedBy, approvedAt, approvers }) => [String(_id), { approvedBy, approvedAt, approvers }]));
}
/** Adds the tokens to each task, with the person who approved each one or, before that, the people who can (the same ones askForDecision tells). */
export async function withTokens<T extends { _id: Id; projectId: unknown; createdBy?: unknown }>(tasks: T[]) {
  const idOf = (x: unknown) => String((x as { _id?: Id } | null)?._id ?? x);
  const tokens = await Token.find({ taskId: { $in: tasks.map((t) => t._id) } }).select('tokenNo taskId title status dueDate assignedTo').populate('assignedTo', 'name').sort('createdAt tokenNo').lean();
  const [approvals, members, leads] = await Promise.all([
    AuditLog.find({ entity: 'Token', entityId: { $in: tokens.filter((t) => isApprovedToken(t.status)).map((t) => t._id) }, action: 'TOKEN_APPROVED' }).select('entityId userId at').populate('userId', 'name').sort('at').lean(),
    ProjectMember.find({ projectId: { $in: [...new Set(tasks.map((t) => idOf(t.projectId)))] } }).select('projectId userId').lean(),
    User.find({ active: true, role: { $in: ['ARCHITECT', 'ADMIN'] } }).select('name role').sort('name').lean(),
  ]);
  const approvalOf = new Map(approvals.map((a) => [String(a.entityId), a])); // the latest one wins
  const inProject = new Set(members.map((m) => `${String(m.projectId)} ${String(m.userId)}`));
  const byTask = new Map<string, typeof tokens>();
  for (const t of tokens) byTask.set(String(t.taskId), [...(byTask.get(String(t.taskId)) ?? []), t]);
  return tasks.map((task) => {
    const deciders = leads.filter((u) => (u.role === 'ADMIN' ? idOf(task.createdBy) === String(u._id) : inProject.has(`${idOf(task.projectId)} ${String(u._id)}`)));
    return {
      ...task,
      tokens: (byTask.get(String(task._id)) ?? []).map((t) => {
        const others = (list: typeof leads) => list.filter((u) => String(u._id) !== idOf(t.assignedTo));
        const able = others(deciders).length ? others(deciders) : others(leads.filter((u) => u.role === 'ADMIN'));
        const approval = approvalOf.get(String(t._id));
        return { ...t, overdue: isLate(t), approvedBy: approval?.userId ?? null, approvedAt: approval?.at ?? null, approvers: isApprovedToken(t.status) ? [] : able.map((u) => u.name) };
      }),
    };
  });
}
const inTask = { path: 'taskId', select: 'taskNo title projectId', populate: { path: 'projectId', select: 'code name' } };
/** For Architects and administrators: every token in the projects they oversee. */
export async function projectTokens(actor: Actor) {
  const taskIds = await Task.find({ projectId: { $in: await overseenProjectIds(actor) } }).distinct('_id');
  return withoutHidden(actor, withRights(actor, await Token.find({ taskId: { $in: taskIds } }).populate('assignedTo', 'name').populate(inTask).sort('-createdAt').limit(1000).lean()));
}
const isLate = (t: { dueDate?: string | null; status: string }) => Boolean(t.dueDate && t.dueDate < today() && !isApprovedToken(t.status));
export async function myTokens(actor: Actor) {
  const tokens = await Token.find({ assignedTo: actor.id }).populate(inTask).sort('dueDate createdAt').lean();
  const approval = await approvalsIn(await Task.find({ _id: { $in: await Token.find({ assignedTo: actor.id }).distinct('taskId') } }).select('projectId createdBy').lean());
  return withoutHidden(actor, tokens.map((t) => ({ ...t, ...approval.get(String(t._id)), overdue: isLate(t), own: same(t.createdBy, actor.id), can: { edit: canEdit(actor, t), start: t.status === 'PENDING' || t.status === 'REWORK', submit: t.status === 'IN_PROGRESS', complete: t.status === 'APPROVED' && canCompleteToken(actor, t) } })));
}

// --- Creating ---
/** Gives each token the next number of its task. The numbers come from the server, never from the form. */
export async function createTokens(actor: Actor, task: { _id: Id; taskNo?: string | null; title: string }, inputs: (TokenInput & SheetCodes)[], session: ClientSession) {
  const created = [];
  for (const { title: given, description, assignedTo, dueDate, tokenType, priority, domainCode, disciplineCode, deliverableCode, custom } of inputs) {
    const codes = Object.fromEntries(Object.entries({ tokenType, priority, domainCode, disciplineCode, deliverableCode, custom }).filter(([, v]) => v !== undefined));
    const tokenNo = await nextTokenNo(task, session);
    const title = given || shortTokenNo(tokenNo);
    const [token] = await Token.create([{ tokenNo, taskId: task._id, title, description, ...codes, assignedTo, dueDate, createdBy: actor.id }], { session });
    await audit(actor, 'TOKEN_CREATED', 'Token', token._id, null, { tokenNo, title, description, ...codes, assignedTo, dueDate }, session);
    await notify(actor, [assignedTo], 'TOKEN', `New token ${tokenNo}: ${title}${dueDate ? ` (due ${dueDate})` : ''}`, link(task._id), session);
    created.push(token.toObject());
  }
  return created;
}
export async function addToken(actor: Actor, taskId: string, { submit, ...data }: z.output<typeof addTokenSchema>) {
  if (submit && !same(data.assignedTo, actor.id)) throw forbidden('You can submit your own work only.');
  const { task } = await taskAccess(actor, taskId);
  const leads = isManager(actor);
  if (!leads) {
    requireTaskWorker(actor, task);
    if (!same(data.assignedTo, actor.id)) throw forbidden('You can add tokens for yourself only.');
  }
  await openProjectAccess(actor, task.projectId);
  if (!task.taskNo) throw conflict('This task has no number yet. The administrator must run "npm run migrate" first.');
  const { joins } = await checkTeam(actor, task.projectId, { ...task, assignees: [data.assignedTo] }, task);
  await prepareCounter(tokenCounter(taskId), 1);
  return withTx(async (session) => {
    const current = await lockTask(taskId, session);
    if (current.status === 'COMPLETED' && !leads) throw conflict('This task is completed. Ask its Architect to add more work.');
    await joinProject(actor, task.projectId, joins, session);
    if (!same(current.ownerId, data.assignedTo)) await Task.updateOne({ _id: taskId }, { $addToSet: { draftsmanIds: data.assignedTo } }, { session });
    const [token] = await createTokens(actor, current, [data], session);
    if (submit) {
      await handIn(actor, current, token, session);
    }
    await syncTask(actor, taskId, session);
    return token;
  });
}

/** The serial number that the next token of each task will get. Only a preview: the number is given when the token is saved. */
export async function nextSerials(actor: Actor) {
  const ids = await Task.find(isManager(actor) ? { projectId: { $in: await overseenProjectIds(actor) } } : workerFilter(actor.id)).distinct('_id');
  const counters = new Map((await Counter.find({ key: { $in: ids.map(tokenCounter) } }).lean()).map((c) => [c.key, c.lastSerial]));
  return Object.fromEntries(ids.map((id) => [String(id), (counters.get(tokenCounter(id)) ?? 0) + 1]));
}
/** Work that is already done goes straight to approval. */
async function handIn(actor: Actor, task: Parameters<typeof askForDecision>[1], token: { _id: Id; tokenNo: string; title: string }, session: ClientSession) {
  await applyTransition(Token, 'status', token._id, 'TOKEN_STARTED', TOKEN_TRANSITIONS.start, actor, session);
  await applyTransition(Token, 'status', token._id, 'TOKEN_SUBMITTED', TOKEN_TRANSITIONS.submit, actor, session);
  await askForDecision(actor, task, token, session);
}
type Values = Partial<Record<'domainCode' | 'disciplineCode' | 'deliverableCode' | 'tokenType' | 'priority' | 'title', string | null>> & { dueDate?: string | null; custom?: Record<string, string> };
/** Checks values against the columns and lists of the administrator. What a token has already may stay, even when it was removed later. */
async function valueCheck(actor: Actor) {
  const known = new Set((await Code.find({ active: true }).lean()).map((c) => `${c.type} ${c.code}`));
  const columns = await listColumns(actor);
  const byKey = new Map(columns.map((c) => [c.key, c]));
  return (row: Values, name: string, before?: Values) => {
    for (const { key, name: head, list, active, builtIn } of columns) {
      if (!builtIn) continue;
      const value = row[key as 'tokenType'];
      if (list && value && value !== before?.[key as 'tokenType'] && !known.has(`${list} ${value}`)) throw badRequest(`${name}: choose an option for "${head}" from the list.`);
      if (!before && active && (key === 'tokenType' || key === 'dueDate' || key === 'title') && !value) throw badRequest(`${name}: fill in "${head}".`);
    }
    for (const [key, value] of Object.entries(row.custom ?? {})) {
      const column = byKey.get(key);
      if (!column || column.builtIn) throw badRequest(`${name}: a column does not exist any more. Open the sheet again.`);
      if (!value || value === before?.custom?.[key]) continue;
      if (!column.active) throw badRequest(`${name}: the column "${column.name}" was removed. Open the sheet again.`);
      if (column.kind === 'LIST' && !known.has(`${column.list} ${value}`)) throw badRequest(`${name}: choose an option for "${column.name}" from the list.`);
      if (column.kind === 'DATE' && !dateOnly.safeParse(value).success) throw badRequest(`${name}: enter a valid date for "${column.name}".`);
    }
  };
}
/** Checks new rows of the sheet. Without a description column, a token is called after its deliverable and type, or else after its number. */
export async function checkRows<T extends Values>(actor: Actor, rows: T[], name = 'Row') {
  const check = await valueCheck(actor);
  const labels = new Map((await Code.find().lean()).map((c) => [`${c.type} ${c.code}`, c.label]));
  return rows.map((row, i) => {
    check(row, `${name} ${i + 1}`);
    return { ...row, title: row.title || [labels.get(`DELIVERABLE ${row.deliverableCode}`), labels.get(`TOKEN_TYPE ${row.tokenType}`)].filter(Boolean).join(' – '), description: '' };
  });
}
/**
 * The token sheet, for one or more tasks. A draftsman hands in finished work of their own; an Architect or administrator assigns work.
 * Either every row is saved or none is.
 */
export async function createSheet(actor: Actor, { rows }: Sheet) {
  const leads = isManager(actor);
  const work = (await checkRows(actor, rows)).map(({ assignedTo, ...row }, i) => {
    if (leads && !assignedTo) throw badRequest(`Row ${i + 1}: choose a draftsman.`);
    if (!leads && assignedTo && !same(assignedTo, actor.id)) throw forbidden('You can add tokens for yourself only.');
    return { ...row, assignedTo: assignedTo ?? actor.id };
  });
  const taskIds = [...new Set(rows.map((r) => r.taskId))].sort(); // always locked in the same order
  const joining = new Map<string, string[]>();
  for (const id of taskIds) {
    const { task } = await taskAccess(actor, id);
    if (!leads) requireTaskWorker(actor, task);
    await openProjectAccess(actor, task.projectId);
    if (!task.taskNo) throw conflict('This task has no number yet. The administrator must run "npm run migrate" first.');
    joining.set(id, (await checkTeam(actor, task.projectId, { ...task, assignees: work.filter((r) => r.taskId === id).map((r) => r.assignedTo) }, task)).joins);
    await prepareCounter(tokenCounter(id), 1);
  }
  return withTx(async (session) => {
    const created = [];
    for (const id of taskIds) {
      const task = await lockTask(id, session);
      if (!leads) requireTaskWorker(actor, task); // read again: the team may have changed a moment ago
      if (task.status === 'COMPLETED' && !leads) throw conflict(`The task "${task.title}" is completed. Ask its Architect to add more work.`);
      const inputs = work.filter((r) => r.taskId === id);
      await joinProject(actor, task.projectId, joining.get(id)!, session);
      const people = [...new Set(inputs.map((r) => r.assignedTo))].filter((p) => !same(task.ownerId, p));
      await Task.updateOne({ _id: id }, { $addToSet: { draftsmanIds: { $each: people } } }, { session });
      const tokens = await createTokens(actor, task, inputs, session);
      if (!leads) for (const token of tokens) await handIn(actor, task, token, session);
      await syncTask(actor, id, session);
      created.push(...tokens.map(({ _id, tokenNo }) => ({ _id, tokenNo })));
    }
    return created;
  });
}

// --- Changing ---
export async function tokenAccess(actor: Actor, id: string) {
  const token = await Token.findById(id).lean();
  if (!token) throw notFound('Token');
  return { token, ...(await taskAccess(actor, token.taskId)) };
}
export const updateToken = (actor: Actor, id: string, data: TokenInput) => updateTokens(actor, [{ id, ...data }]);
/** Changes one or more tokens, but never their status. Either every change is saved or none is. */
export async function updateTokens(actor: Actor, rows: TokenChange[]) {
  const check = await valueCheck(actor);
  const work: { id: string; data: Omit<TokenChange, 'id'>; taskId: string; projectId: Id; joins: string[] }[] = [];
  for (const { id, ...data } of rows) {
    const { token, task } = await tokenAccess(actor, id);
    if (!canEdit(actor, token)) requireManager(actor);
    if (!isManager(actor) && data.assignedTo && !same(data.assignedTo, actor.id)) throw forbidden('Only an Architect or administrator can give a token to somebody else.');
    const moved = data.assignedTo && !same(token.assignedTo, data.assignedTo);
    const joins = moved ? (await checkTeam(actor, task.projectId, { ...task, assignees: [data.assignedTo!] }, task)).joins : [];
    work.push({ id, data: Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as typeof data, taskId: String(task._id), projectId: task.projectId, joins });
  }
  work.sort((a, b) => a.taskId.localeCompare(b.taskId)); // always locked in the same order
  await withTx(async (session) => {
    for (const { id, data, taskId, projectId, joins } of work) {
      const current = await lockTask(taskId, session);
      const before = await Token.findById(id).session(session).lean();
      if (!before) throw notFound('Token');
      if (!canEdit(actor, before)) throw conflict(isManager(actor) ? 'A submitted or approved token can be changed by an administrator only.' : `${before.tokenNo} is approved already, or somebody else has it now.`);
      if (!isManager(actor) && !same(before.createdBy, actor.id) && ASSIGNED.some((k) => data[k] !== undefined && before[k] && data[k] !== before[k])) throw forbidden('The description, deadline and priority were given with the work. Ask your Architect to change them.');
      check(data, before.tokenNo, before as Values);
      const moved = data.assignedTo && !same(before.assignedTo, data.assignedTo);
      if (moved && isHandedIn(before.status)) throw conflict(`${before.tokenNo} is submitted or approved already, so it stays with the person who did the work.`);
      const { custom, ...fields } = data;
      await Token.updateOne({ _id: id }, { $set: { ...fields, ...Object.fromEntries(Object.entries(custom ?? {}).map(([k, v]) => [`custom.${k}`, v])) } }, { session });
      if (moved) {
        await joinProject(actor, projectId, joins, session);
        if (!same(current.ownerId, data.assignedTo)) await Task.updateOne({ _id: taskId }, { $addToSet: { draftsmanIds: data.assignedTo } }, { session });
      }
      const old = Object.fromEntries(Object.keys(data).map((k) => [k, before[k as keyof typeof before] ?? null]));
      await audit(actor, 'TOKEN_UPDATED', 'Token', id, old, data, session);
      await notify(actor, [data.assignedTo ?? before.assignedTo], 'TOKEN', moved ? `New token ${before.tokenNo}: ${data.title ?? before.title}` : `Your token ${before.tokenNo} was changed.`, link(taskId), session);
    }
  });
}
// --- Status ---
/** Tells the Architects of the project, and the administrator who created the task. When nobody is left, every administrator is told. */
async function askForDecision(actor: Actor, task: { _id: Id; projectId: Id; createdBy?: Id | null }, token: { tokenNo: string; title: string }, session: ClientSession) {
  const members = await ProjectMember.find({ projectId: task.projectId }).session(session).distinct('userId');
  const others = await User.find({ active: true, _id: { $ne: actor.id }, $or: [{ role: 'ARCHITECT', _id: { $in: members } }, { role: 'ADMIN', _id: task.createdBy }] }).session(session).distinct('_id');
  const deciders = others.length ? others : await User.find({ role: 'ADMIN', active: true }).session(session).distinct('_id');
  await notify(actor, deciders, 'TOKEN', `${actor.name} submitted ${token.tokenNo} "${token.title}". Please approve it or ask for rework.`, link(task._id), session);
}
export async function moveToken(actor: Actor, id: string, step: 'start' | 'submit') {
  const { token, task } = await tokenAccess(actor, id);
  await withTx(async (session) => {
    await lockTask(task._id, session);
    // Read again: the token may have gone to somebody else a moment ago.
    const current = await Token.findById(id).session(session).lean();
    if (!same(current?.assignedTo, actor.id)) throw forbidden('Only the person who has this token can do this.');
    await applyTransition(Token, 'status', id, step === 'start' ? 'TOKEN_STARTED' : 'TOKEN_SUBMITTED', TOKEN_TRANSITIONS[step], actor, session);
    await syncTask(actor, task._id, session);
    if (step === 'submit') await askForDecision(actor, task, token, session);
  });
}
/** The draftsman closes their own token after it was approved. */
export async function completeToken(actor: Actor, id: string) {
  const { token, task } = await tokenAccess(actor, id);
  await withTx(async (session) => {
    await lockTask(task._id, session);
    const current = await Token.findById(id).session(session).lean();
    if (!current) throw notFound('Token');
    requireCompleter(canCompleteToken(actor, current));
    await applyTransition(Token, 'status', id, 'TOKEN_COMPLETED', TOKEN_TRANSITIONS.complete, actor, session);
    await syncTask(actor, task._id, session);
    await notify(actor, [task.ownerId, task.createdBy], 'TOKEN', `${actor.name} completed ${token.tokenNo} "${token.title}".`, link(task._id), session);
  });
}
export async function decideToken(actor: Actor, id: string, step: 'approve' | 'rework', comment = '') {
  const { token, task } = await tokenAccess(actor, id);
  requireManager(actor);
  await withTx(async (session) => {
    await lockTask(task._id, session);
    const current = await Token.findById(id).session(session).lean();
    if (current && !canDecideToken(actor, current)) throw forbidden('You cannot approve your own work.');
    await applyTransition(Token, 'status', id, step === 'approve' ? 'TOKEN_APPROVED' : 'TOKEN_REWORK', TOKEN_TRANSITIONS[step], actor, session, { set: { reworkComment: comment } });
    await syncTask(actor, task._id, session);
    await notify(actor, [token.assignedTo], 'TOKEN', step === 'rework' ? `${token.tokenNo} needs rework: ${comment}` : `Your token ${token.tokenNo} was approved. Describe your work in My Tokens and mark it completed.`, step === 'rework' ? link(task._id) : '/tokens', session);
  });
}
