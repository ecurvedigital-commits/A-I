import { Schema, model } from 'mongoose';
import { SHAPES } from '@pims/shared';
import { base, ref } from './base.ts';

/** Positions are fractions (0 to 1) of the page, so they fit at any zoom. */
const schema = new Schema({
  ...base,
  reviewId: { ...ref('Review'), index: true },
  page: { type: Number, required: true },
  shape: { type: String, enum: SHAPES, required: true },
  position: { x: Number, y: Number, width: Number, height: Number },
  comment: { type: String, default: '' },
}, { timestamps: true });
export const Annotation = model('Annotation', schema);
