import type { Types } from 'mongoose';
/** An id from the browser (text) or from the database (ObjectId). */
export type Id = string | Types.ObjectId;
