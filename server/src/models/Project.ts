import { Schema, model } from 'mongoose';
import { PROJECT_CATEGORIES, PROJECT_STATUSES } from '@pims/shared';
import { base } from './base.ts';

const schema = new Schema({
  ...base,
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  // Empty for projects whose folder was linked.
  category: { type: String, enum: PROJECT_CATEGORIES }, year: Number, serial: String,
  metadata: { clientName: String, location: String, description: String },
  folderPath: { type: String, required: true },
  status: { type: String, enum: PROJECT_STATUSES, default: 'ACTIVE' },
}, { timestamps: true });
export const Project = model('Project', schema);
