import { Schema, model } from 'mongoose';
import { TOKEN_STATUSES } from '@pims/shared';
import { base, day, ref } from './base.ts';

/** A small unit of work. It always belongs to a task and is deleted with it. */
const schema = new Schema({
  ...base,
  tokenNo: { type: String, required: true, unique: true },
  taskId: { ...ref('Task'), index: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  /** Filled in on the sheet of a draftsman. The codes come from the code lists. */
  tokenType: { type: String, default: '' },
  priority: { type: String, default: '' },
  domainCode: { type: String, default: '' },
  disciplineCode: { type: String, default: '' },
  deliverableCode: { type: String, default: '' },
  /** Values of the columns that the administrator added, by the key of the column. */
  custom: { type: Schema.Types.Mixed },
  assignedTo: { ...ref('User'), index: true },
  dueDate: day,
  status: { type: String, enum: TOKEN_STATUSES, default: 'PENDING' },
  /** Written by the draftsman after the approval. */
  workNote: { type: String, default: '' },
  images: [{ file: { type: String, required: true }, name: { type: String, default: '' }, mime: { type: String, required: true } }],
  reworkComment: { type: String, default: '' },
}, { timestamps: true });
export const Token = model('Token', schema);
