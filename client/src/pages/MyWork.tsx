import type { ReactNode } from 'react';
import { Box, Button, ButtonBase, Paper, Typography } from '@mui/material';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { MyWork as Data, Task } from '../api/types';
import { Loaded } from '../components/Feedback';
import { Lottie } from '../components/Lottie';
import { showDate } from '../components/format';
import { PageHead, Section } from '../components/Page';
import { StatusChip, TaskChips } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { headingFont } from '../theme';
import { useAction, useApi } from '../hooks/data';
import { ReviewTable } from './Reviews';

const Tile = ({ to, count, text }: { to: string; count: number; text: string }) => (
  <Paper variant="outlined" sx={{ flex: '1 1 150px', borderRadius: 1.4, '&:hover': { borderColor: 'primary.main' } }}><ButtonBase component={Link} to={to} sx={{ p: 2, width: '100%', display: 'block', textAlign: 'left', borderRadius: 1 }}>
    <Typography sx={{ fontFamily: headingFont, fontSize: '2.1rem', fontWeight: 600, lineHeight: 1.1, color: count ? 'primary.main' : 'text.secondary' }}>{count}</Typography><Typography color="text.secondary">{text}</Typography>
  </ButtonBase></Paper>
);

export function TaskTable({ tasks, empty, owner, action }: { tasks: Task[]; empty: string; owner?: boolean; action?: (task: Task) => ReactNode }) {
  return <DataTable rows={tasks} rowKey={(t) => t._id} empty={empty} search={(t) => `${t.number ?? ''} ${t.title} ${t.ownerId?.name} ${t.projectId?.code}`} columns={[
    ...(tasks.some((t) => t.number) ? [{ head: 'Number', width: 230, cell: (t: Task) => <Num>{t.number ?? '–'}</Num> }] : []),
    { head: 'Task', cell: (t) => <TextLink to={`/tasks/${t._id}`}>{t.title}</TextLink> },
    ...(owner ? [{ head: 'Person', cell: (t: Task) => t.ownerId?.name }] : []),
    { head: 'Project', width: 110, cell: (t) => t.projectId?.code },
    { head: 'Deadline', width: 130, cell: (t) => showDate(t.deadline) },
    { head: 'Status', width: 210, cell: (t) => <TaskChips task={t} /> },
    ...(action ? [{ head: 'Action', width: 130, cell: action }] : []),
  ]} />;
}

export function MyWork({ senior }: { senior: boolean }) {
  const query = useApi<Data>('/my-work');
  const start = useAction((id: string) => api.post(`/tasks/${id}/start`), 'Task started');
  return (
    <Loaded query={query}>{(d) => (
      <>
        <PageHead title={<span className="flex items-center gap-3"><Lottie name={d.today.status === 'SUBMITTED' ? 'success' : 'building'} size={64} loop={false} />My Work</span>} note={d.today.status === 'SUBMITTED' ? `${showDate(d.today.date)}, today's report is done` : showDate(d.today.date)}>
          <Button component={Link} to="/daily-report" variant="contained" size="large">{d.today.status === 'SUBMITTED' ? 'Open today\'s report' : d.today.status === 'DRAFT' ? 'Finish today\'s report' : 'Start today\'s report'}</Button>
        </PageHead>
        {(senior || d.toReview.length > 0 || d.standards.length > 0) && (
          <Box sx={{ display: 'flex', gap: 2, mb: 2.5, flexWrap: 'wrap' }}>
            <Tile to="/reviews" count={d.toReview.length} text="Drawings to review" />
            {d.standards.length > 0 && <Tile to="/reviews" count={d.standards.length} text="Standards checks" />}
            {senior && <><Tile to="/verify" count={d.toVerify} text="Entries to verify" /><Tile to="/hurdles" count={d.hurdles} text="Open hurdles" /></>}
          </Box>
        )}
        <Section title="Active tasks"><TaskTable tasks={d.activeTasks} empty="You have no active tasks. Start one from the pending list." /></Section>
        <Section title="Pending tasks"><TaskTable tasks={d.pendingTasks} empty="No new tasks are waiting." action={(t) => <Button size="small" variant="outlined" disabled={start.isPending} onClick={() => start.mutate(t._id)}>Start task</Button>} /></Section>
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
