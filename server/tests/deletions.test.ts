import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { AuditLog, FileRef, IssuedNumber, Notification, ProjectMember, RegisterItem, Revision, Task } from '../src/models/index.ts';
import { today } from '../src/utils/dates.ts';
import { ALL, line, login, makeItem, makeProject, makeTask, projectDir, start, stop, writePdf, type Client } from './helpers.ts';

let senior: Client, senior2: Client, junior: Client, admin: Client;
beforeAll(async () => {
  await start();
  [senior, senior2, junior, admin] = [await login('senior', 'ARCHITECT'), await login('senior2', 'ARCHITECT'), await login('junior', 'DRAFTSMAN'), await login('admin', 'ADMIN')];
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
  await senior.send('delete', `/tasks/${task}`, undefined, 403); // administrators only
  await admin.send('delete', `/tasks/${task}`, undefined, 200);

  const reported = await makeTask(senior, projectId, junior.id);
  const second = await makeItem(junior, projectId, reported);
  expect(second.number).not.toBe(item.number);
  await junior.send('post', `/reports/${today()}/entries`, line({ taskId: reported, registerItemId: second.id }), 201);
  await admin.send('delete', `/tasks/${reported}`, undefined, 409);
  await admin.send('delete', `/register-items/${second.id}`, undefined, 409);
  await admin.send('post', `/projects/${projectId}/delete`, { code: 'P005' }, 409);
});

test('a deleted user is logged out and hidden, but finished work keeps the name', async () => {
  const leaver = await login('leaver', 'DRAFTSMAN');
  const projectId = await makeProject([[senior, ALL], [leaver, []]], 'P077');
  const task = await makeTask(senior, projectId, leaver.id);
  await senior.send('delete', `/users/${leaver.id}`, undefined, 403);
  await admin.send('delete', `/users/${admin.id}`, undefined, 400);
  await admin.send('delete', `/users/${leaver.id}`, undefined, 409); // still has an open task
  await leaver.send('get', '/tasks/mine', undefined, 200); // nothing was changed
  await leaver.send('post', `/tasks/${task}/start`, {}, 200);
  await leaver.send('post', `/tasks/${task}/submit`, {}, 200);
  await senior.send('post', `/tasks/${task}/accept`, {}, 200);

  await admin.send('delete', `/users/${leaver.id}`, undefined, 200);
  await leaver.send('get', '/tasks/mine', undefined, 401);
  expect((await admin.send('get', '/users', undefined, 200)).some((u: { _id: string }) => u._id === leaver.id)).toBe(false);
  expect(await ProjectMember.countDocuments({ userId: leaver.id })).toBe(0);
  expect((await senior.send('get', `/tasks/${task}`, undefined, 200)).draftsmanIds[0].name).toBe('leaver');
  expect(await AuditLog.countDocuments({ action: 'USER_DELETED', entityId: leaver.id })).toBe(1);
  await admin.send('put', `/users/${leaver.id}`, { name: 'Back', role: 'DRAFTSMAN', active: true }, 404);
  await admin.send('delete', `/users/${leaver.id}`, undefined, 404);
  await admin.send('post', '/users', { name: 'New', username: 'leaver', password: 'Studio-2026!', role: 'DRAFTSMAN' }, 201); // the username is free again
});
