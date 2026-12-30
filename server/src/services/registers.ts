import path from 'node:path';
import mongoose, { type ClientSession } from 'mongoose';
import type { z } from 'zod';
import { ENTRY_TRANSITIONS, ISSUE_TRANSITIONS, type createItemSchema, type fileRefSchema, type updateItemSchema } from '@pims/shared';
import { Code, FileRef, IssuedNumber, Project, ProjectMember, RegisterItem, Review, Revision, Task } from '../models/index.ts';
import {
  isAdmin, isDesignAuthor, isItemWorker, isTaskWorker, itemAccess, openProjectAccess, overseenProjectIds, projectAccess, requireFlag, requireNotDesignAuthor, requireVerifier,
  same, visibleItems, type Actor,
} from '../policies/permissions.ts';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.ts';
import { withTx } from '../utils/tx.ts';
import { canDeleteItem } from './deletions.ts';
import { audit, notify } from './audit.ts';
import { describeFile, fileState, projectFolder } from './files.ts';
import { checkFolder } from './folders.ts';
import { codeSequence, folderSequence, issueNumber, prepareCounter } from './numbering.ts';
import { getSettings } from './settings.ts';
import { applyTransition } from './transition.ts';
import type { Id } from '../utils/id.ts';

const itemLink = (id: Id) => `/items/${String(id)}`;

type NumberChoice = { folder: string; domainCode: string; classCode: string };
/** Checks what the number is made from, and returns the sequence to use. A folder leaves the codes empty. */
async function chooseSequence(actor: Actor, projectId: Id, data: NumberChoice) {
  const project = await Project.findById(projectId).orFail().lean();
  const folder = await checkFolder(actor, projectId, data.folder);
  const choice = folder ? { folder, domainCode: '', classCode: '' } : { folder, domainCode: data.domainCode, classCode: data.classCode };
  if (!folder) await checkCodes(data.domainCode, data.classCode);
  const sequence = folder ? folderSequence(project, folder) : await codeSequence(project, data.domainCode, data.classCode);
  await prepareCounter(sequence.key, sequence.start);
  return { choice, sequence };
}

async function checkCodes(domainCode: string, classCode: string) {
  if (!(await Code.exists({ type: 'DOMAIN', code: domainCode, active: true }))) throw badRequest('Choose a domain from the list.');
  if (!(await Code.exists({ type: { $in: ['DISCIPLINE', 'DELIVERABLE'] }, code: classCode, active: true }))) throw badRequest('Choose a classification from the list.');
}

export async function latestRevision(registerItemId: Id, session?: ClientSession) {
  const revision = await Revision.findOne({ registerItemId }).sort('-sequence').session(session ?? null).lean();
  if (!revision) throw notFound('Revision');
  return revision;
}

async function withRevisions<T extends { _id: Id }>(items: T[]) {
  const revisions = await Revision.find({ registerItemId: { $in: items.map((i) => i._id) } }).sort('sequence').lean();
  const latest = new Map(revisions.map((r) => [String(r.registerItemId), r]));
  return items.map((i) => ({ ...i, revision: latest.get(String(i._id)) }));
}

export async function listItems(actor: Actor, projectId: string) {
  const access = await projectAccess(actor, projectId);
  return withRevisions(await RegisterItem.find(await visibleItems(actor, access)).populate('createdBy', 'name').sort('number').lean());
}
/** Every entry in all projects this person oversees. */
export const allItems = async (actor: Actor) =>
  withRevisions(await RegisterItem.find({ projectId: { $in: await overseenProjectIds(actor) } }).populate('createdBy', 'name').populate('projectId', 'code name').sort('-createdAt').limit(1000).lean());
/** Entries this person can verify. Their own entries are left out. */
export async function verificationQueue(actor: Actor) {
  const projectIds = await overseenProjectIds(actor);
  const canVerify = isAdmin(actor) ? projectIds : await ProjectMember.find({ userId: actor.id, projectId: { $in: projectIds }, 'flags.canReview': true }).distinct('projectId');
  return withRevisions(
    await RegisterItem.find({ projectId: { $in: canVerify }, entryStatus: 'PROVISIONAL', createdBy: { $ne: actor.id } })
      .populate('createdBy', 'name').populate('projectId', 'code name').sort('createdAt').lean(),
  );
}
export const myItems = async (actor: Actor) =>
  withRevisions(await RegisterItem.find({ createdBy: actor.id }).populate('projectId', 'code name').sort('-createdAt').limit(200).lean());

export async function getItem(actor: Actor, id: string) {
  const { item, access } = await itemAccess(actor, id);
  const project = await Project.findById(item.projectId).lean();
  const { saveFolderPattern } = await getSettings();
  const subfolder = item.folder || saveFolderPattern.replaceAll('{DOMAIN}', item.domainCode).replaceAll('{CLASS}', item.classCode);
  const files = await FileRef.find({ registerItemId: id, purpose: 'WORKING' }).sort('path').lean();
  const allTasks = await Task.find({ registerItemIds: id }).select('title status ownerId draftsmanIds deadline workType').populate('ownerId', 'name').lean();
  const populated = await RegisterItem.findById(id).populate('createdBy verifiedBy', 'name').lean();
  return {
    ...populated,
    project: { _id: project!._id, code: project!.code, name: project!.name },
    saveFolder: path.win32.join(project!.folderPath, subfolder),
    revisions: await Revision.find({ registerItemId: id }).sort('-sequence').lean(),
    files: await Promise.all(files.map(async (f) => ({
      ...f, state: await fileState(project!.folderPath, f), networkPath: path.win32.join(project!.folderPath, f.path),
      nameMatches: path.win32.basename(f.path).toUpperCase().startsWith(item.number),
    }))),
    numbers: await IssuedNumber.find({ registerItemId: id }).sort('createdAt').lean(),
    tasks: access.oversight ? allTasks : allTasks.filter((t) => isTaskWorker(actor, { ...t, ownerId: (t.ownerId as unknown as { _id: Id })?._id })),
    reviews: await Review.find({ registerItemId: id }).populate('submittedBy reviewerId', 'name').sort('-createdAt').lean(),
    can: {
      remove: canDeleteItem(actor, item),
      resubmit: isAdmin(actor) || same(item.createdBy, actor.id),
      work: await isItemWorker(actor, item),
      verify: access.flags.canReview && !same(item.createdBy, actor.id),
      approve: access.flags.canApproveIssue && !(await isDesignAuthor(actor.id, id)),
    },
  };
}

export async function createItem(actor: Actor, data: z.output<typeof createItemSchema>) {
  requireFlag(await openProjectAccess(actor, data.projectId), 'canCreateRegister');
  const { choice, sequence } = await chooseSequence(actor, data.projectId, data);
  const { revisionPrefix } = await getSettings();

  return withTx(async (session) => {
    const _id = new mongoose.Types.ObjectId();
    const number = await issueNumber(actor, sequence, { registerItemId: _id }, session);
    const { projectId, itemType, title } = data;
    const [item] = await RegisterItem.create([{ _id, projectId, itemType, ...choice, title, number, createdBy: actor.id }], { session });
    await Revision.create([{ registerItemId: _id, sequence: 0, revisionLabel: `${revisionPrefix}0`, createdBy: actor.id }], { session });
    if (data.taskId) {
      const linked = await Task.updateOne(
        { _id: data.taskId, projectId, status: { $ne: 'COMPLETED' }, ...(isAdmin(actor) ? {} : { $or: [{ ownerId: actor.id }, { draftsmanIds: actor.id }, { createdBy: actor.id }] }) },
        { $addToSet: { registerItemIds: _id } }, { session },
      );
      if (!linked.matchedCount) throw badRequest('Choose an open task of yours in this project.');
    }
    await audit(actor, 'REGISTER_CREATED', 'RegisterItem', _id, null, { number, title, itemType, entryStatus: 'PROVISIONAL' }, session);
    const reviewers = await ProjectMember.find({ projectId, 'flags.canReview': true }).session(session).distinct('userId');
    await notify(actor, reviewers, 'VERIFY', `New register entry ${number} is waiting for verification.`, itemLink(_id), session);
    return item.toObject();
  });
}

/** Corrects an entry that is not verified yet. A new folder, domain or classification gives a new number; the old one is kept on record. */
export async function updateItem(actor: Actor, id: string, data: z.output<typeof updateItemSchema>) {
  const { item, access } = await itemAccess(actor, id);
  if (!same(item.createdBy, actor.id)) await requireVerifier(actor, access, item);
  const { choice, sequence } = await chooseSequence(actor, item.projectId, data);
  const next = { itemType: data.itemType, title: data.title, ...choice };

  return withTx(async (session) => {
    const before = await RegisterItem.findOneAndUpdate({ _id: id, entryStatus: { $in: ['PROVISIONAL', 'RETURNED'] } }, { $set: next }, { session }).lean();
    if (!before) throw conflict('Only entries that are not verified or cancelled can be corrected.');
    let number = before.number;
    if (before.folder !== choice.folder || before.domainCode !== choice.domainCode || before.classCode !== choice.classCode) {
      number = await issueNumber(actor, sequence, { registerItemId: id }, session);
      await IssuedNumber.updateOne({ number: before.number }, { $set: { status: 'SUPERSEDED' } }, { session });
      await RegisterItem.updateOne({ _id: id }, { $set: { number } }, { session });
    }
    const { itemType, folder, domainCode, classCode, title } = before;
    await audit(actor, 'REGISTER_CORRECTED', 'RegisterItem', id, { itemType, folder, domainCode, classCode, title, number: before.number }, { ...next, number }, session);
    const change = number === before.number ? 'was corrected' : `now has the number ${number}`;
    await notify(actor, [before.createdBy], 'REGISTER', `Your register entry ${before.number} ${change}.`, itemLink(id), session);
    return { number };
  });
}

export async function verifyItem(actor: Actor, id: string) {
  const { item, access } = await itemAccess(actor, id);
  await requireVerifier(actor, access, item);
  const files = await FileRef.find({ registerItemId: id, purpose: 'WORKING' }).lean();
  if (!files.length) throw conflict('Link the file to this entry first. It is needed to confirm that the file and the number match.');
  const root = await projectFolder(item.projectId);
  for (const file of files) {
    const state = await fileState(root, file);
    if (state === 'MISSING') throw conflict(`The file "${file.path}" is missing. Fix the link before verifying.`);
    if (state === 'UNAVAILABLE') throw conflict('The file server cannot be reached, so the files cannot be confirmed now.');
  }
  await withTx(async (session) => {
    await applyTransition(RegisterItem, 'entryStatus', id, 'REGISTER_VERIFIED', ENTRY_TRANSITIONS.verify, actor, session, { set: { verifiedBy: actor.id, statusReason: '' } });
    await notify(actor, [item.createdBy], 'REGISTER', `Your register entry ${item.number} is verified.`, itemLink(id), session);
  });
}

export async function returnItem(actor: Actor, id: string, reason: string) {
  const { item, access } = await itemAccess(actor, id);
  await requireVerifier(actor, access, item);
  await withTx(async (session) => {
    await applyTransition(RegisterItem, 'entryStatus', id, 'REGISTER_RETURNED', ENTRY_TRANSITIONS.return, actor, session, { set: { statusReason: reason } });
    await notify(actor, [item.createdBy], 'REGISTER', `Your register entry ${item.number} was returned: ${reason}`, itemLink(id), session);
  });
}

export async function resubmitItem(actor: Actor, id: string) {
  const { item } = await itemAccess(actor, id);
  if (!isAdmin(actor) && !same(item.createdBy, actor.id)) throw forbidden('Only the person who made this entry can send it again.');
  await withTx(async (session) => {
    await applyTransition(RegisterItem, 'entryStatus', id, 'REGISTER_RESUBMITTED', ENTRY_TRANSITIONS.resubmit, actor, session);
    const reviewers = await ProjectMember.find({ projectId: item.projectId, 'flags.canReview': true }).session(session).distinct('userId');
    await notify(actor, reviewers, 'VERIFY', `Register entry ${item.number} was corrected and is waiting for verification.`, itemLink(id), session);
  });
}

export async function cancelItem(actor: Actor, id: string, reason: string) {
  const { item, access } = await itemAccess(actor, id);
  const ownUnverified = same(item.createdBy, actor.id) && item.entryStatus !== 'VERIFIED';
  if (!ownUnverified) await requireVerifier(actor, access, item);
  await withTx(async (session) => {
    const revisions = await Revision.find({ registerItemId: id }).session(session).lean();
    if (revisions.some((r) => r.issueStatus === 'ISSUED')) throw conflict('An issued item cannot be cancelled.');
    if (revisions.some((r) => r.issueStatus === 'UNDER_REVIEW')) throw conflict('Finish the open review before cancelling.');
    if (!ownUnverified) requireFlag(access, 'canReview');
    // Touching the revision makes a review submit at the same moment fail instead of slipping through.
    await Revision.updateMany({ registerItemId: id }, { $set: { updatedAt: new Date() } }, { session });
    await applyTransition(RegisterItem, 'entryStatus', id, 'REGISTER_CANCELLED', ENTRY_TRANSITIONS.cancel, actor, session, { set: { statusReason: reason } });
    await IssuedNumber.updateOne({ number: item.number }, { $set: { status: 'CANCELLED' } }, { session });
    await notify(actor, [item.createdBy], 'REGISTER', `Register entry ${item.number} was cancelled: ${reason}`, itemLink(id), session);
  });
}

// --- File references ---
export async function addFileRef(actor: Actor, id: string, data: z.output<typeof fileRefSchema>) {
  const { item } = await itemAccess(actor, id);
  if (!(await isItemWorker(actor, item))) throw forbidden();
  if (item.entryStatus === 'CANCELLED') throw conflict('This entry is cancelled.');
  const revision = await latestRevision(id);
  if (revision.issueStatus === 'ISSUED') throw conflict('This revision is issued. Create a new revision first.');
  const file = await describeFile(item.projectId, data.path);
  return withTx(async (session) => {
    const doc = await FileRef.findOneAndUpdate(
      { registerItemId: id, purpose: 'WORKING', path: file.path, sheetId: data.sheetId },
      { $set: { ...file, revisionId: revision._id }, $setOnInsert: { createdBy: actor.id } }, { upsert: true, returnDocument: 'after', session },
    ).lean();
    await audit(actor, 'FILE_LINKED', 'RegisterItem', id, null, { path: file.path, sheetId: data.sheetId, sha256: file.sha256 }, session);
    return doc;
  });
}
/** Removes the link only. The file on the server is not touched. */
export async function removeFileRef(actor: Actor, id: string, fileRefId: string) {
  const { item } = await itemAccess(actor, id);
  if (!(await isItemWorker(actor, item))) throw forbidden();
  if (item.entryStatus === 'VERIFIED') throw conflict('The files of a verified entry cannot be unlinked.');
  await withTx(async (session) => {
    const before = await FileRef.findOneAndDelete({ _id: fileRefId, registerItemId: id, purpose: 'WORKING' }, { session }).lean();
    if (!before) throw notFound('File link');
    await audit(actor, 'FILE_UNLINKED', 'RegisterItem', id, { path: before.path }, null, session);
  });
}

// --- Revisions ---
export async function revisionAccess(actor: Actor, revisionId: string) {
  const revision = await Revision.findById(revisionId).lean();
  if (!revision) throw notFound('Revision');
  const { item, access } = await itemAccess(actor, revision.registerItemId);
  if (item.entryStatus === 'CANCELLED') throw conflict('This register entry is cancelled.');
  return { revision, item, access };
}
export async function startWork(actor: Actor, revisionId: string) {
  const { item } = await revisionAccess(actor, revisionId);
  if (!(await isItemWorker(actor, item))) throw forbidden();
  await withTx((session) => applyTransition(Revision, 'issueStatus', revisionId, 'WORK_STARTED', ISSUE_TRANSITIONS.startWork, actor, session));
}
export async function approveIssue(actor: Actor, revisionId: string) {
  const { revision, item, access } = await revisionAccess(actor, revisionId);
  requireFlag(access, 'canApproveIssue');
  await requireNotDesignAuthor(actor, item._id);
  if (item.entryStatus !== 'VERIFIED') throw conflict('The register entry must be verified before it can be approved for issue.');
  await withTx(async (session) => {
    await applyTransition(Revision, 'issueStatus', revisionId, 'APPROVED_FOR_ISSUE', ISSUE_TRANSITIONS.approveIssue, actor, session);
    const authors = await Review.find({ revisionId }).session(session).distinct('submittedBy');
    await notify(actor, [item.createdBy, ...authors], 'REVIEW', `${item.number} ${revision.revisionLabel} is approved for issue.`, itemLink(item._id), session);
  });
}
/** A change to an issued item always becomes a new revision. */
export async function newRevision(actor: Actor, itemId: string) {
  const { item } = await itemAccess(actor, itemId);
  if (!(await isItemWorker(actor, item))) throw forbidden();
  if (item.entryStatus !== 'VERIFIED') throw conflict('The register entry must be verified first.');
  const { revisionPrefix } = await getSettings();
  return withTx(async (session) => {
    const last = await latestRevision(itemId, session);
    if (last.issueStatus !== 'ISSUED') throw conflict('A new revision can only be made after the current one is issued.');
    const sequence = last.sequence + 1;
    const [revision] = await Revision.create([{ registerItemId: itemId, sequence, revisionLabel: `${revisionPrefix}${sequence}`, createdBy: actor.id }], { session });
    await audit(actor, 'REVISION_CREATED', 'Revision', revision._id, null, { registerItemId: itemId, revisionLabel: revision.revisionLabel }, session);
    return revision.toObject();
  });
}
