import { Schema, model } from 'mongoose';
import { MEMBER_FLAGS, type MemberFlag } from '@pims/shared';
import { base, ref } from './base.ts';

const flag = { type: Boolean, default: false };
const schema = new Schema({
  ...base,
  projectId: ref('Project'),
  userId: ref('User'),
  flags: Object.fromEntries(MEMBER_FLAGS.map((f) => [f, flag])) as Record<MemberFlag, typeof flag>,
}, { timestamps: true });
schema.index({ projectId: 1, userId: 1 }, { unique: true });
export const ProjectMember = model('ProjectMember', schema);
