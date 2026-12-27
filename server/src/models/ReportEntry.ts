import { Schema, model } from 'mongoose';
import { OUTCOMES } from '@pims/shared';
import { base, day, ref } from './base.ts';

const schema = new Schema({
  ...base,
  reportId: ref('DailyReport'),
  taskId: { ...ref('Task'), index: true },
  registerItemId: { type: Schema.Types.ObjectId, ref: 'RegisterItem', default: null },
  hours: { type: Number, default: 0, min: 0, max: 24 },
  description: { type: String, default: '' },
  outcome: { type: String, enum: OUTCOMES, default: 'IN_PROGRESS' },
  hurdle: { type: String, default: '' },
  expectedCompletion: day,
  delayReason: { type: String, default: '' },
  // How the Senior Architect handled the hurdle. The reported content above stays as it was.
  hurdleResponse: { type: String, default: '' },
  hurdleResolvedBy: ref('User', false),
  hurdleResolvedAt: { type: Date, default: null },
}, { timestamps: true });
schema.index({ reportId: 1, taskId: 1, registerItemId: 1 }, { unique: true });
export const ReportEntry = model('ReportEntry', schema);
