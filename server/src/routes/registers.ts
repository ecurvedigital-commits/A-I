import { Router } from 'express';
import { createItemSchema, fileRefSchema, reasonSchema, returnReviewSchema, submitReviewSchema, updateItemSchema, verifyItemSchema } from '@pims/shared';
import { deleteItem } from '../services/deletions.ts';
import { browse, previewPath } from '../services/files.ts';
import * as registers from '../services/registers.ts';
import * as reviews from '../services/reviews.ts';
import { body, id, queryText } from '../utils/validate.ts';
import { sendPdf } from './sendPdf.ts';

const ok = { ok: true };
export const itemRoutes = Router()
  .get('/', async (req, res) => { res.json(req.query.projectId ? await registers.listItems(req.actor, id(req.query.projectId)) : await registers.allItems(req.actor)); })
  .post('/', async (req, res) => { res.status(201).json(await registers.createItem(req.actor, body(req, createItemSchema))); })
  .get('/verification-queue', async (req, res) => { res.json(await registers.verificationQueue(req.actor)); })
  .get('/:id', async (req, res) => { res.json(await registers.getItem(req.actor, id(req.params.id))); })
  .put('/:id', async (req, res) => { res.json(await registers.updateItem(req.actor, id(req.params.id), body(req, updateItemSchema))); })
  .delete('/:id', async (req, res) => { await deleteItem(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/verify', async (req, res) => { body(req, verifyItemSchema); await registers.verifyItem(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/return', async (req, res) => { await registers.returnItem(req.actor, id(req.params.id), body(req, reasonSchema).reason); res.json(ok); })
  .post('/:id/resubmit', async (req, res) => { await registers.resubmitItem(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/cancel', async (req, res) => { await registers.cancelItem(req.actor, id(req.params.id), body(req, reasonSchema).reason); res.json(ok); })
  .post('/:id/files', async (req, res) => { res.status(201).json(await registers.addFileRef(req.actor, id(req.params.id), body(req, fileRefSchema))); })
  .delete('/:id/files/:fileId', async (req, res) => { await registers.removeFileRef(req.actor, id(req.params.id), id(req.params.fileId)); res.json(ok); })
  .post('/:id/revisions', async (req, res) => { res.status(201).json(await registers.newRevision(req.actor, id(req.params.id))); });

export const revisionRoutes = Router()
  .post('/:id/start-work', async (req, res) => { await registers.startWork(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/submit', async (req, res) => { res.status(201).json(await reviews.submitReview(req.actor, id(req.params.id), body(req, submitReviewSchema))); })
  .post('/:id/return', async (req, res) => {
    await reviews.returnReview(req.actor, await reviews.openReviewOf(id(req.params.id)), body(req, returnReviewSchema).comment);
    res.json(ok);
  })
  .post('/:id/confirm-check', async (req, res) => {
    await reviews.confirmCheck(req.actor, await reviews.openReviewOf(id(req.params.id)), body(req, returnReviewSchema).comment);
    res.json(ok);
  })
  .post('/:id/approve-issue', async (req, res) => { await registers.approveIssue(req.actor, id(req.params.id)); res.json(ok); });

export const fileRoutes = Router()
  .get('/', async (req, res) => { res.json(await browse(req.actor, id(req.query.projectId), queryText(req.query.path))); })
  .get('/preview', async (req, res) => { await sendPdf(res, await previewPath(req.actor, id(req.query.projectId), queryText(req.query.path))); });
