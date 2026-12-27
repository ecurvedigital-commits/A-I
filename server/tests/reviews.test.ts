import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { AuditLog, ProjectMember, Review, Revision } from '../src/models/index.ts';
import { lockedPath } from '../src/services/files.ts';
import { transmittalHtml } from '../src/services/transmittals.ts';
import { today } from '../src/utils/dates.ts';
import { ALL, login, makeItem, makeProject, makeTask, projectDir, start, stop, writePdf, type Client } from './helpers.ts';

let senior: Client, senior2: Client, junior: Client, admin: Client, projectId: string;
beforeAll(async () => {
  await start();
  senior = await login('senior', 'SENIOR_ARCHITECT');
  senior2 = await login('senior2', 'SENIOR_ARCHITECT');
  junior = await login('junior', 'JUNIOR_ARCHITECT');
  admin = await login('admin', 'ADMIN');
  projectId = await makeProject([[senior, ALL], [senior2, ALL], [junior, ['canCreateRegister']]]);
});
afterAll(stop);

const status = async (revisionId: string) => (await Revision.findById(revisionId))?.issueStatus;
async function started(author: Client, assigner: Client, file: string) {
  const task = await makeTask(assigner, projectId, author.id);
  const item = await makeItem(author, projectId, task);
  writePdf(file);
  await author.send('post', `/register-items/${item.id}/files`, { path: file }, 201);
  await author.send('post', `/revisions/${item.revisionId}/start-work`, {}, 200);
  return item;
}
const submit = async (c: Client, revisionId: string, file: string, reviewer: Client) =>
  (await c.send('post', `/revisions/${revisionId}/submit`, { path: file, reviewerId: reviewer.id }, 201)).reviewId as string;

test('full review cycle: return, resubmit, check; the PDF is never changed', async () => {
  const item = await started(junior, senior, 'cycle.pdf');
  const original = fs.readFileSync(path.join(projectDir, 'cycle.pdf'));
  const first = await submit(junior, item.revisionId, 'cycle.pdf', senior);
  expect(fs.existsSync(lockedPath(first))).toBe(true);
  await senior.send('post', `/reviews/${first}/return`, {}, 400); // needs a markup or a comment
  const mark = { page: 1, shape: 'CLOUD', position: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, comment: 'Check width' };
  await junior.send('post', `/annotations/${first}`, mark, 403);
  await senior2.send('post', `/annotations/${first}`, mark, 403); // not the assigned reviewer
  await senior.send('post', `/annotations/${first}`, mark, 201);
  await senior.send('post', `/reviews/${first}/return`, {}, 200);
  expect(fs.existsSync(lockedPath(first))).toBe(false);
  await senior.send('post', `/annotations/${first}`, mark, 409); // closed
  expect(await Revision.findById(item.revisionId)).toMatchObject({ issueStatus: 'CORRECTION_REQUIRED', rciCount: 1, revisionLabel: 'R0' });

  writePdf('cycle.pdf', 'changed');
  expect(await junior.send('get', `/reviews/${first}`, undefined, 200)).toMatchObject({ fileState: 'CHANGED', lockedCopy: false });
  const second = await submit(junior, item.revisionId, 'cycle.pdf', senior);
  fs.writeFileSync(path.join(projectDir, 'cycle.pdf'), original);
  const seen = await senior.agent.get(`/api/reviews/${second}/file`).buffer(true).expect(200);
  expect(Buffer.from(seen.body).toString('latin1')).toContain('changed'); // reviewer still sees exactly what was sent
  await senior.send('post', `/revisions/${item.revisionId}/confirm-check`, {}, 200);
  expect(await status(item.revisionId)).toBe('CHECKED');
  expect(fs.readFileSync(path.join(projectDir, 'cycle.pdf')).equals(original)).toBe(true);
  expect(await Review.countDocuments({ revisionId: item.revisionId })).toBe(2);
  const actions = await AuditLog.find({ entityId: item.revisionId }).sort('at').distinct('action');
  expect(actions).toEqual(expect.arrayContaining(['WORK_STARTED', 'REVIEW_SUBMITTED', 'REVIEW_RETURNED', 'CHECK_CONFIRMED']));
});

test('an author cannot check or approve their own work', async () => {
  const item = await started(senior, senior2, 'own.pdf');
  await senior.send('post', `/revisions/${item.revisionId}/submit`, { path: 'own.pdf', reviewerId: senior.id }, 400);
  const review = await submit(senior, item.revisionId, 'own.pdf', senior2);
  await senior.send('post', `/reviews/${review}/confirm-check`, {}, 403);
  await Review.updateOne({ _id: review }, { reviewerId: senior.id }); // even if the database says so
  await senior.send('post', `/reviews/${review}/confirm-check`, {}, 403);
  await Review.updateOne({ _id: review }, { reviewerId: senior2.id });
  await senior2.send('post', `/reviews/${review}/confirm-check`, {}, 200);
  await senior2.send('post', `/register-items/${item.id}/verify`, { fileConsistencyConfirmed: true }, 200);
  await senior.send('post', `/revisions/${item.revisionId}/approve-issue`, {}, 403);
  await senior2.send('post', `/revisions/${item.revisionId}/approve-issue`, {}, 200);
  expect(await status(item.revisionId)).toBe('APPROVED_FOR_ISSUE');
});

test('invalid status changes are rejected', async () => {
  const task = await makeTask(senior, projectId, junior.id);
  const item = await makeItem(junior, projectId, task);
  writePdf('steps.pdf');
  const r = `/revisions/${item.revisionId}`;
  const send = { path: 'steps.pdf', reviewerId: senior.id };
  await junior.send('post', `${r}/submit`, send, 409); // PLANNED
  await senior.send('post', `${r}/return`, { comment: 'x' }, 409);
  await senior.send('post', `${r}/confirm-check`, {}, 409);
  await senior.send('post', `${r}/approve-issue`, {}, 409);
  await junior.send('post', `/register-items/${item.id}/revisions`, {}, 409);
  await junior.send('post', `${r}/start-work`, {}, 200);
  await junior.send('post', `${r}/start-work`, {}, 409);
  await junior.send('put', r, { issueStatus: 'ISSUED' }, 404); // there is no way to set a status directly
  await submit(junior, item.revisionId, 'steps.pdf', senior);
  await junior.send('post', `${r}/submit`, send, 409);
  expect(await status(item.revisionId)).toBe('UNDER_REVIEW');
  await junior.send('post', `/register-items/${item.id}/cancel`, { reason: 'x' }, 409);
});

test('the coordinator check is required only when it is switched on', async () => {
  const settings = await admin.send('get', '/settings', undefined, 200);
  const coordinator = await login('coordinator', 'DRAFTSMAN');
  await ProjectMember.create({ projectId, userId: coordinator.id, flags: { canStandardsCheck: true } });
  const item = await started(junior, senior, 'std.pdf');
  const review = await submit(junior, item.revisionId, 'std.pdf', senior);
  await coordinator.send('post', `/reviews/${review}/standards-check`, {}, 409);
  await admin.send('put', '/settings', { ...settings, coordinatorCheckEnabled: true }, 200);
  await senior.send('post', `/reviews/${review}/confirm-check`, {}, 409);
  await junior.send('post', `/reviews/${review}/standards-check`, {}, 403);
  await coordinator.send('post', `/reviews/${review}/confirm-check`, {}, 403);
  await coordinator.send('post', `/reviews/${review}/standards-check`, { comment: 'Layers fine' }, 200);
  await senior.send('post', `/reviews/${review}/confirm-check`, {}, 200);
  await admin.send('put', '/settings', settings, 200);
});

test('transmittal: only approval by someone else and publishing makes items issued', async () => {
  const item = await started(junior, senior, 'issue.pdf');
  const review = await submit(junior, item.revisionId, 'issue.pdf', senior);
  await senior.send('post', `/reviews/${review}/confirm-check`, {}, 200);
  const draftData = { projectId, recipient: 'Builder <b>Ltd</b>', purpose: 'For construction', revisionIds: [item.revisionId] };
  await senior.send('post', '/transmittals', draftData, 409); // not approved for issue
  await senior.send('post', `/revisions/${item.revisionId}/approve-issue`, {}, 409); // entry not verified
  await senior.send('post', `/register-items/${item.id}/verify`, { fileConsistencyConfirmed: true }, 200);
  await senior.send('post', `/revisions/${item.revisionId}/approve-issue`, {}, 200);

  await junior.send('post', '/transmittals', draftData, 403);
  await senior.send('post', '/transmittals', { ...draftData, purpose: 'See \\\\srv\\projects' }, 400);
  const { _id: id } = await senior.send('post', '/transmittals', draftData, 201);
  expect(await status(item.revisionId)).toBe('APPROVED_FOR_ISSUE');
  const publish = { issueMode: 'EMAIL', issuedDate: today() };
  await senior.send('post', `/transmittals/${id}/publish`, publish, 409);
  await senior.send('post', `/transmittals/${id}/approve`, {}, 403); // own transmittal
  await senior2.send('post', `/transmittals/${id}/approve`, {}, 200);
  expect(await status(item.revisionId)).toBe('APPROVED_FOR_ISSUE');

  const html = await transmittalHtml({ ...draftData, items: [{ number: item.number, title: 'Plan', revisionLabel: 'R0' }] }, true);
  expect(html).not.toContain('<b>Ltd');
  expect(html).not.toContain(projectDir);

  const results = await Promise.all([senior.send('post', `/transmittals/${id}/publish`, publish), senior.send('post', `/transmittals/${id}/publish`, publish)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await status(item.revisionId)).toBe('ISSUED');
  const issued = await senior.send('get', `/transmittals/${id}`, undefined, 200);
  expect(issued).toMatchObject({ status: 'ISSUED', number: `TR-${today().slice(0, 4)}-0001`, issueMode: 'EMAIL' });
  expect(issued.pdfPath).toBeUndefined();
  expect(fs.readdirSync(path.join(process.env.DATA_DIR!, 'transmittals')).length).toBe(1);
  const pdf = await senior.agent.get(`/api/transmittals/${id}/pdf`).buffer(true).expect(200);
  expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');

  await senior.send('put', `/transmittals/${id}`, draftData, 409);
  await senior.send('post', `/transmittals/${id}/cancel`, {}, 409);
  await senior2.send('post', `/register-items/${item.id}/cancel`, { reason: 'x' }, 409);
  const next = await junior.send('post', `/register-items/${item.id}/revisions`, {}, 201);
  expect(next).toMatchObject({ revisionLabel: 'R1', issueStatus: 'PLANNED', rciCount: 0 });
});
