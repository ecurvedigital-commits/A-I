import { Schema, model } from 'mongoose';
import { base, ref } from './base.ts';

const schema = new Schema({
  ...base,
  userId: ref('User'),
  type: { type: String, required: true },
  message: { type: String, required: true },
  link: { type: String, default: '' },
  readAt: { type: Date, default: null },
}, { timestamps: true });
schema.index({ userId: 1, readAt: 1, createdAt: -1 });
export const Notification = model('Notification', schema);
