// Turns the app's MongoDB into a single-node replica set. Safe to run more than once.
import mongoose from 'mongoose';

const port = process.env.PIMS_MONGO_PORT ?? '27018';
const conn = await mongoose
  .createConnection(`mongodb://127.0.0.1:${port}/admin?directConnection=true`, { serverSelectionTimeoutMS: 15000 })
  .asPromise();
try {
  await conn.db.admin().command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
  console.log('Replica set rs0 created.');
} catch (err) {
  if (err.codeName !== 'AlreadyInitialized') throw err;
  console.log('Replica set rs0 already exists.');
}
for (let i = 0; i < 40; i++) {
  const hello = await conn.db.admin().command({ hello: 1 });
  if (hello.isWritablePrimary) {
    console.log('MongoDB is ready.');
    await conn.close();
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 500));
}
console.error('MongoDB did not become primary in 20 seconds.');
process.exit(1);
