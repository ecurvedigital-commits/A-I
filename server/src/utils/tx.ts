import mongoose, { type ClientSession } from 'mongoose';

const isDuplicate = (err: unknown) => (err as { code?: number })?.code === 11000;

/** Runs all writes together: either everything is saved or nothing is. Write conflicts are retried. */
export async function withTx<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const session = await mongoose.startSession();
    try {
      return await session.withTransaction(() => work(session));
    } catch (err) {
      // Two requests may create the same record at the same moment; the second try finds the first one's record.
      if (!isDuplicate(err) || attempt >= 3) throw err;
    } finally {
      await session.endSession();
    }
  }
}
