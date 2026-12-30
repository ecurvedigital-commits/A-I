import cron from 'node-cron';
import { config } from '../config.ts';
import { Task, User } from '../models/index.ts';
import { notify } from '../services/audit.ts';
import { cleanLockedCopies } from '../services/files.ts';
import { getSettings } from '../services/settings.ts';
import { addDays, today } from '../utils/dates.ts';
import { backup } from './backup.ts';

async function nightly() {
  await cleanLockedCopies((await getSettings()).keepLockedCopyUntilIssued).catch((err) => console.error('Cleaning review copies failed:', err));
  if (!config.backupDir) return console.warn('No backup was made: BACKUP_DIR is not set.');
  try {
    console.log('Backup saved:', await backup());
  } catch (err) {
    console.error('Backup failed:', err);
    const admins = await User.find({ role: 'ADMIN', active: true }).distinct('_id');
    await notify(null, admins, 'BACKUP', 'Last night\'s backup failed. Check the backup drive and the log.', '');
  }
}

/** One reminder the day before a deadline and one on the first day after it. */
export async function deadlineReminders(date = today()) {
  const [tomorrow, yesterday] = [addDays(date, 1), addDays(date, -1)];
  const tasks = await Task.find({ deadline: { $in: [tomorrow, yesterday] }, status: { $in: ['PENDING', 'ACTIVE'] } }).lean();
  for (const task of tasks) {
    const message = task.deadline === tomorrow ? `"${task.title}" is due tomorrow.` : `"${task.title}" is overdue.`;
    await notify(null, [task.ownerId, ...(task.draftsmanIds ?? []), ...(task.deadline === yesterday ? [task.createdBy] : [])], 'DEADLINE', message, `/tasks/${String(task._id)}`);
  }
}

export function startJobs() {
  const jobs = [
    cron.schedule('0 1 * * *', () => nightly().catch(console.error)),
    cron.schedule('0 8 * * *', () => deadlineReminders().catch(console.error)),
  ];
  return () => jobs.forEach((job) => job.stop());
}
