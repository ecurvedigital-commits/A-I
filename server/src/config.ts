import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
dotenv.config({ path: path.join(rootDir, '.env'), quiet: true });

const env = process.env;
const production = env.NODE_ENV === 'production';

export const config = {
  production,
  host: env.HOST ?? '127.0.0.1',
  port: Number(env.PORT ?? 4000),
  mongoUrl: env.MONGO_URL ?? 'mongodb://127.0.0.1:27018/pims?replicaSet=rs0',
  sessionSecret: env.SESSION_SECRET ?? '',
  /** Only folders inside these roots can be linked to a project. */
  fileRoots: (env.FILE_ROOTS ?? '').split(';').map((r) => r.trim()).filter(Boolean),
  allowLocalPaths: env.ALLOW_LOCAL_PATHS === 'true',
  /** App-controlled folder: temporary review copies and issued transmittal PDFs. */
  dataDir: path.resolve(rootDir, env.DATA_DIR ?? '../pims-data/app'),
  httpsPfx: env.HTTPS_PFX ?? '',
  httpsPfxPassword: env.HTTPS_PFX_PASSWORD ?? '',
  backupDir: env.BACKUP_DIR ?? '',
  backupKeepDays: Number(env.BACKUP_KEEP_DAYS ?? 30),
  mongodumpPath: env.MONGODUMP_PATH ?? 'mongodump',
  pdfBrowserChannel: env.PDF_BROWSER_CHANNEL ?? 'msedge',
};

export const lockedDir = () => path.join(config.dataDir, 'review-copies');
/** Pictures of finished work, one folder for each token. */
export const workImageDir = () => path.join(config.dataDir, 'work-images');
export const transmittalDir = () => path.join(config.dataDir, 'transmittals');

export function checkConfig() {
  if (config.sessionSecret.length < 32) throw new Error('SESSION_SECRET in .env must be at least 32 characters.');
  if (!config.fileRoots.length) throw new Error('FILE_ROOTS in .env is empty. Add at least one file server folder.');
  const local = config.host === '127.0.0.1' || config.host === 'localhost';
  if (!local && !config.httpsPfx) throw new Error('HTTPS_PFX is required when the app is reachable from the network.');
}
