import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { IssuedNumber, RegisterItem, Task } from '../src/models/index.ts';
import { ALL, login, makeItem, makeProject, start, stop, writePdf, type Client } from './helpers.ts';

let senior: Client, senior2: Client, junior: Client, admin: Client, projectId: string;
beforeAll(async () => {
  await start();
  [senior, senior2, junior, admin] = [await login('senior', 'ARCHITECT'), await login('senior2', 'ARCHITECT'), await login('junior', 'DRAFTSMAN'), await login('admin', 'ADMIN')];
  projectId = await makeProject([[senior, ALL], [senior2, ALL], [junior, ['canCreateRegister']]]);
});
afterAll(stop);

test('50 simultaneous entries give 50 unique numbers, starting at 101 without gaps', async () => {
  const items = await Promise.all(Array.from({ length: 50 }, () => makeItem(junior, projectId)));
  const numbers = items.map((i) => i.number).sort();
  expect(new Set(numbers).size).toBe(50);
  expect(numbers[0]).toBe('P001_B01_AR_101');
  expect(numbers[49]).toBe('P001_B01_AR_150');
  expect(await IssuedNumber.countDocuments()).toBe(50);
});

test('a cancelled number is never used again', async () => {
  const item = await makeItem(junior, projectId);
  await junior.send('post', `/register-items/${item.id}/cancel`, { reason: 'Not needed' }, 200);
  const next = await makeItem(junior, projectId);
  expect(next.number).not.toBe(item.number);
  expect((await IssuedNumber.findOne({ number: item.number }))?.status).toBe('CANCELLED');
});

test('a correction keeps the same record and remembers the old number', async () => {
  const item = await makeItem(junior, projectId);
  const { number } = await senior.send('put', `/register-items/${item.id}`, { itemType: 'DRAWING', domainCode: 'B01', classCode: 'ST', title: 'Beam' }, 200);
  expect(number).toBe('P001_B01_ST_101');
  expect((await RegisterItem.findById(item.id))?.number).toBe(number);
  const numbers = await IssuedNumber.find({ registerItemId: item.id }).sort('createdAt');
  expect(numbers.map((n) => [n.number, n.status])).toEqual([[item.number, 'SUPERSEDED'], [number, 'ACTIVE']]);
});

test('a failed entry does not use up a number', async () => {
  const before = await IssuedNumber.countDocuments();
  await junior.send('post', '/register-items', { projectId, itemType: 'DRAWING', domainCode: 'B01', classCode: 'AR', title: 'X', taskId: 'a'.repeat(24) }, 400);
  expect(await IssuedNumber.countDocuments()).toBe(before);
});

test('verification needs a linked file, a confirmation and somebody else', async () => {
  writePdf('verify.pdf');
  const item = await makeItem(senior, projectId);
  const url = `/register-items/${item.id}/verify`;
  const confirmed = { fileConsistencyConfirmed: true };
  await senior2.send('post', url, confirmed, 409); // no file yet
  await senior.send('post', `/register-items/${item.id}/files`, { path: 'verify.pdf' }, 201);
  await senior.send('post', url, confirmed, 403); // own entry
  await junior.send('post', url, confirmed, 403);
  await senior2.send('post', url, {}, 400);
  await senior2.send('post', url, confirmed, 200);
  await senior2.send('post', url, confirmed, 409);
  await senior2.send('put', `/register-items/${item.id}`, { itemType: 'DRAWING', domainCode: 'B01', classCode: 'ST', title: 'x' }, 409);
});

test('a returned entry can be corrected and sent again', async () => {
  const item = await makeItem(junior, projectId);
  await senior.send('post', `/register-items/${item.id}/return`, { reason: 'Wrong title' }, 200);
  await junior.send('post', `/register-items/${item.id}/resubmit`, {}, 200);
  expect((await RegisterItem.findById(item.id))?.entryStatus).toBe('PROVISIONAL');
  const inbox = await junior.send('get', '/notifications', undefined, 200);
  expect(inbox.items.some((n: any) => n.message.includes('Wrong title'))).toBe(true);
});

test('the numbering rule is locked once numbers exist', async () => {
  const settings = await admin.send('get', '/settings', undefined, 200);
  await admin.send('put', '/settings', { ...settings, serialScope: 'PROJECT' }, 409);
  await admin.send('put', '/settings', { ...settings, studioName: 'New name' }, 200);
});

test('in the standard folders every task and entry gets its own number, from 01 in each folder', async () => {
  const create = (category: string, year: number, name: string) => admin.send('post', '/projects', { category, year, serial: '01', name, buildingName: 'HALL', metadata: {} }, 201);
  const [g, r, next] = [await create('GOVERNMENT', 2026, 'Hall'), await create('RESIDENTIAL', 2026, 'Villa'), await create('GOVERNMENT', 2027, 'School')];
  expect([g.code, r.code, next.code]).toEqual(['G1_2026', 'R1_2026', 'G1_2027']);
  for (const p of [g, next]) await admin.send('put', `/members/${p._id}`, { userId: junior.id, flags: { canCreateRegister: true } }, 200);
  const folders = await junior.send('get', `/projects/${g._id}/folders`, undefined, 200);
  expect(folders).toHaveLength(15);
  expect(folders[0]).toBe('01 DPR\\01 LOGS');

  const task = async (projectId: string, folder: string) => (await admin.send('post', '/tasks', { projectId, ownerId: admin.id, draftsmanIds: [junior.id], title: 'T', workType: 'DRAWING', folder }, 201)).number;
  const entry = (folder: string, status = 201) => junior.send('post', '/register-items', { projectId: g._id, itemType: 'DRAWING', title: 'Plan', folder }, status);
  expect(await task(g._id, '01 DPR\\02 DOCUMENTS')).toBe('G1_2026_DPR_DOCUMENTS_01');
  const item = await entry('01 DPR\\02 DOCUMENTS');
  expect(item.number).toBe('G1_2026_DPR_DOCUMENTS_02');
  expect(await task(g._id, '01 DPR\\06 HALL')).toBe('G1_2026_DPR_HALL_01');
  await Task.updateMany({ projectId: g._id }, { status: 'COMPLETED' }); // GFC comes after DPR
  expect(await task(g._id, '02 GFC\\02 DOCUMENTS')).toBe('G1_2026_GFC_DOCUMENTS_01');
  expect(await task(next._id, '01 DPR\\02 DOCUMENTS')).toBe('G1_2027_DPR_DOCUMENTS_01');
  const many = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? task(g._id, '02 GFC\\07 3D WORK') : entry('02 GFC\\07 3D WORK').then((x) => x.number))));
  expect(many.sort()).toEqual(Array.from({ length: 20 }, (_, i) => `G1_2026_GFC_3D_${String(i + 1).padStart(2, '0')}`));

  // The save folder follows the choice; another folder gives a new number; the folder must be real.
  expect((await junior.send('get', `/register-items/${item._id}`, undefined, 200)).saveFolder).toMatch(/01 DPR\\02 DOCUMENTS$/);
  expect((await junior.send('put', `/register-items/${item._id}`, { itemType: 'DRAWING', title: 'Plan', folder: '02 GFC\\08 PRESENTATION' }, 200)).number).toBe('G1_2026_GFC_PRESENTATION_01');
  for (const bad of ['', '..\\..', '01 DPR', '01 DPR\\99 NOTHING', '01 DPR\\01 LOGS', '02 GFC\\01 logs']) await entry(bad, 400);
});

test('GFC tasks start only when all DPR tasks are completed, also in older projects with a WORKING folder', async () => {
  const p = await admin.send('post', '/projects', { category: 'GOVERNMENT', year: 2028, serial: '01', name: 'Order', buildingName: 'HALL', metadata: {} }, 201);
  fs.renameSync(path.join(p.folderPath, '02 GFC'), path.join(p.folderPath, '02 WORKING'));
  const gfc = '02 WORKING\\02 DOCUMENTS';
  const add = (by: Client, folder: string, status: number) => by.send('post', '/tasks', { projectId: p._id, ownerId: senior.id, title: 'T', workType: 'DRAWING', folder }, status);
  const stage = () => admin.send('get', `/projects/${p._id}/stage`, undefined, 200);
  await add(admin, gfc, 409); // no DPR work yet
  const [a, b] = [await add(admin, '01 DPR\\02 DOCUMENTS', 201), await add(admin, '01 DPR\\03 PRESENTATION', 201)];
  await Task.updateOne({ _id: a._id }, { status: 'COMPLETED' });
  expect(await stage()).toEqual({ total: 2, completed: 1, gfcOpen: false });
  await add(admin, gfc, 409);
  await Task.updateOne({ _id: b._id }, { status: 'COMPLETED' });
  expect(await stage()).toEqual({ total: 2, completed: 2, gfcOpen: true });
  expect((await add(admin, gfc, 201)).number).toBe('G1_2028_GFC_DOCUMENTS_01');
  await junior.send('get', `/projects/${p._id}/stage`, undefined, 403);
});
