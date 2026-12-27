import mongoose from 'mongoose';
import * as models from './models/index.ts';
import { config } from './config.ts';

export async function connectDb(url = config.mongoUrl) {
  await mongoose.connect(url, { serverSelectionTimeoutMS: 10_000 });
  // Build every index before accepting requests: unique indexes are part of the safety rules.
  for (const model of Object.values(models)) await model.init();
}
