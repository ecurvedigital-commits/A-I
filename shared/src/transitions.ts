import type { EntryStatus, IssueStatus, TaskStatus, TokenStatus, TransmittalStatus } from './enums';

/** The only place where allowed status changes are defined. */
export interface Transition<S extends string> {
  from: readonly S[];
  to: S;
}

export const ENTRY_TRANSITIONS = {
  verify: { from: ['PROVISIONAL'], to: 'VERIFIED' },
  return: { from: ['PROVISIONAL'], to: 'RETURNED' },
  resubmit: { from: ['RETURNED'], to: 'PROVISIONAL' },
  cancel: { from: ['PROVISIONAL', 'RETURNED', 'VERIFIED'], to: 'CANCELLED' },
} satisfies Record<string, Transition<EntryStatus>>;

export const ISSUE_TRANSITIONS = {
  startWork: { from: ['PLANNED'], to: 'IN_PRODUCTION' },
  submit: { from: ['IN_PRODUCTION', 'CORRECTION_REQUIRED'], to: 'UNDER_REVIEW' },
  return: { from: ['UNDER_REVIEW'], to: 'CORRECTION_REQUIRED' },
  confirmCheck: { from: ['UNDER_REVIEW'], to: 'CHECKED' },
  approveIssue: { from: ['CHECKED'], to: 'APPROVED_FOR_ISSUE' },
  /** Used only when a transmittal is published. */
  issue: { from: ['APPROVED_FOR_ISSUE'], to: 'ISSUED' },
} satisfies Record<string, Transition<IssueStatus>>;

export const TASK_TRANSITIONS = {
  start: { from: ['PENDING'], to: 'ACTIVE' },
  submit: { from: ['ACTIVE'], to: 'SUBMITTED' },
  return: { from: ['SUBMITTED'], to: 'ACTIVE' },
  accept: { from: ['SUBMITTED'], to: 'COMPLETED' },
  /** Used only when a task has tokens: its status then follows from them. */
  tokensOpen: { from: ['PENDING', 'SUBMITTED', 'COMPLETED'], to: 'ACTIVE' },
  tokensCompleted: { from: ['PENDING', 'ACTIVE', 'SUBMITTED'], to: 'COMPLETED' },
} satisfies Record<string, Transition<TaskStatus>>;

export const TOKEN_TRANSITIONS = {
  start: { from: ['PENDING', 'REWORK'], to: 'IN_PROGRESS' },
  submit: { from: ['IN_PROGRESS'], to: 'SUBMITTED' },
  approve: { from: ['SUBMITTED'], to: 'APPROVED' },
  rework: { from: ['SUBMITTED'], to: 'REWORK' },
  complete: { from: ['APPROVED'], to: 'COMPLETED' },
} satisfies Record<string, Transition<TokenStatus>>;

export const TRANSMITTAL_TRANSITIONS = {
  approve: { from: ['DRAFT'], to: 'APPROVED' },
  publish: { from: ['APPROVED'], to: 'ISSUED' },
  cancel: { from: ['DRAFT', 'APPROVED'], to: 'CANCELLED' },
} satisfies Record<string, Transition<TransmittalStatus>>;
