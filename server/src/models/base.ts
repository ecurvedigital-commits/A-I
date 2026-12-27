import { Schema } from 'mongoose';

const { ObjectId } = Schema.Types;
export const ref = (name: string, required = true) => ({ type: ObjectId, ref: name, required });
/** Every collection has createdBy, createdAt and updatedAt. */
export const base = { createdBy: { type: ObjectId, ref: 'User', default: null } };
export const day = { type: String, default: null }; // YYYY-MM-DD
