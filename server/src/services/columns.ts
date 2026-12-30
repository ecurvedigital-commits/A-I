import mongoose, { type ClientSession } from 'mongoose';
import type { z } from 'zod';
import { BUILT_IN_COLUMNS, MAX_OWN_COLUMNS, type columnOrderSchema, type columnSchema, type updateColumnSchema } from '@pims/shared';
import { Code, Token, TokenColumn } from '../models/index.ts';
import { isAdmin, requireAdmin, same, type Actor } from '../policies/permissions.ts';
import { conflict, notFound } from '../utils/errors.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';

/** The columns as one person sees them: a column that is hidden from them counts as deleted. Only administrators learn who sees what. */
export async function listColumns(actor: Actor) {
  const columns = await TokenColumn.find().sort('order').lean();
  return isAdmin(actor) ? columns : columns.map(({ hiddenFor, ...c }) => ({ ...c, active: c.active && !hiddenFor?.some((u) => same(u, actor.id)) }));
}
/** Values of built-in columns that nobody needs to work with a token. The others also appear in messages and headings. */
const REMOVABLE = ['domainCode', 'disciplineCode', 'deliverableCode', 'tokenType', 'priority', 'dueDate'];
/** Leaves out the values of columns that this person does not see. */
export async function withoutHidden<T extends object>(actor: Actor, tokens: T[]): Promise<T[]> {
  if (isAdmin(actor)) return tokens;
  const hidden = (await listColumns(actor)).filter((c) => !c.active);
  const fields = new Set(hidden.map((c) => c.key).filter((k) => REMOVABLE.includes(k)));
  const own = new Set(hidden.filter((c) => !c.builtIn).map((c) => c.key));
  const without = (values: object, keys: Set<string>) => Object.fromEntries(Object.entries(values).filter(([k]) => !keys.has(k)));
  return tokens.map((t) => {
    const custom = (t as { custom?: object }).custom;
    return { ...without(t, fields), ...(custom ? { custom: without(custom, own) } : {}) } as T;
  });
}

/** Adds the built-in columns that are missing. The names and places that the administrator chose stay as they are. */
export async function ensureColumns() {
  for (const [i, { key, name, kind, list = '' }] of BUILT_IN_COLUMNS.entries()) {
    await TokenColumn.updateOne({ key }, { $set: { kind, list, builtIn: true }, $setOnInsert: { name, active: true, order: i } }, { upsert: true });
  }
}

async function requireFreeName(name: string, session: ClientSession, except?: string) {
  const others = await TokenColumn.find({ active: true }).session(session).lean();
  if (others.some((c) => String(c._id) !== except && c.name.toLowerCase() === name.toLowerCase())) throw conflict(`There is a column "${name}" already.`);
}
export async function createColumn(actor: Actor, { name, kind }: z.output<typeof columnSchema>) {
  requireAdmin(actor);
  return withTx(async (session) => {
    await requireFreeName(name, session);
    if (await TokenColumn.countDocuments({ builtIn: false, active: true }).session(session) >= MAX_OWN_COLUMNS) throw conflict(`There can be at most ${MAX_OWN_COLUMNS} own columns.`);
    const last = await TokenColumn.findOne().sort('-order').session(session).lean();
    const key = `C${String(new mongoose.Types.ObjectId())}`;
    const [column] = await TokenColumn.create([{ key, name, kind, list: kind === 'LIST' ? key : '', order: (last?.order ?? 0) + 1, createdBy: actor.id }], { session });
    await audit(actor, 'COLUMN_CREATED', 'TokenColumn', column._id, null, { key, name, kind }, session);
    return column.toObject();
  });
}
export async function updateColumn(actor: Actor, id: string, data: z.output<typeof updateColumnSchema>) {
  requireAdmin(actor);
  await withTx(async (session) => {
    const before = await TokenColumn.findById(id).session(session).lean();
    if (!before) throw notFound('Column');
    if (data.active) await requireFreeName(data.name, session, id);
    await TokenColumn.updateOne({ _id: id }, { $set: data }, { session });
    await audit(actor, 'COLUMN_UPDATED', 'TokenColumn', id, { name: before.name, active: before.active, ...(data.hiddenFor ? { hiddenFor: before.hiddenFor } : {}) }, data, session);
  });
}
/** Puts the columns in the given order. */
export async function orderColumns(actor: Actor, { ids }: z.output<typeof columnOrderSchema>) {
  requireAdmin(actor);
  await withTx(async (session) => {
    const before = await TokenColumn.find().sort('order').session(session).lean();
    if (new Set(ids).size !== ids.length || ids.length !== before.length || !before.every((c) => ids.includes(String(c._id)))) throw conflict('The columns were changed a moment ago. Try again.');
    for (const [order, _id] of ids.entries()) await TokenColumn.updateOne({ _id }, { $set: { order } }, { session });
    const key = new Map(before.map((c) => [String(c._id), c.key]));
    await audit(actor, 'COLUMNS_ORDERED', 'TokenColumn', before[0]._id, before.map((c) => c.key), ids.map((x) => key.get(x)), session);
  });
}
/** A built-in column, or one that tokens have a value in, is only taken out of use. Nothing is lost, and it can be used again. */
export async function deleteColumn(actor: Actor, id: string) {
  requireAdmin(actor);
  return withTx(async (session) => {
    const before = await TokenColumn.findById(id).session(session).lean();
    if (!before) throw notFound('Column');
    const { key, name, kind, list } = before;
    const hidden = before.builtIn || Boolean(await Token.exists({ [`custom.${key}`]: { $exists: true, $ne: '' } }).session(session));
    if (hidden) {
      await TokenColumn.updateOne({ _id: id }, { $set: { active: false } }, { session });
      await audit(actor, 'COLUMN_UPDATED', 'TokenColumn', id, { name, active: before.active }, { name, active: false }, session);
    } else {
      await TokenColumn.deleteOne({ _id: id }, { session });
      if (list) await Code.deleteMany({ type: list }, { session });
      await audit(actor, 'COLUMN_DELETED', 'TokenColumn', id, { key, name, kind }, null, session);
    }
    return { hidden };
  });
}
