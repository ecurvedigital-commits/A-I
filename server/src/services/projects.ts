import fs from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'zod';
import type { codeSchema, createProjectSchema, linkProjectSchema, memberSchema, updateCodeSchema, updateProjectSchema } from '@pims/shared';
import { projectCode, SENIOR_ONLY_FLAGS, type ProjectCategory } from '@pims/shared';
import { config } from '../config.ts';
import { Code, IssuedNumber, Project, ProjectMember, Task, User } from '../models/index.ts';
import {
  effectiveFlags, isAdmin, memberProjectIds, projectAccess, requireAdmin, requireFlag, requireManager, type Actor,
} from '../policies/permissions.ts';
import { badRequest, conflict, notFound } from '../utils/errors.ts';
import { checkProjectFolder, fileError, joinInside, resolveInside } from '../utils/safePath.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';
import { getSettings, projectRoots } from './settings.ts';

export async function listProjects(actor: Actor) {
  if (actor.role === 'ADMIN') return Project.find().sort('code').lean();
  return Project.find({ _id: { $in: await memberProjectIds(actor) } }).sort('code').lean();
}

export async function getProject(actor: Actor, id: string) {
  const access = await projectAccess(actor, id);
  const project = await Project.findById(id).lean();
  if (!project) throw notFound('Project');
  return { ...project, myFlags: access.flags, oversight: access.oversight };
}

async function isFolder(folder: string) {
  try { return (await fs.stat(folder)).isDirectory(); } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw fileError(err);
  }
}

/** mkdir never replaces anything: a folder that already exists is left exactly as it is. */
async function makeFolder(folder: string) {
  try { await fs.mkdir(folder); } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw fileError(err);
    if (!(await isFolder(folder))) throw conflict('A file with the same name as a template folder already exists.');
  }
}

const serialOf = (name: string) => /^(\d+)/.exec(name)?.[1];

/** Where projects of this kind and year are kept: <first allowed root>\government projects\2026 */
async function yearFolder(category: ProjectCategory, year: number) {
  const roots = await projectRoots();
  const root = roots[0];
  const relative = path.win32.join((await getSettings()).categoryFolders[category], String(year));
  return { root, relative, full: checkProjectFolder(joinInside(root, relative), roots, config.allowLocalPaths) };
}
async function subfolders(folder: string): Promise<string[]> {
  try {
    return (await fs.readdir(folder, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []; // the first project of this year
    throw fileError(err);
  }
}

/** Suggestions for the "New project" form. */
export async function newProjectOptions(actor: Actor, category: ProjectCategory, year: number) {
  requireManager(actor);
  const { full } = await yearFolder(category, year);
  const next = (numbers: (string | undefined)[]) => Math.max(0, ...numbers.map((n) => Number(n ?? 0))) + 1;
  // Deleted projects count too when they gave out numbers: those are never used again.
  const own = new RegExp(`^${category[0]}(\\d+)_${year}(_|$)`);
  const used = [...await Project.distinct('code'), ...await IssuedNumber.distinct('number')].map((c) => own.exec(c)?.[1]);
  return {
    yearFolder: full, folderTemplate: (await getSettings()).folderTemplate,
    serial: String(next([...(await subfolders(full)).map(serialOf), ...used])).padStart(2, '0'),
  };
}

/** Makes the project folder with its standard folders. If anything fails, the new and still empty folders are taken away again. */
async function makeProjectFolders(data: z.output<typeof createProjectSchema>) {
  const { root, relative, full } = await yearFolder(data.category, data.year);
  if (!(await isFolder(root))) throw fileError(new Error('The file server root is missing'));
  const folderPath = path.win32.join(full, `${data.serial} ${data.name}`);
  const folders = new Set<string>(); // parents always come before their children
  for (const line of (await getSettings()).folderTemplate) {
    const parts = line.replaceAll('{BUILDING}', data.buildingName).split(/[\\/]/).filter(Boolean);
    parts.forEach((_, i) => folders.add(joinInside(folderPath, path.win32.join(...parts.slice(0, i + 1)))));
  }
  await makeFolder(path.win32.dirname(full));
  await makeFolder(full);
  await resolveInside(root, relative); // a shortcut must not lead outside the allowed location
  if ((await subfolders(full)).some((name) => Number(serialOf(name)) === Number(data.serial))) {
    throw conflict(`Number ${data.serial} is already used in ${data.year}. Choose another number, or link the existing folder.`);
  }
  const made: string[] = [];
  const undo = async () => { for (const folder of made.reverse()) await fs.rmdir(folder).catch(() => {}); }; // rmdir only removes empty folders
  try {
    for (const folder of [folderPath, ...folders]) { await fs.mkdir(folder); made.push(folder); }
  } catch (err) {
    await undo();
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw conflict('This project folder was just created by someone else.');
    throw fileError(err);
  }
  return { folderPath, undo };
}

async function saveProject(actor: Actor, fields: { code: string; name: string; folderPath: string } & Record<string, unknown>) {
  return withTx(async (session) => {
    if (await Project.exists({ code: fields.code }).session(session)) throw conflict('This project code is already used.');
    const [project] = await Project.create([{ ...fields, createdBy: actor.id }], { session });
    if (!isAdmin(actor)) {
      // The creator leads the project. Approval and issue rights are given separately by the administrator.
      const flags = { canCreateRegister: true, canReview: true, isLead: true };
      await ProjectMember.create([{ projectId: project._id, userId: actor.id, flags, createdBy: actor.id }], { session });
    }
    await audit(actor, 'PROJECT_CREATED', 'Project', project._id, null, { code: fields.code, name: fields.name, folderPath: fields.folderPath }, session);
    return project.toObject();
  });
}

async function requireFreeCode(code: string) {
  if (await Project.exists({ code })) throw conflict('This project code is already used.');
  if (await IssuedNumber.exists({ number: { $regex: `^${code}_` } })) throw conflict(`The code ${code} belonged to a deleted project. Its drawing numbers are never used again, so choose another number.`);
}

export async function createProject(actor: Actor, data: z.output<typeof createProjectSchema>) {
  requireManager(actor);
  const code = projectCode(data.category, data.serial, data.year);
  await requireFreeCode(code);
  const { folderPath, undo } = await makeProjectFolders(data);
  const { name, category, year, serial, metadata } = data;
  try {
    return await saveProject(actor, { code, name, category, year, serial, metadata, folderPath });
  } catch (err) {
    await undo();
    throw err;
  }
}

/** For projects that already have a folder. Nothing is created or changed on the file server. */
export async function linkProject(actor: Actor, data: z.output<typeof linkProjectSchema>) {
  requireManager(actor);
  await requireFreeCode(data.code);
  const folderPath = checkProjectFolder(data.folderPath, await projectRoots(), config.allowLocalPaths);
  if (!(await isFolder(folderPath))) throw badRequest('This folder does not exist on the file server.');
  return saveProject(actor, { ...data, folderPath });
}

export async function updateProject(actor: Actor, id: string, data: z.output<typeof updateProjectSchema>) {
  requireFlag(await projectAccess(actor, id), 'isLead');
  const folderPath = checkProjectFolder(data.folderPath, await projectRoots(), config.allowLocalPaths);
  if (!(await isFolder(folderPath))) throw badRequest('This folder does not exist on the file server.');
  return withTx(async (session) => {
    const before = await Project.findByIdAndUpdate(id, { $set: { ...data, folderPath } }, { session }).lean();
    if (!before) throw notFound('Project');
    const { name, status, metadata } = before;
    await audit(actor, 'PROJECT_UPDATED', 'Project', id, { name, status, metadata, folderPath: before.folderPath }, { ...data, folderPath }, session);
    return { ok: true };
  });
}

// --- Members ---
/** The members of a project, followed by the administrators, who can work in every project. */
export async function listMembers(actor: Actor, projectId: string) {
  if (actor.role !== 'ADMIN') await projectAccess(actor, projectId);
  const members = await ProjectMember.find({ projectId }).populate<{ userId: { _id: unknown; name: string; role: Actor['role']; active: boolean } }>('userId', 'name role active').lean();
  const admins = await User.find({ role: 'ADMIN', active: true }).select('name role active').sort('name').lean();
  const people = members
    .filter((m) => m.userId && m.userId.role !== 'ADMIN')
    .map((m) => ({ userId: m.userId._id, name: m.userId.name, role: m.userId.role, active: m.userId.active, flags: effectiveFlags(m.userId.role, m.flags) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...people, ...admins.map((a) => ({ userId: a._id, name: a.name, role: a.role, active: a.active, flags: effectiveFlags(a.role, null) }))];
}

export async function saveMember(actor: Actor, projectId: string, data: z.output<typeof memberSchema>) {
  requireAdmin(actor);
  const [project, user] = [await Project.findById(projectId).lean(), await User.findById(data.userId).lean()];
  if (!project) throw notFound('Project');
  if (!user) throw notFound('User');
  if (user.role === 'ADMIN') throw badRequest('Administrators can already work in every project, so they are not added as members.');
  if (user.role !== 'SENIOR_ARCHITECT' && SENIOR_ONLY_FLAGS.some((f) => data.flags[f])) {
    throw badRequest('Only a Senior Architect can lead, review, approve or issue.');
  }
  return withTx(async (session) => {
    const before = await ProjectMember.findOneAndUpdate(
      { projectId, userId: data.userId }, { $set: { flags: data.flags }, $setOnInsert: { createdBy: actor.id } },
      { upsert: true, returnDocument: 'before', session },
    ).lean();
    await audit(actor, 'MEMBER_SAVED', 'Project', projectId, before ? { userId: data.userId, flags: before.flags } : null, data, session);
    return { ok: true };
  });
}

export async function removeMember(actor: Actor, projectId: string, userId: string) {
  requireAdmin(actor);
  return withTx(async (session) => {
    if (await Task.exists({ projectId, status: { $ne: 'COMPLETED' }, $or: [{ ownerId: userId }, { createdBy: userId }] }).session(session)) {
      throw conflict('This person still has open tasks in this project. Finish them first.');
    }
    const before = await ProjectMember.findOneAndDelete({ projectId, userId }, { session }).lean();
    if (!before) throw notFound('Project member');
    await audit(actor, 'MEMBER_REMOVED', 'Project', projectId, { userId, flags: before.flags }, null, session);
    return { ok: true };
  });
}

// --- Code lists ---
export const listCodes = () => Code.find().sort('type code').lean();
export async function createCode(actor: Actor, data: z.output<typeof codeSchema>) {
  requireAdmin(actor);
  return withTx(async (session) => {
    if (await Code.exists({ type: data.type, code: data.code }).session(session)) throw conflict('This code already exists.');
    const [code] = await Code.create([{ ...data, createdBy: actor.id }], { session });
    await audit(actor, 'CODE_CREATED', 'Code', code._id, null, data, session);
    return code.toObject();
  });
}
export async function updateCode(actor: Actor, id: string, data: z.output<typeof updateCodeSchema>) {
  requireAdmin(actor);
  return withTx(async (session) => {
    const before = await Code.findByIdAndUpdate(id, { $set: data }, { session }).lean();
    if (!before) throw notFound('Code');
    await audit(actor, 'CODE_UPDATED', 'Code', id, { label: before.label, active: before.active }, data, session);
    return { ok: true };
  });
}
