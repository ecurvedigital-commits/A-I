export const ROLES = ['ADMIN', 'SENIOR_ARCHITECT', 'JUNIOR_ARCHITECT', 'DRAFTSMAN'] as const;
export type Role = (typeof ROLES)[number];

export const MEMBER_FLAGS = ['canCreateRegister', 'canReview', 'isLead', 'canApproveIssue', 'canIssue', 'canStandardsCheck'] as const;
export type MemberFlag = (typeof MEMBER_FLAGS)[number];
export type MemberFlags = Record<MemberFlag, boolean>;
/** These give sight of other people's work, so they only take effect for a Senior Architect. */
export const SENIOR_ONLY_FLAGS: MemberFlag[] = ['canReview', 'isLead', 'canApproveIssue', 'canIssue'];

/** Each kind has its own folder on the file server; the folder names are in the settings. */
export const PROJECT_CATEGORIES = ['GOVERNMENT', 'RESIDENTIAL', 'COMMERCIAL'] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];
export const PROJECT_STATUSES = ['ACTIVE', 'ON_HOLD', 'CLOSED'] as const;
export const CODE_TYPES = ['DOMAIN', 'DISCIPLINE', 'DELIVERABLE'] as const;
export const ITEM_TYPES = ['DRAWING', 'MODEL', 'REPORT', 'PRESENTATION', 'SPREADSHEET', 'OTHER'] as const;
export const ENTRY_STATUSES = ['PROVISIONAL', 'RETURNED', 'VERIFIED', 'CANCELLED'] as const;
export const ISSUE_STATUSES = ['PLANNED', 'IN_PRODUCTION', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'CHECKED', 'APPROVED_FOR_ISSUE', 'ISSUED'] as const;
export const OUTCOMES = ['IN_PROGRESS', 'COMPLETED', 'BLOCKED'] as const;
export const TASK_STATUSES = ['PENDING', 'ACTIVE', 'SUBMITTED', 'COMPLETED'] as const;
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
export type TransmittalStatus = (typeof TRANSMITTAL_STATUSES)[number];
export type Shape = (typeof SHAPES)[number];
export type SerialScope = (typeof SERIAL_SCOPES)[number];
