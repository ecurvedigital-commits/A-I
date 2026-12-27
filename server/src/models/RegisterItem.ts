import { Schema, model } from 'mongoose';
import { ENTRY_STATUSES, ITEM_TYPES } from '@pims/shared';
import { base, ref } from './base.ts';

const schema = new Schema({
  ...base,
  projectId: { ...ref('Project'), index: true },
  itemType: { type: String, enum: ITEM_TYPES, required: true },
  // Either a folder, or domain and classification: whichever gave the number.
  folder: { type: String, default: '' },
  domainCode: { type: String, default: '' },
  classCode: { type: String, default: '' },
  number: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  entryStatus: { type: String, enum: ENTRY_STATUSES, default: 'PROVISIONAL' },
  statusReason: { type: String, default: '' },
  verifiedBy: ref('User', false),
}, { timestamps: true });
export const RegisterItem = model('RegisterItem', schema);
