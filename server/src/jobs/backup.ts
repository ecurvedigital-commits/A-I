import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { config, transmittalDir, workImageDir } from '../config.ts';

const run = promisify(execFile);
const NAME = /^pims-\d{8}-\d{6}\.archive\.gz$/;

/** Saves the whole database the issued transmittal PDFs and the pictures of finished work to the backup drive. */
export async function backup(now = new Date()): Promise<string> {
  if (!config.backupDir) throw new Error('BACKUP_DIR is not set.');
  await fs.mkdir(config.backupDir, { recursive: true });
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const target = path.join(config.backupDir, `pims-${stamp}.archive.gz`);
  const partial = `${target}.partial`;
  const db = new URL(config.mongoUrl);
  db.pathname = '/'; // --oplog gives one consistent moment and needs the full (app-only) instance
  try {
    await run(config.mongodumpPath, [`--uri=${db}`, '--oplog', '--gzip', `--archive=${partial}`], { windowsHide: true, maxBuffer: 20_000_000 });
    await fs.rename(partial, target); // a half-written backup never looks like a finished one
  } catch (err) {
    await fs.rm(partial, { force: true });
    throw err;
  }
  for (const dir of [transmittalDir(), workImageDir()]) {
    await fs.cp(dir, path.join(config.backupDir, path.basename(dir)), { recursive: true, force: false }).catch((err) => {
      if (err.code !== 'ENOENT') throw err;
    });
  }
  // Old backups are only removed after a new one has succeeded.
  const limit = now.getTime() - config.backupKeepDays * 86_400_000;
  for (const name of (await fs.readdir(config.backupDir)).filter((n) => NAME.test(n))) {
    const file = path.join(config.backupDir, name);
    if (file !== target && (await fs.stat(file)).mtimeMs < limit) await fs.rm(file);
  }
  return target;
}
