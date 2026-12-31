import { z } from 'zod';
import {
  COLUMN_KINDS, ISSUE_MODES, ITEM_TYPES, MEMBER_FLAGS, OUTCOMES, PROJECT_CATEGORIES, PROJECT_STATUSES, ROLES, SERIAL_SCOPES, SHAPES, TASK_PRIORITIES, WORK_TYPES,
  type ProjectCategory,
} from '../enums';

const text = (label: string, max = 200) => z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long`);
const optionalText = (max = 2000) => z.string().trim().max(max).default('');
export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Please choose a value');
/** Calendar dates are plain YYYY-MM-DD text, so time zones can never move them. */
export const dateOnly = z.string().refine((v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, 'Enter a valid date');
const optionalDate = z.union([dateOnly, z.literal('').transform(() => null), z.null()]).default(null);
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,12}$/, 'Use letters and numbers only (no spaces, slashes or underscores)');
const password = z.string().min(10, 'Use at least 10 characters').max(200);
const relativePath = z.string().trim().min(1, 'Choose a file').max(1000);

// --- Login and users ---
export const loginSchema = z.object({ username: text('Username', 60).toLowerCase(), password: z.string().min(1, 'Password is required').max(200) });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, 'Current password is required').max(200), newPassword: password });
export const createUserSchema = z.object({
  name: text('Name', 100),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'Use 3 to 40 letters, numbers, dots or dashes'),
  password,
  role: z.enum(ROLES),
});
export const updateUserSchema = z.object({ name: text('Name', 100), role: z.enum(ROLES), active: z.boolean() });
export const resetPasswordSchema = z.object({ password });

// --- Projects ---
const metadata = z.object({ clientName: optionalText(200), location: optionalText(200), description: optionalText() });
/** One folder name: no path signs, and nothing that Windows would refuse or change. */
const folderName = (label: string, max: number) => text(label, max).regex(/^[^\\/:*?"<>|\x00-\x1f]*[^\\/:*?"<>|\x00-\x1f. ]$/, 'Do not use \\ / : * ? " < > | or a dot at the end');
/** Older projects have a folder "02 WORKING". That part is now called GFC; the folder on the server keeps its name. */
export const showFolder = (folder: string) => folder.replace(/^(\d+\s*)WORKING(?=\\|$)/i, '$1GFC');
/** The LOGS folder only shows the work of the other folders, so nothing is created in it. */
export const isLogs = (folder: string) => /^\d+\s*LOGS?$/i.test(folder.split('\\')[1] ?? '');
export const isGfc = (folder: string) => /^\d+\s*GFC(\\|$)/i.test(showFolder(folder));
/** A new project: the folders are made on the file server as category \ year \ "72 Name". */
export const createProjectSchema = z.object({
  category: z.enum(PROJECT_CATEGORIES), year: z.number().int().min(2000).max(2100),
  serial: z.string().trim().regex(/^(?=.*[1-9])\d{1,4}$/, 'Enter a number, for example 72'),
  name: folderName('Project name', 100), buildingName: folderName('Building name', 80), metadata,
});
/** G1_2026 = government project 1 of 2026. The year is part of it, because the numbers start again every year. */
export const projectCode = (category: ProjectCategory, serial: string, year: number) => `${category[0]}${Number(serial)}_${year}`;
/** A project whose folder already exists. Nothing is created on the file server. */
export const linkProjectSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,12}(_\d{4})?$/, 'Use a code like G72_2026 or P001'), name: text('Project name'), metadata, folderPath: text('Project folder', 500) });
export const updateProjectSchema = z.object({ name: text('Project name'), metadata, folderPath: text('Project folder', 500), status: z.enum(PROJECT_STATUSES) });
export const memberSchema = z.object({
  userId: objectId,
  flags: z.object(Object.fromEntries(MEMBER_FLAGS.map((f) => [f, z.boolean().default(false)])) as Record<(typeof MEMBER_FLAGS)[number], z.ZodDefault<z.ZodBoolean>>),
});
export const codeSchema = z.object({ type: text('List', 40), code: z.union([code, z.literal('')]).default(''), label: text('Label', 100), active: z.boolean().default(true) });
export const updateCodeSchema = z.object({ label: text('Label', 100), active: z.boolean() });

/** Columns of the token sheet. */
export const columnSchema = z.object({ name: text('Column name', 40), kind: z.enum(COLUMN_KINDS) });
export const updateColumnSchema = z.object({ name: text('Column name', 40), active: z.boolean(), /** People who do not see the column. */ hiddenFor: z.array(objectId).max(1000).optional() });
export const columnOrderSchema = z.object({ ids: z.array(objectId).min(1).max(100) });
/** What the draftsman did for an approved token. */
export const workNoteSchema = z.object({ note: z.string().trim().max(5000) });

// --- Settings (everything the client has not decided yet) ---
export const settingsSchema = z.object({
  studioName: text('Studio name', 100),
  serialScope: z.enum(SERIAL_SCOPES),
  serialStart: z.number().int().min(1).max(99999),
  revisionPrefix: z.string().trim().regex(/^[A-Z0-9]{0,4}$/, 'Use up to 4 capital letters or numbers'),
  coordinatorCheckEnabled: z.boolean(),
  keepLockedCopyUntilIssued: z.boolean(),
  reportBackdateDays: z.number().int().min(0).max(60),
  projectsRoot: z.string().trim().max(300),
  categoryFolders: z.object({ GOVERNMENT: folderName('Government folder', 80), RESIDENTIAL: folderName('Residential folder', 80), COMMERCIAL: folderName('Commercial folder', 80) }),
  folderTemplate: z.array(z.string().trim().min(1).max(200)).max(200),
  saveFolderPattern: z.string().trim().max(300),
  transmittalFormat: z.string().trim().max(40)
    .regex(/^[A-Z0-9-]*\{YYYY\}[A-Z0-9-]*-\{N{2,8}\}$/, 'Use a format like TR-{YYYY}-{NNNN}'),
});
export type Settings = z.infer<typeof settingsSchema>;
export const DEFAULT_SETTINGS: Settings = {
  studioName: 'A+I', serialScope: 'PROJECT_DOMAIN_CLASS', serialStart: 101, revisionPrefix: 'R',
  coordinatorCheckEnabled: false, keepLockedCopyUntilIssued: false, reportBackdateDays: 7,
  projectsRoot: '', categoryFolders: { GOVERNMENT: 'government projects', RESIDENTIAL: 'residential projects', COMMERCIAL: 'commercial projects' },
  // The studio's own standard, spelled as on its file server. {BUILDING} is the building name of the project.
  folderTemplate: [
    ...['01 LOGS', '02 DOCUMENTS', '03 PRESENTATION', '04 ESTIMATE', '05 SITE PLAN AND MISCELLANOUS', '06 {BUILDING}', '07 ISSUED DRAWINGS'].map((f) => `01 DPR\\${f}`),
    ...['01 LOGS', '02 DOCUMENTS', '03 QUANTITY ANALYSIS', '04 SITE PLAN AND MISCELLANOUS', '05 {BUILDING}', '06 ISSUED DRAWINGS', '07 3D WORK', '08 PRESENTATION'].map((f) => `02 GFC\\${f}`),
  ],
  saveFolderPattern: '', transmittalFormat: 'TR-{YYYY}-{NNNN}',
};

// --- Registers ---
const noCode = z.union([code, z.literal('')]).default('');
/** The number comes from the folder. Projects without the standard folders use domain and classification instead. */
const itemFields = { itemType: z.enum(ITEM_TYPES), title: text('Title'), folder: optionalText(300), domainCode: noCode, classCode: noCode };
export const createItemSchema = z.object({
  projectId: objectId, ...itemFields,
  taskId: z.union([objectId, z.literal('').transform(() => null), z.null()]).default(null),
});
export const updateItemSchema = z.object(itemFields);
export const verifyItemSchema = z.object({ fileConsistencyConfirmed: z.literal(true, 'Confirm that the files are consistent first') });
export const reasonSchema = z.object({ reason: text('Reason', 1000) });
export const fileRefSchema = z.object({ path: relativePath, sheetId: optionalText(100) });

// --- Tasks ---
const taskFields = {
  title: text('Title'), scope: optionalText(), workType: z.enum(WORK_TYPES), expectedDeliverable: optionalText(300),
  deadline: optionalDate, registerItemIds: z.array(objectId).max(200).default([]),
  priority: z.enum(TASK_PRIORITIES).default('MEDIUM'),
};
/** The token number is not here: the server gives it. */
export const tokenSchema = z.object({ title: text('Token title', 1000), description: optionalText(), assignedTo: objectId, dueDate: optionalDate });
/** A token added to an existing task. With "submit" the work is already done, and it goes straight to approval. */
export const addTokenSchema = tokenSchema.extend({ submit: z.boolean().default(false) });
/** Values of the columns that the administrator added, by the key of the column. */
const ownValues = z.record(z.string().max(40), z.string().trim().max(1000)).optional();
/** The token sheet: each row becomes a token of a task. The title is the description of the task. Without "assignedTo" it is the person's own work. */
const sheetFields = {
  tokenType: optionalText(20), title: optionalText(1000), dueDate: optionalDate, priority: optionalText(20), custom: ownValues,
  domainCode: optionalText(20), disciplineCode: optionalText(20), deliverableCode: optionalText(20),
};
export const tokenSheetSchema = z.object({
  rows: z.array(z.object({ taskId: objectId, ...sheetFields, assignedTo: objectId.optional() })).min(1, 'Fill in at least one row').max(50),
});
const emptyIsNull = z.literal('').transform(() => null);
/** Changes to existing tokens. Fields that are left out stay as they are. */
export const editTokensSchema = z.object({
  rows: z.array(z.object({
    id: objectId, title: text('Description', 1000).optional(), description: z.string().trim().max(2000).optional(), assignedTo: objectId.optional(),
    dueDate: z.union([dateOnly, emptyIsNull, z.null()]).optional(), tokenType: z.string().trim().max(20).optional(), priority: z.string().trim().max(20).optional(),
    domainCode: z.string().trim().max(20).optional(), disciplineCode: z.string().trim().max(20).optional(), deliverableCode: z.string().trim().max(20).optional(), custom: ownValues,
  })).min(1).max(200).refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, 'Each token can be listed once'),
});
export const createTaskSchema = z.object({ projectId: objectId, ownerId: objectId, folder: optionalText(300), ...taskFields, draftsmanIds: z.array(objectId).max(50).default([]), /** The same columns as the token sheet. */ tokens: z.array(z.object({ ...sheetFields, assignedTo: objectId })).max(50).default([]) });
/** People that are left out stay as they are. */
export const updateTaskSchema = z.object({ ...taskFields, priority: z.enum(TASK_PRIORITIES).optional(), ownerId: objectId.optional(), draftsmanIds: z.array(objectId).max(50).optional() });
export const linkItemSchema = z.object({ registerItemId: objectId });

// --- Daily report ---
const entryFields = {
  hours: z.number().min(0).max(24), description: optionalText(), outcome: z.enum(OUTCOMES), hurdle: optionalText(),
  expectedCompletion: optionalDate, delayReason: optionalText(),
};
export const createEntrySchema = z.object({
  taskId: objectId, registerItemId: z.union([objectId, z.literal('').transform(() => null), z.null()]).default(null), ...entryFields,
});
export const updateEntrySchema = z.object(entryFields);
export const amendEntrySchema = z.object({ changes: z.object(entryFields), reason: text('Reason', 1000) });
export const resolveHurdleSchema = z.object({ response: text('Response', 2000) });

// --- Reviews ---
export const submitReviewSchema = z.object({
  path: relativePath, sheetId: optionalText(100), reviewerId: objectId,
  taskId: z.union([objectId, z.literal('').transform(() => null), z.null()]).default(null),
});
export const returnReviewSchema = z.object({ comment: optionalText() });
export const reassignReviewSchema = z.object({ reviewerId: objectId });
const fraction = z.number().min(0).max(1);
export const annotationSchema = z.object({
  page: z.number().int().min(1), shape: z.enum(SHAPES), comment: optionalText(1000),
  position: z.object({ x: fraction, y: fraction, width: fraction.default(0), height: fraction.default(0) }),
});

// --- Transmittals ---
/** Network paths must never reach a document that leaves the office. */
const outsideText = (label: string, max: number) => text(label, max).refine((v) => !/\\\\|\b[a-z]:\\/i.test(v), 'Do not include internal file paths');
export const transmittalSchema = z.object({
  recipient: outsideText('Recipient', 300), purpose: outsideText('Purpose', 500),
  revisionIds: z.array(objectId).min(1, 'Choose at least one item').max(200),
});
export const createTransmittalSchema = transmittalSchema.extend({ projectId: objectId });
export const publishTransmittalSchema = z.object({ issueMode: z.enum(ISSUE_MODES), issuedDate: dateOnly });
