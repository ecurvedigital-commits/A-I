/* Brings the database of an older version up to date: npm run migrate. Makes a backup first. */
import mongoose from 'mongoose';
import { connectDb } from './db.ts';
import { backup } from './jobs/backup.ts';
import { migrate, needsMigration } from './services/migration.ts';

await connectDb();
if (await needsMigration()) {
  console.log('Backup saved:', await backup()); // stops here when no backup is possible
  const { users, tasks } = await migrate();
  console.log(`Done: ${users} users are now Architects, ${tasks} tasks got a number.`);
} else {
  console.log('The database is already up to date. Nothing was changed.');
}
await mongoose.disconnect();
