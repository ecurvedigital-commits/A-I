import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { User } from '../src/models/index.ts';
import { today } from '../src/utils/dates.ts';
import { ALL, getApp, line, login, makeItem, makeProject, makeTask, PASSWORD, projectDir, start, stop, writePdf, type Client } from './helpers.ts';

let senior: Client, outsider: Client, junior: Client, other: Client, admin: Client, projectId: string;
beforeAll(async () => {
  await start();
  senior = await login('senior', 'ARCHITECT');
  outsider = await login('outsider', 'ARCHITECT');
  junior = await login('junior', 'DRAFTSMAN');
  other = await login('other', 'DRAFTSMAN');
  admin = await login('admin', 'ADMIN');
  projectId = await makeProject([[senior, ALL], [junior, ['canCreateRegister']], [other, ['canCreateRegister']]]);
});
afterAll(stop);

test('a junior cannot read or change another person\'s work through the API', async () => {
  const task = await makeTask(senior, projectId, other.id);
  const item = await makeItem(other, projectId, task);
  writePdf('other.pdf');
  await other.send('post', `/revisions/${item.revisionId}/start-work`, {}, 200);
  const { reviewId } = await other.send('post', `/revisions/${item.revisionId}/submit`, { path: 'other.pdf', reviewerId: senior.id }, 201);
  const report = await other.send('get', `/reports/${today()}`, undefined, 200);
  const entry = report.entries[0]._id;

  for (const url of [`/tasks/${task}`, `/register-items/${item.id}`, `/reviews/${reviewId}`, `/reviews/${reviewId}/file`, `/weekly?userId=${other.id}`,
    `/reports/team?date=${today()}`, '/reports/hurdles', '/register-items/verification-queue', '/transmittals', '/users', '/settings']) {
    await junior.send('get', url, undefined, 403);
  }
  await junior.send('put', `/reports/entries/${entry}`, line(), 403);
  await junior.send('delete', `/reports/entries/${entry}`, undefined, 403);
  await junior.send('post', `/tasks/${task}/submit`, {}, 403);
  await junior.send('post', `/revisions/${item.revisionId}/submit`, { path: 'other.pdf', reviewerId: senior.id }, 403);

  expect(await junior.send('get', `/register-items?projectId=${projectId}`, undefined, 200)).toEqual([]);
  expect(await junior.send('get', `/tasks?projectId=${projectId}`, undefined, 200)).toEqual([]);
  expect((await senior.send('get', `/register-items?projectId=${projectId}`, undefined, 200)).length).toBe(1);
});

test('oversight flags have no effect for a junior, even if they are in the database', async () => {
  const eager = await login('eager', 'DRAFTSMAN');
  const p = await makeProject([[senior, ALL], [other, ['canCreateRegister']], [eager, ALL]], 'P009');
  const item = await makeItem(other, p);
  await eager.send('get', `/register-items/${item.id}`, undefined, 403);
  await eager.send('post', `/register-items/${item.id}/verify`, { fileConsistencyConfirmed: true }, 403);
  await admin.send('put', `/members/${p}`, { userId: junior.id, flags: { canReview: true } }, 400);
});

test('an administrator can do all project work without being a member', async () => {
  // Register: create, correct, link a file, verify somebody else's entry.
  const theirs = await makeItem(other, projectId);
  const task = await makeTask(admin, projectId, other.id, { registerItemIds: [theirs.id] });
  writePdf('admin.pdf');
  await admin.send('post', `/register-items/${theirs.id}/files`, { path: 'admin.pdf' }, 201);
  await admin.send('post', `/register-items/${theirs.id}/return`, { reason: 'Wrong title' }, 200);
  await admin.send('put', `/register-items/${theirs.id}`, { itemType: 'DRAWING', domainCode: 'B01', classCode: 'AR', title: 'Better' }, 200);
  await admin.send('post', `/register-items/${theirs.id}/resubmit`, {}, 200);
  await admin.send('post', `/register-items/${theirs.id}/verify`, { fileConsistencyConfirmed: true }, 200);

  // Review: step in for the chosen reviewer, then approve for issue. The record names the administrator.
  await admin.send('post', `/revisions/${theirs.revisionId}/start-work`, {}, 200);
  const { reviewId } = await other.send('post', `/revisions/${theirs.revisionId}/submit`, { path: 'admin.pdf', reviewerId: senior.id }, 201);
  expect((await admin.send('get', `/reviews/${reviewId}`, undefined, 200)).can.review).toBe(true);
  await admin.send('post', `/annotations/${reviewId}`, { page: 1, shape: 'PIN', position: { x: 0.5, y: 0.5 }, comment: 'ok' }, 201);
  await admin.send('post', `/reviews/${reviewId}/confirm-check`, { comment: '' }, 200);
  expect((await admin.send('get', `/reviews/${reviewId}`, undefined, 200)).reviewerId._id).toBe(admin.id);
  await admin.send('post', `/revisions/${theirs.revisionId}/approve-issue`, {}, 200);

  // Tasks: accept a task that a Senior Architect assigned.
  const seniors = await makeTask(senior, projectId, junior.id);
  for (const [c, step] of [[junior, 'start'], [junior, 'submit'], [admin, 'accept']] as const) await c.send('post', `/tasks/${seniors}/${step}`, {}, 200);

  // Transmittal: prepared by the administrator, so somebody else must approve it.
  const draft = await admin.send('post', '/transmittals', { projectId, recipient: 'Builder', purpose: 'Use', revisionIds: [theirs.revisionId] }, 201);
  await admin.send('post', `/transmittals/${draft._id}/approve`, {}, 403);
  await senior.send('post', `/transmittals/${draft._id}/approve`, {}, 200);

  // Projects and overviews.
  const folderPath = path.join(path.dirname(projectDir), 'P077');
  fs.mkdirSync(folderPath, { recursive: true });
  const project = await admin.send('post', '/projects/link', { code: 'P077', name: 'By admin', folderPath, metadata: {} }, 201);
  await admin.send('put', `/projects/${project._id}`, { name: 'Renamed', folderPath, status: 'ACTIVE', metadata: {} }, 200);
  for (const url of ['/dashboard', '/my-work', '/tasks', '/register-items', '/register-items/verification-queue', `/tasks/${task}`, `/files?projectId=${projectId}`, '/reviews', '/reports/hurdles',
    `/reports/team?date=${today()}`, `/reports/${today()}`, `/weekly?userId=${outsider.id}`, '/weekly/people', '/transmittals']) await admin.send('get', url, undefined, 200);
  for (const c of [junior, senior]) await c.send('get', '/dashboard', undefined, 403);
  const visible = await junior.send('get', '/tasks', undefined, 200); // a draftsman gets the same list, with own tasks only
  expect(visible.map((t: any) => t._id)).toEqual([seniors]);
  await junior.send('get', '/register-items', undefined, 403);
});

test('an administrator cannot decide about their own work or change another person\'s report', async () => {
  const task = await makeTask(senior, projectId, admin.id); // possible without membership
  const own = await makeItem(admin, projectId, task);
  writePdf('own.pdf');
  await admin.send('post', `/register-items/${own.id}/files`, { path: 'own.pdf' }, 201);
  await admin.send('post', `/register-items/${own.id}/verify`, { fileConsistencyConfirmed: true }, 403);
  await admin.send('post', `/revisions/${own.revisionId}/start-work`, {}, 200);
  await admin.send('post', `/revisions/${own.revisionId}/submit`, { path: 'own.pdf', reviewerId: admin.id }, 400);
  const { reviewId } = await admin.send('post', `/revisions/${own.revisionId}/submit`, { path: 'own.pdf', reviewerId: senior.id }, 201);
  await admin.send('post', `/reviews/${reviewId}/confirm-check`, { comment: '' }, 403);
  await senior.send('post', `/reviews/${reviewId}/confirm-check`, { comment: '' }, 200);
  await senior.send('post', `/register-items/${own.id}/verify`, { fileConsistencyConfirmed: true }, 200);
  await admin.send('post', `/revisions/${own.revisionId}/approve-issue`, {}, 403);
  await admin.send('post', `/tasks/${task}/submit`, {}, 200);
  await admin.send('post', `/tasks/${task}/accept`, {}, 403);
  await admin.send('post', '/tasks', { projectId, ownerId: admin.id, title: 'x', workType: 'OTHER' }, 400);
  const mine = await admin.send('get', `/reports/${today()}`, undefined, 200);
  await admin.send('put', `/reports/entries/${mine.entries[0]._id}`, line(), 200);
  await admin.send('post', `/reports/${today()}/submit`, {}, 200);

  const report = await other.send('get', `/reports/${today()}`, undefined, 200);
  await admin.send('put', `/reports/entries/${report.entries[0]._id}`, line(), 403);
});

test('an Architect outside the project sees no project work', async () => {
  const task = await makeTask(senior, projectId, other.id);
  for (const c of [outsider]) {
    await c.send('get', `/tasks/${task}`, undefined, 403);
    await c.send('get', `/projects/${projectId}`, undefined, 403);
    await c.send('get', `/files?projectId=${projectId}`, undefined, 403);
    await c.send('get', `/weekly?userId=${other.id}`, undefined, 403);
  }
  expect(await outsider.send('get', '/projects', undefined, 200)).toEqual([]);
});

test('juniors cannot do senior or admin work', async () => {
  await junior.send('post', '/tasks', { projectId, ownerId: other.id, title: 'x', workType: 'OTHER' }, 403);
  await junior.send('post', '/users', { name: 'x', username: 'xyz', password: 'long-password', role: 'ADMIN' }, 403);
  await junior.send('put', `/members/${projectId}`, { userId: junior.id, flags: {} }, 403);
  await junior.send('put', `/projects/${projectId}`, { name: 'x', metadata: {}, folderPath: 'C:\\', status: 'CLOSED' }, 403);
});

test('login is required, and changes need the CSRF token', async () => {
  await request(getApp()).get('/api/my-work').expect(401);
  await junior.agent.post('/api/notifications/read-all').expect(403);
  const users = await admin.send('get', '/users', undefined, 200);
  expect(JSON.stringify(users)).not.toContain('argon2');
});

test('a deactivated account or a new password ends open sessions', async () => {
  const temp = await login('temp', 'DRAFTSMAN');
  await temp.send('get', '/my-work', undefined, 200);
  await admin.send('post', `/users/${temp.id}/reset-password`, { password: 'Another-pass-1' }, 200);
  await temp.send('get', '/my-work', undefined, 401);
  const fresh = await request(getApp()).post('/api/auth/login').send({ username: 'temp', password: 'Another-pass-1' }).expect(200);
  expect(fresh.body.mustChangePassword).toBe(true);
  const gone = await login('gone', 'DRAFTSMAN');
  await User.updateOne({ _id: gone.id }, { active: false });
  await gone.send('get', '/my-work', undefined, 401);
});

test('a first password must be changed before anything else', async () => {
  const fresh = await login('fresh', 'DRAFTSMAN');
  await User.updateOne({ _id: fresh.id }, { mustChangePassword: true });
  await fresh.send('get', '/my-work', undefined, 403);
  await fresh.send('post', '/auth/change-password', { currentPassword: PASSWORD, newPassword: 'My-own-pass-22' }, 200);
  await fresh.send('get', '/my-work', undefined, 200);
});

test('repeated wrong passwords are blocked', async () => {
  const attempt = () => request(getApp()).post('/api/auth/login').send({ username: 'nobody', password: 'wrong' });
  const codes = [];
  for (let i = 0; i < 10; i++) codes.push((await attempt()).status);
  expect(codes.slice(0, 8)).toEqual(Array(8).fill(401));
  expect(codes[9]).toBe(429);
});

test('an administrator can assign a task to anyone, who then joins the project', async () => {
  const p = await makeProject([[senior, ALL]], 'P066');
  const fresh = await login('newcomer', 'DRAFTSMAN');
  await fresh.send('get', `/projects/${p}`, undefined, 403);
  await senior.send('post', '/tasks', { projectId: p, ownerId: fresh.id, title: 'x', workType: 'OTHER' }, 400);
  const task = await makeTask(admin, p, fresh.id);
  await makeTask(admin, p, fresh.id);
  await fresh.send('post', `/tasks/${task}/start`, {}, 200);
  const members = await senior.send('get', `/members/${p}`, undefined, 200);
  const joined = members.filter((m: any) => m.userId === fresh.id);
  expect(joined).toHaveLength(1);
  expect(joined[0].flags).toMatchObject({ canCreateRegister: true, canReview: false, isLead: false });
});
