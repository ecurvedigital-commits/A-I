import type { ClientSession } from 'mongoose';
import type { z } from 'zod';
import { checkEntry, type amendEntrySchema, type createEntrySchema, type EntryForCheck, type updateEntrySchema } from '@pims/shared';
import { DailyReport, RegisterItem, ReportAmendment, ReportEntry, Task } from '../models/index.ts';
import { overseenProjectIds, projectAccess, requireTaskWorker, same, workerFilter, type Actor } from '../policies/permissions.ts';
import { addDays, today } from '../utils/dates.ts';
import { AppError, badRequest, conflict, forbidden, notFound } from '../utils/errors.ts';
import { withTx } from '../utils/tx.ts';
import { audit, notify } from './audit.ts';
import { getSettings } from './settings.ts';
import { startTaskInTx } from './tasks.ts';
import type { Id } from '../utils/id.ts';

const FIELDS = ['hours', 'description', 'outcome', 'hurdle', 'expectedCompletion', 'delayReason'] as const;
type EntryFields = z.output<typeof updateEntrySchema>;

/** The current content of entries: what was submitted, plus any amendments on top (oldest first). */
export async function applyAmendments<T extends { _id: Id }>(entries: T[], session?: ClientSession) {
  const amendments = await ReportAmendment.find({ entryId: { $in: entries.map((e) => e._id) } })
    .populate('by', 'name').sort('createdAt _id').session(session ?? null).lean();
  return entries.map((entry) => {
    const own = amendments.filter((a) => same(a.entryId, entry._id));
    return Object.assign({}, entry, ...own.map((a) => a.newValue), { amendments: own }) as T & { amendments: typeof own };
  });
}

async function checkReportDate(date: string) {
  const { reportBackdateDays } = await getSettings();
  if (date > today()) throw badRequest('You cannot report for a future date.');
  if (date < addDays(today(), -reportBackdateDays)) throw badRequest(`Reports can be made for the last ${reportBackdateDays} days only.`);
}

export async function getMyReport(actor: Actor, date: string) {
  const report = await DailyReport.findOne({ userId: actor.id, date }).lean();
  const entries = report
    ? await ReportEntry.find({ reportId: report._id }).populate({ path: 'taskId', select: 'title deadline projectId', populate: { path: 'projectId', select: 'code name' } })
        .populate('registerItemId', 'number title').sort('createdAt').lean()
    : [];
  return { date, status: report?.status ?? 'DRAFT', submittedAt: report?.submittedAt ?? null, entries: await applyAmendments(entries) };
}
export const myReportHistory = (actor: Actor) => DailyReport.find({ userId: actor.id }).select('date status submittedAt').sort('-date').limit(60).lean();

/** Opens today's report for changes. The version bump makes a simultaneous submit and edit conflict. */
async function openDraft(actor: Actor, date: string, session: ClientSession) {
  const report = await DailyReport.findOneAndUpdate(
    { userId: actor.id, date }, { $inc: { version: 1 }, $setOnInsert: { createdBy: actor.id } }, { upsert: true, returnDocument: 'after', session },
  );
  return report!;
}
function requireDraft(report: { status: string }) {
  if (report.status !== 'DRAFT') throw conflict('This report is already submitted. Use "Amend" to correct it.');
}

export async function addEntry(actor: Actor, date: string, data: z.output<typeof createEntrySchema>) {
  await checkReportDate(date);
  const task = await Task.findById(data.taskId).lean();
  if (!task) throw notFound('Task');
  requireTaskWorker(actor, task);
  await projectAccess(actor, task.projectId);
  if (task.status === 'COMPLETED') throw conflict('This task is completed.');
  if (data.registerItemId && !task.registerItemIds.some((i) => same(i, data.registerItemId))) throw badRequest('This item is not part of the chosen task.');
  return withTx(async (session) => {
    const report = await openDraft(actor, date, session);
    requireDraft(report);
    if (await ReportEntry.exists({ reportId: report._id, taskId: data.taskId, registerItemId: data.registerItemId }).session(session)) {
      throw conflict('This work is already on the report. Change the existing line instead.');
    }
    // Touching the task makes deleting it at the same moment fail, so a report line never loses its task.
    const current = await Task.findByIdAndUpdate(data.taskId, { $set: { updatedAt: new Date() } }, { session }).lean();
    if (!current) throw notFound('Task');
    if (current.status === 'PENDING') await startTaskInTx(actor, data.taskId, session);
    const [entry] = await ReportEntry.create([{ ...data, reportId: report._id, createdBy: actor.id }], { session });
    await audit(actor, 'REPORT_ENTRY_ADDED', 'ReportEntry', entry._id, null, data, session);
    return entry.toObject();
  });
}

async function ownEntry(actor: Actor, entryId: string, session: ClientSession) {
  const entry = await ReportEntry.findById(entryId).session(session).lean();
  const report = entry && (await DailyReport.findById(entry.reportId).session(session).lean());
  if (!entry || !report) throw notFound('Report entry');
  if (!same(report.userId, actor.id)) throw forbidden();
  return { entry, report };
}
const pick = (e: Record<string, unknown>) => Object.fromEntries(FIELDS.map((f) => [f, e[f] ?? null]));

export async function updateEntry(actor: Actor, entryId: string, data: EntryFields) {
  await withTx(async (session) => {
    const { entry, report } = await ownEntry(actor, entryId, session);
    requireDraft(await openDraft(actor, report.date, session));
    await ReportEntry.updateOne({ _id: entryId }, { $set: data }, { session });
    await audit(actor, 'REPORT_ENTRY_CHANGED', 'ReportEntry', entryId, pick(entry), data, session);
  });
}
export async function removeEntry(actor: Actor, entryId: string) {
  await withTx(async (session) => {
    const { entry, report } = await ownEntry(actor, entryId, session);
    requireDraft(await openDraft(actor, report.date, session));
    await ReportEntry.deleteOne({ _id: entryId }, { session });
    await audit(actor, 'REPORT_ENTRY_REMOVED', 'ReportEntry', entryId, pick(entry), null, session);
  });
}

function checkTotal(entries: { hours: number }[]) {
  if (entries.reduce((sum, e) => sum + e.hours, 0) > 24) throw badRequest('The total is more than 24 hours for one day.');
}

/** Copies "blocked" and the newest forecast to the task. The deadline itself never changes here. */
async function updateTaskFromReports(taskId: Id, session: ClientSession) {
  const entries = await ReportEntry.find({ taskId }).session(session).lean();
  const reports = await DailyReport.find({ _id: { $in: entries.map((e) => e.reportId) }, status: 'SUBMITTED' }).sort('-date').session(session).lean();
  if (!reports.length) return;
  const dateOf = new Map(reports.map((r) => [String(r._id), r.date]));
  const submitted = (await applyAmendments(entries.filter((e) => dateOf.has(String(e.reportId))), session));
  const latest = submitted.filter((e) => dateOf.get(String(e.reportId)) === reports[0].date);
  const forecast = latest.filter((e) => e.outcome !== 'COMPLETED' && e.expectedCompletion).sort((a, b) => b.expectedCompletion!.localeCompare(a.expectedCompletion!))[0];
  const set: Record<string, unknown> = { blocked: latest.some((e) => e.outcome === 'BLOCKED' && !e.hurdleResolvedAt) };
  if (forecast) Object.assign(set, { latestForecast: forecast.expectedCompletion, delayReason: forecast.delayReason });
  await Task.updateOne({ _id: taskId, status: { $ne: 'COMPLETED' } }, { $set: set }, { session });
}

export async function submitReport(actor: Actor, date: string) {
  await checkReportDate(date);
  await withTx(async (session) => {
    const report = await openDraft(actor, date, session);
    requireDraft(report);
    const entries = await ReportEntry.find({ reportId: report._id }).session(session).lean();
    if (!entries.length) throw badRequest('Add at least one line of work first.');
    checkTotal(entries);
    const problems = [];
    for (const entry of entries) {
      const task = await Task.findById(entry.taskId).session(session).lean();
      const found = checkEntry(entry as EntryForCheck, task?.deadline, date);
      if (found.length) problems.push({ entryId: String(entry._id), task: task?.title, messages: found });
    }
    if (problems.length) throw new AppError(400, 'REPORT_INCOMPLETE', `${problems[0].task}: ${problems[0].messages[0]}`, problems);
    await DailyReport.updateOne({ _id: report._id }, { $set: { status: 'SUBMITTED', submittedAt: new Date() } }, { session });
    await audit(actor, 'REPORT_SUBMITTED', 'DailyReport', report._id, { status: 'DRAFT' }, { status: 'SUBMITTED', date }, session);
    for (const taskId of new Set(entries.map((e) => String(e.taskId)))) await updateTaskFromReports(taskId, session);
    for (const entry of entries.filter((e) => e.hurdle)) await notifyHurdle(actor, entry.taskId, session);
  });
}
async function notifyHurdle(actor: Actor, taskId: Id, session: ClientSession) {
  const task = await Task.findById(taskId).session(session).lean();
  await notify(actor, [task?.createdBy, task?.ownerId], 'HURDLE', `${actor.name} reported a hurdle on "${task?.title}".`, '/hurdles', session);
}

export async function amendEntry(actor: Actor, entryId: string, { changes, reason }: z.output<typeof amendEntrySchema>) {
  await withTx(async (session) => {
    const { entry, report } = await ownEntry(actor, entryId, session);
    if (report.status !== 'SUBMITTED') throw conflict('This report is still a draft. Change the line directly.');
    await openDraft(actor, report.date, session); // orders simultaneous amendments of the same report
    const all = await applyAmendments(await ReportEntry.find({ reportId: report._id }).session(session).lean(), session);
    const before = all.find((e) => same(e._id, entryId))!;
    const changed = FIELDS.filter((f) => (before[f] ?? null) !== (changes[f] ?? null));
    if (!changed.length) throw badRequest('Nothing was changed.');
    const task = await Task.findById(entry.taskId).session(session).lean();
    const problems = checkEntry(changes, task?.deadline, report.date);
    if (problems.length) throw badRequest(problems[0], problems);
    checkTotal(all.map((e) => (e === before ? changes : e)));
    const values = (from: Record<string, unknown>) => Object.fromEntries(changed.map((f) => [f, from[f] ?? null]));
    const [oldValue, newValue] = [values(before), values(changes)];
    await ReportAmendment.create([{ entryId, oldValue, newValue, reason, by: actor.id, createdBy: actor.id }], { session });
    await audit(actor, 'REPORT_AMENDED', 'ReportEntry', entryId, oldValue, { ...newValue, reason }, session);
    await updateTaskFromReports(entry.taskId, session);
    if (changed.includes('hurdle') && changes.hurdle) await notifyHurdle(actor, entry.taskId, session);
  });
}

/**
 * Called when work is submitted for review: puts one line on today's report.
 * If the work is already there nothing is added. If the report is already submitted, the line is added as an amendment.
 */
export async function ensureReviewEntry(actor: Actor, taskId: Id, registerItemId: Id, description: string, session: ClientSession) {
  const report = await openDraft(actor, today(), session);
  if (await ReportEntry.exists({ reportId: report._id, taskId, registerItemId }).session(session)) return;
  const [entry] = await ReportEntry.create([{ reportId: report._id, taskId, registerItemId, description, hours: 0, outcome: 'COMPLETED', createdBy: actor.id }], { session });
  await audit(actor, 'REPORT_ENTRY_ADDED', 'ReportEntry', entry._id, null, { taskId, registerItemId, description }, session);
  if (report.status === 'SUBMITTED') {
    const reason = 'Submitted for review after the daily report was sent.';
    await ReportAmendment.create([{ entryId: entry._id, oldValue: null, newValue: { description }, reason, by: actor.id, createdBy: actor.id }], { session });
  }
}

// --- For the Architect ---
async function overseenEntries(actor: Actor, reportFilter: Record<string, unknown>, entryFilter: Record<string, unknown> = {}) {
  const taskIds = await Task.find({ projectId: { $in: await overseenProjectIds(actor) } }).distinct('_id');
  const reports = await DailyReport.find({ ...reportFilter, status: 'SUBMITTED' }).populate('userId', 'name').lean();
  const entries = await ReportEntry.find({ ...entryFilter, taskId: { $in: taskIds }, reportId: { $in: reports.map((r) => r._id) } })
    .populate({ path: 'taskId', select: 'title deadline latestForecast projectId', populate: { path: 'projectId', select: 'code name' } })
    .populate('registerItemId', 'number title').lean();
  const byId = new Map(reports.map((r) => [String(r._id), r]));
  return (await applyAmendments(entries)).map((e) => ({ ...e, date: byId.get(String(e.reportId))!.date, user: byId.get(String(e.reportId))!.userId as unknown as { _id: Id; name: string } }));
}
/** Submitted reports of one day, limited to projects this Architect belongs to. */
export async function teamReport(actor: Actor, date: string) {
  return (await overseenEntries(actor, { date })).sort((a, b) => a.user.name.localeCompare(b.user.name));
}
export async function hurdleQueue(actor: Actor) {
  const open = await overseenEntries(actor, {}, { hurdleResolvedAt: null });
  return open.filter((e) => e.hurdle).sort((a, b) => a.date.localeCompare(b.date));
}
export async function resolveHurdle(actor: Actor, entryId: string, response: string) {
  const entry = await ReportEntry.findById(entryId).lean();
  const task = entry && (await Task.findById(entry.taskId).lean());
  if (!entry || !task) throw notFound('Hurdle');
  if (!(await projectAccess(actor, task.projectId)).oversight) throw forbidden();
  await withTx(async (session) => {
    const report = await DailyReport.findById(entry.reportId).session(session).lean();
    const [current] = await applyAmendments([entry], session);
    if (report?.status !== 'SUBMITTED' || !current.hurdle) throw notFound('Hurdle');
    const set = { hurdleResponse: response, hurdleResolvedBy: actor.id, hurdleResolvedAt: new Date() };
    const done = await ReportEntry.updateOne({ _id: entryId, hurdleResolvedAt: null }, { $set: set }, { session });
    if (!done.modifiedCount) throw conflict('This hurdle is already resolved.');
    await updateTaskFromReports(entry.taskId, session);
    await audit(actor, 'HURDLE_RESOLVED', 'ReportEntry', entryId, null, { response }, session);
    await notify(actor, [report.userId], 'HURDLE', `Hurdle on "${task.title}" resolved: ${response}`, `/tasks/${String(task._id)}`, session);
  });
}

export async function reportableTasks(actor: Actor) {
  const tasks = await Task.find({ ...workerFilter(actor.id), status: { $ne: 'COMPLETED' } }).select('number title deadline status registerItemIds projectId').populate('projectId', 'code name').sort('deadline createdAt').lean();
  const items = await RegisterItem.find({ _id: { $in: tasks.flatMap((t) => t.registerItemIds) }, entryStatus: { $ne: 'CANCELLED' } }).select('number title').lean();
  const byId = new Map(items.map((i) => [String(i._id), i]));
  return tasks.map((t) => ({ ...t, registerItemIds: undefined, items: t.registerItemIds.map((i) => byId.get(String(i))).filter(Boolean) }));
}
