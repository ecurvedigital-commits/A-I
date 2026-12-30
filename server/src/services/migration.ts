import { ARCHITECT_ONLY_FLAGS } from '@pims/shared';
import { ProjectMember, Task, User } from '../models/index.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';
import { nextTaskNo, prepareCounter, TASK_COUNTER } from './numbering.ts';

const OLD_ROLES = ['SENIOR_ARCHITECT', 'JUNIOR_ARCHITECT'];
// The old roles are no longer part of the model, so these queries go to the collection directly.
const oldRoles = { role: { $in: OLD_ROLES } };
const unnumbered = { taskNo: { $exists: false } };

export const needsMigration = async () => Boolean((await User.collection.findOne(oldRoles)) || (await Task.exists(unnumbered)));

/** Senior and Junior Architects become Architects, and older tasks get their TASK number. Safe to run more than once. */
export async function migrate() {
  await prepareCounter(TASK_COUNTER, 1);
  return withTx(async (session) => {
    const users = await User.collection.find(oldRoles, { session }).toArray();
    const juniors = users.filter((u) => u.role === 'JUNIOR_ARCHITECT').map((u) => u._id);
    // These rights had no effect for a Junior Architect. They stay off until the administrator gives them.
    await ProjectMember.updateMany({ userId: { $in: juniors } }, { $set: Object.fromEntries(ARCHITECT_ONLY_FLAGS.map((f) => [`flags.${f}`, false])) }, { session });
    await User.collection.updateMany(oldRoles, { $set: { role: 'ARCHITECT' } }, { session });
    for (const u of users) await audit(null, 'USER_UPDATED', 'User', u._id, { role: u.role }, { role: 'ARCHITECT' }, session);

    const tasks = await Task.find(unnumbered).sort('createdAt _id').session(session).lean();
    for (const task of tasks) {
      await Task.updateOne({ _id: task._id }, { $set: { taskNo: await nextTaskNo(session), draftsmanIds: task.draftsmanIds ?? [], priority: task.priority ?? 'MEDIUM' } }, { session, timestamps: false });
    }
    return { users: users.length, tasks: tasks.length };
  });
}
