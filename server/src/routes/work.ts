import express, { Router } from 'express';
import {
  IMAGE_TYPES, MAX_IMAGE_MB, addTokenSchema, amendEntrySchema, annotationSchema, createEntrySchema, createTaskSchema, editTokensSchema, linkItemSchema, reasonSchema, reassignReviewSchema, resolveHurdleSchema,
  returnReviewSchema, tokenSchema, tokenSheetSchema, updateEntrySchema, updateTaskSchema, workNoteSchema,
} from '@pims/shared';
import { deleteTask, deleteToken } from '../services/deletions.ts';
import * as myWork from '../services/myWork.ts';
import * as reports from '../services/reports.ts';
import * as reviews from '../services/reviews.ts';
import * as tasks from '../services/tasks.ts';
import * as tokens from '../services/tokens.ts';
import { weekly, weeklyPeople } from '../services/weekly.ts';
import { parseDate, today } from '../utils/dates.ts';
import { body, id } from '../utils/validate.ts';
import * as work from '../services/workDone.ts';
import { sendImage, sendPdf } from './sendPdf.ts';

const ok = { ok: true };
export const myWorkRoutes = Router().get('/', async (req, res) => { res.json(await myWork.myWork(req.actor)); });

export const taskRoutes = Router()
  .get('/', async (req, res) => { res.json(req.query.projectId ? await tasks.projectTasks(req.actor, id(req.query.projectId)) : await tasks.allTasks(req.actor)); })
  .get('/mine', async (req, res) => { res.json(await tasks.myTasks(req.actor)); })
  .post('/', async (req, res) => { res.status(201).json(await tasks.createTask(req.actor, body(req, createTaskSchema))); })
  .get('/:id', async (req, res) => { res.json(await tasks.getTask(req.actor, id(req.params.id))); })
  .put('/:id', async (req, res) => { await tasks.updateTask(req.actor, id(req.params.id), body(req, updateTaskSchema)); res.json(ok); })
  .delete('/:id', async (req, res) => { await deleteTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/tokens', async (req, res) => { res.status(201).json(await tokens.addToken(req.actor, id(req.params.id), body(req, addTokenSchema))); })
  .post('/:id/link-item', async (req, res) => { await tasks.linkItem(req.actor, id(req.params.id), body(req, linkItemSchema).registerItemId); res.json(ok); })
  .post('/:id/start', async (req, res) => { await tasks.startTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/submit', async (req, res) => { await tasks.submitTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/complete', async (req, res) => { await tokens.completeTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/accept', async (req, res) => { await tasks.acceptTask(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/return', async (req, res) => { await tasks.returnTask(req.actor, id(req.params.id), body(req, reasonSchema).reason); res.json(ok); });

export const tokenRoutes = Router()
  .get('/', async (req, res) => { res.json(await tokens.projectTokens(req.actor)); })
  .get('/mine', async (req, res) => { res.json(await tokens.myTokens(req.actor)); })
  .get('/next-serials', async (req, res) => { res.json(await tokens.nextSerials(req.actor)); })
  .put('/sheet', async (req, res) => { await tokens.updateTokens(req.actor, body(req, editTokensSchema).rows); res.json(ok); })
  .post('/sheet', async (req, res) => { res.status(201).json(await tokens.createSheet(req.actor, body(req, tokenSheetSchema))); })
  .put('/:id', async (req, res) => { await tokens.updateToken(req.actor, id(req.params.id), body(req, tokenSchema)); res.json(ok); })
  .delete('/:id', async (req, res) => { await deleteToken(req.actor, id(req.params.id)); res.json(ok); })
  .put('/:id/work', async (req, res) => { await work.saveNote(req.actor, id(req.params.id), body(req, workNoteSchema).note); res.json(ok); })
  .post('/:id/images', express.raw({ type: [...IMAGE_TYPES], limit: `${MAX_IMAGE_MB}mb` }), async (req, res) => { res.status(201).json(await work.addImage(req.actor, id(req.params.id), req.body, String(req.query.name ?? ''))); })
  .get('/:id/images/:imageId', async (req, res) => { await sendImage(res, await work.imageFile(req.actor, id(req.params.id), id(req.params.imageId))); })
  .delete('/:id/images/:imageId', async (req, res) => { await work.removeImage(req.actor, id(req.params.id), id(req.params.imageId)); res.json(ok); })
  .post('/:id/start', async (req, res) => { await tokens.moveToken(req.actor, id(req.params.id), 'start'); res.json(ok); })
  .post('/:id/submit', async (req, res) => { await tokens.moveToken(req.actor, id(req.params.id), 'submit'); res.json(ok); })
  .post('/:id/approve', async (req, res) => { await tokens.decideToken(req.actor, id(req.params.id), 'approve'); res.json(ok); })
  .post('/:id/complete', async (req, res) => { await tokens.completeToken(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/rework', async (req, res) => { await tokens.decideToken(req.actor, id(req.params.id), 'rework', body(req, reasonSchema).reason); res.json(ok); });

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
