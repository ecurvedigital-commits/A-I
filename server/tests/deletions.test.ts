import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { FileRef, IssuedNumber, Notification, ProjectMember, RegisterItem, Revision, Task } from '../src/models/index.ts';
import { today } from '../src/utils/dates.ts';
import { ALL, line, login, makeItem, makeProject, makeTask, projectDir, start, stop, writePdf, type Client } from './helpers.ts';

let senior: Client, senior2: Client, junior: Client, admin: Client;
beforeAll(async () => {
  await start();
  [senior, senior2, junior, admin] = [await login('senior', 'SENIOR_ARCHITECT'), await login('senior2', 'SENIOR_ARCHITECT'), await login('junior', 'JUNIOR_ARCHITECT'), await login('admin', 'ADMIN')];
});
afterAll(stop);

test('a project is deleted with its tasks and entries, but files and numbers stay', async () => {
  const projectId = await makeProject([[senior, ALL], [junior, ['canCreateRegister']]]);
  const task = await makeTask(senior, projectId, junior.id);
  const item = await makeItem(junior, projectId, task);
  writePdf('plan.pdf');
  await junior.send('post', `/register-items/${item.id}/files`, { path: 'plan.pdf' }, 201);

  for (const c of [senior, junior]) await c.send('post', `/projects/${projectId}/delete`, { code: 'P001' }, 403);
  await admin.send('post', `/projects/${projectId}/delete`, { code: 'P002' }, 400);
  await admin.send('post', `/projects/${projectId}/delete`, { code: 'p001' }, 200);
  for (const count of [Task.countDocuments(), RegisterItem.countDocuments(), Revision.countDocuments(), FileRef.countDocuments(), ProjectMember.countDocuments(), Notification.countDocuments()]) expect(await count).toBe(0);
  expect(fs.existsSync(path.join(projectDir, 'plan.pdf'))).toBe(true);
  expect((await IssuedNumber.findOne({ number: item.number }))?.status).toBe('CANCELLED');

  // The code cannot come back, because P001_B01_AR_101 is already used.
  await admin.send('post', '/projects/link', { code: 'P001', name: 'Again', metadata: {}, folderPath: projectDir }, 409);
});

test('tasks and entries can be deleted until they are part of the record', async () => {
  const projectId = await makeProject([[senior, ALL], [senior2, ALL], [junior, ['canCreateRegister']]], 'P005');
  const task = await makeTask(senior, projectId, junior.id);
  const item = await makeItem(junior, projectId, task);
  await junior.send('delete', `/tasks/${task}`, undefined, 403);
  await senior2.send('delete', `/tasks/${task}`, undefined, 403);
  await senior2.send('delete', `/register-items/${item.id}`, undefined, 403);
  await junior.send('delete', `/register-items/${item.id}`, undefined, 200); // own, not verified
  expect((await senior.send('get', `/tasks/${task}`, undefined, 200)).registerItemIds).toEqual([]);
  await senior.send('delete', `/tasks/${task}`, undefined, 200);

  const reported = await makeTask(senior, projectId, junior.id);
  const second = await makeItem(junior, projectId, reported);
  expect(second.number).not.toBe(item.number);
  await junior.send('post', `/reports/${today()}/entries`, line({ taskId: reported, registerItemId: second.id }), 201);
  await admin.send('delete', `/tasks/${reported}`, undefined, 409);
  await admin.send('delete', `/register-items/${second.id}`, undefined, 409);
  await admin.send('post', `/projects/${projectId}/delete`, { code: 'P005' }, 409);
});
