import { DEFAULT_SETTINGS, settingsSchema, type Settings } from '@pims/shared';
import type { ClientSession } from 'mongoose';
import { config } from '../config.ts';
import { IssuedNumber, Setting } from '../models/index.ts';
import type { Actor } from '../policies/permissions.ts';
import { badRequest, conflict } from '../utils/errors.ts';
import { checkProjectsRoot, joinInside } from '../utils/safePath.ts';
import { withTx } from '../utils/tx.ts';
import { audit } from './audit.ts';

export async function getSettings(session?: ClientSession): Promise<Settings> {
  const saved = await Setting.find().session(session ?? null).lean();
  return settingsSchema.parse({ ...DEFAULT_SETTINGS, ...Object.fromEntries(saved.map((s) => [s.key, s.value])) });
}

/** Locations where projects may be. New projects are made in the first one. */
export async function projectRoots(): Promise<string[]> {
  return [(await getSettings()).projectsRoot, ...config.fileRoots].filter(Boolean);
}

export async function saveSettings(actor: Actor, input: Settings) {
  const next = { ...input };
  if (next.projectsRoot && next.projectsRoot !== (await getSettings()).projectsRoot) next.projectsRoot = await checkProjectsRoot(next.projectsRoot, config.allowLocalPaths);
  for (const folder of next.folderTemplate) {
    try { joinInside('C:\\check', folder); } catch { throw badRequest(`"${folder}" is not a valid folder name.`); }
  }
  await withTx(async (session) => {
    const current = await getSettings(session);
    const numbering = next.serialScope !== current.serialScope || next.serialStart !== current.serialStart;
    if (numbering && (await IssuedNumber.exists({}).session(session))) {
      throw conflict('The numbering rule cannot change after the first number has been issued.');
    }
    for (const key of Object.keys(next) as (keyof Settings)[]) {
      if (JSON.stringify(next[key]) === JSON.stringify(current[key])) continue;
      const doc = await Setting.findOneAndUpdate(
        { key }, { $set: { value: next[key] }, $setOnInsert: { createdBy: actor.id } }, { upsert: true, returnDocument: 'after', session },
      );
      await audit(actor, 'SETTING_CHANGED', 'Setting', doc._id, { [key]: current[key] }, { [key]: next[key] }, session);
    }
  });
  return getSettings();
}
