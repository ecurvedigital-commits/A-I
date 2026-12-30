import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { isApprovedToken, MAX_IMAGES } from '@pims/shared';
import { workImageDir } from '../config.ts';
import { Token } from '../models/index.ts';
import { same, type Actor } from '../policies/permissions.ts';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.ts';
import type { Id } from '../utils/id.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';
import { lockTask, tokenAccess } from './tokens.ts';

/* After the approval, the draftsman writes down what was done and adds pictures of it. */

const folder = (tokenId: Id) => path.join(workImageDir(), String(tokenId));
/** Runs a change of the work of one token, if this person may change it. */
async function changeWork<T>(actor: Actor, id: string, run: (token: { workNote: string; images: { _id: Id; file: string; name: string }[] }, session: mongoose.ClientSession) => Promise<T>) {
  const { task } = await tokenAccess(actor, id);
  return withTx(async (session) => {
    await lockTask(task._id, session);
    const token = await Token.findById(id).session(session).lean();
    if (!token) throw notFound('Token');
    if (!same(token.assignedTo, actor.id)) throw forbidden('Only the person who did this work can describe it.');
    if (!isApprovedToken(token.status)) throw conflict('The work can be described after the token is approved.');
    return run({ workNote: token.workNote ?? '', images: (token.images ?? []) as unknown as { _id: Id; file: string; name: string }[] }, session);
  });
}
export const saveNote = (actor: Actor, id: string, note: string) => changeWork(actor, id, async (token, session) => {
  if (token.workNote === note) return;
  await Token.updateOne({ _id: id }, { $set: { workNote: note } }, { session });
  await audit(actor, 'WORK_NOTE_SAVED', 'Token', id, { workNote: token.workNote }, { workNote: note }, session);
});

/** The content decides what a file is, not its name. */
function imageType(data: Buffer) {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { mime: 'image/jpeg', ext: 'jpg' };
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}
export async function addImage(actor: Actor, id: string, data: unknown, name: string) {
  const type = Buffer.isBuffer(data) ? imageType(data) : null;
  if (!type) throw badRequest('Only JPG, PNG and WebP pictures can be added.');
  await changeWork(actor, id, async () => undefined); // nothing is written for somebody who may not do this
  const file = `${randomUUID()}.${type.ext}`;
  const target = path.join(folder(id), file);
  await fs.mkdir(folder(id), { recursive: true });
  try {
    await fs.writeFile(target, data as Buffer);
    return await changeWork(actor, id, async (token, session) => {
      if (token.images.length >= MAX_IMAGES) throw conflict(`A token can have at most ${MAX_IMAGES} pictures.`);
      const image = { _id: new mongoose.Types.ObjectId(), file, name: name.slice(0, 200), mime: type.mime };
      await Token.updateOne({ _id: id }, { $push: { images: image } }, { session });
      await audit(actor, 'WORK_IMAGE_ADDED', 'Token', id, null, { name: image.name, file }, session);
      return { _id: image._id, name: image.name };
    });
  } catch (err) {
    await fs.rm(target, { force: true });
    throw err;
  }
}
export async function removeImage(actor: Actor, id: string, imageId: string) {
  const file = await changeWork(actor, id, async (token, session) => {
    const image = token.images.find((i) => same(i._id, imageId));
    if (!image) throw notFound('Picture');
    await Token.updateOne({ _id: id }, { $pull: { images: { _id: imageId } } }, { session });
    await audit(actor, 'WORK_IMAGE_DELETED', 'Token', id, { name: image.name, file: image.file }, null, session);
    return image.file;
  });
  await fs.rm(path.join(folder(id), file), { force: true }).catch((err) => console.error('Could not delete the picture', file, err.message));
}
/** Everybody who can see the task can see the pictures. */
export async function imageFile(actor: Actor, id: string, imageId: string) {
  const { token } = await tokenAccess(actor, id);
  const image = token.images?.find((i) => same(i._id, imageId));
  if (!image) throw notFound('Picture');
  return { path: path.join(folder(id), image.file), mime: image.mime };
}
/** After tokens were deleted from the database. */
export async function removeImagesOf(tokenIds: Id[]) {
  for (const id of tokenIds) await fs.rm(folder(id), { recursive: true, force: true }).catch((err) => console.error('Could not delete the pictures of token', String(id), err.message));
}
