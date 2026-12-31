import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError, badRequest, forbidden, notFound } from './errors.ts';

const win = path.win32;
const linux = path.sep === '/';

/** Project paths are written the Windows way everywhere (saved, shown, compared). On a Linux server the disk needs "/". */
export const onDisk = (p: string) => (linux ? p.replaceAll('\\', '/') : p);

export function isInside(root: string, target: string): boolean {
  const rel = win.relative(win.resolve(root), win.resolve(target));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${win.sep}`) && !win.isAbsolute(rel));
}

/** For real paths on the disk. Linux sees "A" and "a" as two folders, Windows does not. */
function isInsideOnDisk(root: string, target: string): boolean {
  if (!linux) return isInside(root, target);
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('../'));
}

/** Text check only: joins a relative path to the root and rejects anything that would leave it. */
export function joinInside(root: string, relative: string): string {
  // ":" covers drive letters and hidden NTFS streams; the others are not allowed in Windows names.
  if (/[\0-\x1f:*?"<>|]/.test(relative) || /^[\\/]/.test(relative)) throw forbidden('This path is not allowed.');
  const full = win.resolve(root, relative);
  if (!isInside(root, full)) throw forbidden('This path is outside the project folder.');
  return full;
}

export function fileError(err: unknown): Error {
  if (err instanceof AppError) return err;
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === 'ENOENT' || code === 'ENOTDIR') return notFound('The file or folder');
  if (code === 'EACCES' || code === 'EPERM') return forbidden('The app has no permission to read this file or folder.');
  return new AppError(503, 'FILE_SERVER_UNAVAILABLE', 'The file server could not be reached. Try again or tell the administrator.');
}

/** Full check for an existing path: also follows links and shortcuts to make sure the real target is inside the root. */
export async function resolveInside(root: string, relative: string): Promise<string> {
  const full = joinInside(root, relative);
  try {
    const [realRoot, realTarget] = [await fs.realpath(onDisk(root)), await fs.realpath(onDisk(full))];
    if (!isInsideOnDisk(realRoot, realTarget)) throw forbidden('This path is outside the project folder.');
    return realTarget;
  } catch (err) {
    throw fileError(err);
  }
}

/**
 * Makes sure the folder that holds all projects can be used. On a Linux web server an own folder such as /data/projects is made
 * when it is missing. A Windows or network path is never made: there it means a wrong setting or an office server that is off.
 */
export async function ensureProjectsRoot(root: string, mayCreate: boolean, onLinux = linux): Promise<void> {
  const disk = onLinux ? root.replaceAll('\\', '/') : root;
  const problem = (hint: string) => new AppError(503, 'FILE_SERVER_UNAVAILABLE', `The projects folder ${root} cannot be opened. ${hint}`);
  const stat = await fs.stat(disk).catch((err: NodeJS.ErrnoException) => err);
  if (!(stat instanceof Error)) {
    if (stat.isDirectory()) return;
    throw problem('It is a file, not a folder. Correct FILE_ROOTS or the projects folder in Settings.');
  }
  console.error('Projects folder', root, stat.message);
  if (!onLinux) throw problem('Check that the file server is on, and that FILE_ROOTS or the projects folder in Settings is correct.');
  if (!/^\/[^/]/.test(disk)) throw problem('This app runs on a Linux web server, which cannot open Windows or office network folders. Set FILE_ROOTS to a folder on the web server.');
  if (stat.code !== 'ENOENT' || !mayCreate) throw problem('Check that the folder exists and that the app has permission to use it.');
  try { await fs.mkdir(disk, { recursive: true }); } catch (err) {
    console.error('Projects folder could not be made', root, (err as Error).message);
    throw problem('It does not exist and the app has no permission to make it. Set FILE_ROOTS to a folder the app can write to.');
  }
}

const isNetworkPath = (folder: string) => /^\\\\[^\\?.][^\\]*\\[^\\]+/.test(folder);
/** Checks the folder that holds all projects, as typed in the settings. It must exist now, so a typing mistake is noticed at once. */
export async function checkProjectsRoot(folder: string, allowLocal: boolean): Promise<string> {
  const clean = win.normalize(folder.replaceAll('/', '\\')).replace(/\\+$/, '');
  if (!isNetworkPath(clean) && !(allowLocal && (/^[A-Za-z]:\\./.test(clean) || (linux && /^\\[^\\]/.test(clean))))) throw badRequest('Use the network path of the projects folder, for example \\\\Server007\\d\\projects, not a drive letter.');
  if (!(await fs.stat(onDisk(clean)).catch(() => null))?.isDirectory()) throw badRequest(`The folder ${clean} cannot be opened from this computer. Check the path and the permission.`);
  return clean;
}

/** Checks the folder chosen for a project: UNC path, inside an allowed root. */
export function checkProjectFolder(folder: string, roots: string[], allowLocal: boolean): string {
  const clean = win.normalize(folder.replaceAll('/', '\\')).replace(/\\+$/, '');
  if (!allowLocal && !/^\\\\[^\\?.]/.test(clean)) throw badRequest('Use a network path such as \\\\server\\projects\\P001, not a drive letter.');
  if (!win.isAbsolute(clean) || !roots.some((root) => isInside(root, clean) && win.relative(root, clean) !== '')) {
    throw badRequest('This folder is not inside an allowed file server location. Ask the administrator.');
  }
  return clean;
}
