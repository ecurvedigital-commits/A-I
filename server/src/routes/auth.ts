import { Router, type Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { changePasswordSchema, loginSchema } from '@pims/shared';
import { audit } from '../services/audit.ts';
import { changePassword, checkLogin } from '../services/users.ts';
import { body } from '../utils/validate.ts';
import { COOKIE, cookieOptions, requireCsrf, requireLogin, startSession } from './session.ts';

const limited = { error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many failed attempts. Wait 15 minutes and try again.' } };
const common = { windowMs: 15 * 60 * 1000, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: limited };
const username = (req: Request) => String(req.body?.username ?? '').trim().toLowerCase().slice(0, 60);

export function authRoutes() {
  const router = Router();
  const perUser = rateLimit({ ...common, limit: 8, keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${username(req)}` });
  const perComputer = rateLimit({ ...common, limit: 40 });

  router.post('/login', perComputer, perUser, async (req, res) => {
    const data = body(req, loginSchema);
    const user = await checkLogin(data.username, data.password);
    await startSession(req, String(user._id));
    await audit({ id: String(user._id), name: user.name, role: user.role }, 'LOGIN', 'User', user._id, null, null);
    res.json({ user: { id: user._id, name: user.name, role: user.role }, mustChangePassword: user.mustChangePassword, csrfToken: req.session.csrfToken });
  });
  router.get('/me', requireLogin, (req, res) => {
    res.json({ user: req.actor, mustChangePassword: req.mustChangePassword, csrfToken: req.session.csrfToken });
  });
  router.post('/logout', requireLogin, requireCsrf, async (req, res) => {
    await new Promise<void>((resolve, reject) => req.session.destroy((err) => (err ? reject(err) : resolve())));
    res.clearCookie(COOKIE, cookieOptions()).json({ ok: true });
  });
  router.post('/change-password', requireLogin, requireCsrf, perUser, async (req, res) => {
    await changePassword(req.actor, body(req, changePasswordSchema));
    await startSession(req, req.actor.id); // other computers are logged out, this one stays logged in
    res.json({ user: req.actor, mustChangePassword: false, csrfToken: req.session.csrfToken });
  });
  return router;
}
