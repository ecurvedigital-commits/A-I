/* Dummy data for development. Refuses to run on a database that already has users. */
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { config } from './config.ts';
import { connectDb } from './db.ts';
import { Code, Project, ProjectMember, User } from './models/index.ts';
import type { Actor } from './policies/permissions.ts';
import { addFileRef, createItem, startWork } from './services/registers.ts';
import { createTask, startTask } from './services/tasks.ts';
import { createUser } from './services/users.ts';
import { samplePdf } from './utils/samplePdf.ts';
import { addDays, today } from './utils/dates.ts';

if (config.production) throw new Error('The seed script is for development only.');
if (!config.fileRoots.length) throw new Error('Set FILE_ROOTS in .env first.');
await connectDb();
if (await User.exists({})) {
  console.error('This database already has users, so nothing was changed.');
  process.exit(1);
}

const PASSWORD = 'Studio-2026!';
const person = async (username: string, name: string, role: Actor['role']): Promise<Actor> => {
  const user = await createUser(null, { username, name, role, password: PASSWORD }, false);
  return { id: String(user._id), name, role };
};
await person('admin', 'Office Admin', 'ADMIN');
const senior = await person('senior', 'Sample Senior', 'SENIOR_ARCHITECT');
const senior2 = await person('senior2', 'Second Senior', 'SENIOR_ARCHITECT');
const junior = await person('junior', 'Sample Junior', 'JUNIOR_ARCHITECT');
const draftsman = await person('draftsman', 'Sample Draftsman', 'DRAFTSMAN');

await Code.create([
  { type: 'DOMAIN', code: 'B01', label: 'Building 01' },
  { type: 'DISCIPLINE', code: 'AR', label: 'Architecture' },
  { type: 'DISCIPLINE', code: 'ST', label: 'Structure' },
]);

const folderPath = path.win32.join(config.fileRoots[0], 'P001');
await fs.mkdir(path.join(folderPath, 'Drawings'), { recursive: true });
const project = await Project.create({ code: 'P001', name: 'Sample House', folderPath, metadata: { clientName: 'Sample Client', location: 'Sample City' }, createdBy: senior.id });
const projectId = String(project._id);
const all = { canCreateRegister: true, canReview: true, isLead: true, canApproveIssue: true, canIssue: true };
await ProjectMember.create([
  { projectId, userId: senior.id, flags: all }, { projectId, userId: senior2.id, flags: all },
  { projectId, userId: junior.id, flags: { canCreateRegister: true } }, { projectId, userId: draftsman.id, flags: { canCreateRegister: true } },
]);

const task = (title: string, owner: Actor, workType: 'DRAWING' | 'MEETING', deadline: string | null) =>
  createTask(senior, { projectId, title, ownerId: owner.id, workType, deadline, scope: '', expectedDeliverable: '', registerItemIds: [], folder: '' });
const planTask = await task('Ground floor plan', junior, 'DRAWING', addDays(today(), 5));
await task('Client meeting notes', junior, 'MEETING', null);
const beamTask = await task('Beam layout', draftsman, 'DRAWING', addDays(today(), 8));
await startTask(junior, String(planTask._id));

for (const [owner, classCode, title, taskId] of [[junior, 'AR', 'Ground floor plan', planTask._id], [draftsman, 'ST', 'Beam layout', beamTask._id]] as const) {
  const item = await createItem(owner, { projectId, itemType: 'DRAWING', domainCode: 'B01', classCode, title, folder: '', taskId: String(taskId) });
  const file = `Drawings\\${item.number}.pdf`;
  await fs.writeFile(path.win32.join(folderPath, file), samplePdf(item.number, title), { flag: 'wx' }).catch((e) => { if (e.code !== 'EEXIST') throw e; });
  await addFileRef(owner, String(item._id), { path: file, sheetId: '' });
  const revision = await mongoose.model('Revision').findOne({ registerItemId: item._id });
  await startWork(owner, String(revision!._id));
}
console.log(`Sample data created. Users: admin, senior, senior2, junior, draftsman. Password: ${PASSWORD}`);
await mongoose.disconnect();
