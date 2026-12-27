import { Schema, model } from 'mongoose';
import { base } from './base.ts';

const schema = new Schema({ ...base, key: { type: String, required: true, unique: true }, lastSerial: { type: Number, required: true } }, { timestamps: true });
export const Counter = model('Counter', schema);
