import { Schema, model } from 'mongoose';
import { NUMBER_STATUSES } from '@pims/shared';
import { base, ref } from './base.ts';

/** Every number ever given out. Records are never deleted, so a number can never be used again. */
const schema = new Schema({
  ...base,
  number: { type: String, required: true, unique: true },
  registerItemId: { ...ref('RegisterItem', false), index: true },
  taskId: { ...ref('Task', false), index: true },
  status: { type: String, enum: NUMBER_STATUSES, default: 'ACTIVE' },
}, { timestamps: true });
export const IssuedNumber = model('IssuedNumber', schema);
