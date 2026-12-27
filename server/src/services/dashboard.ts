import { ISSUE_STATUSES, TASK_STATUSES } from '@pims/shared';
import { AuditLog, Code, DailyReport, Project, ProjectMember, RegisterItem, ReportEntry, Review, Revision, Task, Transmittal, User } from '../models/index.ts';
import { requireAdmin, type Actor } from '../policies/permissions.ts';
import { addDays, today } from '../utils/dates.ts';
import { applyAmendments, hurdleQueue } from './reports.ts';

/** Office overview for the administrator: one number for every tab, and two small charts. */
export async function dashboard(actor: Actor) {
  requireAdmin(actor);
  const day = today();
  const from = addDays(day, -6);
  const staff = await User.find({ active: true, role: { $ne: 'ADMIN' } }).select('name').sort('name').lean();

  const reports = await DailyReport.find({ date: { $gte: from, $lte: day }, status: 'SUBMITTED' }).lean();
  const entries = await applyAmendments(await ReportEntry.find({ reportId: { $in: reports.map((r) => r._id) } }).lean());
  const dateOf = new Map(reports.map((r) => [String(r._id), r.date]));
  const hours = Array.from({ length: 7 }, (_, i) => ({ date: addDays(from, i), hours: 0 }));
  for (const e of entries) hours.find((h) => h.date === dateOf.get(String(e.reportId)))!.hours += e.hours;

  // Only the newest revision of each item that is not cancelled counts.
  const live = await RegisterItem.find({ entryStatus: { $ne: 'CANCELLED' } }).distinct('_id');
  const newest = await Revision.aggregate<{ _id: string; n: number }>([
    { $match: { registerItemId: { $in: live } } }, { $sort: { sequence: -1 } },
    { $group: { _id: '$registerItemId', status: { $first: '$issueStatus' } } }, { $group: { _id: '$status', n: { $sum: 1 } } },
  ]);
  const tasks = await Task.find().select('status deadline blocked').lean();
  const open = tasks.filter((t) => t.status !== 'COMPLETED');
  const reported = new Set(reports.filter((r) => r.date === day).map((r) => String(r.userId)));

  return {
    counts: {
      projects: await Project.countDocuments({ status: 'ACTIVE' }), registers: live.length, toVerify: await RegisterItem.countDocuments({ entryStatus: 'PROVISIONAL' }),
      tasks: open.length, reviews: await Review.countDocuments({ outcome: 'OPEN' }), reportsToday: staff.filter((s) => reported.has(String(s._id))).length, staff: staff.length,
      hoursWeek: hours.reduce((sum, h) => sum + h.hours, 0), hurdles: (await hurdleQueue(actor)).length, transmittals: await Transmittal.countDocuments({ status: { $in: ['DRAFT', 'APPROVED'] } }),
      users: await User.countDocuments({ active: true }), members: await ProjectMember.countDocuments(), codes: await Code.countDocuments({ active: true }),
      overdue: open.filter((t) => t.deadline && t.deadline < day).length, blocked: open.filter((t) => t.blocked).length,
    },
    issue: ISSUE_STATUSES.map((status) => ({ status, count: newest.find((n) => n._id === status)?.n ?? 0 })),
    tasks: TASK_STATUSES.map((status) => ({ status, count: tasks.filter((t) => t.status === status).length })),
    hours, missing: staff.filter((s) => !reported.has(String(s._id))).map((s) => s.name),
    activity: await AuditLog.find({ action: { $nin: ['LOGIN'] } }).select('action at userId entity').populate('userId', 'name').sort('-at').limit(8).lean(),
  };
}
