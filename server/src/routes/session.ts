import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import mongoose from 'mongoose';
import { config } from '../config.ts';
import { User } from '../models/index.ts';
import type { Actor } from '../policies/permissions.ts';
import { AppError } from '../utils/errors.ts';

declare module 'express-session' {
  interface SessionData { userId: string; csrfToken: string; startedAt: number }
}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { actor: Actor; mustChangePassword: boolean } }
}

const HOURS_12 = 12 * 60 * 60 * 1000;
export const COOKIE = 'pims.sid';
const secureCookie = () => Boolean(config.httpsPfx) || config.behindProxy;
export const cookieOptions = () => ({ httpOnly: true, sameSite: 'strict' as const, secure: secureCookie(), path: '/' });

export function sessionMiddleware(): RequestHandler {
  return session({
    name: COOKIE, secret: config.sessionSecret, resave: false, saveUninitialized: false,
    cookie: { ...cookieOptions(), maxAge: HOURS_12 },
    store: MongoStore.create({ client: mongoose.connection.getClient() as never, dbName: mongoose.connection.name, collectionName: 'sessions', ttl: HOURS_12 / 1000 }),
  });
}
export async function startSession(req: Request, userId: string) {
  // A new session id at login prevents session fixation.
  await new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
  req.session.userId = userId;
  req.session.startedAt = Date.now();
  req.session.csrfToken = randomBytes(32).toString('hex');
}

/** Loads the user from the database on every request, so a deactivated account or changed role works at once. */
export async function requireLogin(req: Request, _res: Response, next: NextFunction) {
  const { userId, startedAt } = req.session;
  const user = userId ? await User.findById(userId).lean() : null;
  if (!user?.active || (startedAt ?? 0) < user.passwordChangedAt.getTime()) throw new AppError(401, 'LOGIN_REQUIRED', 'Please log in.');
  req.actor = { id: String(user._id), name: user.name, role: user.role };
  req.mustChangePassword = user.mustChangePassword;
  next();
}
export function requireCsrf(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const expected = Buffer.from(req.session.csrfToken ?? '');
  const sent = Buffer.from(req.get('x-csrf-token') ?? '');
  if (!expected.length || expected.length !== sent.length || !timingSafeEqual(expected, sent)) {
    throw new AppError(403, 'CSRF', 'Your page is out of date. Refresh it and try again.');
  }
  next();
}
export function requireOwnPassword(req: Request, _res: Response, next: NextFunction) {
  if (req.mustChangePassword) throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Choose your own password first.');
  next();
}
