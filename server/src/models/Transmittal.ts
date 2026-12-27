import { Schema, model } from 'mongoose';
import { ISSUE_MODES, TRANSMITTAL_STATUSES } from '@pims/shared';
import { base, day, ref } from './base.ts';

const item = new Schema({
  registerItemId: ref('RegisterItem'), revisionId: ref('Revision'),
  number: { type: String, required: true }, title: { type: String, required: true }, revisionLabel: { type: String, required: true },
}, { _id: false });

const schema = new Schema({
  ...base,
  /** Given at approval, so abandoned drafts do not use up numbers. */
  number: { type: String },
  projectId: { ...ref('Project'), index: true },
  recipient: { type: String, required: true },
  purpose: { type: String, required: true },
  status: { type: String, enum: TRANSMITTAL_STATUSES, default: 'DRAFT' },
  items: [item],
  approvedBy: ref('User', false),
  approvedAt: { type: Date, default: null },
  issuedDate: day,
  issuedAt: { type: Date, default: null },
  issueMode: { type: String, enum: ISSUE_MODES },
  pdfPath: { type: String, default: '' },
}, { timestamps: true });
schema.index({ number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'string' } } });
export const Transmittal = model('Transmittal', schema);
