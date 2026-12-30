import { Schema, model } from 'mongoose';
import { base } from './base.ts';
import { ROLES } from '@pims/shared';

const schema = new Schema({
  ...base,
  name: { type: String, required: true },
  username: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true },
  active: { type: Boolean, default: true },
  /** A deleted account is hidden and cannot log in. The record stays, so old work still shows the name. */
  deletedAt: { type: Date, default: null },
  mustChangePassword: { type: Boolean, default: true },
  /** Sessions started before this moment are no longer valid. */
  passwordChangedAt: { type: Date, default: Date.now },
}, { timestamps: true });
export const User = model('User', schema);
