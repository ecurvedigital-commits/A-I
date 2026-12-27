// Runs a separate MongoDB for this app (port 27018, replica set rs0) for development.
// It never touches a MongoDB already installed on port 27017.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';

const dataDir = process.env.PIMS_MONGO_DATA ?? 'C:\\dev\\pims-data\\mongo';
const base = 'C:\\Program Files\\MongoDB\\Server';

function findMongod() {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;
  if (!existsSync(base)) throw new Error('MongoDB Community Server was not found. Install it or set MONGOD_PATH.');
  const newest = readdirSync(base).sort((a, b) => parseFloat(b) - parseFloat(a))[0];
  return path.join(base, newest, 'bin', 'mongod.exe');
}

mkdirSync(dataDir, { recursive: true });
const child = spawn(
  findMongod(),
  ['--dbpath', dataDir, '--port', '27018', '--bind_ip', '127.0.0.1', '--replSet', 'rs0', '--logpath', path.join(dataDir, '..', 'mongod.log'), '--logappend'],
  { stdio: 'inherit' },
);
console.log(`MongoDB for PIMS: port 27018, data in ${dataDir}. Press Ctrl+C to stop.`);
child.on('exit', (code) => process.exit(code ?? 0));
