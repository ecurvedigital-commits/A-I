export const ROLES = ['ADMIN', 'ARCHITECT', 'DRAFTSMAN'] as const;
export type Role = (typeof ROLES)[number];

export const MEMBER_FLAGS = ['canCreateRegister', 'canReview', 'isLead', 'canApproveIssue', 'canIssue', 'canStandardsCheck'] as const;
export type MemberFlag = (typeof MEMBER_FLAGS)[number];
export type MemberFlags = Record<MemberFlag, boolean>;
/** These give sight of other people's work, so they only take effect for an Architect. */
export const ARCHITECT_ONLY_FLAGS: MemberFlag[] = ['canReview', 'isLead', 'canApproveIssue', 'canIssue'];

/** Each kind has its own folder on the file server; the folder names are in the settings. */
export const PROJECT_CATEGORIES = ['GOVERNMENT', 'RESIDENTIAL', 'COMMERCIAL'] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];
export const PROJECT_STATUSES = ['ACTIVE', 'ON_HOLD', 'CLOSED'] as const;
/** Lists whose codes people see, because they are part of register numbers. In every other list the system makes the code. */
export const CODED_LISTS = ['DOMAIN', 'DISCIPLINE', 'DELIVERABLE'] as const;
export const hasCodes = (list: string) => (CODED_LISTS as readonly string[]).includes(list);
/** The columns of the token sheet. The administrator can rename them all, hide some, and add own ones. */
export const COLUMN_KINDS = ['TEXT', 'LIST', 'DATE'] as const;
export type ColumnKind = (typeof COLUMN_KINDS)[number];
export interface BuiltInColumn { key: string; name: string; kind: ColumnKind | 'FIXED'; list?: string }
export const BUILT_IN_COLUMNS: BuiltInColumn[] = [
  { key: 'tokenNo', name: 'Token no.', kind: 'FIXED' }, { key: 'projectId', name: 'Project', kind: 'FIXED' }, { key: 'taskId', name: 'Task', kind: 'FIXED' },
  { key: 'domainCode', name: 'Domain', kind: 'LIST', list: 'DOMAIN' }, { key: 'disciplineCode', name: 'Discipline', kind: 'LIST', list: 'DISCIPLINE' },
  { key: 'deliverableCode', name: 'Deliverable', kind: 'LIST', list: 'DELIVERABLE' }, { key: 'tokenType', name: 'Token type', kind: 'LIST', list: 'TOKEN_TYPE' },
  { key: 'title', name: 'Description', kind: 'FIXED' }, { key: 'assignedTo', name: 'Assigned to', kind: 'FIXED' },
  { key: 'dueDate', name: 'Deadline', kind: 'DATE' }, { key: 'priority', name: 'Priority', kind: 'LIST', list: 'TOKEN_PRIORITY' },
];
export const MAX_OWN_COLUMNS = 15;
/** Pictures that a draftsman can add to a finished token. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_MB = 15;
export const MAX_IMAGES = 20;
export const ITEM_TYPES = ['DRAWING', 'MODEL', 'REPORT', 'PRESENTATION', 'SPREADSHEET', 'OTHER'] as const;
export const ENTRY_STATUSES = ['PROVISIONAL', 'RETURNED', 'VERIFIED', 'CANCELLED'] as const;
export const ISSUE_STATUSES = ['PLANNED', 'IN_PRODUCTION', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'CHECKED', 'APPROVED_FOR_ISSUE', 'ISSUED'] as const;
export const OUTCOMES = ['IN_PROGRESS', 'COMPLETED', 'BLOCKED'] as const;
export const TASK_STATUSES = ['PENDING', 'ACTIVE', 'SUBMITTED', 'COMPLETED'] as const;
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
/** A token is a small unit of work inside a task. */
export const TOKEN_STATUSES = ['PENDING', 'IN_PROGRESS', 'SUBMITTED', 'APPROVED', 'COMPLETED', 'REWORK'] as const;
/** TASK-001-T01: counted for each task. */
/** People see a token number without the word TASK: 003-T05. The stored number keeps it, so old records still match. */
export const shortTokenNo = (text: string) => text.replace(/\bTASK-(\d+-T\d+)/g, '$1');
export const tokenNumber = (taskNo: string, serial: number) => `${taskNo}-T${String(serial).padStart(2, '0')}`;
export const WORK_TYPES = ['DRAWING', 'MODELLING', 'DOCUMENT', 'REVIEW', 'MEETING', 'SITE_VISIT', 'OTHER'] as const;
export const REPORT_STATUSES = ['DRAFT', 'SUBMITTED'] as const;
export const REVIEW_OUTCOMES = ['OPEN', 'RETURNED', 'CHECKED'] as const;
export const NUMBER_STATUSES = ['ACTIVE', 'SUPERSEDED', 'CANCELLED'] as const;
export const SHAPES = ['PIN', 'RECTANGLE', 'CLOUD', 'TEXT'] as const;
export const TRANSMITTAL_STATUSES = ['DRAFT', 'APPROVED', 'ISSUED', 'CANCELLED'] as const;
export const ISSUE_MODES = ['EMAIL', 'HAND_DELIVERY', 'COURIER', 'OTHER'] as const;
export const SERIAL_SCOPES = ['PROJECT_DOMAIN_CLASS', 'PROJECT_DOMAIN', 'PROJECT'] as const;

export type EntryStatus = (typeof ENTRY_STATUSES)[number];
export type IssueStatus = (typeof ISSUE_STATUSES)[number];
export type Outcome = (typeof OUTCOMES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TokenStatus = (typeof TOKEN_STATUSES)[number];
/** A completed token was approved first, so it counts as approved everywhere. */
export const APPROVED_TOKEN: TokenStatus[] = ['APPROVED', 'COMPLETED'];
export const isApprovedToken = (status: string) => (APPROVED_TOKEN as string[]).includes(status);
/** Submitted or approved work. */
export const isHandedIn = (status: string) => status === 'SUBMITTED' || isApprovedToken(status);
export type TransmittalStatus = (typeof TRANSMITTAL_STATUSES)[number];
export type Shape = (typeof SHAPES)[number];
export type SerialScope = (typeof SERIAL_SCOPES)[number];
