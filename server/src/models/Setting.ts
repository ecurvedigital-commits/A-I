import { Schema, model } from 'mongoose';
import { base } from './base.ts';

const schema = new Schema({ ...base, key: { type: String, required: true, unique: true }, value: Schema.Types.Mixed }, { timestamps: true });
export const Setting = model('Setting', schema);
