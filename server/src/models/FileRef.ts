import { Schema, model } from 'mongoose';
import { base, ref } from './base.ts';

/** A reference to a file on the file server. The path is relative to the project folder. */
const schema = new Schema({
  ...base,
  registerItemId: { ...ref('RegisterItem'), index: true },
  revisionId: ref('Revision'),
  /** WORKING = the item's own files. REVIEW = the exact PDF sent in one review cycle. */
  purpose: { type: String, enum: ['WORKING', 'REVIEW'], default: 'WORKING' },
  path: { type: String, required: true },
  sheetId: { type: String, default: '' },
  size: { type: Number, required: true },
  modifiedAt: { type: Date, required: true },
  sha256: { type: String, required: true },
}, { timestamps: true });
export const FileRef = model('FileRef', schema);
