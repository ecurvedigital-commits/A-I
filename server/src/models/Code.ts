import { Schema, model } from 'mongoose';
import { base } from './base.ts';

const schema = new Schema({
  ...base,
  type: { type: String, required: true },
  code: { type: String, required: true },
  label: { type: String, required: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });
schema.index({ type: 1, code: 1 }, { unique: true });
export const Code = model('Code', schema);
