import { Router } from 'express';
import {
  amendEntrySchema, annotationSchema, createEntrySchema, createTaskSchema, linkItemSchema, reasonSchema, reassignReviewSchema, resolveHurdleSchema,
  returnReviewSchema, updateEntrySchema, updateTaskSchema,
} from '@pims/shared';
import { deleteTask } from '../services/deletions.ts';
import * as myWork from '../services/myWork.ts';
import * as reports from '../services/reports.ts';
import * as reviews from '../services/reviews.ts';
import * as tasks from '../services/tasks.ts';
import { weekly, weeklyPeople } from '../services/weekly.ts';
import { parseDate, today } from '../utils/dates.ts';
import { body, id } from '../utils/validate.ts';
import { sendPdf } from './sendPdf.ts';

const ok = { ok: true };
export const myWorkRoutes = Router().get('/', async (req, res) => { res.json(await myWork.myWork(req.actor)); });

export const taskRoutes = Router()
  .get('/', async (req, res) => { res.json(req.query.projectId ? await tasks.projectTasks(req.actor, id(req.query.projectId)) : await tasks.allTasks(req.actor)); })
  .get('/mine', async (req, res) => { res.json(await tasks.myTasks(req.actor)); })
  .post('/', async (req, res) => { res.status(201).json(await tasks.createTask(req.actor, body(req, createTaskSchema))); })
  .get('/:id', async (req, res) => { res.json(await tasks.getTask(req.actor, id(req.params.id))); })
  .put('/:id', async (req, res) => { await tasks.updateTask(req.actor, id(req.params.id), body(req, updateTaskSchema)); res.json(ok); })
  .delete('/:id', async (req, res) => { await deleteTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/link-item', async (req, res) => { await tasks.linkItem(req.actor, id(req.params.id), body(req, linkItemSchema).registerItemId); res.json(ok); })
  .post('/:id/start', async (req, res) => { await tasks.startTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/submit', async (req, res) => { await tasks.submitTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/accept', async (req, res) => { await tasks.acceptTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/return', async (req, res) => { await tasks.returnTask(req.actor, id(req.params.id), body(req, reasonSchema).reason); res.json(ok); });

export const reportRoutes = Router()
  .get('/history', async (req, res) => { res.json(await reports.myReportHistory(req.actor)); })
  .get('/tasks', async (req, res) => { res.json(await reports.reportableTasks(req.actor)); })
  .get('/team', async (req, res) => { res.json(await reports.teamReport(req.actor, parseDate(req.query.date))); })
  .get('/hurdles', async (req, res) => { res.json(await reports.hurdleQueue(req.actor)); })
  .put('/entries/:id', async (req, res) => { await reports.updateEntry(req.actor, id(req.params.id), body(req, updateEntrySchema)); res.json(ok); })
  .delete('/entries/:id', async (req, res) => { await reports.removeEntry(req.actor, id(req.params.id)); res.json(ok); })
  .post('/entries/:id/amend', async (req, res) => { await reports.amendEntry(req.actor, id(req.params.id), body(req, amendEntrySchema)); res.json(ok); })
  .post('/entries/:id/resolve-hurdle', async (req, res) => { await reports.resolveHurdle(req.actor, id(req.params.id), body(req, resolveHurdleSchema).response); res.json(ok); })
  .get('/:date', async (req, res) => { res.json(await reports.getMyReport(req.actor, parseDate(req.params.date))); })
  .post('/:date/entries', async (req, res) => { res.status(201).json(await reports.addEntry(req.actor, parseDate(req.params.date), body(req, createEntrySchema))); })
  .post('/:date/submit', async (req, res) => { await reports.submitReport(req.actor, parseDate(req.params.date)); res.json(ok); });

export const reviewRoutes = Router()
  .get('/', async (req, res) => { res.json(await reviews.reviewQueues(req.actor, true)); })
  .get('/:id', async (req, res) => { res.json(await reviews.getReview(req.actor, id(req.params.id))); })
  .get('/:id/file', async (req, res) => { await sendPdf(res, await reviews.reviewFile(req.actor, id(req.params.id))); })
  .post('/:id/return', async (req, res) => { await reviews.returnReview(req.actor, id(req.params.id), body(req, returnReviewSchema).comment); res.json(ok); })
  .post('/:id/confirm-check', async (req, res) => { await reviews.confirmCheck(req.actor, id(req.params.id), body(req, returnReviewSchema).comment); res.json(ok); })
  .post('/:id/standards-check', async (req, res) => { await reviews.standardsCheck(req.actor, id(req.params.id), body(req, returnReviewSchema).comment); res.json(ok); })
  .post('/:id/reassign', async (req, res) => { await reviews.reassignReview(req.actor, id(req.params.id), body(req, reassignReviewSchema).reviewerId); res.json(ok); });

export const annotationRoutes = Router()
  .post('/:reviewId', async (req, res) => { res.status(201).json(await reviews.addAnnotation(req.actor, id(req.params.reviewId), body(req, annotationSchema))); })
  .delete('/:reviewId/:id', async (req, res) => { await reviews.removeAnnotation(req.actor, id(req.params.reviewId), id(req.params.id)); res.json(ok); });

export const notificationRoutes = Router()
  .get('/', async (req, res) => { res.json(await myWork.inbox(req.actor)); })
  .post('/read-all', async (req, res) => { await myWork.markAllRead(req.actor); res.json(ok); })
  .post('/:id/read', async (req, res) => { await myWork.markRead(req.actor, id(req.params.id)); res.json(ok); });

export const weeklyRoutes = Router()
  .get('/people', async (req, res) => { res.json(await weeklyPeople(req.actor)); })
  .get('/', async (req, res) => {
    const date = req.query.date ? parseDate(req.query.date) : today();
    res.json(await weekly(req.actor, date, req.query.userId ? id(req.query.userId) : req.actor.id));
  });
