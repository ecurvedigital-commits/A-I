import { Router } from 'express';
import { createTransmittalSchema, publishTransmittalSchema, transmittalSchema } from '@pims/shared';
import * as service from '../services/transmittals.ts';
import { body, id } from '../utils/validate.ts';

const ok = { ok: true };
export const transmittalRoutes = Router()
  .get('/', async (req, res) => { res.json(await service.listTransmittals(req.actor)); })
  .post('/', async (req, res) => { res.status(201).json(await service.createTransmittal(req.actor, body(req, createTransmittalSchema))); })
  .get('/issuable', async (req, res) => { res.json(await service.issuableItems(req.actor, id(req.query.projectId))); })
  .get('/:id', async (req, res) => { res.json(await service.getTransmittal(req.actor, id(req.params.id))); })
  .put('/:id', async (req, res) => { await service.updateTransmittal(req.actor, id(req.params.id), body(req, transmittalSchema)); res.json(ok); })
  .get('/:id/pdf', async (req, res) => {
    const pdf = await service.transmittalPdf(req.actor, id(req.params.id));
    res.type('application/pdf').set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' }).send(pdf);
  })
  .post('/:id/approve', async (req, res) => { await service.approveTransmittal(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/cancel', async (req, res) => { await service.cancelTransmittal(req.actor, id(req.params.id)); res.json(ok); })
  .post('/:id/publish', async (req, res) => { await service.publishTransmittal(req.actor, id(req.params.id), body(req, publishTransmittalSchema)); res.json(ok); });
