import { Chip } from '@mui/material';
import { label } from './format';

type Colour = 'default' | 'info' | 'warning' | 'success' | 'error' | 'primary';
const colours: Record<string, Colour> = {
  PROVISIONAL: 'warning', RETURNED: 'error', VERIFIED: 'success', CANCELLED: 'default',
  PLANNED: 'default', IN_PRODUCTION: 'info', UNDER_REVIEW: 'warning', CORRECTION_REQUIRED: 'error', CHECKED: 'primary', APPROVED_FOR_ISSUE: 'success', ISSUED: 'success',
  PENDING: 'default', ACTIVE: 'info', SUBMITTED: 'warning', COMPLETED: 'success', IN_PROGRESS: 'info', BLOCKED: 'error', OVERDUE: 'error',
  DRAFT: 'default', APPROVED: 'primary', OPEN: 'warning', OK: 'success', CHANGED: 'warning', MISSING: 'error', UNAVAILABLE: 'error',
  ON_HOLD: 'warning', CLOSED: 'default', SUPERSEDED: 'default', NOT_STARTED: 'default',
};
export function StatusChip({ status, text }: { status: string; text?: string }) {
  return <Chip size="small" label={text ?? label(status)} color={colours[status] ?? 'default'} variant={status === 'ISSUED' || status === 'COMPLETED' ? 'filled' : 'outlined'} />;
}
export function TaskChips({ task }: { task: { status: string; blocked?: boolean; overdue?: boolean } }) {
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
      <StatusChip status={task.status} />{task.blocked && <StatusChip status="BLOCKED" />}{task.overdue && <StatusChip status="OVERDUE" />}
    </span>
  );
}
