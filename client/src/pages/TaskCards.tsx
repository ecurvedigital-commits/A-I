import { useState, type ReactNode } from 'react';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { alpha, Box, Link as MuiLink, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link } from 'react-router';
import type { ListedTask } from '../api/types';
import { Empty } from '../components/Feedback';
import { showDate } from '../components/format';
import { StatusChip, TaskChips, TokenProgress } from '../components/StatusChip';
import { Num } from '../components/Table';
import { CompleteTask, taskColour, useCanComplete } from './MyWork';

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <Box sx={{ minWidth: 110 }}><Typography color="text.secondary" sx={{ fontSize: '.85rem' }}>{name}</Typography><Box sx={{ overflowWrap: 'anywhere' }}>{children}</Box></Box>
);

/** The people who approved the tokens so far or, before the first approval, the people who can. */
const approvalNames = (t: ListedTask) => {
  const done = [...new Set(t.tokens.flatMap((k) => k.approvedBy?.name ?? []))];
  return done.length ? done.join(', ') : [...new Set(t.tokens.flatMap((k) => k.approvers))].join(' or ');
};

/** The link of the title covers the whole box, so a click anywhere opens the task page. */
function TaskCard({ task: t }: { task: ListedTask }) {
  const canComplete = useCanComplete();
  const colour = taskColour(t);
  const waiting = t.tokens.filter((k) => k.status === 'SUBMITTED').length;
  return (
    <Paper component="article" aria-label={`${t.taskNo ?? ''} ${t.title}`.trim()} variant="outlined" sx={{ borderColor: alpha(colour, 0.35), borderLeft: `6px solid ${colour}`, position: 'relative', overflow: 'hidden' }}>
      <Box sx={{ p: 2.5, backgroundColor: alpha(colour, 0.05), '&:hover': { backgroundColor: alpha(colour, 0.1) } }}>
        <Stack direction="row" sx={{ gap: 1.5, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <Box sx={{ flex: 1, minWidth: 220 }}>
            <Typography component="div" color="text.secondary"><Num>{t.taskNo ?? '–'}</Num>{t.number && <> · <Num>{t.number}</Num></>}</Typography>
            <Typography component="h3" sx={{ fontSize: '1.25rem', overflowWrap: 'anywhere' }}>
              <MuiLink component={Link} to={`/tasks/${t._id}`} underline="hover" sx={{ fontWeight: 600, '&::after': { content: '""', position: 'absolute', inset: 0 } }}>{t.title}</MuiLink>
            </Typography>
          </Box>
          {t.priority && <StatusChip status={t.priority} />}<TaskChips task={t} />{waiting > 0 && <StatusChip status="SUBMITTED" text={`${waiting} waiting for approval`} />}
          {canComplete(t) && <span style={{ position: 'relative', zIndex: 1 }}><CompleteTask task={t}>Mark completed</CompleteTask></span>}
          <ChevronRight aria-hidden sx={{ color: 'text.secondary' }} />
        </Stack>
        <Stack direction="row" sx={{ mt: 2, columnGap: 4, rowGap: 1.5, flexWrap: 'wrap' }}>
          <Fact name="Project">{t.projectId?.code}</Fact>
          <Fact name="Architect">{t.ownerId?.name ?? '–'}</Fact>
          <Fact name="Draftsmen">{t.draftsmanIds?.map((d) => d.name).join(', ') || '–'}</Fact>
          {t.tokens.length > 0 && <Fact name="Approval by">{approvalNames(t) || '–'}</Fact>}
          <Fact name="Due date">{showDate(t.deadline)}</Fact>
          {t.progress.total > 0 && <Box sx={{ flex: '1 1 260px', alignSelf: 'center' }}><TokenProgress progress={t.progress} wide /></Box>}
        </Stack>
      </Box>
    </Paper>
  );
}

/** Every task as a large box. */
export function TaskCards({ tasks, empty }: { tasks: ListedTask[]; empty: string }) {
  const [text, setText] = useState('');
  const words = (t: ListedTask) => [t.taskNo, t.number, t.title, t.projectId?.code, t.ownerId?.name, ...(t.draftsmanIds ?? []).map((d) => d.name), ...t.tokens.flatMap((k) => [k.tokenNo, k.title, k.assignedTo?.name])].join(' ').toLowerCase();
  const shown = text ? tasks.filter((t) => words(t).includes(text.toLowerCase())) : tasks;
  if (!tasks.length) return <Empty>{empty}</Empty>;
  return (
    <>
      {tasks.length > 8 && <TextField label="Search" value={text} onChange={(e) => setText(e.target.value)} sx={{ width: 320, maxWidth: '100%', mb: 2 }} />}
      <Stack sx={{ gap: 2.5 }}>{shown.map((t) => <TaskCard key={t._id} task={t} />)}</Stack>
      {!shown.length && <Empty>Nothing matches your search.</Empty>}
    </>
  );
}
