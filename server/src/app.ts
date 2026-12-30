import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { config, rootDir } from './config.ts';
import { codeRoutes, columnRoutes, memberRoutes, dashboardRoutes, projectRoutes, publicSettings, settingRoutes, userRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { fileRoutes, itemRoutes, revisionRoutes } from './routes/registers.ts';
import { requireCsrf, requireLogin, requireOwnPassword, sessionMiddleware } from './routes/session.ts';
import { transmittalRoutes } from './routes/transmittals.ts';
import { annotationRoutes, myWorkRoutes, notificationRoutes, reportRoutes, reviewRoutes, taskRoutes, tokenRoutes, weeklyRoutes } from './routes/work.ts';
import { AppError } from './utils/errors.ts';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.behindProxy) {
    app.set('trust proxy', 1); // the real address of the visitor, needed for the login limit
    // Not every web server says that the visitor uses HTTPS. Without it the login cookie would never be sent.
    app.use((req, _res, next) => { req.headers['x-forwarded-proto'] ??= 'https'; next(); });
  }
  app.use(helmet({
    strictTransportSecurity: config.behindProxy, // the office certificate is self-made; HSTS would lock staff out if it is renewed badly
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'", "'wasm-unsafe-eval'"], workerSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'], fontSrc: ["'self'", 'data:', 'blob:'], connectSrc: ["'self'"], objectSrc: ["'none'"],
        baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"],
      },
    },
  }));

  const api = express.Router();
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(express.json({ limit: '200kb' }), sessionMiddleware());
  api.use('/auth', authRoutes());
  api.use(requireLogin, requireCsrf, requireOwnPassword);
  api.use('/users', userRoutes);
  api.use('/codes', codeRoutes);
  api.use('/token-columns', columnRoutes);
  api.use('/settings', settingRoutes);
  api.use('/app-info', publicSettings);
  api.use('/projects', projectRoutes);
  api.use('/members', memberRoutes);
  api.use('/dashboard', dashboardRoutes);
  api.use('/register-items', itemRoutes);
  api.use('/revisions', revisionRoutes);
  api.use('/files', fileRoutes);
  api.use('/tasks', taskRoutes);
  api.use('/tokens', tokenRoutes);
  api.use('/my-work', myWorkRoutes);
  api.use('/reports', reportRoutes);
  api.use('/reviews', reviewRoutes);
  api.use('/annotations', annotationRoutes);
  api.use('/notifications', notificationRoutes);
  api.use('/weekly', weeklyRoutes);
  api.use('/transmittals', transmittalRoutes);
  api.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'This address does not exist.')));
  app.use('/api', api);

  const client = path.join(rootDir, 'client', 'dist');
  if (existsSync(client)) {
    app.use('/assets', express.static(path.join(client, 'assets'), { immutable: true, maxAge: '1y' }), (_req, res) => { res.sendStatus(404); });
    app.use(express.static(client));
    app.get('/{*page}', (_req, res) => { res.sendFile(path.join(client, 'index.html')); });
  }

  // Every error leaves the API in the same shape: { error: { code, message, details } }
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    let known = err instanceof AppError ? err : null;
    const { code, status } = err as { code?: number; status?: number };
    if (!known && code === 11000) known = new AppError(409, 'CONFLICT', 'This record already exists. Refresh the page and try again.');
    if (!known && status && status >= 400 && status < 500) known = new AppError(status, 'BAD_REQUEST', 'The request could not be read.');
    if (!known) console.error(err);
    known ??= new AppError(500, 'SERVER_ERROR', 'Something went wrong. Nothing was saved. Try again or tell the administrator.');
    res.status(known.status).json({ error: { code: known.code, message: known.message, details: known.details } });
  });
  return app;
}
