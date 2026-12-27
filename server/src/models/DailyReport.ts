import { Schema, model } from 'mongoose';
import { REPORT_STATUSES } from '@pims/shared';
import { base, ref } from './base.ts';

const schema = new Schema({
  ...base,
  userId: ref('User'),
  date: { type: String, required: true },
  status: { type: String, enum: REPORT_STATUSES, default: 'DRAFT' },
  submittedAt: { type: Date, default: null },
  /** Raised on every draft change, so an edit and a submit at the same moment cannot both succeed. */
  version: { type: Number, default: 0 },
}, { timestamps: true });
schema.index({ userId: 1, date: 1 }, { unique: true });
export const DailyReport = model('DailyReport', schema);
