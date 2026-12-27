import { projectAccess, type Actor } from '../policies/permissions.ts';
import { badRequest } from '../utils/errors.ts';
import type { Id } from '../utils/id.ts';
import { browse } from './files.ts';

const numbered = /^\d+\s+\S/; // "07 3D WORK"
/** The work folders of a project, for example "01 DPR\01 LOGS". Empty when the project does not use the studio's folder structure. */
export async function workFolders(actor: Actor, projectId: string): Promise<string[]> {
  await projectAccess(actor, projectId);
  const inside = async (path: string) => (await browse(actor, projectId, path)).entries.filter((e) => e.folder && numbered.test(e.name)).map((e) => e.path);
  const sections = (await inside('')).filter((name) => /^\d+\s*(DPR|WORKING)$/i.test(name));
  return (await Promise.all(sections.map(inside))).flat();
}
/** Checks the chosen folder. Projects with the standard folders need one, because it gives the number. */
export async function checkFolder(actor: Actor, projectId: Id, folder: string): Promise<string> {
  const folders = await workFolders(actor, String(projectId));
  if (!folder && !folders.length) return '';
  const found = folders.find((f) => f.toLowerCase() === folder.toLowerCase());
  if (!found) throw badRequest('Choose a folder in DPR or WORKING.');
  return found;
}
