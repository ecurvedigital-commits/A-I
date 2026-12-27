import { Schema, model } from 'mongoose';
import { TASK_STATUSES, WORK_TYPES } from '@pims/shared';
import { base, day, ref } from './base.ts';

/** createdBy is the person who assigned the task, and the only one who can accept it. */
const schema = new Schema({
  ...base,
  projectId: { ...ref('Project'), index: true },
  title: { type: String, required: true },
  // The project folder this work belongs to, and the number it got there. Empty in projects without the standard folders.
  folder: { type: String, default: '' },
  number: { type: String },
  scope: { type: String, default: '' },
  workType: { type: String, enum: WORK_TYPES, required: true },
  expectedDeliverable: { type: String, default: '' },
  ownerId: { ...ref('User'), index: true },
  deadline: day,
  status: { type: String, enum: TASK_STATUSES, default: 'PENDING' },
  registerItemIds: { type: [{ type: Schema.Types.ObjectId, ref: 'RegisterItem' }], index: true },
  statusReason: { type: String, default: '' },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  // Taken from the latest submitted daily report. The original deadline is never changed by these.
  blocked: { type: Boolean, default: false },
  latestForecast: day,
  delayReason: { type: String, default: '' },
}, { timestamps: true });
schema.index({ number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'string' } } });
export const Task = model('Task', schema);
