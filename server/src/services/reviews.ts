import mongoose, { type ClientSession } from 'mongoose';
import type { z } from 'zod';
import { ISSUE_TRANSITIONS, type annotationSchema, type submitReviewSchema } from '@pims/shared';
import { Annotation, FileRef, ProjectMember, RegisterItem, Review, Revision, Task, User } from '../models/index.ts';
import {
  effectiveFlags, isAdmin, isDesignAuthor, isItemWorker, isReviewerOf, requireFlag, requireNotDesignAuthor, requireReviewer,
  reviewAccess, same, workerFilter, type Actor,
} from '../policies/permissions.ts';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.ts';
import { resolveInside } from '../utils/safePath.ts';
import { withTx } from '../utils/tx.ts';
import { audit, notify } from './audit.ts';
import { deleteLockedCopy, fileState, lockedCopyExists, lockedPath, makeLockedCopy, projectFolder } from './files.ts';
import { ensureReviewEntry } from './reports.ts';
import { revisionAccess } from './registers.ts';
import { getSettings } from './settings.ts';
import { startTaskInTx } from './tasks.ts';
import { applyTransition } from './transition.ts';
import type { Id } from '../utils/id.ts';

const link = (id: Id) => `/reviews/${String(id)}`;

async function checkReviewer(projectId: Id, registerItemId: Id, reviewerId: string, submitterId: unknown) {
  const member = await ProjectMember.findOne({ projectId, userId: reviewerId }).lean();
  const user = await User.findById(reviewerId).lean();
  if (!user?.active || (!member && user.role !== 'ADMIN') || !effectiveFlags(user.role, member?.flags).canReview) throw badRequest('Choose a reviewer of this project.');
  if (same(reviewerId, submitterId) || (await isDesignAuthor(reviewerId, registerItemId))) throw badRequest('The reviewer cannot be someone who worked on this item.');
}

/** The report line needs a task: used automatically when only one fits, otherwise the person chooses. */
async function findTask(actor: Actor, registerItemId: Id, chosen: string | null) {
  const tasks = await Task.find({ ...workerFilter(actor.id), registerItemIds: registerItemId, status: { $ne: 'COMPLETED' } }).lean();
  const task = chosen ? tasks.find((t) => same(t._id, chosen)) : tasks.length === 1 ? tasks[0] : undefined;
  if (task) return task;
  throw badRequest(tasks.length ? 'This item is in more than one of your tasks. Choose the task.' : 'This item is not in any of your open tasks. Link it to a task first.');
}

export async function submitReview(actor: Actor, revisionId: string, data: z.output<typeof submitReviewSchema>) {
  const { revision, item } = await revisionAccess(actor, revisionId);
  if (!(await isItemWorker(actor, item))) throw forbidden();
  if (item.entryStatus === 'RETURNED') throw conflict('Correct the returned register entry first.');
  const { from } = ISSUE_TRANSITIONS.submit;
  if (!(from as readonly string[]).includes(revision.issueStatus)) {
    throw conflict(revision.issueStatus === 'PLANNED' ? 'Start work on this item first.' : 'This revision cannot be submitted now.');
  }
  const task = await findTask(actor, item._id, data.taskId);
  await checkReviewer(item.projectId, item._id, data.reviewerId, actor.id);

  const reviewId = new mongoose.Types.ObjectId();
  const file = await makeLockedCopy(item.projectId, data.path, reviewId);
  try {
    await withTx(async (session) => {
      await applyTransition(Revision, 'issueStatus', revisionId, 'REVIEW_SUBMITTED', ISSUE_TRANSITIONS.submit, actor, session);
      const current = await RegisterItem.findById(item._id).session(session).lean();
      if (current?.entryStatus === 'CANCELLED') throw conflict('This register entry is cancelled.');
      const cycleNo = (await Review.countDocuments({ revisionId }).session(session)) + 1;
      const [ref] = await FileRef.create([{ ...file, sheetId: data.sheetId, registerItemId: item._id, revisionId, purpose: 'REVIEW', createdBy: actor.id }], { session });
      await Review.create([{
        _id: reviewId, revisionId, registerItemId: item._id, projectId: item.projectId, fileRefId: ref._id,
        submittedBy: actor.id, reviewerId: data.reviewerId, cycleNo, createdBy: actor.id,
      }], { session });
      const currentTask = await Task.findById(task._id).session(session).lean();
      if (currentTask?.status === 'PENDING') await startTaskInTx(actor, task._id, session);
      await ensureReviewEntry(actor, task._id, item._id, `Submitted ${item.number} ${revision.revisionLabel} for review`, session);
      await audit(actor, 'REVIEW_CREATED', 'Review', reviewId, null, { cycleNo, reviewerId: data.reviewerId, path: file.path, sha256: file.sha256 }, session);
      await notify(actor, [data.reviewerId], 'REVIEW', `${item.number} ${revision.revisionLabel} is waiting for your review (cycle ${cycleNo}).`, link(reviewId), session);
    });
  } catch (err) {
    await deleteLockedCopy(reviewId);
    throw err;
  }
  return { reviewId };
}

const names = [
  { path: 'submittedBy reviewerId standardsCheckedBy', select: 'name' },
  { path: 'registerItemId', select: 'number title entryStatus' },
  { path: 'revisionId', select: 'revisionLabel issueStatus rciCount' },
  { path: 'projectId', select: 'code name' },
];
/** Everything that concerns this person. With "everyone" an administrator gets the reviews of the whole office. */
export async function reviewQueues(actor: Actor, everyone = false) {
  const { coordinatorCheckEnabled } = await getSettings();
  const list = (filter: Record<string, unknown>) => Review.find(filter).populate(names).sort('-createdAt').limit(200).lean();
  if (everyone && isAdmin(actor)) return { toReview: await list({ outcome: 'OPEN' }), submitted: await list({ outcome: { $ne: 'OPEN' } }), standards: coordinatorCheckEnabled ? await list({ outcome: 'OPEN', standardsCheckedAt: null }) : [] };
  const toReview = await list({ reviewerId: actor.id, outcome: 'OPEN' });
  const submitted = await list({ submittedBy: actor.id });
  let standards: typeof toReview = [];
  if (coordinatorCheckEnabled) {
    const projectIds = await ProjectMember.find({ userId: actor.id, 'flags.canStandardsCheck': true }).distinct('projectId');
    standards = await list({ projectId: { $in: projectIds }, outcome: 'OPEN', standardsCheckedAt: null, submittedBy: { $ne: actor.id } });
  }
  return { toReview, submitted, standards };
}

export async function getReview(actor: Actor, id: string) {
  const { review, access } = await reviewAccess(actor, id);
  const full = await Review.findById(id).populate(names).lean();
  const file = await FileRef.findById(review.fileRefId).lean();
  const { coordinatorCheckEnabled } = await getSettings();
  const open = review.outcome === 'OPEN';
  const author = await isDesignAuthor(actor.id, review.registerItemId);
  return {
    ...full, file, fileState: await fileState(await projectFolder(review.projectId), file!), lockedCopy: await lockedCopyExists(id),
    annotations: await Annotation.find({ reviewId: id }).sort('page createdAt').lean(),
    standardsRequired: coordinatorCheckEnabled,
    can: {
      review: open && access.flags.canReview && isReviewerOf(actor, review) && !author,
      standardsCheck: open && coordinatorCheckEnabled && access.flags.canStandardsCheck && !review.standardsCheckedAt && !author,
      reassign: open && access.flags.isLead,
    },
  };
}

/** The locked copy while it exists; afterwards the file on the server, with a warning in the app if it has changed. */
export async function reviewFile(actor: Actor, id: string): Promise<string> {
  const { review } = await reviewAccess(actor, id);
  if (await lockedCopyExists(id)) return lockedPath(id);
  const file = await FileRef.findById(review.fileRefId).lean();
  if (!file) throw notFound('File');
  return resolveInside(await projectFolder(review.projectId), file.path);
}

async function openReviewForReviewer(actor: Actor, id: string) {
  const { review, access } = await reviewAccess(actor, id);
  await requireReviewer(actor, access, review);
  if (review.outcome !== 'OPEN') throw conflict('This review is already closed.');
  return review;
}
/** Locks the open review inside the transaction, so markups and decisions cannot cross each other. */
async function touchOpen(id: string, session: ClientSession) {
  const open = await Review.findOneAndUpdate({ _id: id, outcome: 'OPEN' }, { $set: { updatedAt: new Date() } }, { session }).lean();
  if (!open) throw conflict('This review is already closed.');
}

export async function addAnnotation(actor: Actor, id: string, data: z.output<typeof annotationSchema>) {
  await openReviewForReviewer(actor, id);
  if (data.shape === 'TEXT' && !data.comment) throw badRequest('Enter the text.');
  return withTx(async (session) => {
    await touchOpen(id, session);
    const [annotation] = await Annotation.create([{ ...data, reviewId: id, createdBy: actor.id }], { session });
    return annotation.toObject();
  });
}
export async function removeAnnotation(actor: Actor, id: string, annotationId: string) {
  await openReviewForReviewer(actor, id);
  await withTx(async (session) => {
    await touchOpen(id, session);
    const done = await Annotation.deleteOne({ _id: annotationId, reviewId: id }, { session });
    if (!done.deletedCount) throw notFound('Markup');
  });
}

/** The record names the person who really decided, also when an administrator stepped in for the chosen reviewer. */
async function closeReview(actor: Actor, id: string, set: Record<string, unknown>, session: ClientSession) {
  const before = await Review.findOneAndUpdate({ _id: id, outcome: 'OPEN' }, { $set: { ...set, reviewerId: actor.id, decidedAt: new Date() } }, { session }).lean();
  if (!before) throw conflict('This review is already closed.');
  if (!same(before.reviewerId, actor.id)) await audit(actor, 'REVIEW_REASSIGNED', 'Review', id, { reviewerId: before.reviewerId }, { reviewerId: actor.id }, session);
}
async function afterClose(id: string) {
  if (!(await getSettings()).keepLockedCopyUntilIssued) await deleteLockedCopy(id);
}
const itemNumber = async (id: Id) => (await RegisterItem.findById(id).lean())?.number;

export async function returnReview(actor: Actor, id: string, comment: string) {
  const review = await openReviewForReviewer(actor, id);
  const number = await itemNumber(review.registerItemId);
  await withTx(async (session) => {
    if (!comment && !(await Annotation.exists({ reviewId: id }).session(session))) throw badRequest('Add a markup or a comment, so the author knows what to correct.');
    await closeReview(actor, id, { outcome: 'RETURNED', comment }, session);
    await applyTransition(Revision, 'issueStatus', review.revisionId, 'REVIEW_RETURNED', ISSUE_TRANSITIONS.return, actor, session, { inc: { rciCount: 1 } });
    await notify(actor, [review.submittedBy], 'REVIEW', `${number} was returned with corrections.`, link(id), session);
  });
  await afterClose(id);
}
export async function confirmCheck(actor: Actor, id: string, comment: string) {
  const review = await openReviewForReviewer(actor, id);
  const number = await itemNumber(review.registerItemId);
  const { coordinatorCheckEnabled } = await getSettings();
  await withTx(async (session) => {
    const current = await Review.findById(id).session(session).lean();
    if (coordinatorCheckEnabled && !current?.standardsCheckedAt) throw conflict('The Studio Coordinator standards check is not done yet.');
    await closeReview(actor, id, { outcome: 'CHECKED', comment }, session);
    await applyTransition(Revision, 'issueStatus', review.revisionId, 'CHECK_CONFIRMED', ISSUE_TRANSITIONS.confirmCheck, actor, session);
    const approvers = await ProjectMember.find({ projectId: review.projectId, 'flags.canApproveIssue': true }).session(session).distinct('userId');
    await notify(actor, [review.submittedBy], 'REVIEW', `${number} is checked.`, link(id), session);
    await notify(actor, approvers.filter((a) => !same(a, review.submittedBy)), 'APPROVE', `${number} is checked and can be approved for issue.`, `/items/${String(review.registerItemId)}`, session);
  });
  await afterClose(id);
}
/** Both decisions are also available from the revision, where they act on its open review. */
export async function openReviewOf(revisionId: string): Promise<string> {
  const review = await Review.findOne({ revisionId, outcome: 'OPEN' }).lean();
  if (!review) throw conflict('This revision has no open review.');
  return String(review._id);
}

export async function standardsCheck(actor: Actor, id: string, comment: string) {
  const { review, access } = await reviewAccess(actor, id);
  requireFlag(access, 'canStandardsCheck');
  await requireNotDesignAuthor(actor, review.registerItemId);
  if (!(await getSettings()).coordinatorCheckEnabled) throw conflict('The standards check is turned off in the settings.');
  await withTx(async (session) => {
    const done = await Review.updateOne(
      { _id: id, outcome: 'OPEN', standardsCheckedAt: null },
      { $set: { standardsCheckedBy: actor.id, standardsCheckedAt: new Date(), standardsComment: comment } }, { session },
    );
    if (!done.modifiedCount) throw conflict('This standards check is already done, or the review is closed.');
    await audit(actor, 'STANDARDS_CHECKED', 'Review', id, null, { comment }, session);
    await notify(actor, [review.reviewerId], 'REVIEW', `Standards check done for ${await itemNumber(review.registerItemId)}.`, link(id), session);
  });
}
/** For example when a reviewer is on leave. */
export async function reassignReview(actor: Actor, id: string, reviewerId: string) {
  const { review, access } = await reviewAccess(actor, id);
  requireFlag(access, 'isLead');
  await checkReviewer(review.projectId, review.registerItemId, reviewerId, review.submittedBy);
  await withTx(async (session) => {
    const done = await Review.updateOne({ _id: id, outcome: 'OPEN' }, { $set: { reviewerId } }, { session });
    if (!done.matchedCount) throw conflict('This review is already closed.');
    await audit(actor, 'REVIEW_REASSIGNED', 'Review', id, { reviewerId: review.reviewerId }, { reviewerId }, session);
    await notify(actor, [reviewerId], 'REVIEW', `${await itemNumber(review.registerItemId)} is waiting for your review.`, link(id), session);
  });
}
