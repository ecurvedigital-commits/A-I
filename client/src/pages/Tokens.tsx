import { useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { isApprovedToken, shortTokenNo } from '@pims/shared';
import { api } from '../api/client';
import type { MyToken, Named, ProjectToken, TaskDetail, Token, TokenBase, TokenColumn } from '../api/types';
import { EditColumns } from '../components/ColumnsDialog';
import { Confirm, Empty, Loaded } from '../components/Feedback';
import { showDate, showTime } from '../components/format';
import { PageHead, Section } from '../components/Page';
import { StatusChip, TaskChips, TokenProgress } from '../components/StatusChip';
import { DataTable, Num, TextLink, type Column } from '../components/Table';
import { WorkCard, WorkDone, WorkForm } from '../components/WorkDone';
import { useAction, useApi, useCodes, useMe, useTokenColumns } from '../hooks/data';
import { EditTokens, TokenSheet } from './TokenSheet';

/** Options are shown by name. A code that is no longer in the list is shown as it is. */
function useNames() {
  const codes = useCodes();
  return (type: string, code?: string) => codes.find((c) => c.type === type && c.code === code)?.label ?? code;
}
/** Description with everything a person needs to know about the token below it. */
function TokenText({ token: t, work }: { token: TokenBase; work: boolean }) {
  return (
    <Box sx={{ minWidth: 140 }}><strong style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t.title}</strong>
      {t.description && <Typography color="text.secondary" sx={{ whiteSpace: 'pre-wrap', fontSize: '.95em' }}>{t.description}</Typography>}
      <TokenNotes token={t} work={work} />
    </Box>
  );
}
/** Why it came back, and what was done. Shown even when there is no description column. */
const TokenNotes = ({ token: t, work }: { token: TokenBase; work: boolean }) => (
  <>
    {t.reworkComment && !isApprovedToken(t.status) && <Typography color="error" sx={{ whiteSpace: 'pre-wrap', fontSize: '.95em' }}>Rework: {t.reworkComment}</Typography>}
    {work && <WorkDone token={t} />}
  </>
);
type Listed = TokenBase & { taskId?: MyToken['taskId']; assignedTo?: Named | null };
/** The same columns as in the token sheet and in the same order, for every list of tokens. "work" leaves out what was done, for a list that shows it on its own. */
function useColumns(leaveOut: string[]): Column<Listed>[] {
  const work = !leaveOut.includes('work');
  const name = useNames();
  const cells: Record<string, Omit<Column<Listed>, 'head'>> = {
    tokenNo: { width: 120, cell: (t) => <Num>{shortTokenNo(t.tokenNo)}</Num> },
    projectId: { width: 80, cell: (t) => t.taskId?.projectId?.code },
    taskId: { width: 110, cell: (t) => <TextLink to={`/tasks/${t.taskId?._id}`}>{t.taskId?.title}</TextLink> },
    domainCode: { width: 70, cell: (t) => t.domainCode || '–' },
    disciplineCode: { width: 80, cell: (t) => t.disciplineCode || '–' },
    deliverableCode: { width: 95, cell: (t) => name('DELIVERABLE', t.deliverableCode) || '–' },
    tokenType: { width: 95, cell: (t) => name('TOKEN_TYPE', t.tokenType) || '–' },
    title: { cell: (t) => <TokenText token={t} work={work} /> },
    assignedTo: { width: 100, cell: (t) => t.assignedTo?.name ?? '–' },
    dueDate: { width: 95, cell: (t) => showDate(t.dueDate) },
    priority: { width: 85, cell: (t) => t.priority ? <StatusChip status={t.priority} text={name('TOKEN_PRIORITY', t.priority)} /> : '–' },
  };
  const own = (c: TokenColumn): Omit<Column<Listed>, 'head'> => ({ width: 100, cell: (t) => {
    const value = t.custom?.[c.key];
    return !value ? '–' : c.kind === 'LIST' ? name(c.list, value) : c.kind === 'DATE' ? showDate(value) : <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{value}</span>;
  } });
  const columns = (useTokenColumns() ?? []).filter((c) => c.active && !leaveOut.includes(c.key));
  const described = columns.some((c) => c.key === 'title');
  return [...columns.map((c) => ({ id: c.key, head: c.name, ...(cells[c.key] ?? own(c)) })), { id: 'status', head: 'Status', width: described || !work ? 105 : 180, cell: (t) => <><TaskChips task={t} />{!described && <TokenNotes token={t} work={work} />}</> }];
}
/** Who approved the token, or who can approve it. */
function ApprovalText({ token: t }: { token: Pick<Token, 'status' | 'approvedBy' | 'approvedAt' | 'approvers'> }) {
  const done = isApprovedToken(t.status);
  const waiting = t.status === 'SUBMITTED';
  return (
    <>
      {done ? <strong>{t.approvedBy?.name ?? 'Unknown'}</strong> : t.approvers.join(' or ') || '–'}
      <Typography color={waiting ? 'warning.main' : 'text.secondary'} sx={{ fontSize: '.85rem' }}>{done ? `Approved ${showTime(t.approvedAt)}` : waiting ? 'Waiting for approval' : 'Not submitted yet'}</Typography>
    </>
  );
}
type Steps = { _id: string; status: string; can: { start: boolean; submit: boolean; complete: boolean } };
const useStep = (onDone?: () => void) => useAction(({ id, step, reason }: { id: string; step: string; reason?: string }) => api.post(`/tokens/${id}/${step}`, { reason }), 'Saved', onDone);
function OwnSteps({ token: t, act }: { token: Steps; act: ReturnType<typeof useStep> }) {
  return (
    <>
      {t.can.start && <Button size="small" variant="outlined" disabled={act.isPending} onClick={() => act.mutate({ id: t._id, step: 'start' })}>{t.status === 'REWORK' ? 'Start rework' : 'Start'}</Button>}
      {t.can.submit && <Button size="small" variant="contained" disabled={act.isPending} onClick={() => act.mutate({ id: t._id, step: 'submit' })}>Submit</Button>}
      {t.can.complete && <Button size="small" variant="contained" color="success" disabled={act.isPending} onClick={() => act.mutate({ id: t._id, step: 'complete' })} sx={{ whiteSpace: 'nowrap' }}>Mark completed</Button>}
    </>
  );
}
type Decidable = { _id: string; tokenNo: string; can: { decide: boolean } };
function DecideSteps({ token: t, act, onRework }: { token: Decidable; act: ReturnType<typeof useStep>; onRework: () => void }) {
  return t.can.decide && <><Button size="small" variant="contained" disabled={act.isPending} onClick={() => act.mutate({ id: t._id, step: 'approve' })}>Approve</Button><Button size="small" variant="outlined" color="error" onClick={onRework}>Rework</Button></>;
}
function AskRework({ token, act, onClose }: { token?: Decidable | null; act: ReturnType<typeof useStep>; onClose: () => void }) {
  return <Confirm open={Boolean(token)} title={`Send ${shortTokenNo(token?.tokenNo ?? '')} back for rework`} input="What needs to be changed?" action="Ask for rework" danger busy={act.isPending} onClose={onClose} onConfirm={(reason) => act.mutate({ id: token!._id, step: 'rework', reason })} />;
}

// --- On the task page ---
export function TaskTokens({ task }: { task: TaskDetail }) {
  const columns = useColumns(['projectId', 'taskId']);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Token[] | null>(null);
  const editable = task.tokens.filter((t) => t.can.edit);
  const [asking, setAsking] = useState<{ kind: 'rework' | 'delete'; token: Token } | null>(null);
  const close = () => setAsking(null);
  const act = useStep(close);
  const remove = useAction((id: string) => api.delete(`/tokens/${id}`), 'Token deleted', close);
  return (
    <Section title="Tokens" action={<>{editable.length > 1 && <Button variant="outlined" onClick={() => setEditing(editable)}>Edit all</Button>}{task.can.addToken && <Button variant="contained" onClick={() => setAdding(true)}>+ Add Token</Button>}</>}>
      {task.tokens.length > 0 && <Box sx={{ mb: 2 }}><TokenProgress progress={task.progress} wide /></Box>}
      <DataTable grid rows={task.tokens} rowKey={(t) => t._id} empty="This task has no tokens yet." columns={[
        ...columns,
        { head: 'Approval by', width: 130, cell: (t) => <ApprovalText token={t} /> },
        { head: 'Actions', width: 160, cell: (t) => (
          <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>
            <OwnSteps token={t} act={act} />
            <DecideSteps token={t} act={act} onRework={() => setAsking({ kind: 'rework', token: t })} />
            {t.can.edit && <Button size="small" onClick={() => setEditing([t])}>Edit</Button>}{t.can.remove && <Button size="small" color="error" onClick={() => setAsking({ kind: 'delete', token: t })}>Delete</Button>}
          </Stack>) },
      ]} />
      {adding && <TokenSheet task={task} onClose={() => setAdding(false)} />}
      {editing && <EditTokens tokens={editing.map((t) => ({ ...t, task }))} onClose={() => setEditing(null)} />}
      <AskRework token={asking?.kind === 'rework' ? asking.token : null} act={act} onClose={close} />
      <Confirm open={asking?.kind === 'delete'} title={`Delete ${shortTokenNo(asking?.token.tokenNo ?? '')}?`} text="This cannot be undone. The number is not used again." action="Delete token" danger busy={remove.isPending} onClose={close} onConfirm={() => remove.mutate(asking!.token._id)} />
    </Section>
  );
}
// --- Tokens page ---
function ProjectTokens() {
  const columns = useColumns([]);
  const [assigning, setAssigning] = useState(false);
  const [editing, setEditing] = useState<ProjectToken | null>(null);
  const [rework, setRework] = useState<ProjectToken | null>(null);
  const close = () => setRework(null);
  const act = useStep(close);
  const table = (rows: ProjectToken[], empty: string) => (
    <DataTable grid rows={rows} rowKey={(t) => t._id} empty={empty} search={(t) => `${t.tokenNo} ${t.title} ${t.assignedTo?.name} ${t.taskId?.title} ${t.taskId?.projectId?.code}`} columns={[
      ...columns,
      { head: 'Action', width: 150, cell: (t) => <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}><OwnSteps token={t} act={act} /><DecideSteps token={t} act={act} onRework={() => setRework(t)} />{t.can.edit && t.taskId && <Button size="small" onClick={() => setEditing(t)}>Edit</Button>}</Stack> },
    ]} />
  );
  return (
    <>
      <PageHead title="Tokens" note="Assign work in your projects, and approve it when it is done."><EditColumns /><Button variant="contained" onClick={() => setAssigning(true)}>+ Assign token</Button></PageHead>
      {assigning && <TokenSheet onClose={() => setAssigning(false)} />}
      {editing && <EditTokens tokens={[{ ...editing, task: editing.taskId }]} onClose={() => setEditing(null)} />}
      <Loaded query={useApi<ProjectToken[]>('/tokens')}>{(rows) => (
        <>
          <Section title="Waiting for approval">{table(rows.filter((t) => t.status === 'SUBMITTED'), 'Nothing is waiting for approval.')}</Section>
          <Section title="In work">{table(rows.filter((t) => t.status !== 'SUBMITTED' && !isApprovedToken(t.status)), 'No open tokens.')}</Section>
          <Section title="Approved">{table(rows.filter((t) => t.status === 'APPROVED'), 'No approved tokens.')}</Section>
          <Section title="Completed">{table(rows.filter((t) => t.status === 'COMPLETED'), 'No completed tokens yet.')}</Section>
        </>
      )}</Loaded>
      <AskRework token={rework} act={act} onClose={close} />
    </>
  );
}
export function TokensPage() {
  return useMe().data?.user.role === 'DRAFTSMAN' ? <MyTokens /> : <ProjectTokens />;
}
/** Tokens of a draftsman after the approval: first to describe, then completed. */
function ApprovedWork({ tokens, columns }: { tokens: MyToken[]; columns: Column<Listed>[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const approved = tokens.filter((t) => t.status === 'APPROVED');
  const completed = tokens.filter((t) => t.status === 'COMPLETED');
  const open = completed.find((t) => t._id === editing); // the current one, with pictures that were just added
  return (
    <>
      <Section title="Approved work">
        {approved.length ? <Stack sx={{ gap: 2 }}><Typography color="text.secondary">Write down what you did, add images of it, and mark it completed.</Typography>{approved.map((t) => <WorkCard key={t._id} token={t} details={[...columns.filter((c) => !['tokenNo', 'projectId', 'title', 'status'].includes(c.id!)).map((c) => ({ name: c.head, value: c.cell(t) })), { name: 'Approval by', value: <ApprovalText token={t} /> }]} />)}</Stack> : <Empty>Approved tokens appear here, so you can describe your work.</Empty>}
      </Section>
      <Section title="Completed work">
        <DataTable grid rows={completed} rowKey={(t) => t._id} empty="No completed tokens yet." search={(t) => `${t.tokenNo} ${t.title} ${t.workNote ?? ''} ${t.taskId?.projectId?.code}`} columns={[...columns, { head: 'Approval by', width: 130, cell: (t) => <ApprovalText token={t} /> }, { head: 'Work done', width: 230, cell: (t) => (t.workNote || t.images?.length ? <WorkDone token={t} size={72} /> : '–') }, { head: 'Action', width: 100, cell: (t) => <Button size="small" onClick={() => setEditing(t._id)}>Edit work</Button> }]} />
      </Section>
      {open && (
        <Dialog open onClose={() => setEditing(null)} fullWidth maxWidth="sm" aria-labelledby="edit-work">
          <DialogTitle id="edit-work">{open.title}</DialogTitle><DialogContent><Box sx={{ pt: 1 }}><WorkForm token={open} onDone={() => setEditing(null)} /></Box></DialogContent>
          <DialogActions><Button onClick={() => setEditing(null)}>Close</Button></DialogActions>
        </Dialog>)}
    </>
  );
}
function MyTokens() {
  const columns = useColumns(['taskId', 'assignedTo', 'work']);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<MyToken | null>(null);
  const act = useStep();
  const table = (rows: MyToken[], empty: string) => (
    <DataTable grid rows={rows} rowKey={(t) => t._id} empty={empty} search={(t) => `${t.tokenNo} ${t.title} ${t.taskId?.projectId?.code}`} columns={[
      ...columns, { head: 'Approval by', width: 130, cell: (t) => <ApprovalText token={t} /> }, { head: 'Action', width: 130, cell: (t) => <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}><OwnSteps token={t} act={act} />{t.can.edit && <Button size="small" variant="outlined" onClick={() => setEditing(t)}>Edit</Button>}</Stack> },
    ]} />
  );
  return (
    <>
      <PageHead title="My Tokens" note="Add your work as a token. It goes to the Architect for approval. After that, describe your work here."><Button variant="contained" onClick={() => setAdding(true)}>+ Add Token</Button></PageHead>
      {adding && <TokenSheet onClose={() => setAdding(false)} />}
      {editing && <EditTokens tokens={[{ ...editing, assignedTo: null, task: editing.taskId }]} onClose={() => setEditing(null)} />}
      <Loaded query={useApi<MyToken[]>('/tokens/mine')}>{(rows) => (
        <>
          <Section title="To do">{table(rows.filter((t) => t.can.start || t.can.submit), 'You have no open tokens.')}</Section>
          <Section title="Waiting for approval">{table(rows.filter((t) => t.status === 'SUBMITTED'), 'Nothing is waiting for approval.')}</Section>
          <ApprovedWork tokens={rows} columns={columns} />
        </>
      )}</Loaded>
    </>
  );
}
