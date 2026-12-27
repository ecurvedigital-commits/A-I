import { afterAll, beforeAll, expect, test } from 'vitest';
import { ReportEntry, Task } from '../src/models/index.ts';
import { addDays, today } from '../src/utils/dates.ts';
import { ALL, line, login, makeItem, makeProject, makeTask, start, stop, writePdf, type Client } from './helpers.ts';

let senior: Client, senior2: Client, projectId: string, n = 0;
const day = today();
beforeAll(async () => {
  await start();
  [senior, senior2] = [await login('senior', 'SENIOR_ARCHITECT'), await login('senior2', 'SENIOR_ARCHITECT')];
  projectId = await makeProject([[senior, ALL], [senior2, ALL]]);
});
afterAll(stop);
/** Each test gets a new person, so there is always a new daily report. */
async function newJunior() {
  const c = await login(`junior${++n}`, 'JUNIOR_ARCHITECT');
  const { ProjectMember } = await import('../src/models/index.ts');
  await ProjectMember.create({ projectId, userId: c.id, flags: { canCreateRegister: true } });
  return c;
}
const hoursOf = async (c: Client) => (await c.send('get', '/weekly', undefined, 200)).totalHours;

test('submitting the same work twice adds one line, and hours are counted once', async () => {
  const junior = await newJunior();
  const task = await makeTask(senior, projectId, junior.id);
  const item = await makeItem(junior, projectId, task);
  writePdf('twice.pdf');
  await junior.send('post', `/revisions/${item.revisionId}/start-work`, {}, 200);
  const submit = () => junior.send('post', `/revisions/${item.revisionId}/submit`, { path: 'twice.pdf', reviewerId: senior.id });
  const results = await Promise.all([submit(), submit()]); // double click
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  await senior.send('post', `/revisions/${item.revisionId}/return`, { comment: 'Fix' }, 200);
  expect((await submit()).status).toBe(201); // second cycle on the same day
  const entries = await ReportEntry.find({ taskId: task });
  expect(entries.length).toBe(1);
  await junior.send('post', `/reports/${day}/entries`, { taskId: task, registerItemId: item.id, ...line() }, 409);
  await junior.send('put', `/reports/entries/${entries[0]._id}`, line({ hours: 3 }), 200);
  expect(await hoursOf(junior)).toBe(0); // drafts do not count
  await junior.send('post', `/reports/${day}/submit`, {}, 200);
  expect(await hoursOf(junior)).toBe(3);
});

test('a submitted report is permanent and changes are amendments', async () => {
  const junior = await newJunior();
  const task = await makeTask(senior, projectId, junior.id);
  const entry = await junior.send('post', `/reports/${day}/entries`, { taskId: task, ...line({ hours: 4 }) }, 201);
  await junior.send('post', `/reports/${day}/submit`, {}, 200);
  await junior.send('put', `/reports/entries/${entry._id}`, line(), 409);
  await junior.send('delete', `/reports/entries/${entry._id}`, undefined, 409);
  await junior.send('post', `/reports/${day}/entries`, { taskId: task, ...line() }, 409);
  await junior.send('post', `/reports/${day}/submit`, {}, 409);
  await junior.send('post', `/reports/entries/${entry._id}/amend`, { changes: line({ hours: 5 }), reason: '' }, 400);
  await junior.send('post', `/reports/entries/${entry._id}/amend`, { changes: line({ hours: 5 }), reason: 'Forgot an hour' }, 200);
  expect((await ReportEntry.findById(entry._id))?.hours).toBe(4); // the original stays
  const report = await junior.send('get', `/reports/${day}`, undefined, 200);
  expect(report.entries[0].hours).toBe(5);
  expect(report.entries[0].amendments[0]).toMatchObject({ oldValue: { hours: 4 }, newValue: { hours: 5 }, reason: 'Forgot an hour' });
  expect(await hoursOf(junior)).toBe(5);
  expect((await senior.send('get', `/weekly?userId=${junior.id}`, undefined, 200)).totalHours).toBe(5);
});

test('work sent for review after the report was submitted is added as an amendment', async () => {
  const junior = await newJunior();
  const [meeting, task] = [await makeTask(senior, projectId, junior.id, { workType: 'MEETING' }), await makeTask(senior, projectId, junior.id)];
  const item = await makeItem(junior, projectId, task);
  writePdf('late.pdf');
  await junior.send('post', `/reports/${day}/entries`, { taskId: meeting, ...line() }, 201);
  await junior.send('post', `/reports/${day}/submit`, {}, 200);
  await junior.send('post', `/revisions/${item.revisionId}/start-work`, {}, 200);
  await junior.send('post', `/revisions/${item.revisionId}/submit`, { path: 'late.pdf', reviewerId: senior.id }, 201);
  const report = await junior.send('get', `/reports/${day}`, undefined, 200);
  expect(report.status).toBe('SUBMITTED');
  expect(report.entries.length).toBe(2);
  expect(report.entries[1].amendments[0].oldValue).toBeNull();
});

test('forecast rules, and the original deadline never changes', async () => {
  const junior = await newJunior();
  const deadline = addDays(day, 2);
  const open = await makeTask(senior, projectId, junior.id);
  const dated = await makeTask(senior, projectId, junior.id, { deadline });
  const a = await junior.send('post', `/reports/${day}/entries`, { taskId: open, ...line({ outcome: 'IN_PROGRESS' }) }, 201);
  const b = await junior.send('post', `/reports/${day}/entries`, { taskId: dated, ...line({ outcome: 'IN_PROGRESS', expectedCompletion: addDays(day, 9) }) }, 201);
  const failed = await junior.send('post', `/reports/${day}/submit`, {}, 400);
  expect(failed.error.details.length).toBe(2);
  await junior.send('put', `/reports/entries/${a._id}`, line({ outcome: 'IN_PROGRESS', expectedCompletion: addDays(day, 3) }), 200);
  await junior.send('put', `/reports/entries/${b._id}`, line({ outcome: 'IN_PROGRESS', expectedCompletion: addDays(day, 9), delayReason: 'Survey late' }), 200);
  await junior.send('post', `/reports/${day}/submit`, {}, 200);
  expect(await Task.findById(dated)).toMatchObject({ deadline, latestForecast: addDays(day, 9), delayReason: 'Survey late' });
});

test('a hurdle blocks the task until the Senior Architect resolves it', async () => {
  const junior = await newJunior();
  const task = await makeTask(senior, projectId, junior.id, { deadline: addDays(day, 5) });
  const entry = await junior.send('post', `/reports/${day}/entries`, { taskId: task, ...line({ outcome: 'BLOCKED', hurdle: 'No survey' }) }, 201);
  const mine = async () => (await senior.send('get', '/reports/hurdles', undefined, 200)).filter((h: any) => h._id === entry._id);
  expect((await mine()).length).toBe(0); // still a draft
  await junior.send('post', `/reports/${day}/submit`, {}, 200);
  expect((await Task.findById(task))?.blocked).toBe(true);
  expect((await mine()).length).toBe(1);
  await junior.send('post', `/reports/entries/${entry._id}/resolve-hurdle`, { response: 'x' }, 403);
  await senior.send('post', `/reports/entries/${entry._id}/resolve-hurdle`, { response: 'Survey sent' }, 200);
  expect((await Task.findById(task))?.blocked).toBe(false);
  expect((await mine()).length).toBe(0);
});

test('a finished activity does not close a task; only the person who assigned it can', async () => {
  const junior = await newJunior();
  const task = await makeTask(senior, projectId, junior.id);
  await junior.send('post', `/tasks/${task}/submit`, {}, 409); // not started
  await junior.send('post', `/reports/${day}/entries`, { taskId: task, ...line() }, 201);
  await junior.send('post', `/reports/${day}/submit`, {}, 200);
  expect((await Task.findById(task))?.status).toBe('ACTIVE');
  await junior.send('post', `/tasks/${task}/submit`, {}, 200);
  await junior.send('post', `/tasks/${task}/accept`, {}, 403);
  await senior2.send('post', `/tasks/${task}/accept`, {}, 403);
  await senior.send('post', `/tasks/${task}/accept`, {}, 200);
  await senior.send('post', `/tasks/${task}/return`, { reason: 'x' }, 409);
  const week = await junior.send('get', '/weekly', undefined, 200);
  expect(week.sections.completed.length).toBe(1);
  expect(week.totalHours).toBe(2);
  await senior.send('post', '/tasks', { projectId, ownerId: senior.id, title: 'x', workType: 'OTHER' }, 400);
});

test('reports cannot be for the future or longer than a day', async () => {
  const junior = await newJunior();
  const [t1, t2] = [await makeTask(senior, projectId, junior.id), await makeTask(senior, projectId, junior.id)];
  await junior.send('post', `/reports/${addDays(day, 1)}/entries`, { taskId: t1, ...line() }, 400);
  await junior.send('post', `/reports/${addDays(day, -30)}/entries`, { taskId: t1, ...line() }, 400);
  await junior.send('post', `/reports/${day}/entries`, { taskId: t1, ...line({ hours: 13 }) }, 201);
  await junior.send('post', `/reports/${day}/entries`, { taskId: t2, ...line({ hours: 13 }) }, 201);
  await junior.send('post', `/reports/${day}/submit`, {}, 400);
});
