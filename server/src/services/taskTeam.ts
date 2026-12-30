import type { ClientSession } from 'mongoose';
import { ProjectMember, User } from '../models/index.ts';
import { isAdmin, same, type Actor } from '../policies/permissions.ts';
import { badRequest } from '../utils/errors.ts';
import type { Id } from '../utils/id.ts';
import { audit } from './audit.ts';

interface Wanted { ownerId: Id; draftsmanIds?: Id[] | null; assignees?: Id[] }
export interface Team { draftsmanIds: string[]; joins: string[] }

/**
 * Checks who may be on a task: one Architect (or administrator) and any number of draftsmen of the project.
 * Tokens go to draftsmen only. Whoever gets a token joins the task. People who were already on it are not checked again.
 */
export async function checkTeam(actor: Actor, projectId: Id, wanted: Wanted, before?: Wanted): Promise<Team> {
  const owner = String(wanted.ownerId);
  const ids = (list?: Id[] | null) => [...new Set((list ?? []).map(String))].filter((id) => id !== owner);
  const [chosen, assignees] = [ids(wanted.draftsmanIds), ids(wanted.assignees)];
  const draftsmanIds = [...new Set([...chosen, ...assignees])];
  const known = new Set(before ? [String(before.ownerId), ...(before.draftsmanIds ?? []).map(String)] : []);

  const users = new Map((await User.find({ _id: { $in: [owner, ...draftsmanIds] } }).lean()).map((u) => [String(u._id), u]));
  const members = new Set((await ProjectMember.find({ projectId, userId: { $in: [owner, ...draftsmanIds] } }).distinct('userId')).map(String));
  if (wanted.assignees?.some((id) => users.get(String(id))?.role !== 'DRAFTSMAN')) throw badRequest('A token can be assigned to a draftsman only.');
  const joins: string[] = [];
  for (const id of [owner, ...draftsmanIds]) {
    if (id === owner ? same(before?.ownerId, owner) : known.has(id)) continue;
    const user = users.get(id);
    const outside = user?.role !== 'ADMIN' && !members.has(id); // administrators work in every project without being members
    if (!user?.active || (outside && !isAdmin(actor))) throw badRequest('Choose an active member of this project.');
    if (id === owner && user.role === 'DRAFTSMAN') throw badRequest('Choose an Architect for this task. A draftsman is added under Draftsmen.');
    if (id !== owner && user.role !== 'DRAFTSMAN') throw badRequest(`${user.name} is not a draftsman.`);
    if (outside) joins.push(id);
  }
  return { draftsmanIds, joins };
}

/** The people need access to the project to do the task. More rights are given on the Project members page. */
export async function joinProject(actor: Actor, projectId: Id, userIds: string[], session: ClientSession) {
  for (const userId of userIds) {
    const flags = { canCreateRegister: true };
    await ProjectMember.updateOne({ projectId, userId }, { $setOnInsert: { flags, createdBy: actor.id } }, { upsert: true, session });
    await audit(actor, 'MEMBER_SAVED', 'Project', projectId, null, { userId, flags }, session);
  }
}
