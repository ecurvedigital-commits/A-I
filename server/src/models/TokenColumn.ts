import { Schema, model } from 'mongoose';
import { COLUMN_KINDS } from '@pims/shared';
import { base, ref } from './base.ts';

/** One column of the token sheet: a built-in one, or one that the administrator added. */
const schema = new Schema({
  ...base,
  key: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  kind: { type: String, enum: [...COLUMN_KINDS, 'FIXED'], required: true },
  /** The code list with the options of a dropdown. */
  list: { type: String, default: '' },
  builtIn: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  /** People who do not see the column. Administrators always see every column. */
  hiddenFor: [ref('User')],
  order: { type: Number, required: true },
}, { timestamps: true });
export const TokenColumn = model('TokenColumn', schema);
