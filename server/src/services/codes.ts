import type { ClientSession } from 'mongoose';
import type { z } from 'zod';
import { hasCodes, type codeSchema, type updateCodeSchema } from '@pims/shared';
import { Code, RegisterItem, Token, TokenColumn } from '../models/index.ts';
import { requireAdmin, type Actor } from '../policies/permissions.ts';
import { badRequest, conflict, notFound } from '../utils/errors.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';

/** The lists behind the dropdowns. Only the administrator changes them. */
export const listCodes = () => Code.find().sort('type code').lean();

const DEFAULTS: [string, string, string][] = [
  ['TOKEN_TYPE', 'PRODUCTION', 'Production'], ['TOKEN_TYPE', 'RFI', 'RFI'], ['TOKEN_TYPE', 'CONSULTANT', 'Consultant'], ['TOKEN_TYPE', 'ESCALATION', 'Escalation'],
  ['TOKEN_PRIORITY', 'LOW', 'Low'], ['TOKEN_PRIORITY', 'MEDIUM', 'Medium'], ['TOKEN_PRIORITY', 'HIGH', 'High'], ['TOKEN_PRIORITY', 'URGENT', 'Urgent'],
];
/** The sheet starts with an option of these lists, so they never become empty. */
const NEVER_EMPTY = ['TOKEN_TYPE', 'TOKEN_PRIORITY'];
/** Fills the token lists the first time the app starts. Later the lists belong to the administrator and are left alone. */
export async function ensureLists() {
  await withTx(async (session) => {
    for (const list of NEVER_EMPTY) {
      if (await Code.exists({ type: list }).session(session)) continue;
      await Code.insertMany(DEFAULTS.filter(([type]) => type === list).map(([type, code, label]) => ({ type, code, label })), { session });
    }
  });
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
async function requireFreeLabel(type: string, label: string, session: ClientSession, except?: string) {
  const others = await Code.find({ type, active: true }).session(session).lean();
  if (others.some((c) => String(c._id) !== except && sameText(c.label, label))) throw conflict(`"${label}" is in this list already.`);
}
async function requireAnother(type: string, id: string, session: ClientSession) {
  if (NEVER_EMPTY.includes(type) && !(await Code.exists({ type, active: true, _id: { $ne: id } }).session(session))) throw conflict('This is the last option of the list. Add another one first.');
}

export async function createCode(actor: Actor, data: z.output<typeof codeSchema>) {
  requireAdmin(actor);
  const { type, label } = data;
  if (hasCodes(type) && !data.code) throw badRequest('Enter a code.');
  if (!hasCodes(type) && !(await TokenColumn.exists({ list: type }))) throw badRequest('This list does not exist.');
  return withTx(async (session) => {
    const list = await Code.find({ type }).session(session).lean();
    const existing = list.find((c) => (hasCodes(type) ? c.code === data.code : sameText(c.label, label) && !c.active));
    if (existing?.active) throw conflict('This code already exists.');
    await requireFreeLabel(type, label, session);
    if (existing) { // it was removed before, so it comes back
      await Code.updateOne({ _id: existing._id }, { $set: { label, active: true } }, { session });
      await audit(actor, 'CODE_UPDATED', 'Code', existing._id, { label: existing.label, active: false }, { label, active: true }, session);
      return { ...existing, label, active: true };
    }
    let code = data.code;
    if (!hasCodes(type)) {
      const base = label.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'OPTION';
      code = base;
      for (let n = 2; list.some((c) => c.code === code); n++) code = `${base.slice(0, 9)}${n}`;
    }
    const [made] = await Code.create([{ type, code, label, active: data.active, createdBy: actor.id }], { session });
    await audit(actor, 'CODE_CREATED', 'Code', made._id, null, { type, code, label, active: data.active }, session);
    return made.toObject();
  });
}
export async function updateCode(actor: Actor, id: string, data: z.output<typeof updateCodeSchema>) {
  requireAdmin(actor);
  return withTx(async (session) => {
    const before = await Code.findById(id).session(session).lean();
    if (!before) throw notFound('Code');
    if (data.active) await requireFreeLabel(before.type, data.label, session, id);
    else await requireAnother(before.type, id, session);
    await Code.updateOne({ _id: id }, { $set: data }, { session });
    await audit(actor, 'CODE_UPDATED', 'Code', id, { label: before.label, active: before.active }, data, session);
    return { ok: true };
  });
}

const TOKEN_FIELD: Record<string, string> = { DOMAIN: 'domainCode', DISCIPLINE: 'disciplineCode', DELIVERABLE: 'deliverableCode', TOKEN_TYPE: 'tokenType', TOKEN_PRIORITY: 'priority' };
/** Removes an option. When it is in use it is only hidden, so existing tokens and register entries keep it. */
export async function deleteCode(actor: Actor, id: string) {
  requireAdmin(actor);
  return withTx(async (session) => {
    const before = await Code.findById(id).session(session).lean();
    if (!before) throw notFound('Code');
    const { type, code, label } = before;
    await requireAnother(type, id, session);
    const inRegister = hasCodes(type) ? await RegisterItem.exists({ [type === 'DOMAIN' ? 'domainCode' : 'classCode']: code }).session(session) : null;
    const hidden = Boolean(inRegister || (await Token.exists({ [TOKEN_FIELD[type] ?? `custom.${type}`]: code }).session(session)));
    if (hidden) {
      await Code.updateOne({ _id: id }, { $set: { active: false } }, { session });
      await audit(actor, 'CODE_UPDATED', 'Code', id, { label, active: before.active }, { label, active: false }, session);
    } else {
      await Code.deleteOne({ _id: id }, { session });
      await audit(actor, 'CODE_DELETED', 'Code', id, { type, code, label }, null, session);
    }
    return { hidden };
  });
}
