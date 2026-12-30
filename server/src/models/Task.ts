import { Schema, model } from 'mongoose';
import { TASK_PRIORITIES, TASK_STATUSES, WORK_TYPES } from '@pims/shared';
import { base, day, ref } from './base.ts';

/** createdBy is the person who assigned the task. A task without tokens is accepted by them; otherwise the tokens decide the status. */
const schema = new Schema({
  ...base,
  projectId: { ...ref('Project'), index: true },
  /** TASK-001: given by the system and never used again. The tokens continue it: TASK-001-T01. */
  taskNo: { type: String },
  title: { type: String, required: true },
  // The project folder this work belongs to, and the number it got there. Empty in projects without the standard folders.
  folder: { type: String, default: '' },
  number: { type: String },
  scope: { type: String, default: '' },
  workType: { type: String, enum: WORK_TYPES, required: true },
  expectedDeliverable: { type: String, default: '' },
  /** The assigned Architect. Tasks from before the tokens may have a Draftsman here. */
  ownerId: { ...ref('User'), index: true },
  draftsmanIds: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], index: true },
  priority: { type: String, enum: TASK_PRIORITIES, default: 'MEDIUM' },
  /** Goes up with every token change, so two changes at the same moment are handled one after the other. */
  tokenVersion: { type: Number, default: 0 },
  deadline: day,
  status: { type: String, enum: TASK_STATUSES, default: 'PENDING' },
  registerItemIds: { type: [{ type: Schema.Types.ObjectId, ref: 'RegisterItem' }], index: true },
  /** Who sent the whole task for acceptance; they cannot accept it. Not used for tasks with tokens. */
  submittedBy: { ...ref('User', false), default: null },
  statusReason: { type: String, default: '' },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  // Taken from the latest submitted daily report. The original deadline is never changed by these.
  blocked: { type: Boolean, default: false },
  latestForecast: day,
  delayReason: { type: String, default: '' },
}, { timestamps: true });
schema.index({ number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'string' } } });
schema.index({ taskNo: 1 }, { unique: true, partialFilterExpression: { taskNo: { $type: 'string' } } });
export const Task = model('Task', schema);
