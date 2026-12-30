import { DailyReport, ProjectMember, ReportEntry, Task, User } from '../models/index.ts';
import { isAdmin, overseenProjectIds, same, workerFilter, type Actor } from '../policies/permissions.ts';
import { addDays, mondayOf, today } from '../utils/dates.ts';
import { forbidden, notFound } from '../utils/errors.ts';
import { applyAmendments } from './reports.ts';

type Section = 'completed' | 'ongoing' | 'pending' | 'overdue';

/** Weekly report of one person, built only from assigned tasks and submitted daily reports. */
export async function weekly(actor: Actor, anyDate: string, userId: string) {
  const taskFilter: Record<string, unknown> = {};
  if (!same(userId, actor.id)) {
    const projectIds = await overseenProjectIds(actor); // rejects draftsmen
    if (!isAdmin(actor) && !(await ProjectMember.exists({ userId, projectId: { $in: projectIds } }))) throw forbidden();
    taskFilter.projectId = { $in: projectIds };
  }
  const user = await User.findById(userId).select('name').lean();
  if (!user) throw notFound('User');

  const from = mondayOf(anyDate);
  const to = addDays(from, 6);
  const weekEnd = new Date(`${addDays(to, 1)}T00:00:00`);
  const weekStart = new Date(`${from}T00:00:00`);
  const asOf = to < today() ? to : today();

  const reports = await DailyReport.find({ userId, date: { $gte: from, $lte: to }, status: 'SUBMITTED' }).lean();
  const dates = new Map(reports.map((r) => [String(r._id), r.date]));
  // Also the tasks they reported on before somebody else took over, so no hours get lost.
  const reportedOn = await ReportEntry.find({ reportId: { $in: reports.map((r) => r._id) } }).distinct('taskId');
  taskFilter.$or = [...workerFilter(userId).$or, { _id: { $in: reportedOn } }];
  const tasks = await Task.find(taskFilter).populate('projectId', 'code name').populate('createdBy', 'name').sort('deadline createdAt').lean();
  const raw = await ReportEntry.find({ reportId: { $in: reports.map((r) => r._id) }, taskId: { $in: tasks.map((t) => t._id) } }).populate('registerItemId', 'number title').lean();
  const entries = await applyAmendments(raw);

  const sections: Record<Section, unknown[]> = { completed: [], ongoing: [], pending: [], overdue: [] };
  let totalHours = 0;
  for (const task of tasks) {
    const own = entries.filter((e) => same(e.taskId, task._id));
    const doneInTime = task.completedAt && task.completedAt < weekEnd;
    if (task.createdAt >= weekEnd && !own.length) continue; // assigned after this week
    if (doneInTime && task.completedAt! < weekStart && !own.length) continue; // finished in an earlier week
    // Each task is in exactly one section, so its hours are counted once.
    const section: Section = doneInTime ? 'completed'
      : task.deadline && task.deadline < asOf ? 'overdue'
      : !task.startedAt || task.startedAt >= weekEnd ? 'pending' : 'ongoing';
    const hours = own.reduce((sum, e) => sum + e.hours, 0);
    totalHours += hours;
    sections[section].push({
      ...task, hours,
      entries: own.map((e) => ({ ...e, date: dates.get(String(e.reportId)) })).sort((a, b) => a.date!.localeCompare(b.date!)),
    });
  }
  return { from, to, user, totalHours, daysReported: reports.length, sections };
}

/** People whose weekly report this person may open. */
export async function weeklyPeople(actor: Actor) {
  if (isAdmin(actor)) return User.find().select('name').sort('name').lean();
  if (actor.role !== 'ARCHITECT') return [{ _id: actor.id, name: actor.name }];
  const ids = await ProjectMember.find({ projectId: { $in: await overseenProjectIds(actor) } }).distinct('userId');
  return User.find({ _id: { $in: [...ids, actor.id] } }).select('name').sort('name').lean();
}
