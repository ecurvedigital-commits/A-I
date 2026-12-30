import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import mongoose from 'mongoose';
import { createApp } from './app.ts';
import { checkConfig, config } from './config.ts';
import { connectDb } from './db.ts';
import { startJobs } from './jobs/index.ts';
import { ensureLists } from './services/codes.ts';
import { ensureColumns } from './services/columns.ts';
import { needsMigration } from './services/migration.ts';

checkConfig();
await connectDb();
if (await needsMigration()) {
  console.error('The database is from an older version. Run "npm run migrate" once, then start the app again.');
  process.exit(1);
}
await ensureColumns();
await ensureLists();
const app = createApp();
const server = config.httpsPfx
  ? https.createServer({ pfx: readFileSync(config.httpsPfx), passphrase: config.httpsPfxPassword }, app)
  : http.createServer(app);
const stopJobs = startJobs();

server.on('error', (err) => { console.error('The app could not start:', err.message); process.exit(1); });
server.listen(config.port, config.host, () => {
  console.log(`A+I PIMS is running on ${config.httpsPfx ? 'https' : 'http'}://${config.host}:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopJobs();
    server.close(async () => { await mongoose.disconnect(); process.exit(0); });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
