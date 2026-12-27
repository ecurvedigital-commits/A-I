import { Schema, model } from 'mongoose';
import { base, ref } from './base.ts';

const schema = new Schema({
  ...base,
  userId: ref('User', false),
  action: { type: String, required: true },
  entity: { type: String, required: true },
  entityId: { type: Schema.Types.ObjectId, required: true },
  before: Schema.Types.Mixed,
  after: Schema.Types.Mixed,
  at: { type: Date, default: Date.now },
}, { timestamps: true });
schema.index({ entity: 1, entityId: 1, at: -1 });
export const AuditLog = model('AuditLog', schema);
