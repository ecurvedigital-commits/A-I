import type { Outcome } from './enums';

export interface EntryForCheck {
  hours: number;
  description: string;
  outcome: Outcome;
  hurdle?: string | null;
  expectedCompletion?: string | null;
  delayReason?: string | null;
}

/** Rules an entry must meet before a daily report can be submitted. Used by the form and by the server. */
export function checkEntry(entry: EntryForCheck, deadline: string | null | undefined, reportDate: string): string[] {
  const problems: string[] = [];
  const open = entry.outcome !== 'COMPLETED';
  if (!(entry.hours > 0)) problems.push('Enter the hours worked.');
  if (!entry.description?.trim()) problems.push('Describe the work done.');
  if (entry.outcome === 'BLOCKED' && !entry.hurdle?.trim()) problems.push('Describe the hurdle that is blocking the work.');
  if (open && !deadline && !entry.expectedCompletion) {
    problems.push('Enter an expected completion date, because this task has no deadline.');
  }
  if (open && deadline && deadline < reportDate && !entry.expectedCompletion) {
    problems.push('The deadline has passed. Enter a new expected completion date.');
  }
  if (open && entry.expectedCompletion && entry.expectedCompletion < reportDate) {
    problems.push('Expected completion cannot be before the report date.');
  }
  if (open && deadline && entry.expectedCompletion && entry.expectedCompletion > deadline && !entry.delayReason?.trim()) {
    problems.push('Give a reason, because the expected completion is after the deadline.');
  }
  return problems;
}
