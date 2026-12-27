/* Creates the first administrator: npm run create-admin -- <username> "<full name>" */
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { createUserSchema } from '@pims/shared';
import { connectDb } from './db.ts';
import { createUser } from './services/users.ts';

const [username, name] = process.argv.slice(2);
if (!username || !name) {
  console.error('Usage: npm run create-admin -- <username> "<full name>"');
  process.exit(1);
}
await connectDb();
const password = randomBytes(9).toString('base64url');
await createUser(null, createUserSchema.parse({ username, name, password, role: 'ADMIN' }));
console.log(`Administrator "${username}" created. One-time password: ${password}`);
await mongoose.disconnect();
