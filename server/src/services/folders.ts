import { isGfc, isLogs } from '@pims/shared';
import { Task } from '../models/index.ts';
import { projectAccess, type Actor } from '../policies/permissions.ts';
import { badRequest, conflict } from '../utils/errors.ts';
import type { Id } from '../utils/id.ts';
import { browse } from './files.ts';

const numbered = /^\d+\s+\S/; // "07 3D WORK"
/** The work folders of a project, for example "01 DPR\01 LOGS". Empty when the project does not use the studio's folder structure. */
export async function workFolders(actor: Actor, projectId: string): Promise<string[]> {
  await projectAccess(actor, projectId);
  const inside = async (path: string) => (await browse(actor, projectId, path)).entries.filter((e) => e.folder && numbered.test(e.name)).map((e) => e.path);
  const sections = (await inside('')).filter((name) => /^\d+\s*(DPR|GFC|WORKING)$/i.test(name));
  return (await Promise.all(sections.map(inside))).flat();
}
/** Checks the chosen folder. Projects with the standard folders need one, because it gives the number. */
export async function checkFolder(actor: Actor, projectId: Id, folder: string): Promise<string> {
  const folders = await workFolders(actor, String(projectId));
  if (!folder && !folders.length) return '';
  const found = folders.find((f) => f.toLowerCase() === folder.toLowerCase());
  if (!found) throw badRequest('Choose a folder in DPR or GFC.');
  if (isLogs(found)) throw badRequest('LOGS only shows the work of the other folders. Choose another folder.');
  return found;
}

const isDpr = (folder: string) => /^\d+\s*DPR\\/i.test(folder);
/** The order of the work: first DPR, then GFC. GFC opens when the project has DPR tasks and all of them are completed. */
export async function projectStage(actor: Actor, projectId: string) {
  const folders = await workFolders(actor, projectId);
  const tasks = (await Task.find({ projectId }).select('folder status').lean()).filter((t) => isDpr(t.folder));
  const completed = tasks.filter((t) => t.status === 'COMPLETED').length;
  return { total: tasks.length, completed, gfcOpen: !folders.some(isDpr) || (tasks.length > 0 && completed === tasks.length) };
}
export async function requireStage(actor: Actor, projectId: Id, folder: string) {
  if (isGfc(folder) && !(await projectStage(actor, String(projectId))).gfcOpen) throw conflict('Complete the DPR tasks of this project first. GFC tasks come after that.');
}
