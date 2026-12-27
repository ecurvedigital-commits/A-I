import { Router } from 'express';
import { z } from 'zod';
import {
  codeSchema, createProjectSchema, createUserSchema, linkProjectSchema, memberSchema, PROJECT_CATEGORIES, resetPasswordSchema, settingsSchema, updateCodeSchema, updateProjectSchema, updateUserSchema,
} from '@pims/shared';
import { requireAdmin } from '../policies/permissions.ts';
import { dashboard } from '../services/dashboard.ts';
import { deleteProject } from '../services/deletions.ts';
import { workFolders } from '../services/folders.ts';
import * as projects from '../services/projects.ts';
import { getSettings, projectRoots, saveSettings } from '../services/settings.ts';
import * as users from '../services/users.ts';
import { badRequest } from '../utils/errors.ts';
import { body, id } from '../utils/validate.ts';

export const userRoutes = Router()
  .get('/', async (req, res) => { res.json(await users.listUsers(req.actor)); })
  .post('/', async (req, res) => { res.status(201).json(await users.createUser(req.actor, body(req, createUserSchema))); })
  .put('/:id', async (req, res) => { res.json(await users.updateUser(req.actor, id(req.params.id), body(req, updateUserSchema))); })
  .post('/:id/reset-password', async (req, res) => {
    await users.resetPassword(req.actor, id(req.params.id), body(req, resetPasswordSchema).password);
    res.json({ ok: true });
  });

export const dashboardRoutes = Router().get('/', async (req, res) => { res.json(await dashboard(req.actor)); });

export const codeRoutes = Router()
  .get('/', async (_req, res) => { res.json(await projects.listCodes()); })
  .post('/', async (req, res) => { res.status(201).json(await projects.createCode(req.actor, body(req, codeSchema))); })
  .put('/:id', async (req, res) => { res.json(await projects.updateCode(req.actor, id(req.params.id), body(req, updateCodeSchema))); });

export const settingRoutes = Router()
  .get('/', async (req, res) => { requireAdmin(req.actor); res.json({ ...await getSettings(), currentRoot: (await projectRoots())[0] }); })
  .put('/', async (req, res) => { requireAdmin(req.actor); res.json(await saveSettings(req.actor, body(req, settingsSchema))); });

/** The few settings that every page needs. */
export const publicSettings = Router().get('/', async (_req, res) => {
  const s = await getSettings();
  res.json({ studioName: s.studioName, reportBackdateDays: s.reportBackdateDays, coordinatorCheckEnabled: s.coordinatorCheckEnabled });
});

const optionsQuery = z.object({ category: z.enum(PROJECT_CATEGORIES), year: z.coerce.number().int().min(2000).max(2100) });
export const projectRoutes = Router()
  .get('/', async (req, res) => { res.json(await projects.listProjects(req.actor)); })
  .post('/', async (req, res) => { res.status(201).json(await projects.createProject(req.actor, body(req, createProjectSchema))); })
  .post('/link', async (req, res) => { res.status(201).json(await projects.linkProject(req.actor, body(req, linkProjectSchema))); })
  .get('/new-options', async (req, res) => {
    const query = optionsQuery.safeParse(req.query);
    if (!query.success) throw badRequest('Choose the kind of project and the year.');
    res.json(await projects.newProjectOptions(req.actor, query.data.category, query.data.year));
  })
  .get('/:id', async (req, res) => { res.json(await projects.getProject(req.actor, id(req.params.id))); })
  .get('/:id/folders', async (req, res) => { res.json(await workFolders(req.actor, id(req.params.id))); })
  .post('/:id/delete', async (req, res) => { await deleteProject(req.actor, id(req.params.id), body(req, z.object({ code: z.string().max(50) })).code); res.json({ ok: true }); })
  .put('/:id', async (req, res) => { res.json(await projects.updateProject(req.actor, id(req.params.id), body(req, updateProjectSchema))); });

export const memberRoutes = Router()
  .get('/:projectId', async (req, res) => { res.json(await projects.listMembers(req.actor, id(req.params.projectId))); })
  .put('/:projectId', async (req, res) => { res.json(await projects.saveMember(req.actor, id(req.params.projectId), body(req, memberSchema))); })
  .delete('/:projectId/:userId', async (req, res) => { res.json(await projects.removeMember(req.actor, id(req.params.projectId), id(req.params.userId))); });
