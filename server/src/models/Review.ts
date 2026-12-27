import { Schema, model } from 'mongoose';
import { REVIEW_OUTCOMES } from '@pims/shared';
import { base, ref } from './base.ts';

const schema = new Schema({
  ...base,
  revisionId: ref('Revision'),
  registerItemId: { ...ref('RegisterItem'), index: true },
  projectId: ref('Project'),
  fileRefId: ref('FileRef'),
  submittedBy: { ...ref('User'), index: true },
  reviewerId: { ...ref('User'), index: true },
  cycleNo: { type: Number, required: true },
  outcome: { type: String, enum: REVIEW_OUTCOMES, default: 'OPEN' },
  comment: { type: String, default: '' },
  decidedAt: { type: Date, default: null },
  standardsCheckedBy: ref('User', false),
  standardsCheckedAt: { type: Date, default: null },
  standardsComment: { type: String, default: '' },
}, { timestamps: true });
schema.index({ revisionId: 1, cycleNo: 1 }, { unique: true });
export const Review = model('Review', schema);
