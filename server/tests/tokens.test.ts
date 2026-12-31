import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Counter, Notification, ProjectMember, Task, Token, User } from '../src/models/index.ts';
import { migrate, needsMigration } from '../src/services/migration.ts';
import { today } from '../src/utils/dates.ts';
import { ALL, line, login, makeItem, makeProject, makeTask, start, stop, writePdf, type Client } from './helpers.ts';
import { workImageDir } from '../src/config.ts';

let admin: Client, architect: Client, architect2: Client, drafter: Client, drafter2: Client, outsider: Client, projectId: string;
beforeAll(async () => {
  await start();
  admin = await login('admin', 'ADMIN');
  architect = await login('architect', 'ARCHITECT');
  architect2 = await login('architect2', 'ARCHITECT');
  drafter = await login('drafter', 'DRAFTSMAN');
  drafter2 = await login('drafter2', 'DRAFTSMAN');
  outsider = await login('outsider', 'DRAFTSMAN');
  projectId = await makeProject([[architect, ALL], [architect2, ALL], [drafter, ['canCreateRegister']], [drafter2, ['canCreateRegister']]]);
});
afterAll(stop);

const token = (assignedTo: string, over: object = {}) => ({ title: 'Token', assignedTo, tokenType: 'PRODUCTION', dueDate: '2030-01-15', ...over });
const newTask = (by: Client, over: object = {}, status = 201) =>
  by.send('post', '/tasks', { projectId, ownerId: architect.id, title: 'Plan', workType: 'DRAWING', draftsmanIds: [drafter.id], ...over }, status);
const read = (id: string, by = architect) => by.send('get', `/tasks/${id}`, undefined, 200);
const move = async (by: Client, id: string, ...steps: string[]) => { for (const s of steps) await by.send('post', `/tokens/${id}/${s}`, { reason: 'Fix it' }, 200); };
/** Older data can hold tokens of Architects and administrators. New ones go to draftsmen only. */
const older = async (task: { _id: string }, person: Client, i = 0) => {
  const [t] = (await read(task._id)).tokens.slice(i);
  await Token.updateOne({ _id: t._id }, { assignedTo: person.id });
  return t;
};

test('a task is created with its tokens, and typed numbers are ignored', async () => {
  const task = await newTask(architect, { priority: 'HIGH', tokens: [token(drafter.id, { tokenNo: 'X-1' }), token(drafter2.id)] });
  expect(task.taskNo).toMatch(/^TASK-\d{3}$/);
  const full = await read(task._id);
  expect(full.tokens.map((t: any) => t.tokenNo)).toEqual([`${task.taskNo}-T01`, `${task.taskNo}-T02`]);
  expect(full).toMatchObject({ priority: 'HIGH', status: 'PENDING', progress: { approved: 0, total: 2 } });
  const next = await newTask(architect, { tokens: [token(drafter.id)] });
  expect((await read(next._id)).tokens[0].tokenNo).toBe(`${next.taskNo}-T01`); // starts again for each task
});

test('the tokens of a new task have every column of the sheet, with the same checks', async () => {
  const column = await admin.send('post', '/token-columns', { name: 'Sheet size', kind: 'TEXT' }, 201);
  const all = { domainCode: 'B01', disciplineCode: 'AR', priority: 'HIGH', custom: { [column.key]: 'A1' } };
  const task = await newTask(architect, { tokens: [token(drafter.id, all)] });
  expect((await read(task._id)).tokens[0]).toMatchObject({ title: 'Token', tokenType: 'PRODUCTION', dueDate: '2030-01-15', ...all });
  const before = await Task.countDocuments();
  for (const wrong of [{ tokenType: '' }, { dueDate: '' }, { disciplineCode: 'NOPE' }, { priority: 'NOPE' }, { custom: { nope: 'x' } }]) await newTask(architect, { tokens: [token(drafter.id, wrong)] }, 400);
  expect(await Task.countDocuments()).toBe(before);
  await Token.deleteMany({ taskId: task._id });
  await admin.send('delete', `/token-columns/${column._id}`, undefined, 200);
});

test('nothing is saved when one token is wrong', async () => {
  const before = [await Task.countDocuments(), await Token.countDocuments()];
  await newTask(architect, { tokens: [token(drafter.id), token(outsider.id)] }, 400);
  await newTask(architect, { tokens: [token(drafter.id), token(drafter.id, { title: ' ' })] }, 400);
  await newTask(architect, { ownerId: drafter.id }, 400);
  await newTask(architect, { draftsmanIds: [architect2.id] }, 400);
  expect([await Task.countDocuments(), await Token.countDocuments()]).toEqual(before);
});

test('simultaneous tokens and tasks never get the same number, and deleted numbers are not used again', async () => {
  const task = await newTask(architect);
  const add = (by: Client, who: string) => by.send('post', `/tasks/${task._id}/tokens`, token(who), 201);
  const made = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? add(drafter, drafter.id) : add(architect, drafter.id))));
  expect(made.map((t) => t.tokenNo).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `${task.taskNo}-T${String(i + 1).padStart(2, '0')}`));
  await admin.send('delete', `/tokens/${made.find((t) => t.tokenNo.endsWith('T12'))._id}`, undefined, 200);
  expect((await add(drafter, drafter.id)).tokenNo).toBe(`${task.taskNo}-T13`);

  const tasks = await Promise.all(Array.from({ length: 8 }, () => newTask(architect)));
  expect(new Set(tasks.map((t) => t.taskNo)).size).toBe(8);
  await admin.send('delete', `/tasks/${tasks[0]._id}`, undefined, 200);
  expect(tasks.map((t) => t.taskNo)).not.toContain((await newTask(architect)).taskNo);
});

test('a draftsman sees only assigned tasks, adds tokens for themselves and changes only their own status', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id)] });
  const leaders = await older(task, architect);
  const ids = async (c: Client) => (await c.send('get', '/tasks', undefined, 200)).map((t: any) => t._id);
  expect(await ids(drafter)).toContain(task._id);
  expect(await ids(drafter2)).not.toContain(task._id);
  await drafter2.send('get', `/tasks/${task._id}`, undefined, 403);
  await drafter2.send('post', `/tasks/${task._id}/tokens`, token(drafter2.id), 403);
  await outsider.send('get', `/tasks/${task._id}`, undefined, 403);

  await newTask(drafter, {}, 403);
  await drafter.send('post', `/tasks/${task._id}/tokens`, token(drafter2.id), 403);
  const own = await drafter.send('post', `/tasks/${task._id}/tokens`, token(drafter.id), 201);
  // Their own token can be corrected until it is approved. What came with assigned work stays.
  const edit = (id: string, row: object, status: number, by = drafter) => by.send('put', '/tokens/sheet', { rows: [{ id, ...row }] }, status);
  await edit(own._id, { title: 'New', dueDate: today() }, 200);
  await edit(own._id, { assignedTo: drafter2.id }, 403);
  await edit(own._id, { title: 'Not mine' }, 403, drafter2);
  await edit(leaders._id, { title: 'Mine' }, 403);
  const [given] = (await read((await newTask(architect, { tokens: [token(drafter.id)] }))._id)).tokens;
  await edit(given._id, { title: 'Other work' }, 403);
  await edit(given._id, { tokenType: 'RFI' }, 200);
  await drafter.send('delete', `/tokens/${own._id}`, undefined, 403);
  await drafter.send('delete', `/tasks/${task._id}`, undefined, 403);
  await drafter.send('put', `/tasks/${task._id}`, { title: 'x', workType: 'OTHER' }, 403);
  await drafter.send('post', `/tokens/${leaders._id}/start`, {}, 403);
  await drafter2.send('post', `/tokens/${own._id}/start`, {}, 403);
  await move(drafter, own._id, 'start', 'submit');
  await edit(own._id, { disciplineCode: 'AR' }, 200);
  for (const step of ['approve', 'rework']) await drafter.send('post', `/tokens/${own._id}/${step}`, { reason: 'x' }, 403);
  expect((await drafter.send('get', '/tokens/mine', undefined, 200)).map((t: any) => t._id)).toContain(own._id);
  expect((await drafter2.send('get', '/tokens/mine', undefined, 200)).map((t: any) => t._id)).not.toContain(own._id);
});

test('a draftsman writes the work, and the token goes straight to approval', async () => {
  const task = await newTask(architect);
  const add = (by: Client, body: object, status: number) => by.send('post', `/tasks/${task._id}/tokens`, { assignedTo: drafter.id, submit: true, ...body }, status);
  await add(drafter, { title: ' ' }, 400);
  await add(architect, { title: 'x' }, 403); // nobody submits for somebody else
  const made = await add(drafter, { title: 'Drew the plan' }, 201);
  expect(made.tokenNo).toBe(`${task.taskNo}-T01`);
  const full = await read(task._id);
  expect(full.status).toBe('ACTIVE');
  expect(full.tokens[0]).toMatchObject({ title: 'Drew the plan', status: 'SUBMITTED', dueDate: null, can: { decide: true } });
  expect(await Notification.countDocuments({ userId: architect.id, message: new RegExp(`submitted ${made.tokenNo}`) })).toBe(1);
  // Only an administrator can still correct handed-in work, and it stays with the person who did it.
  expect((await read(task._id, architect)).tokens[0].can.edit).toBe(false);
  await architect.send('put', `/tokens/${made._id}`, token(drafter.id, { title: 'Changed' }), 409);
  expect((await read(task._id, admin)).tokens[0].can.edit).toBe(true);
  await admin.send('put', `/tokens/${made._id}`, token(drafter2.id), 409);
  await admin.send('put', `/tokens/${made._id}`, token(drafter.id, { title: 'Corrected' }), 200);
  expect((await read(task._id)).tokens[0]).toMatchObject({ title: 'Corrected', status: 'SUBMITTED' });
  await move(architect, made._id, 'approve');
  await move(drafter, made._id, 'complete');
  expect((await read(task._id)).status).toBe('COMPLETED');
});

test('the sheet of a draftsman makes a token of every row, or of none', async () => {
  const [one, two, foreign] = [await newTask(architect), await newTask(architect), await newTask(architect, { draftsmanIds: [drafter2.id] })];
  const row = (taskId: string, over: object = {}) => ({ taskId, tokenType: 'PRODUCTION', title: 'Plan', dueDate: today(), priority: 'HIGH', domainCode: 'B01', disciplineCode: 'AR', deliverableCode: '', ...over });
  const send = (by: Client, rows: object[], status: number) => by.send('post', '/tokens/sheet', { rows }, status);
  await send(drafter, [], 400);
  await send(drafter, [row(one._id), row(two._id, { title: ' ' })], 400);
  await send(drafter, [row(one._id), row(two._id, { disciplineCode: 'B01' })], 400); // a domain is not a discipline
  await send(drafter, [row(one._id), row(foreign._id)], 403);
  await send(drafter, [row(one._id, { tokenType: 'DRAWING' })], 400);
  await send(drafter, [row(one._id, { dueDate: '' })], 400);
  await send(architect, [row(one._id)], 400); // an Architect assigns work, so a draftsman is needed
  await send(drafter, [row(one._id, { assignedTo: drafter2.id })], 403);
  expect(await Token.countDocuments({ taskId: { $in: [one._id, two._id, foreign._id] } })).toBe(0);

  const serial = async () => (await drafter.send('get', '/tokens/next-serials', undefined, 200));
  expect(await serial()).toMatchObject({ [one._id]: 1, [two._id]: 1 });
  expect(await serial()).not.toHaveProperty(foreign._id);

  const made = await send(drafter, [row(one._id), row(two._id, { tokenType: 'RFI' }), row(one._id, { title: 'Section', domainCode: '', disciplineCode: '' })], 201);
  expect(made.map((t: any) => t.tokenNo).sort()).toEqual([`${one.taskNo}-T01`, `${one.taskNo}-T02`, `${two.taskNo}-T01`].sort());
  const full = await read(one._id);
  expect(full.status).toBe('ACTIVE');
  expect(full.tokens[0]).toMatchObject({ title: 'Plan', tokenType: 'PRODUCTION', dueDate: today(), priority: 'HIGH', domainCode: 'B01', disciplineCode: 'AR', status: 'SUBMITTED', can: { decide: true } });
  expect(full.tokens[1]).toMatchObject({ title: 'Section', status: 'SUBMITTED' });
  expect(await serial()).toMatchObject({ [one._id]: 3, [two._id]: 2 });
  expect((await read(two._id)).tokens[0]).toMatchObject({ tokenType: 'RFI', assignedTo: { _id: drafter.id } });
});

test('administrators and Architects assign and edit tokens on the sheet', async () => {
  const [one, two] = [await newTask(architect), await newTask(architect)];
  const row = (taskId: string, over: object = {}) => ({ taskId, tokenType: 'PRODUCTION', title: 'Plan', dueDate: today(), assignedTo: drafter.id, domainCode: 'B01', disciplineCode: 'AR', deliverableCode: '', ...over });
  await admin.send('post', '/tokens/sheet', { rows: [row(one._id), row(two._id, { assignedTo: architect2.id })] }, 400);
  await admin.send('post', '/tokens/sheet', { rows: [row(one._id), row(one._id, { assignedTo: drafter2.id }), row(two._id)] }, 201);
  await architect2.send('post', '/tokens/sheet', { rows: [row(two._id)] }, 201);
  const full = await read(one._id);
  expect(full.tokens.map((t: any) => [t.status, t.assignedTo._id])).toEqual([['PENDING', drafter.id], ['PENDING', drafter2.id]]);
  expect(full.draftsmanIds.map((d: any) => d._id)).toEqual([drafter.id, drafter2.id]);
  expect((await admin.send('get', '/tokens/next-serials', undefined, 200))[two._id]).toBe(3);

  const [a, b] = full.tokens;
  await move(drafter, a._id, 'start', 'submit');
  await move(architect, a._id, 'approve');
  const edit = (by: Client, rows: object[], status: number) => by.send('put', '/tokens/sheet', { rows }, status);
  await edit(drafter, [{ id: a._id, title: 'Mine' }], 403);
  await edit(admin, [{ id: a._id, priority: 'RFI' }], 400);
  await edit(architect, [{ id: b._id, title: 'New' }, { id: a._id, title: 'New' }], 409); // approved work: administrator only
  await edit(admin, [{ id: b._id, title: 'New' }, { id: a._id, domainCode: 'AR' }], 400);
  await edit(admin, [{ id: a._id, assignedTo: drafter2.id }], 409);
  expect((await read(one._id)).tokens[1].title).toBe('Plan'); // nothing was saved
  await edit(admin, [{ id: a._id, tokenType: 'RFI', priority: 'URGENT', dueDate: null }, { id: b._id, title: 'New', disciplineCode: 'ST', assignedTo: drafter.id }], 200);
  const after = (await read(one._id)).tokens;
  expect(after[0]).toMatchObject({ title: 'Plan', tokenType: 'RFI', priority: 'URGENT', dueDate: null, domainCode: 'B01', status: 'APPROVED' });
  expect(after[1]).toMatchObject({ title: 'New', disciplineCode: 'ST', assignedTo: { _id: drafter.id }, status: 'PENDING' });
});

test('the administrator adds, renames and deletes the options of the dropdowns', async () => {
  const list = async (type: string) => (await drafter.send('get', '/codes', undefined, 200)).filter((c: any) => c.type === type);
  const add = (body: object, status = 201, by = admin) => by.send('post', '/codes', body, status);
  await add({ type: 'TOKEN_TYPE', label: 'Site query' }, 403, architect);
  await add({ type: 'DELIVERABLE', label: 'Schedule' }, 400); // this list needs a code
  const made = await add({ type: 'TOKEN_TYPE', label: 'Site query' });
  expect(made.code).toBe('SITEQUERY');
  await add({ type: 'TOKEN_TYPE', label: 'site QUERY' }, 409);
  const hindi = await add({ type: 'TOKEN_TYPE', label: 'काम' });
  expect((await add({ type: 'TOKEN_TYPE', label: 'जांच' })).code).not.toBe(hindi.code);
  await admin.send('put', `/codes/${hindi._id}`, { label: 'RFI', active: true }, 409);
  await admin.send('put', `/codes/${made._id}`, { label: 'Site question', active: true }, 200);

  const task = await newTask(architect);
  const row = (tokenType: string) => ({ taskId: task._id, tokenType, title: 'Plan', dueDate: today() });
  await drafter.send('post', '/tokens/sheet', { rows: [row('SITEQUERY')] }, 201);
  await architect.send('delete', `/codes/${made._id}`, undefined, 403);
  expect(await admin.send('delete', `/codes/${hindi._id}`, undefined, 200)).toEqual({ hidden: false });
  expect(await admin.send('delete', `/codes/${made._id}`, undefined, 200)).toEqual({ hidden: true }); // a token uses it
  expect((await list('TOKEN_TYPE')).find((c: any) => c.code === 'SITEQUERY')).toMatchObject({ label: 'Site question', active: false });
  await drafter.send('post', '/tokens/sheet', { rows: [row('SITEQUERY')] }, 400);
  const [old] = (await read(task._id)).tokens;
  await admin.send('put', '/tokens/sheet', { rows: [{ id: old._id, title: 'Changed', tokenType: 'SITEQUERY' }] }, 200); // the token keeps it
  expect((await add({ type: 'TOKEN_TYPE', label: 'Site question' }))._id).toBe(made._id); // it comes back

  const priorities = await list('TOKEN_PRIORITY');
  for (const p of priorities.slice(1)) await admin.send('delete', `/codes/${p._id}`, undefined, 200);
  await admin.send('delete', `/codes/${priorities[0]._id}`, undefined, 409); // the last one stays
  for (const p of priorities.slice(1)) await add({ type: 'TOKEN_PRIORITY', label: p.label });
});

test('the administrator renames, hides, adds and deletes the columns of the sheet', async () => {
  const columns = () => drafter.send('get', '/token-columns', undefined, 200);
  const add = (body: object, status = 201, by = admin) => by.send('post', '/token-columns', body, status);
  const byKey = async (key: string) => (await columns()).find((c: any) => c.key === key);
  const change = async (key: string, body: object, status = 200) => { const c = await byKey(key); return admin.send('put', `/token-columns/${c._id}`, { name: c.name, active: c.active, ...body }, status); };
  expect((await columns()).map((c: any) => c.name)).toEqual(['Token no.', 'Project', 'Task', 'Domain', 'Discipline', 'Deliverable', 'Token type', 'Description', 'Assigned to', 'Deadline', 'Priority']);
  await add({ name: 'Floor', kind: 'LIST' }, 403, architect);
  await add({ name: 'priority', kind: 'TEXT' }, 409);
  await change('title', { name: 'Work' });

  const [floor, size, visit] = [await add({ name: 'Floor', kind: 'LIST' }), await add({ name: 'Sheet size', kind: 'TEXT' }), await add({ name: 'Visit', kind: 'DATE' })];
  const ground = await admin.send('post', '/codes', { type: floor.list, label: 'Ground floor' }, 201);
  await admin.send('post', '/codes', { type: 'NOTHING', label: 'x' }, 400);
  const task = await newTask(architect);
  const send = (over: object, status: number) => drafter.send('post', '/tokens/sheet', { rows: [{ taskId: task._id, tokenType: 'RFI', title: 'Plan', dueDate: today(), ...over }] }, status);
  await send({ custom: { [floor.key]: 'NO' } }, 400);
  await send({ custom: { [visit.key]: 'tomorrow' } }, 400);
  await send({ custom: { 'a.$b': 'x' } }, 400);
  await send({ dueDate: '' }, 400);
  await change('dueDate', { active: false });
  await send({ dueDate: '', custom: { [floor.key]: ground.code, [size.key]: 'A1' } }, 201); // a hidden column is not asked for
  await change('dueDate', { active: true });

  const [t] = (await read(task._id)).tokens;
  expect(t.custom).toEqual({ [floor.key]: ground.code, [size.key]: 'A1' });
  expect(await admin.send('delete', `/token-columns/${visit._id}`, undefined, 200)).toEqual({ hidden: false });
  expect(await admin.send('delete', `/token-columns/${floor._id}`, undefined, 200)).toEqual({ hidden: true }); // a token has a value in it
  await admin.send('put', '/tokens/sheet', { rows: [{ id: t._id, custom: { [size.key]: 'A0' } }] }, 200);
  expect((await read(task._id, admin)).tokens[0].custom).toEqual({ [floor.key]: ground.code, [size.key]: 'A0' }); // the other value stays
  await change('title', { name: 'Description' });

  // Every column can be deleted. A token without a description is called after what it is.
  await send({ title: '' }, 400);
  for (const c of await columns()) await admin.send('delete', `/token-columns/${c._id}`, undefined, 200);
  expect((await columns()).filter((c: any) => c.active)).toEqual([]);
  await send({ title: '' }, 201);
  await send({ title: '', tokenType: '', dueDate: '' }, 201);
  const made = (await read(task._id)).tokens.slice(-2);
  expect(made[0].title).toBe('RFI');
  expect(made[1].title).toBe(made[1].tokenNo.replace('TASK-', ''));
  for (const c of (await columns()).filter((x: any) => x.builtIn)) await admin.send('put', `/token-columns/${c._id}`, { name: c.name, active: true }, 200);

  // Task is a column that can be deleted and used again. The order is the same for everybody.
  const place = await byKey('taskId');
  expect(await admin.send('delete', `/token-columns/${place._id}`, undefined, 200)).toEqual({ hidden: true });
  expect((await byKey('taskId')).active).toBe(false);
  await admin.send('put', `/token-columns/${place._id}`, { name: 'Task', active: true }, 200);
  const old = (await columns()).map((c: any) => c._id);
  const turned = [...old].reverse();
  await architect.send('put', '/token-columns/order', { ids: turned }, 403);
  await admin.send('put', '/token-columns/order', { ids: turned.slice(1) }, 409);
  await admin.send('put', '/token-columns/order', { ids: turned }, 200);
  expect((await columns()).map((c: any) => c._id)).toEqual(turned);
  await admin.send('put', '/token-columns/order', { ids: old }, 200);
});

test('the administrator chooses which people see a column', async () => {
  const columns = (by: Client) => by.send('get', '/token-columns', undefined, 200);
  const find = async (by: Client, key: string) => (await columns(by)).find((c: any) => c.key === key);
  const task = await newTask(architect, { tokens: [token(drafter.id)] });
  const [t] = (await read(task._id)).tokens;
  await admin.send('put', '/tokens/sheet', { rows: [{ id: t._id, tokenType: 'RFI', dueDate: today() }] }, 200);
  const type = await find(admin, 'tokenType');
  const save = (hiddenFor: string[], status = 200, by = admin) => by.send('put', `/token-columns/${type._id}`, { name: type.name, active: true, hiddenFor }, status);
  await save([drafter.id], 403, architect);
  await save([drafter.id, admin.id]);
  expect((await find(drafter, 'tokenType')).active).toBe(false);
  expect((await find(drafter, 'tokenType')).hiddenFor).toBeUndefined();
  for (const other of [drafter2, architect, admin]) expect((await find(other, 'tokenType')).active).toBe(true); // an administrator always sees it
  // The value does not reach the person at all, and is not asked for.
  const mine = (await drafter.send('get', '/tokens/mine', undefined, 200)).find((x: any) => x._id === t._id);
  expect(mine.tokenType).toBeUndefined();
  expect(mine.dueDate).toBe(today());
  expect((await read(task._id, drafter)).tokens[0].tokenType).toBeUndefined();
  expect((await read(task._id, architect)).tokens[0].tokenType).toBe('RFI');
  await drafter.send('post', '/tokens/sheet', { rows: [{ taskId: task._id, title: 'Plan', dueDate: today() }] }, 201);
  await architect.send('post', '/tokens/sheet', { rows: [{ taskId: task._id, title: 'Plan', dueDate: today(), assignedTo: drafter.id }] }, 400);
  await admin.send('put', `/token-columns/${type._id}`, { name: 'Kind', active: true }, 200); // a new name keeps the choice
  expect((await find(drafter, 'tokenType')).active).toBe(false);
  await save([]);
  expect((await find(drafter, 'tokenType')).active).toBe(true);
});

test('after the approval the draftsman describes the work and adds pictures', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id)] });
  const [t] = (await read(task._id)).tokens;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')]);
  const csrf = (await drafter.agent.get('/api/auth/me')).body.csrfToken;
  const upload = async (data: Buffer, type: string, status: number) => {
    const r = await drafter.agent.post(`/api/tokens/${t._id}/images?name=${encodeURIComponent('Küche 1.png')}`).set('x-csrf-token', csrf).set('Content-Type', type).send(data);
    expect(r.status, JSON.stringify(r.body)).toBe(status);
    return r.body;
  };
  await drafter.send('put', `/tokens/${t._id}/work`, { note: 'x' }, 409); // not approved yet
  await upload(png, 'image/png', 409);
  await move(drafter, t._id, 'start', 'submit');
  await move(architect, t._id, 'approve');
  expect((await drafter.send('get', '/tokens/mine', undefined, 200)).find((x: any) => x._id === t._id)).toMatchObject({ approvedBy: { _id: architect.id }, approvers: [] });
  await architect.send('put', `/tokens/${t._id}/work`, { note: 'x' }, 403);
  await drafter.send('put', `/tokens/${t._id}/work`, { note: 'Drew the plan' }, 200);
  await upload(Buffer.from('<svg onload="x"/>'), 'image/png', 400);
  await upload(png, 'image/svg+xml', 400);
  const image = await upload(png, 'image/png', 201);
  const folder = path.join(workImageDir(), t._id);
  expect(fs.readdirSync(folder).length).toBe(1);

  const [seen] = (await read(task._id)).tokens;
  expect(seen).toMatchObject({ workNote: 'Drew the plan', images: [{ name: 'Küche 1.png' }] });
  const url = `/tokens/${t._id}/images/${image._id}`;
  const shown = await architect.agent.get(`/api${url}`);
  expect(shown.headers['content-type']).toBe('image/png');
  expect(Buffer.from(shown.body).equals(png)).toBe(true);
  await drafter2.send('get', url, undefined, (await drafter2.send('get', `/tasks/${task._id}`)).status); // the same people as the task itself

  await move(drafter, t._id, 'complete');
  await drafter.send('put', `/tokens/${t._id}/work`, { note: 'Drew the plan and the section' }, 200);
  await architect.send('delete', url, undefined, 403);
  await drafter.send('delete', url, undefined, 200);
  expect(fs.readdirSync(folder)).toEqual([]);
  await upload(png, 'image/png', 201);
  await admin.send('delete', `/tasks/${task._id}`, undefined, 200);
  expect(fs.existsSync(folder)).toBe(false);
});

test('every Architect of the project assigns and decides tokens, but others do not', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id)] });
  const [t] = (await read(task._id)).tokens;
  await architect2.send('get', `/tasks/${task._id}`, undefined, 200);
  await architect2.send('post', `/tasks/${task._id}/tokens`, token(drafter.id), 201);
  await architect2.send('put', `/tokens/${t._id}`, token(drafter.id), 200);
  const stranger = await login('stranger', 'ARCHITECT'); // not a member of the project
  await stranger.send('post', `/tasks/${task._id}/tokens`, token(drafter.id), 403);
  await stranger.send('put', `/tokens/${t._id}`, token(drafter.id), 403);
  expect(await stranger.send('get', '/tokens', undefined, 200)).toEqual([]);
  await drafter.send('get', '/tokens', undefined, 403);
  await architect2.send('put', `/tasks/${task._id}`, { title: 'x', workType: 'OTHER' }, 403);
  await move(drafter, t._id, 'start', 'submit');
  await stranger.send('post', `/tokens/${t._id}/approve`, {}, 403);
  await drafter.send('post', `/tokens/${t._id}/approve`, {}, 403);
  const listed = (await architect2.send('get', '/tokens', undefined, 200)).find((x: { _id: string }) => x._id === t._id);
  expect(listed.can.decide).toBe(true);
  expect(await Notification.exists({ userId: architect2.id, link: `/tasks/${task._id}` })).toBeTruthy(); // told that it waits for a decision
  await move(architect2, t._id, 'approve');
  await architect.send('delete', `/tokens/${t._id}`, undefined, 403);
  await architect.send('delete', `/tasks/${task._id}`, undefined, 403);

  // The assigned Architect has the same rights as the one who created the task.
  const given = await newTask(architect, { ownerId: architect2.id, tokens: [token(drafter.id)] });
  const [g] = (await read(given._id)).tokens;
  await architect2.send('put', `/tokens/${g._id}`, token(drafter2.id, { title: 'Moved' }), 200); // drafter2 joins the task
  await drafter2.send('get', `/tasks/${given._id}`, undefined, 200);
  await drafter.send('post', `/tokens/${g._id}/start`, {}, 403);
  await move(drafter2, g._id, 'start', 'submit');
  await architect2.send('put', `/tokens/${g._id}`, token(drafter.id), 409); // no new person while it waits for a decision
  await move(architect2, g._id, 'approve');
});

test('rework needs a comment, and the task is completed only after every token is approved', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id), token(drafter.id)] });
  const [a, b] = (await read(task._id)).tokens;
  await drafter.send('post', `/tokens/${a._id}/submit`, {}, 409); // not started
  await move(drafter, a._id, 'start', 'submit');
  expect((await read(task._id)).status).toBe('ACTIVE');
  await architect.send('post', `/tokens/${a._id}/rework`, { reason: ' ' }, 400);
  await architect.send('post', `/tokens/${a._id}/rework`, { reason: 'Wrong scale' }, 200);
  expect((await read(task._id)).tokens[0]).toMatchObject({ status: 'REWORK', reworkComment: 'Wrong scale' });
  await move(drafter, a._id, 'start', 'submit');
  await move(architect, a._id, 'approve');
  expect(await read(task._id)).toMatchObject({ status: 'ACTIVE', progress: { approved: 1, total: 2 } });
  for (const step of ['submit', 'accept']) await architect.send('post', `/tasks/${task._id}/${step}`, {}, 409); // no way around the tokens
  await move(drafter, b._id, 'start', 'submit');
  await drafter.send('post', `/tasks/${task._id}/complete`, {}, 409); // one token is not approved yet
  await move(admin, b._id, 'approve');
  expect(await read(task._id)).toMatchObject({ status: 'ACTIVE', progress: { approved: 2, total: 2 } }); // waits for the last step
  for (const other of [architect, admin, drafter2]) await other.send('post', `/tasks/${task._id}/complete`, {}, 403);
  await drafter.send('post', `/tasks/${task._id}/complete`, {}, 200);
  await drafter.send('post', `/tasks/${task._id}/complete`, {}, 409);
  expect((await read(task._id)).tokens.map((t: any) => t.status)).toEqual(['COMPLETED', 'COMPLETED']);
  expect(await read(task._id)).toMatchObject({ status: 'COMPLETED', progress: { approved: 2, total: 2 } });

  await drafter.send('post', `/tasks/${task._id}/tokens`, token(drafter.id), 409);
  await architect.send('put', `/tokens/${b._id}`, token(drafter.id), 409);
  const extra = await architect.send('post', `/tasks/${task._id}/tokens`, token(drafter.id), 201);
  expect(await read(task._id)).toMatchObject({ status: 'ACTIVE', completedAt: null });
  await admin.send('delete', `/tokens/${extra._id}`, undefined, 200);
  expect((await read(task._id)).status).toBe('COMPLETED');
});

test('a task without tokens cannot be marked completed, and a task completed earlier stays completed', async () => {
  await drafter.send('post', `/tasks/${(await newTask(architect))._id}/complete`, {}, 409);
  const task = await newTask(architect, { tokens: [token(drafter.id), token(drafter.id)] });
  await Token.updateMany({ taskId: task._id }, { status: 'APPROVED' });
  await Task.updateOne({ _id: task._id }, { status: 'COMPLETED' }); // from before the last step existed
  await move(drafter, (await read(task._id)).tokens[0]._id, 'complete');
  expect((await read(task._id)).status).toBe('COMPLETED');
});

test('two completions at the same moment still complete the task', async () => {
  for (let round = 0; round < 5; round++) {
    const task = await newTask(architect, { tokens: [token(drafter.id), token(drafter.id)] });
    const { tokens } = await read(task._id);
    for (const t of tokens) await move(drafter, t._id, 'start', 'submit');
    await Promise.all([move(architect, tokens[0]._id, 'approve'), move(admin, tokens[1]._id, 'approve')]);
    await Promise.all(tokens.map((t: { _id: string }) => move(drafter, t._id, 'complete')));
    expect((await read(task._id)).status).toBe('COMPLETED');
  }
});

test('the task list shows the tokens with who can approve them and who did', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id), token(drafter.id)] });
  const listed = async (by: Client) => (await by.send('get', '/tasks', undefined, 200)).find((t: any) => t._id === task._id).tokens;
  const name = async (c: Client) => (await User.findById(c.id).orFail()).name;
  const [first] = await listed(architect);
  const names = [await name(architect), await name(architect2)].sort();
  expect([...first.approvers].sort()).toEqual(names);
  expect(first.approvedBy).toBeNull();
  await move(drafter, first._id, 'start', 'submit');
  await move(architect2, first._id, 'approve');
  for (const by of [architect, drafter, admin]) {
    const [done, open] = await listed(by);
    expect(done).toMatchObject({ status: 'APPROVED', approvedBy: { name: await name(architect2) }, approvers: [] });
    expect(done.approvedAt).toBeTruthy();
    expect(open).toMatchObject({ status: 'PENDING', approvedBy: null });
  }
  await move(drafter, first._id, 'complete');
  expect((await listed(architect))[0]).toMatchObject({ status: 'COMPLETED', approvedBy: { _id: architect2.id } });
});

test('nobody approves their own token, not even an administrator', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id), token(drafter.id)] });
  const [mine, admins] = [await older(task, architect), await older(task, admin, 1)];
  await move(architect, mine._id, 'start', 'submit');
  await move(admin, admins._id, 'start', 'submit');
  await architect.send('post', `/tokens/${mine._id}/approve`, {}, 403);
  await admin.send('post', `/tokens/${admins._id}/approve`, {}, 403);
  await move(admin, mine._id, 'approve');
  await move(architect, admins._id, 'approve');
  expect((await read(task._id)).progress).toEqual({ approved: 2, total: 2 });
});

test('an approved token is marked completed, and still counts as approved', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id), token(drafter.id)] });
  const [a, b] = (await read(task._id)).tokens;
  await move(drafter, a._id, 'start', 'submit');
  await drafter.send('post', `/tokens/${a._id}/complete`, {}, 409); // not approved yet
  await move(architect, a._id, 'approve');
  for (const other of [architect, admin]) await other.send('post', `/tokens/${a._id}/complete`, {}, 403);
  await move(drafter, a._id, 'complete');
  await drafter.send('post', `/tokens/${a._id}/complete`, {}, 409);
  for (const step of ['rework', 'approve']) await architect.send('post', `/tokens/${a._id}/${step}`, { reason: 'x' }, 409);
  await architect.send('put', `/tokens/${a._id}`, token(drafter.id), 409);
  expect(await read(task._id)).toMatchObject({ status: 'ACTIVE', progress: { approved: 1, total: 2 } });
  await move(drafter, b._id, 'start', 'submit');
  await move(architect, b._id, 'approve');
  expect((await read(task._id)).status).toBe('ACTIVE');
  await move(drafter, b._id, 'complete');
  expect(await read(task._id)).toMatchObject({ status: 'COMPLETED', progress: { approved: 2, total: 2 } });
});

test('tokens are assigned to draftsmen only', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id)] });
  const [t] = (await read(task._id)).tokens;
  for (const who of [architect, architect2, admin]) {
    await newTask(admin, { tokens: [token(who.id)] }, 400);
    for (const by of [architect, admin]) {
      await by.send('post', `/tasks/${task._id}/tokens`, token(who.id), 400);
      await by.send('put', `/tokens/${t._id}`, token(who.id), 400);
    }
  }
  await admin.send('post', `/tasks/${task._id}/tokens`, token(drafter2.id), 201);
});

test('people with open tokens stay on the task', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id)] });
  const fields = { title: 'Plan', workType: 'DRAWING' };
  await architect.send('put', `/tasks/${task._id}`, { ...fields, draftsmanIds: [drafter2.id] }, 409);
  await architect.send('put', `/tasks/${task._id}`, { ...fields, priority: 'URGENT', draftsmanIds: [drafter.id, drafter2.id] }, 200);
  await architect.send('put', `/tasks/${task._id}`, fields, 200); // people and priority that are left out stay
  const after = await read(task._id);
  expect(after.draftsmanIds.map((d: any) => d._id)).toEqual([drafter.id, drafter2.id]);
  expect(after.priority).toBe('URGENT');
  await admin.send('delete', `/members/${projectId}/${drafter2.id}`, undefined, 409);
});

test('a task without tokens: the leading Architect accepts the draftsman\'s work, but not their own', async () => {
  const theirs = await newTask(architect);
  await drafter.send('post', `/tasks/${theirs._id}/start`, {}, 200);
  await drafter.send('post', `/tasks/${theirs._id}/submit`, {}, 200);
  await drafter.send('post', `/tasks/${theirs._id}/accept`, {}, 403);
  await architect.send('post', `/tasks/${theirs._id}/accept`, {}, 200);
  const own = await newTask(architect);
  await architect.send('post', `/tasks/${own._id}/start`, {}, 200);
  await architect.send('post', `/tasks/${own._id}/submit`, {}, 200);
  await architect.send('post', `/tasks/${own._id}/accept`, {}, 403);
  await admin.send('post', `/tasks/${own._id}/accept`, {}, 200);
});

test('draftsmen report hours and send drawings for review on a task led by an Architect', async () => {
  const task = await makeTask(architect, projectId, drafter.id);
  const item = await makeItem(drafter, projectId, task);
  expect((await drafter.send('get', '/reports/tasks', undefined, 200)).map((t: any) => t._id)).toContain(task);
  writePdf('token.pdf');
  await drafter.send('post', `/revisions/${item.revisionId}/start-work`, {}, 200);
  await drafter.send('post', `/revisions/${item.revisionId}/submit`, { path: 'token.pdf', reviewerId: architect.id }, 201);
  const { entries } = await drafter.send('get', `/reports/${today()}`, undefined, 200);
  await drafter.send('put', `/reports/entries/${entries[0]._id}`, line({ hours: 3 }), 200);
  await drafter.send('post', `/reports/${today()}/submit`, {}, 200);
  await architect.send('put', `/tasks/${task}`, { title: 'Task', workType: 'DRAWING', draftsmanIds: [drafter2.id] }, 200);
  expect((await drafter.send('get', '/weekly', undefined, 200)).totalHours).toBe(3); // hours stay after leaving the task
});

test('an Architect with a token in the work cannot check it', async () => {
  const task = await newTask(architect, { tokens: [token(drafter.id)] });
  await older(task, architect);
  const item = await makeItem(drafter, projectId, task._id);
  writePdf('mine.pdf');
  await drafter.send('post', `/revisions/${item.revisionId}/start-work`, {}, 200);
  await drafter.send('post', `/revisions/${item.revisionId}/submit`, { path: 'mine.pdf', reviewerId: architect.id }, 400);
  await drafter.send('post', `/revisions/${item.revisionId}/submit`, { path: 'mine.pdf', reviewerId: architect2.id }, 201);
});

test('tokens are deleted with their task and project', async () => {
  const p = await makeProject([[architect, ALL], [drafter, []]], 'P050');
  const make = () => newTask(architect, { projectId: p, tokens: [token(drafter.id)] });
  const [one, two] = [await make(), await make()];
  await admin.send('delete', `/tasks/${one._id}`, undefined, 200);
  expect(await Token.countDocuments({ taskId: one._id })).toBe(0);
  await admin.send('post', `/projects/${p}/delete`, { code: 'P050' }, 200);
  expect(await Token.countDocuments({ taskId: two._id })).toBe(0);
  expect(await Counter.countDocuments({ key: { $in: [`TOKENS:${one._id}`, `TOKENS:${two._id}`] } })).toBe(0);
  expect(await Notification.countDocuments({ link: { $in: [`/tasks/${one._id}`, `/tasks/${two._id}`] } })).toBe(0);
});

test('the migration merges the roles, numbers old tasks and gives nobody new review rights', async () => {
  const [senior, junior] = await Promise.all(['old.senior', 'old.junior'].map((username) => User.create({ username, name: username, role: 'ARCHITECT', passwordHash: 'x' })));
  await User.collection.updateOne({ _id: senior._id }, { $set: { role: 'SENIOR_ARCHITECT' } });
  await User.collection.updateOne({ _id: junior._id }, { $set: { role: 'JUNIOR_ARCHITECT' } });
  for (const u of [senior, junior]) await ProjectMember.create({ projectId, userId: u._id, flags: { canCreateRegister: true, canReview: true } });
  const _id = new mongoose.Types.ObjectId();
  await Task.collection.insertOne({ _id, projectId: new mongoose.Types.ObjectId(projectId), title: 'Old', workType: 'DRAWING', status: 'ACTIVE', registerItemIds: [], ownerId: new mongoose.Types.ObjectId(drafter.id), createdBy: new mongoose.Types.ObjectId(architect.id), createdAt: new Date(), updatedAt: new Date() } as never);

  expect(await needsMigration()).toBe(true);
  expect(await migrate()).toEqual({ users: 2, tasks: 1 });
  expect(await needsMigration()).toBe(false);
  expect(await migrate()).toEqual({ users: 0, tasks: 0 });
  expect((await User.find({ _id: { $in: [senior._id, junior._id] } })).map((u) => u.role)).toEqual(['ARCHITECT', 'ARCHITECT']);
  const flags = async (u: { _id: mongoose.Types.ObjectId }) => (await ProjectMember.findOne({ projectId, userId: u._id }).lean())?.flags;
  expect(await flags(senior)).toMatchObject({ canReview: true });
  expect(await flags(junior)).toMatchObject({ canCreateRegister: true, canReview: false });

  // An old task that belongs to a draftsman still works, and can get tokens.
  const old = await read(String(_id));
  expect(old.taskNo).toMatch(/^TASK-\d{3}$/);
  await architect.send('put', `/tasks/${_id}`, { title: 'Old', workType: 'DRAWING' }, 200);
  expect((await drafter.send('post', `/tasks/${_id}/tokens`, token(drafter.id), 201)).tokenNo).toBe(`${old.taskNo}-T01`);
});
