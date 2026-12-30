import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import { expect } from 'vitest';
import type { MemberFlag, Role } from '@pims/shared';
import { createApp } from '../src/app.ts';
import { connectDb } from '../src/db.ts';
import { Code, Project, ProjectMember, Revision, User } from '../src/models/index.ts';
import { ensureLists } from '../src/services/codes.ts';
import { ensureColumns } from '../src/services/columns.ts';
import { hashPassword } from '../src/utils/password.ts';
import { samplePdf } from '../src/utils/samplePdf.ts';

export const PASSWORD = 'Test-password-1';
const base = process.env.PIMS_TEST_BASE!;
export const projectDir = path.join(base, 'files', 'P001');
let app: ReturnType<typeof createApp>;
let passwordHash: string;

export async function start() {
  await connectDb();
  passwordHash = await hashPassword(PASSWORD);
  app = createApp();
  fs.mkdirSync(projectDir, { recursive: true });
  await ensureColumns();
  await ensureLists();
  await Code.create([{ type: 'DOMAIN', code: 'B01', label: 'B' }, { type: 'DISCIPLINE', code: 'AR', label: 'A' }, { type: 'DISCIPLINE', code: 'ST', label: 'S' }]);
}
export async function stop() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  fs.rmSync(base, { recursive: true, force: true });
}
export const getApp = () => app;

export interface Client {
  id: string;
  send: (method: 'get' | 'post' | 'put' | 'delete', url: string, body?: object, status?: number) => Promise<any>;
  agent: ReturnType<typeof request.agent>;
}
const roles = new Map<string, Role>();
export async function login(username: string, role: Role): Promise<Client> {
  const user = await User.create({ username, name: username, role, passwordHash, mustChangePassword: false });
  roles.set(String(user._id), role);
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ username, password: PASSWORD });
  expect(res.status).toBe(200);
  const csrf = res.body.csrfToken as string;
  return {
    id: String(user._id), agent,
    async send(method, url, body, status) {
      const r = await agent[method](`/api${url}`).set('x-csrf-token', csrf).send(body);
      if (status !== undefined) expect(r.status, `${method} ${url}: ${JSON.stringify(r.body)}`).toBe(status);
      return status === undefined ? r : r.body;
    },
  };
}
export async function makeProject(members: [Client, MemberFlag[]][], code = 'P001') {
  const folderPath = path.join(base, 'files', code);
  fs.mkdirSync(folderPath, { recursive: true });
  const project = await Project.create({ code, name: code, folderPath });
  for (const [c, flags] of members) await ProjectMember.create({ projectId: project._id, userId: c.id, flags: Object.fromEntries(flags.map((f) => [f, true])) });
  return String(project._id);
}
export const ALL: MemberFlag[] = ['canCreateRegister', 'canReview', 'isLead', 'canApproveIssue', 'canIssue'];
export const writePdf = (name: string, note = '') => fs.writeFileSync(path.join(projectDir, name), samplePdf('P001', 'Test', note));

/** Gives work to a person. A draftsman gets it under the Architect who assigns it. */
export async function makeTask(assigner: Client, projectId: string, person: string, extra: object = {}): Promise<string> {
  const people = roles.get(person) === 'DRAFTSMAN' ? { ownerId: assigner.id, draftsmanIds: [person] } : { ownerId: person };
  return (await assigner.send('post', '/tasks', { projectId, ...people, title: 'Task', workType: 'DRAWING', deadline: null, ...extra }, 201))._id;
}
export async function makeItem(c: Client, projectId: string, taskId: string | null = null) {
  const item = await c.send('post', '/register-items', { projectId, itemType: 'DRAWING', domainCode: 'B01', classCode: 'AR', title: 'Plan', taskId }, 201);
  const revision = await Revision.findOne({ registerItemId: item._id });
  return { id: item._id as string, number: item.number as string, revisionId: String(revision!._id) };
}
export const line = (over: object = {}) => ({ hours: 2, description: 'Work', outcome: 'COMPLETED', ...over });
