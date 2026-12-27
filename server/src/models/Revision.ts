import { Schema, model } from 'mongoose';
import { ISSUE_STATUSES } from '@pims/shared';
import { base, ref } from './base.ts';

const schema = new Schema({
  ...base,
  registerItemId: ref('RegisterItem'),
  sequence: { type: Number, required: true },
  revisionLabel: { type: String, required: true },
  issueStatus: { type: String, enum: ISSUE_STATUSES, default: 'PLANNED' },
  rciCount: { type: Number, default: 0 },
}, { timestamps: true });
schema.index({ registerItemId: 1, sequence: 1 }, { unique: true });
export const Revision = model('Revision', schema);
