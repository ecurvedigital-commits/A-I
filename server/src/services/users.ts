import type { z } from 'zod';
import type { changePasswordSchema, createUserSchema, updateUserSchema } from '@pims/shared';
import { User } from '../models/index.ts';
import { requireAdmin, same, type Actor } from '../policies/permissions.ts';
import { AppError, badRequest, conflict, notFound } from '../utils/errors.ts';
import { hashPassword, verifyPassword } from '../utils/password.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';

// Compared when the username is unknown, so a wrong username takes as long as a wrong password.
const dummyHash = hashPassword('not-a-real-password');

export async function checkLogin(username: string, password: string) {
  const user = await User.findOne({ username }).select('+passwordHash').lean();
  const valid = await verifyPassword(user?.passwordHash ?? (await dummyHash), password);
  if (!user || !valid || !user.active) throw new AppError(401, 'LOGIN_FAILED', 'The username or password is not correct.');
  return user;
}

export async function listUsers(actor: Actor) {
  requireAdmin(actor);
  return User.find({ deletedAt: null }).sort('name').lean();
}

export async function createUser(actor: Actor | null, data: z.output<typeof createUserSchema>, mustChangePassword = true) {
  if (actor) requireAdmin(actor);
  const passwordHash = await hashPassword(data.password);
  return withTx(async (session) => {
    if (await User.exists({ username: data.username }).session(session)) throw conflict('This username is already used.');
    const { name, username, role } = data;
    const [user] = await User.create([{ name, username, role, passwordHash, mustChangePassword, createdBy: actor?.id }], { session });
    await audit(actor, 'USER_CREATED', 'User', user._id, null, { name, username, role }, session);
    return { _id: user._id, name, username, role, active: true };
  });
}

export async function updateUser(actor: Actor, id: string, data: z.output<typeof updateUserSchema>) {
  requireAdmin(actor);
  if (same(actor.id, id) && (!data.active || data.role !== 'ADMIN')) {
    throw badRequest('You cannot deactivate your own account or remove your own administrator role.');
  }
  return withTx(async (session) => {
    const before = await User.findOneAndUpdate({ _id: id, deletedAt: null }, { $set: data }, { session }).lean();
    if (!before) throw notFound('User');
    await audit(actor, 'USER_UPDATED', 'User', id, { name: before.name, role: before.role, active: before.active }, data, session);
    return { ok: true };
  });
}

async function storePassword(actor: Actor, id: string, password: string, mustChangePassword: boolean) {
  const passwordHash = await hashPassword(password);
  await withTx(async (session) => {
    const user = await User.findOneAndUpdate({ _id: id, deletedAt: null }, { $set: { passwordHash, mustChangePassword, passwordChangedAt: new Date() } }, { session });
    if (!user) throw notFound('User');
    await audit(actor, mustChangePassword ? 'PASSWORD_RESET' : 'PASSWORD_CHANGED', 'User', id, null, null, session);
  });
}
export async function resetPassword(actor: Actor, id: string, password: string) {
  requireAdmin(actor);
  await storePassword(actor, id, password, !same(actor.id, id));
}
export async function changePassword(actor: Actor, data: z.output<typeof changePasswordSchema>) {
  const user = await User.findById(actor.id).select('+passwordHash').lean();
  if (!user || !(await verifyPassword(user.passwordHash, data.currentPassword))) throw badRequest('The current password is not correct.');
  if (data.currentPassword === data.newPassword) throw badRequest('Choose a password that is different from the current one.');
  await storePassword(actor, actor.id, data.newPassword, false);
}
