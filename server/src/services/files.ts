import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { lockedDir } from '../config.ts';
import { Project, Review, Revision } from '../models/index.ts';
import { projectAccess, type Actor } from '../policies/permissions.ts';
import { AppError, badRequest, notFound } from '../utils/errors.ts';
import { fileError, resolveInside } from '../utils/safePath.ts';
import type { Id } from '../utils/id.ts';

/* This module only READS from the file server. The only writes are to the app's own folder. */

export async function hashFile(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

export async function projectFolder(projectId: Id): Promise<string> {
  const project = await Project.findById(projectId).lean();
  if (!project) throw notFound('Project');
  return project.folderPath;
}

export async function browse(actor: Actor, projectId: string, relative: string) {
  await projectAccess(actor, projectId);
  const root = await projectFolder(projectId);
  const folder = await resolveInside(root, relative);
  try {
    const found = await fs.readdir(folder, { withFileTypes: true });
    const visible = found.filter((e) => (e.isDirectory() || e.isFile()) && !e.name.startsWith('~$'));
    const entries = await Promise.all(visible.map(async (e) => {
      const base = { name: e.name, path: path.win32.join(relative, e.name), folder: e.isDirectory(), size: 0, modifiedAt: null as Date | null };
      if (base.folder) return base;
      const stat = await fs.stat(path.win32.join(folder, e.name)).catch(() => null);
      return { ...base, size: stat?.size ?? 0, modifiedAt: stat?.mtime ?? null };
    }));
    entries.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return { path: relative, networkPath: path.win32.join(root, relative), entries };
  } catch (err) {
    throw fileError(err);
  }
}

async function requirePdf(file: string) {
  if (path.extname(file).toLowerCase() !== '.pdf') throw badRequest('Only PDF files can be opened here. Use "Copy path" for other files.');
  const handle = await fs.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(1024), 0, 1024, 0);
    if (!buffer.subarray(0, bytesRead).includes('%PDF-')) throw badRequest('This file is not a valid PDF.');
  } finally {
    await handle.close();
  }
}

export async function previewPath(actor: Actor, projectId: string, relative: string): Promise<string> {
  await projectAccess(actor, projectId);
  const file = await resolveInside(await projectFolder(projectId), relative);
  try { await requirePdf(file); } catch (err) { throw fileError(err); }
  return file;
}

/** Size, date and fingerprint of a file inside the project folder. */
export async function describeFile(projectId: Id, relative: string) {
  const file = await resolveInside(await projectFolder(projectId), relative);
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw badRequest('Choose a file, not a folder.');
    return { path: path.win32.normalize(relative), size: stat.size, modifiedAt: stat.mtime, sha256: await hashFile(file) };
  } catch (err) {
    throw fileError(err);
  }
}

export type FileState = 'OK' | 'CHANGED' | 'MISSING' | 'UNAVAILABLE';
export async function fileState(root: string, ref: { path: string; size: number; modifiedAt: Date; sha256: string }): Promise<FileState> {
  try {
    const file = await resolveInside(root, ref.path);
    const stat = await fs.stat(file);
    if (stat.size !== ref.size) return 'CHANGED';
    // Same size and date: unchanged. Only a different date needs the slower full comparison.
    if (stat.mtime.getTime() === new Date(ref.modifiedAt).getTime()) return 'OK';
    return (await hashFile(file)) === ref.sha256 ? 'OK' : 'CHANGED';
  } catch (err) {
    return err instanceof AppError && err.status === 404 ? 'MISSING' : 'UNAVAILABLE';
  }
}

// --- Temporary locked copies for review ---
export const lockedPath = (reviewId: Id) => path.join(lockedDir(), `${String(reviewId)}.pdf`);

export async function makeLockedCopy(projectId: Id, relative: string, reviewId: Id) {
  const source = await resolveInside(await projectFolder(projectId), relative);
  const copy = lockedPath(reviewId);
  try {
    await requirePdf(source);
    await fs.mkdir(lockedDir(), { recursive: true });
    const before = await fs.stat(source);
    await fs.copyFile(source, copy);
    const after = await fs.stat(source);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw badRequest('The PDF is still being saved. Wait a moment and submit again.');
    // The fingerprint is taken from the copy, so it always describes exactly what the reviewer sees.
    const result = { path: path.win32.normalize(relative), size: before.size, modifiedAt: before.mtime, sha256: await hashFile(copy) };
    await fs.chmod(copy, 0o444);
    return result;
  } catch (err) {
    await deleteLockedCopy(reviewId);
    throw fileError(err);
  }
}
export async function deleteLockedCopy(reviewId: Id) {
  const copy = lockedPath(reviewId);
  await fs.chmod(copy, 0o666).catch(() => {});
  await fs.rm(copy, { force: true }).catch((err) => console.error('Could not delete review copy', copy, err.message));
}
export const lockedCopyExists = (reviewId: Id) => fs.access(lockedPath(reviewId)).then(() => true, () => false);

/** Nightly: removes copies whose review is finished, for example after a crash or a file that was still open. */
export async function cleanLockedCopies(keepUntilIssued: boolean) {
  const names = await fs.readdir(lockedDir()).catch(() => [] as string[]);
  for (const name of names) {
    const match = /^([a-f0-9]{24})\.pdf$/.exec(name);
    if (!match) continue;
    const stat = await fs.stat(path.join(lockedDir(), name)).catch(() => null);
    if (!stat || Date.now() - stat.birthtimeMs < 3_600_000) continue; // may belong to a submit in progress
    const review = await Review.findById(match[1]).lean();
    const revision = review && (await Revision.findById(review.revisionId).lean());
    const keep = review && (review.outcome === 'OPEN' || (keepUntilIssued && revision?.issueStatus !== 'ISSUED'));
    if (!keep) await deleteLockedCopy(match[1]);
  }
}
