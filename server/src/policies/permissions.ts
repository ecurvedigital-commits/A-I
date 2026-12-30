import { ARCHITECT_ONLY_FLAGS, MEMBER_FLAGS, type MemberFlag, type MemberFlags, type Role } from '@pims/shared';
import { Project, ProjectMember, RegisterItem, Review, Task, Token } from '../models/index.ts';
import { forbidden, notFound } from '../utils/errors.ts';
import type { Id } from '../utils/id.ts';

/*
 * The only permission layer. Services call these functions before reading or changing anything.
 *  - ADMIN manages users, codes, members and settings, and has every right in every project without being a member.
 *  - Nobody, including an ADMIN, can verify, check, approve or accept their own work.
 *  - An Architect sees all work, but only in projects where they are a member.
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
export const isManager = (actor: Actor) => isAdmin(actor) || actor.role === 'ARCHITECT';

export function requireAdmin(actor: Actor) {
  if (actor.role !== 'ADMIN') throw forbidden();
}
export function requireManager(actor: Actor) {
  if (!isManager(actor)) throw forbidden('Only an Architect or an administrator can do this.');
}

/** Flags that show or decide other people's work only count for an Architect. An administrator always has all of them. */
export function effectiveFlags(role: Role, flags: Partial<MemberFlags> | null | undefined): MemberFlags {
  return Object.fromEntries(
    MEMBER_FLAGS.map((f) => [f, role === 'ADMIN' || Boolean(flags?.[f]) && (role === 'ARCHITECT' || !ARCHITECT_ONLY_FLAGS.includes(f))]),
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
  const linked = await Task.find({ projectId: access.projectId, ...workerFilter(actor.id) }).distinct('registerItemIds');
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
  return same(item.createdBy, actor.id) || Boolean(await Task.exists({ ...workerFilter(actor.id), registerItemIds: item._id }));
}
/**
 * Someone who did the design work: submitted it for review, or works on a (non-review) task for it.
 * The Architect of a task with draftsmen leads the work, so they only count when they have a token in it.
 */
export async function isDesignAuthor(userId: string, registerItemId: Id) {
  if (await Review.exists({ registerItemId, submittedBy: userId })) return true;
  const design = { registerItemIds: registerItemId, workType: { $ne: 'REVIEW' as const } };
  if (await Task.exists({ ...design, $or: [{ draftsmanIds: userId }, { ownerId: userId, 'draftsmanIds.0': { $exists: false } }] })) return true;
  return Boolean(await Token.exists({ assignedTo: userId, taskId: { $in: await Task.find(design).distinct('_id') } }));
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
type People = { ownerId: unknown; draftsmanIds?: unknown[] | null };
/** Database filter for the tasks a person works on: as the assigned Architect or as a draftsman. */
export const workerFilter = (userId: string) => ({ $or: [{ ownerId: userId }, { draftsmanIds: userId }] });
export const isTaskWorker = (actor: Actor, task: People) => same(task.ownerId, actor.id) || Boolean(task.draftsmanIds?.some((d) => same(d, actor.id)));
export async function taskAccess(actor: Actor, taskId: Id) {
  const task = await Task.findById(taskId).lean();
  if (!task) throw notFound('Task');
  const access = await projectAccess(actor, task.projectId);
  if (!access.oversight && !isTaskWorker(actor, task)) throw forbidden();
  return { task, access };
}
export function requireTaskWorker(actor: Actor, task: People) {
  if (!isTaskWorker(actor, task)) throw forbidden('Only the people who have this task can do this.');
}
export const canEditTask = (actor: Actor, task: { createdBy?: unknown }) => isAdmin(actor) || (isManager(actor) && same(task.createdBy, actor.id));
/** Every Architect of the project and every administrator adds, assigns and decides tokens. Call taskAccess first: it checks the project. */
export const canDecideToken = (actor: Actor, token: { assignedTo: unknown }) => isManager(actor) && !same(token.assignedTo, actor.id);
/** The last step after approval belongs to the draftsmen: their own token, or a task they are on. */
export const canCompleteToken = (actor: Actor, token: { assignedTo: unknown }) => actor.role === 'DRAFTSMAN' && same(token.assignedTo, actor.id);
export function requireCompleter(allowed: boolean) {
  if (!allowed) throw forbidden('Only the draftsman who has this work can mark it completed.');
}
type Decided = People & { createdBy?: unknown; submittedBy?: unknown };
/** An Architect who leads draftsmen did not do the work, unless they submitted it themselves. */
const didTheWork = (actor: Actor, task: Decided) =>
  isTaskWorker(actor, task) && (!same(task.ownerId, actor.id) || !task.draftsmanIds?.length || same(task.submittedBy, actor.id));
/** The person who assigned the task, or an administrator, but never the person who did the work. */
export const canDecideTask = (actor: Actor, task: Decided) => !didTheWork(actor, task) && (isAdmin(actor) || same(task.createdBy, actor.id));
export function requireAssigner(actor: Actor, task: Decided) {
  if (didTheWork(actor, task)) throw forbidden('You cannot accept your own work.');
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
