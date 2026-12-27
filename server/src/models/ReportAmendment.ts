import { Schema, model } from 'mongoose';
import { base, ref } from './base.ts';

/** A change to a submitted report. The entry itself is not edited; amendments are applied on top when reading. */
const schema = new Schema({
  ...base,
  entryId: { ...ref('ReportEntry'), index: true },
  /** null when the whole entry was added after the report was submitted */
  oldValue: { type: Schema.Types.Mixed, default: null },
  newValue: { type: Schema.Types.Mixed, required: true },
  reason: { type: String, required: true },
  by: ref('User'),
}, { timestamps: true, minimize: false });
export const ReportAmendment = model('ReportAmendment', schema);
