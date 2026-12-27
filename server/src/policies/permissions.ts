import { MEMBER_FLAGS, SENIOR_ONLY_FLAGS, type MemberFlag, type MemberFlags, type Role } from '@pims/shared';
import { Project, ProjectMember, RegisterItem, Review, Task } from '../models/index.ts';
import { forbidden, notFound } from '../utils/errors.ts';
import type { Id } from '../utils/id.ts';

/*
 * The only permission layer. Services call these functions before reading or changing anything.
 *  - ADMIN manages users, codes, members and settings, and has every right in every project without being a member.
 *  - Nobody, including an ADMIN, can verify, check, approve or accept their own work.
 *  - A Senior Architect sees all work, but only in projects where they are a member.
 *  - Everyone else sees only their own work.
 */
export interface Actor {
  id: string;
  name: string;
  role: Role;
}
export interface Access {
  projectId: string;
  flags: MemberFlags;
  /** May see everyone's work in this project. */
  oversight: boolean;
}

export const same = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b);
export const isAdmin = (actor: Actor) => actor.role === 'ADMIN';
/** People who run project work: assign tasks, verify, review and issue. */
export const isManager = (actor: Actor) => isAdmin(actor) || actor.role === 'SENIOR_ARCHITECT';

export function requireAdmin(actor: Actor) {
  if (actor.role !== 'ADMIN') throw forbidden();
}
export function requireManager(actor: Actor) {
  if (!isManager(actor)) throw forbidden('Only a Senior Architect or an administrator can do this.');
}

/** Flags that show or decide other people's work only count for a Senior Architect. An administrator always has all of them. */
export function effectiveFlags(role: Role, flags: Partial<MemberFlags> | null | undefined): MemberFlags {
  return Object.fromEntries(
    MEMBER_FLAGS.map((f) => [f, role === 'ADMIN' || Boolean(flags?.[f]) && (role === 'SENIOR_ARCHITECT' || !SENIOR_ONLY_FLAGS.includes(f))]),
  ) as MemberFlags;
}

export async function projectAccess(actor: Actor, projectId: Id): Promise<Access> {
  if (isAdmin(actor)) return { projectId: String(projectId), flags: effectiveFlags(actor.role, null), oversight: true };
  const member = await ProjectMember.findOne({ projectId, userId: actor.id }).lean();
  if (!member) throw forbidden('You are not a member of this project.');
  return { projectId: String(projectId), flags: effectiveFlags(actor.role, member.flags), oversight: isManager(actor) };
}
export function requireFlag(access: Access, flag: MemberFlag) {
  if (!access.flags[flag]) throw forbidden();
}
/** For new work: members and administrators only, and the project must be running. */
export async function openProjectAccess(actor: Actor, projectId: Id): Promise<Access> {
  const access = await projectAccess(actor, projectId);
  const project = await Project.findById(projectId).lean();
  if (project?.status !== 'ACTIVE') throw forbidden('This project is not active, so nothing new can be added.');
  return access;
}
export async function overseenProjectIds(actor: Actor) {
  if (isAdmin(actor)) return Project.find().distinct('_id');
  requireManager(actor);
  return ProjectMember.find({ userId: actor.id }).distinct('projectId');
}
export async function memberProjectIds(actor: Actor) {
  return ProjectMember.find({ userId: actor.id }).distinct('projectId');
}

// --- Register items ---
/** Database filter for the items this person may see in a project. */
export async function visibleItems(actor: Actor, access: Access): Promise<Record<string, unknown>> {
  if (access.oversight) return { projectId: access.projectId };
  const linked = await Task.find({ projectId: access.projectId, ownerId: actor.id }).distinct('registerItemIds');
  return { projectId: access.projectId, $or: [{ createdBy: actor.id }, { _id: { $in: linked } }] };
}
export async function itemAccess(actor: Actor, itemId: Id) {
  const item = await RegisterItem.findById(itemId).lean();
  if (!item) throw notFound('Register item');
  const access = await projectAccess(actor, item.projectId);
  if (!access.oversight && !(await isItemWorker(actor, item))) throw forbidden();
  return { item, access };
}
/** Someone who entered the item, or has it in one of their tasks. An administrator can help with any item. */
export async function isItemWorker(actor: Actor, item: { _id: Id; createdBy?: unknown }) {
  if (isAdmin(actor)) return true;
  return same(item.createdBy, actor.id) || Boolean(await Task.exists({ ownerId: actor.id, registerItemIds: item._id }));
}
/** Someone who did the design work: submitted it for review, or owns a (non-review) task for it. */
export async function isDesignAuthor(userId: string, registerItemId: Id) {
  return Boolean(
    (await Review.exists({ registerItemId, submittedBy: userId })) ||
      (await Task.exists({ ownerId: userId, registerItemIds: registerItemId, workType: { $ne: 'REVIEW' } })),
  );
}
export async function requireNotDesignAuthor(actor: Actor, registerItemId: Id) {
  if (await isDesignAuthor(actor.id, registerItemId)) throw forbidden('You cannot check or approve your own work.');
}
export async function requireVerifier(actor: Actor, access: Access, item: { createdBy?: unknown }) {
  requireManager(actor);
  requireFlag(access, 'canReview');
  if (same(item.createdBy, actor.id)) throw forbidden('You cannot verify your own register entry.');
}

// --- Tasks ---
export async function taskAccess(actor: Actor, taskId: Id) {
  const task = await Task.findById(taskId).lean();
  if (!task) throw notFound('Task');
  const access = await projectAccess(actor, task.projectId);
  if (!access.oversight && !same(task.ownerId, actor.id)) throw forbidden();
  return { task, access };
}
export function requireTaskOwner(actor: Actor, task: { ownerId: unknown }) {
  if (!same(task.ownerId, actor.id)) throw forbidden('Only the person who has this task can do this.');
}
/** The person who assigned the task, or an administrator, but never the person who did the work. */
export const canDecideTask = (actor: Actor, task: { createdBy?: unknown; ownerId: unknown }) =>
  !same(task.ownerId, actor.id) && (isAdmin(actor) || same(task.createdBy, actor.id));
export function requireAssigner(actor: Actor, task: { createdBy?: unknown; ownerId: unknown }) {
  if (same(task.ownerId, actor.id)) throw forbidden('You cannot accept your own work.');
  if (!canDecideTask(actor, task)) throw forbidden('Only the person who assigned this task or an administrator can do this.');
}

// --- Reviews ---
export async function reviewAccess(actor: Actor, reviewId: Id) {
  const review = await Review.findById(reviewId).lean();
  if (!review) throw notFound('Review');
  const access = await projectAccess(actor, review.projectId);
  const allowed =
    access.oversight || same(review.submittedBy, actor.id) || (access.flags.canStandardsCheck && review.outcome === 'OPEN');
  if (!allowed) throw forbidden();
  return { review, access };
}
/** The chosen reviewer, or an administrator who steps in. */
export const isReviewerOf = (actor: Actor, review: { reviewerId: unknown }) => isAdmin(actor) || same(review.reviewerId, actor.id);
export async function requireReviewer(actor: Actor, access: Access, review: { reviewerId: unknown; registerItemId: Id }) {
  requireFlag(access, 'canReview');
  if (!isReviewerOf(actor, review)) throw forbidden('This review is assigned to another reviewer.');
  await requireNotDesignAuthor(actor, review.registerItemId);
}
