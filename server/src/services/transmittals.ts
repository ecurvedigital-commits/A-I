import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import type { ClientSession } from 'mongoose';
import type { z } from 'zod';
import { ISSUE_TRANSITIONS, TRANSMITTAL_TRANSITIONS, type createTransmittalSchema, type publishTransmittalSchema, type transmittalSchema } from '@pims/shared';
import { config, transmittalDir } from '../config.ts';
import { Project, ProjectMember, RegisterItem, Review, Revision, Transmittal } from '../models/index.ts';
import { openProjectAccess, overseenProjectIds, projectAccess, requireFlag, requireNotDesignAuthor, requireManager, same, type Actor } from '../policies/permissions.ts';
import { today } from '../utils/dates.ts';
import { AppError, badRequest, conflict, forbidden, notFound } from '../utils/errors.ts';
import { withTx } from '../utils/tx.ts';
import { audit, notify } from './audit.ts';
import { deleteLockedCopy } from './files.ts';
import { nextSerial, prepareCounter } from './numbering.ts';
import { getSettings } from './settings.ts';
import { applyTransition } from './transition.ts';
import type { Id } from '../utils/id.ts';

const link = (id: Id) => `/transmittals/${String(id)}`;
const HIDDEN = '-pdfPath'; // the storage location is never sent to the browser

export async function listTransmittals(actor: Actor) {
  return Transmittal.find({ projectId: { $in: await overseenProjectIds(actor) } }).select(HIDDEN)
    .populate('projectId', 'code name').populate('createdBy approvedBy', 'name').sort('-createdAt').lean();
}
async function transmittalAccess(actor: Actor, id: string) {
  requireManager(actor);
  const transmittal = await Transmittal.findById(id).lean();
  if (!transmittal) throw notFound('Transmittal');
  return { transmittal, access: await projectAccess(actor, transmittal.projectId) };
}
export async function getTransmittal(actor: Actor, id: string) {
  const { transmittal, access } = await transmittalAccess(actor, id);
  const full = await Transmittal.findById(id).select(HIDDEN).populate('projectId', 'code name').populate('createdBy approvedBy', 'name').lean();
  const { status } = transmittal;
  return {
    ...full,
    can: {
      edit: status === 'DRAFT' && access.flags.canIssue,
      approve: status === 'DRAFT' && access.flags.canApproveIssue && !same(transmittal.createdBy, actor.id),
      publish: status === 'APPROVED' && access.flags.canIssue,
      cancel: (status === 'DRAFT' || status === 'APPROVED') && access.flags.canIssue,
    },
  };
}

/** Items that can be put on a transmittal now. */
export async function issuableItems(actor: Actor, projectId: string) {
  requireFlag(await projectAccess(actor, projectId), 'canIssue');
  const items = await RegisterItem.find({ projectId, entryStatus: 'VERIFIED' }).lean();
  const revisions = await Revision.find({ registerItemId: { $in: items.map((i) => i._id) }, issueStatus: 'APPROVED_FOR_ISSUE' }).lean();
  return revisions
    .map((r) => { const item = items.find((i) => same(i._id, r.registerItemId))!; return { revisionId: r._id, revisionLabel: r.revisionLabel, number: item.number, title: item.title }; })
    .sort((a, b) => a.number.localeCompare(b.number));
}

/** Copies number, title and revision at this moment. Later register changes do not alter the transmittal. */
async function snapshot(projectId: Id, revisionIds: string[], session: ClientSession) {
  const items = [];
  for (const revisionId of new Set(revisionIds)) {
    const revision = await Revision.findById(revisionId).session(session).lean();
    const item = revision && (await RegisterItem.findOne({ _id: revision.registerItemId, projectId, entryStatus: 'VERIFIED' }).session(session).lean());
    if (!item || revision.issueStatus !== 'APPROVED_FOR_ISSUE') throw conflict('Every item must be verified and approved for issue.');
    items.push({ registerItemId: item._id, revisionId: revision._id, number: item.number, title: item.title, revisionLabel: revision.revisionLabel });
  }
  return items.sort((a, b) => a.number.localeCompare(b.number));
}

export async function createTransmittal(actor: Actor, data: z.output<typeof createTransmittalSchema>) {
  requireFlag(await openProjectAccess(actor, data.projectId), 'canIssue');
  return withTx(async (session) => {
    const { projectId, recipient, purpose } = data;
    const items = await snapshot(projectId, data.revisionIds, session);
    const [doc] = await Transmittal.create([{ projectId, recipient, purpose, items, createdBy: actor.id }], { session });
    await audit(actor, 'TRANSMITTAL_CREATED', 'Transmittal', doc._id, null, { recipient, purpose, items }, session);
    const approvers = await ProjectMember.find({ projectId, 'flags.canApproveIssue': true }).session(session).distinct('userId');
    await notify(actor, approvers, 'TRANSMITTAL', `A transmittal to ${recipient} is waiting for approval.`, link(doc._id), session);
    return { _id: doc._id };
  });
}
export async function updateTransmittal(actor: Actor, id: string, data: z.output<typeof transmittalSchema>) {
  const { transmittal, access } = await transmittalAccess(actor, id);
  requireFlag(access, 'canIssue');
  await withTx(async (session) => {
    const { recipient, purpose } = data;
    const items = await snapshot(transmittal.projectId, data.revisionIds, session);
    const before = await Transmittal.findOneAndUpdate({ _id: id, status: 'DRAFT' }, { $set: { recipient, purpose, items } }, { session }).lean();
    if (!before) throw conflict('Only a draft can be changed.');
    await audit(actor, 'TRANSMITTAL_UPDATED', 'Transmittal', id, { recipient: before.recipient, purpose: before.purpose, items: before.items }, { recipient, purpose, items }, session);
  });
}

export async function approveTransmittal(actor: Actor, id: string) {
  const { transmittal, access } = await transmittalAccess(actor, id);
  requireFlag(access, 'canApproveIssue');
  if (same(transmittal.createdBy, actor.id)) throw forbidden('You cannot approve a transmittal that you prepared.');
  for (const item of transmittal.items) await requireNotDesignAuthor(actor, item.registerItemId);
  const { transmittalFormat } = await getSettings();
  const prefix = transmittalFormat.replace('{YYYY}', today().slice(0, 4)).replace(/\{N+\}$/, '');
  const digits = /\{(N+)\}$/.exec(transmittalFormat)![1].length;
  const key = `TRANSMITTAL:${prefix}`;
  await prepareCounter(key, 1);
  await withTx(async (session) => {
    const current = await Transmittal.findById(id).session(session).lean();
    if (!same(current?.updatedAt?.getTime(), transmittal.updatedAt.getTime())) throw conflict('This transmittal was just changed. Open it again before approving.');
    await snapshot(current!.projectId, current!.items.map((i) => String(i.revisionId)), session);
    const number = prefix + String(await nextSerial(key, session)).padStart(digits, '0');
    await applyTransition(Transmittal, 'status', id, 'TRANSMITTAL_APPROVED', TRANSMITTAL_TRANSITIONS.approve, actor, session, { set: { number, approvedBy: actor.id, approvedAt: new Date() } });
    await notify(actor, [current!.createdBy], 'TRANSMITTAL', `Transmittal ${number} is approved and can be published.`, link(id), session);
  });
}
export async function cancelTransmittal(actor: Actor, id: string) {
  const { access } = await transmittalAccess(actor, id);
  requireFlag(access, 'canIssue');
  await withTx((session) => applyTransition(Transmittal, 'status', id, 'TRANSMITTAL_CANCELLED', TRANSMITTAL_TRANSITIONS.cancel, actor, session));
}

export async function publishTransmittal(actor: Actor, id: string, data: z.output<typeof publishTransmittalSchema>) {
  const { transmittal, access } = await transmittalAccess(actor, id);
  requireFlag(access, 'canIssue');
  if (transmittal.status !== 'APPROVED') throw conflict('The transmittal must be approved before it can be published.');
  if (data.issuedDate > today()) throw badRequest('The issue date cannot be in the future.');
  const pdf = await renderPdf(await transmittalHtml({ ...transmittal, ...data }, false));
  await fs.mkdir(transmittalDir(), { recursive: true });
  const pdfPath = path.join(transmittalDir(), `${transmittal.number}_${randomUUID()}.pdf`);
  await fs.writeFile(pdfPath, pdf, { flag: 'wx' });
  try {
    await withTx(async (session) => {
      await applyTransition(Transmittal, 'status', id, 'TRANSMITTAL_PUBLISHED', TRANSMITTAL_TRANSITIONS.publish, actor, session, { set: { ...data, issuedAt: new Date(), pdfPath } });
      for (const item of transmittal.items) {
        const current = await RegisterItem.findById(item.registerItemId).session(session).lean();
        if (current?.entryStatus !== 'VERIFIED') throw conflict(`${item.number} is not a verified entry any more.`);
        await applyTransition(Revision, 'issueStatus', item.revisionId, 'ISSUED', ISSUE_TRANSITIONS.issue, actor, session);
      }
    });
  } catch (err) {
    await fs.rm(pdfPath, { force: true });
    throw err;
  }
  const closed = await Review.find({ revisionId: { $in: transmittal.items.map((i) => i.revisionId) } }).distinct('_id');
  for (const reviewId of closed) await deleteLockedCopy(reviewId);
}

/** Issued: the stored PDF. Before that: a preview marked as draft. */
export async function transmittalPdf(actor: Actor, id: string): Promise<Buffer> {
  const { transmittal } = await transmittalAccess(actor, id);
  if (transmittal.status !== 'ISSUED') return renderPdf(await transmittalHtml(transmittal, true));
  return fs.readFile(transmittal.pdfPath).catch(() => { throw notFound('The stored PDF'); });
}

// --- PDF ---
const PDF_TIME_LIMIT = 12_000;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Printable = Pick<z.output<typeof transmittalSchema>, 'recipient' | 'purpose'> & {
  projectId: Id; number?: string | null; issuedDate?: string | null; issueMode?: string | null;
  items: { number: string; title: string; revisionLabel: string }[];
};
/** Contains only the snapshot. File locations are never passed to this template. */
export async function transmittalHtml(t: Printable, draft: boolean): Promise<string> {
  const project = await Project.findById(t.projectId).orFail().lean();
  const { studioName } = await getSettings();
  const row = (label: string, value: unknown) => `<tr><th>${label}</th><td>${esc(value)}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Transmittal</title><style>
    body{font:10.5pt "Segoe UI",Arial,sans-serif;color:#1d2529;margin:0}
    header{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2pt solid #1d2529;padding-bottom:8pt;margin-bottom:14pt}
    h1{font-size:18pt;margin:0;font-weight:600} .studio{font-size:13pt;font-weight:600}
    table{border-collapse:collapse;width:100%} .info th{width:30mm;text-align:left;color:#5b666b;font-weight:400;padding:3pt 0;vertical-align:top}
    .items{margin-top:16pt} .items th{text-align:left;border-bottom:1pt solid #1d2529;padding:5pt} .items td{border-bottom:.5pt solid #c8cfd2;padding:5pt;vertical-align:top;overflow-wrap:anywhere}
    .items tr{break-inside:avoid} thead{display:table-header-group}
    .draft{position:fixed;top:40%;left:0;right:0;text-align:center;font-size:90pt;color:rgba(170,40,30,.13);transform:rotate(-30deg);font-weight:700}
    .sign{margin-top:36pt;display:flex;gap:20mm;break-inside:avoid} .sign div{flex:1;border-top:.75pt solid #1d2529;padding-top:4pt;color:#5b666b}
  </style></head><body>${draft ? '<div class="draft">DRAFT</div>' : ''}
    <header><span class="studio">${esc(studioName)}</span><h1>Transmittal</h1></header>
    <table class="info">${row('Number', t.number ?? 'Given at approval')}${row('Project', `${project.code} ${project.name}`)}${row('Recipient', t.recipient)}${row('Purpose', t.purpose)}
    ${draft ? '' : row('Date issued', t.issuedDate) + row('Sent by', String(t.issueMode).toLowerCase().replaceAll('_', ' '))}</table>
    <table class="items"><thead><tr><th>No.</th><th>Item number</th><th>Title</th><th>Revision</th></tr></thead><tbody>
    ${t.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.number)}</td><td>${esc(i.title)}</td><td>${esc(i.revisionLabel)}</td></tr>`).join('')}
    </tbody></table><div class="sign"><div>Issued by</div><div>Received by, date</div></div></body></html>`;
}

/** A browser can get stuck while starting. Each try has a time limit, and nothing has been issued yet, so a second try is safe. */
async function renderPdf(html: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await renderOnce(html);
    } catch (err) {
      console.error(`PDF creation failed (try ${attempt}):`, err);
      if (attempt >= 2) throw new AppError(500, 'PDF_FAILED', 'The PDF could not be created. Nothing was issued. Tell the administrator.');
    }
  }
}
async function renderOnce(html: string): Promise<Buffer> {
  // On Windows this is Microsoft Edge, which is always there, so nothing has to be downloaded.
  const starting = chromium.launch({ ...(config.pdfBrowserPath ? { executablePath: config.pdfBrowserPath } : { channel: config.pdfBrowserChannel }), headless: true, timeout: PDF_TIME_LIMIT });
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Time limit reached')), PDF_TIME_LIMIT); });
  const work = async () => {
    const context = await (await starting).newContext({ javaScriptEnabled: false, offline: true });
    const page = await context.newPage();
    await page.setContent(html);
    return page.pdf({ format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '16mm', left: '16mm', right: '16mm' } });
  };
  try {
    return await Promise.race([work(), limit]);
  } finally {
    clearTimeout(timer);
    void starting.then((browser) => browser.close()).catch(() => {}); // closing can be slow; the user does not wait for it
  }
}
