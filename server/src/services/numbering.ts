import type { ClientSession } from 'mongoose';
import { Counter, IssuedNumber } from '../models/index.ts';
import type { Actor } from '../policies/permissions.ts';
import { getSettings } from './settings.ts';
import type { Id } from '../utils/id.ts';

/** One sequence of numbers: which counter it uses, and what stands before the serial number. */
export interface Sequence { key: string; prefix: string; start: number; digits: number }

/** For projects without the standard folders: P001_B01_AR_101. */
export async function codeSequence(project: { _id: Id; code: string }, domainCode: string, classCode: string): Promise<Sequence> {
  const { serialScope, serialStart } = await getSettings();
  const parts = [String(project._id)];
  if (serialScope !== 'PROJECT') parts.push(domainCode);
  if (serialScope === 'PROJECT_DOMAIN_CLASS') parts.push(classCode);
  return { key: parts.join(':'), prefix: [project.code, domainCode, classCode].join('_'), start: serialStart, digits: 3 };
}

/** "05 SITE PLAN AND MISCELLANOUS" becomes SITE: the first word after the number. */
const shortName = (folder: string) => folder.replace(/^\d+\s*/, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean)[0] ?? '';
/** For projects with the standard folders: G1_2026_DPR_LOGS_01. Tasks and entries share the sequence of their folder, which starts at 01. */
export function folderSequence(project: { _id: Id; code: string }, folder: string): Sequence {
  const names = folder.split('\\').map(shortName);
  return { key: [String(project._id), 'FOLDER', ...names].join(':'), prefix: [project.code, ...names].join('_'), start: 1, digits: 2 };
}

/** Makes sure the counter exists before the transaction, so simultaneous first entries do not compete to create it. */
export async function prepareCounter(key: string, start: number) {
  try {
    await Counter.updateOne({ key }, { $setOnInsert: { lastSerial: start - 1 } }, { upsert: true });
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
  }
}
export async function nextSerial(key: string, session: ClientSession): Promise<number> {
  const counter = await Counter.findOneAndUpdate({ key }, { $inc: { lastSerial: 1 } }, { returnDocument: 'after', session }).orFail();
  return counter.lastSerial;
}

/** Takes the next number and records it for ever. Must run in the same transaction that saves the item or task. */
export async function issueNumber(actor: Actor, seq: Sequence, owner: { registerItemId: Id } | { taskId: Id }, session: ClientSession): Promise<string> {
  const serial = await nextSerial(seq.key, session);
  const number = `${seq.prefix}_${String(serial).padStart(seq.digits, '0')}`;
  await IssuedNumber.create([{ number, ...owner, createdBy: actor.id }], { session });
  return number;
}
