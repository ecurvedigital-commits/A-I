import { Chip, LinearProgress } from '@mui/material';
import type { Progress } from '../api/types';
import { label } from './format';

type Colour = 'default' | 'info' | 'warning' | 'success' | 'error' | 'primary';
const colours: Record<string, Colour> = {
  PROVISIONAL: 'warning', RETURNED: 'error', VERIFIED: 'success', CANCELLED: 'default',
  PLANNED: 'default', IN_PRODUCTION: 'info', UNDER_REVIEW: 'warning', CORRECTION_REQUIRED: 'error', CHECKED: 'primary', APPROVED_FOR_ISSUE: 'success', ISSUED: 'success',
  PENDING: 'default', ACTIVE: 'info', SUBMITTED: 'warning', COMPLETED: 'success', IN_PROGRESS: 'info', BLOCKED: 'error', OVERDUE: 'error', REWORK: 'error', LOW: 'default', MEDIUM: 'info', HIGH: 'warning', URGENT: 'error',
  DRAFT: 'default', APPROVED: 'primary', OPEN: 'warning', OK: 'success', CHANGED: 'warning', MISSING: 'error', UNAVAILABLE: 'error',
  ON_HOLD: 'warning', CLOSED: 'default', SUPERSEDED: 'default', NOT_STARTED: 'default',
};
export function StatusChip({ status, text }: { status: string; text?: string }) {
  return <Chip size="small" label={text ?? label(status)} color={colours[status] ?? 'default'} variant={status === 'ISSUED' || status === 'COMPLETED' ? 'filled' : 'outlined'} />;
}
/** Approved tokens out of all tokens of a task. */
export function TokenProgress({ progress: { approved, total }, wide }: { progress: Progress; wide?: boolean }) {
  if (!total) return <>{wide ? 'No tokens yet' : '–'}</>;
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <LinearProgress variant="determinate" value={(approved / total) * 100} color={approved === total ? 'success' : 'primary'} aria-label="Approved tokens" sx={{ flex: 1, minWidth: 48, height: wide ? 10 : 6, borderRadius: 5 }} />
      <span style={{ whiteSpace: 'nowrap' }}>{wide ? `${approved} of ${total} tokens approved (${Math.round((approved / total) * 100)}%)` : `${approved}/${total}`}</span>
    </span>
  );
}
export function TaskChips({ task }: { task: { status: string; blocked?: boolean; overdue?: boolean } }) {
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
      <StatusChip status={task.status} />{task.blocked && <StatusChip status="BLOCKED" />}{task.overdue && <StatusChip status="OVERDUE" />}
    </span>
  );
}
