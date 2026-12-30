import type { ReactNode } from 'react';
import { Box, Button, ButtonBase, Paper, Typography } from '@mui/material';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { MyWork as Data, Task } from '../api/types';
import { Loaded } from '../components/Feedback';
import { Lottie } from '../components/Lottie';
import { showDate } from '../components/format';
import { PageHead, Section } from '../components/Page';
import { StatusChip, TaskChips, TokenProgress } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { headingFont } from '../theme';
import { useAction, useApi, useMe } from '../hooks/data';
import { hasTab } from '../layouts/tabs';
import { ReviewTable } from './Reviews';
import { colours } from '../theme';

const Tile = ({ to, count, text }: { to: string; count: number; text: string }) => (
  <Paper variant="outlined" sx={{ flex: '1 1 150px', borderRadius: 1.4, '&:hover': { borderColor: 'primary.main' } }}><ButtonBase component={Link} to={to} sx={{ p: 2, width: '100%', display: 'block', textAlign: 'left', borderRadius: 1 }}>
    <Typography sx={{ fontFamily: headingFont, fontSize: '2.1rem', fontWeight: 600, lineHeight: 1.1, color: count ? 'primary.main' : 'text.secondary' }}>{count}</Typography><Typography color="text.secondary">{text}</Typography>
  </ButtonBase></Paper>
);

/** Every task is a card of its own, coloured by its status. Late or blocked tasks are red. */
export const taskColour = (t: Task) => t.overdue || t.blocked ? colours.redline : { PENDING: '#7b86a6', ACTIVE: '#1b62b5', SUBMITTED: '#c98a1b', COMPLETED: '#1f6b45' }[t.status];
/** Every token is approved, so a draftsman of the task can now close it. */
export function useCanComplete() {
  const draftsman = useMe().data?.user.role === 'DRAFTSMAN';
  return (t: Task) => draftsman && t.status !== 'COMPLETED' && t.progress.total > 0 && t.progress.approved === t.progress.total;
}
export function CompleteTask({ task, children }: { task: Task; children: string }) {
  const save = useAction(() => api.post(`/tasks/${task._id}/complete`), 'Task completed');
  return <Button size="small" variant="contained" color="success" loading={save.isPending} onClick={() => save.mutate()} sx={{ whiteSpace: 'nowrap' }}>{children}</Button>;
}
export function TaskTable({ tasks, empty, owner, action }: { tasks: Task[]; empty: string; owner?: boolean; action?: (task: Task) => ReactNode }) {
  const canComplete = useCanComplete();
  return <DataTable rowColour={taskColour} rows={tasks} rowKey={(t) => t._id} empty={empty} search={(t) => `${t.taskNo ?? ''} ${t.number ?? ''} ${t.title} ${t.ownerId?.name} ${t.draftsmanIds?.map((d) => d.name).join(' ')} ${t.projectId?.code}`} columns={[
    { head: 'Task no.', width: 110, cell: (t) => <Num>{t.taskNo ?? '–'}</Num> },
    ...(tasks.some((t) => t.number) ? [{ head: 'Number', width: 230, cell: (t: Task) => <Num>{t.number ?? '–'}</Num> }] : []),
    { head: 'Task', cell: (t) => <TextLink to={`/tasks/${t._id}`}>{t.title}</TextLink> },
    ...(owner ? [{ head: 'People', cell: (t: Task) => [t.ownerId, ...(t.draftsmanIds ?? [])].map((p) => p?.name).filter(Boolean).join(', ') }] : []),
    { head: 'Project', width: 110, cell: (t) => t.projectId?.code },
    { head: 'Priority', width: 100, cell: (t) => t.priority && <StatusChip status={t.priority} /> },
    { head: 'Due date', width: 120, cell: (t) => showDate(t.deadline) },
    { head: 'Progress', width: 130, cell: (t) => <TokenProgress progress={t.progress} /> },
    { head: 'Status', width: 150, cell: (t) => <TaskChips task={t} /> },
    ...(action || tasks.some(canComplete) ? [{ head: 'Action', width: 160, cell: (t: Task) => <>{action?.(t)}{canComplete(t) && <CompleteTask task={t}>Mark completed</CompleteTask>}</> }] : []),
  ]} />;
}

export function MyWork({ senior }: { senior: boolean }) {
  const role = useMe().data?.user.role;
  const query = useApi<Data>('/my-work');
  const start = useAction((id: string) => api.post(`/tasks/${id}/start`), 'Task started');
  return (
    <Loaded query={query}>{(d) => (
      <>
        <PageHead title={<span className="flex items-center gap-3"><Lottie name={d.today.status === 'SUBMITTED' ? 'success' : 'building'} size={64} loop={false} />My Work</span>} note={d.today.status === 'SUBMITTED' ? `${showDate(d.today.date)}, today's report is done` : showDate(d.today.date)}>
          {hasTab(role, '/daily-report') && <Button component={Link} to="/daily-report" variant="contained" size="large">{d.today.status === 'SUBMITTED' ? 'Open today\'s report' : d.today.status === 'DRAFT' ? 'Finish today\'s report' : 'Start today\'s report'}</Button>}
        </PageHead>
        {(senior || d.toReview.length > 0 || d.standards.length > 0) && (
          <Box sx={{ display: 'flex', gap: 2, mb: 2.5, flexWrap: 'wrap' }}>
            <Tile to="/reviews" count={d.toReview.length} text="Drawings to review" />
            {d.standards.length > 0 && <Tile to="/reviews" count={d.standards.length} text="Standards checks" />}
            {hasTab(role, '/verify') && <Tile to="/verify" count={d.toVerify} text="Entries to verify" />}{hasTab(role, '/hurdles') && <Tile to="/hurdles" count={d.hurdles} text="Open hurdles" />}
          </Box>
        )}
        <Section title="Active tasks"><TaskTable tasks={d.activeTasks} empty="You have no active tasks. Start one from the pending list." /></Section>
        <Section title="Pending tasks"><TaskTable tasks={d.pendingTasks} empty="No new tasks are waiting." action={(t) => !t.progress.total && <Button size="small" variant="outlined" disabled={start.isPending} onClick={() => start.mutate(t._id)}>Start task</Button>} /></Section>
        <Section title="Submitted for review">
          <ReviewTable rows={d.submittedReviews} empty="Nothing of yours is under review." person="reviewer" />
          {d.submittedTasks.length > 0 && <TaskTable tasks={d.submittedTasks} empty="" />}
        </Section>
        <Section title="My register entries">
          <DataTable rows={d.registers} rowKey={(i) => i._id} empty="You have not made any register entries yet. Open a project to add one." search={(i) => `${i.number} ${i.title}`} columns={[
            { head: 'Number', width: 190, cell: (i) => <TextLink to={`/items/${i._id}`}><Num>{i.number}</Num></TextLink> }, { head: 'Title', cell: (i) => i.title },
            { head: 'Entry', width: 130, cell: (i) => <StatusChip status={i.entryStatus} /> }, { head: 'Issue status', width: 180, cell: (i) => i.revision && <StatusChip status={i.revision.issueStatus} /> },
          ]} />
        </Section>
      </>
    )}</Loaded>
  );
}
