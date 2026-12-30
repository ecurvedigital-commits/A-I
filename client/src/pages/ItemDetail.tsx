import { useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useNavigate, useParams } from 'react-router';
import { api } from '../api/client';
import type { ItemDetail as Detail, Task } from '../api/types';
import { Confirm, Loaded } from '../components/Feedback';
import { FileBrowser } from '../components/FileBrowser';
import { label, showSize, showTime } from '../components/format';
import { CopyButton, Facts, FormDialog, PageHead, Section } from '../components/Page';
import { StatusChip } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { useAction, useApi, useDelete, useIsAdmin, useMe, useMembers } from '../hooks/data';
import { EditItem } from './Projects';

type DialogName = 'file' | 'submit' | 'verify' | 'return' | 'cancel' | 'approve' | 'edit' | 'revision' | 'link' | 'delete';

export function ItemDetail() {
  const { id } = useParams();
  const me = useMe().data!.user;
  const admin = me.role === 'ADMIN';
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const close = () => setDialog(null);
  const act = useAction(({ url, body }: { url: string; body?: object }) => api.post(url, body), 'Saved', close);
  const unlink = useAction((fileId: string) => api.delete(`/register-items/${id}/files/${fileId}`), 'Link removed. The file was not touched.');
  const base = `/register-items/${id}`;
  const go = useNavigate();
  const entry = useApi<Detail>(base);
  const remove = useDelete(id!, () => api.delete(base), 'Entry deleted', () => go(`/projects/${entry.data?.project._id}`));

  return (
    <Loaded query={entry}>{(item) => {
      const rev = item.revisions[0];
      const open = item.entryStatus === 'PROVISIONAL' || item.entryStatus === 'RETURNED';
      const mine = item.createdBy._id === me.id;
      const live = item.entryStatus !== 'CANCELLED';
      // The report line goes to the person who submits, so an administrator needs an own task for it.
      const hasTask = item.tasks.some((t) => (t.ownerId?._id === me.id || t.draftsmanIds?.includes(me.id)) && t.status !== 'COMPLETED');
      const canSend = item.can.work && (!admin || hasTask) && live && item.entryStatus !== 'RETURNED' && (rev.issueStatus === 'IN_PRODUCTION' || rev.issueStatus === 'CORRECTION_REQUIRED');
      return (
        <>
          <PageHead title={<Num>{item.number}</Num>} note={<>{item.title}, <TextLink to={`/projects/${item.project._id}`}>{item.project.code} {item.project.name}</TextLink></>}>
            <CopyButton text={item.number} label="Copy Number" variant="contained" />
          </PageHead>
          {item.entryStatus === 'RETURNED' && <Alert severity="error" sx={{ mb: 2 }}>Returned: {item.statusReason}</Alert>}
          {item.entryStatus === 'CANCELLED' && <Alert severity="info" sx={{ mb: 2 }}>Cancelled: {item.statusReason}. This number is never used again.</Alert>}
          <Section title="Status and next step" action={<Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {live && item.can.work && rev.issueStatus === 'PLANNED' && <Button variant="contained" loading={act.isPending} onClick={() => act.mutate({ url: `/revisions/${rev._id}/start-work` })}>Start work</Button>}
            {canSend && <Button variant="contained" onClick={() => setDialog('submit')}>Submit for review</Button>}
            {item.entryStatus === 'RETURNED' && item.can.resubmit && <Button variant="contained" loading={act.isPending} onClick={() => act.mutate({ url: `${base}/resubmit` })}>Send entry again</Button>}
            {item.entryStatus === 'PROVISIONAL' && item.can.verify && <><Button variant="outlined" color="error" onClick={() => setDialog('return')}>Return entry</Button><Button variant="contained" onClick={() => setDialog('verify')}>Verify entry</Button></>}
            {live && item.can.approve && rev.issueStatus === 'CHECKED' && <Button variant="contained" onClick={() => setDialog('approve')}>Approve for issue</Button>}
            {item.entryStatus === 'VERIFIED' && item.can.work && rev.issueStatus === 'ISSUED' && <Button variant="contained" onClick={() => setDialog('revision')}>New revision</Button>}
            {open && (mine || item.can.verify) && <Button variant="outlined" onClick={() => setDialog('edit')}>Correct entry</Button>}
            {live && ((mine && open) || item.can.verify) && rev.issueStatus !== 'ISSUED' && rev.issueStatus !== 'UNDER_REVIEW' && <Button color="error" onClick={() => setDialog('cancel')}>Cancel entry</Button>}
            {item.can.remove && <Button color="error" onClick={() => setDialog('delete')}>Delete entry</Button>}
          </Stack>}>
            <Facts items={[
              ['Register entry', <StatusChip status={item.entryStatus} />], [`Issue status ${rev.revisionLabel}`, <StatusChip status={rev.issueStatus} />], ['Correction rounds', rev.rciCount],
              ['Save folder', <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}><Num>{item.saveFolder}</Num><CopyButton text={item.saveFolder} label="Copy path" /></Stack>],
              ['Type', label(item.itemType)], ['Entered by', `${item.createdBy.name}, ${showTime(item.createdAt)}`], ...(item.verifiedBy ? [['Verified by', item.verifiedBy.name] as [string, string]] : []),
            ]} />
          </Section>

          <Section title="Files" action={live && item.can.work && rev.issueStatus !== 'ISSUED' && <Button variant="outlined" onClick={() => setDialog('file')}>Link file</Button>}>
            {item.files.some((f) => f.state === 'MISSING') && <Alert severity="error" sx={{ mb: 1 }}>A linked file is missing. It may have been moved or renamed.</Alert>}
            {item.files.some((f) => f.state === 'UNAVAILABLE') && <Alert severity="error" sx={{ mb: 1 }}>The file server cannot be reached, so the files could not be checked.</Alert>}
            <DataTable rows={item.files} rowKey={(f) => f._id} empty="No file is linked. Save your file with this number in the save folder, then link it here." columns={[
              { head: 'File', cell: (f) => <><Num>{f.path}</Num>{f.sheetId && ` (sheet ${f.sheetId})`}{!f.nameMatches && <Typography variant="body2" color="warning.main">The file name does not start with {item.number}</Typography>}</> },
              { head: 'Size', width: 90, cell: (f) => showSize(f.size) }, { head: 'State', width: 190, cell: (f) => <StatusChip status={f.state} text={{ OK: 'Unchanged', CHANGED: 'Changed since linking', MISSING: 'Missing', UNAVAILABLE: 'Not reachable' }[f.state]} /> },
              { head: 'Actions', width: 300, cell: (f) => <Stack direction="row" sx={{ gap: 1 }}><CopyButton text={f.networkPath} label="Copy path" />
                {item.can.work && f.state === 'CHANGED' && <Button size="small" onClick={() => act.mutate({ url: `${base}/files`, body: { path: f.path, sheetId: f.sheetId } })}>Update</Button>}
                {item.can.work && item.entryStatus !== 'VERIFIED' && live && <Button size="small" color="error" onClick={() => unlink.mutate(f._id)}>Unlink</Button>}</Stack> },
            ]} />
          </Section>

          <Section title="Reviews"><DataTable rows={item.reviews} rowKey={(r) => r._id} empty="Not sent for review yet." columns={[
            { head: 'Cycle', cell: (r) => <TextLink to={`/reviews/${r._id}`}>Cycle {r.cycleNo}, {item.revisions.find((x) => x._id === String(r.revisionId))?.revisionLabel}</TextLink> },
            { head: 'Sent by', cell: (r) => `${r.submittedBy.name}, ${showTime(r.createdAt)}` }, { head: 'Reviewer', cell: (r) => r.reviewerId.name }, { head: 'Result', cell: (r) => <StatusChip status={r.outcome} text={r.outcome === 'OPEN' ? 'Under review' : undefined} /> },
          ]} /></Section>
          <Section title="Tasks" action={item.can.work && live && <Button variant="outlined" onClick={() => setDialog('link')}>{admin ? 'Link to a task' : 'Link to my task'}</Button>}><DataTable rows={item.tasks} rowKey={(t) => t._id} empty="Not linked to a task yet. A task is needed to report hours and submit for review." columns={[
            { head: 'Task', cell: (t) => <TextLink to={`/tasks/${t._id}`}>{t.title}</TextLink> }, { head: 'Person', cell: (t) => t.ownerId?.name }, { head: 'Status', width: 140, cell: (t) => <StatusChip status={t.status} /> },
          ]} /></Section>
          {(item.numbers.length > 1 || item.revisions.length > 1) && <Section title="History">
            <DataTable rows={item.numbers} rowKey={(n) => n._id} empty="" columns={[{ head: 'Number', cell: (n) => <Num>{n.number}</Num> }, { head: 'Given', cell: (n) => showTime(n.createdAt) }, { head: 'Status', cell: (n) => <StatusChip status={n.status} /> }]} />
            {item.revisions.length > 1 && <DataTable rows={item.revisions} rowKey={(r) => r._id} empty="" columns={[{ head: 'Revision', cell: (r) => r.revisionLabel }, { head: 'Started', cell: (r) => showTime(r.createdAt) }, { head: 'Issue status', cell: (r) => <StatusChip status={r.issueStatus} /> }]} />}
          </Section>}

          {dialog === 'file' && <Dialog open onClose={close} fullWidth maxWidth="md"><DialogTitle>Link a file</DialogTitle><DialogContent>
            <Typography color="text.secondary" sx={{ mb: 1 }}>Only the location is saved. The file is not moved or changed.</Typography>
            <FileBrowser projectId={item.project._id} onPick={(path) => act.mutate({ url: `${base}/files`, body: { path } })} /></DialogContent><DialogActions><Button onClick={close}>Go back</Button></DialogActions></Dialog>}
          {dialog === 'submit' && <SubmitReview item={item} me={me.id} onClose={close} />}
          {dialog === 'edit' && <EditItem item={item} onClose={close} />}
          {dialog === 'link' && <LinkTask item={item} onClose={close} />}
          {dialog === 'verify' && <Verify item={item} busy={act.isPending} onClose={close} onVerify={() => act.mutate({ url: `${base}/verify`, body: { fileConsistencyConfirmed: true } })} />}
          <Confirm open={dialog === 'return'} title="Return this entry" input="What must be corrected?" action="Return entry" danger busy={act.isPending} onClose={close} onConfirm={(reason) => act.mutate({ url: `${base}/return`, body: { reason } })} />
          <Confirm open={dialog === 'cancel'} title={`Cancel ${item.number}?`} text="This is final. The number is never used again." input="Reason" action="Cancel entry" danger busy={act.isPending} onClose={close} onConfirm={(reason) => act.mutate({ url: `${base}/cancel`, body: { reason } })} />
          <Confirm open={dialog === 'delete'} title={`Delete ${item.number}?`} text="This cannot be undone. The file on the server stays, and the number is never used again." action="Delete entry" danger busy={remove.isPending} onClose={close} onConfirm={() => remove.mutate()} />
          <Confirm open={dialog === 'approve'} title="Approve for issue?" text={`${item.number} ${rev.revisionLabel} can then be put on a transmittal.`} action="Approve for issue" busy={act.isPending} onClose={close} onConfirm={() => act.mutate({ url: `/revisions/${rev._id}/approve-issue` })} />
          <Confirm open={dialog === 'revision'} title="Start a new revision?" text={`${rev.revisionLabel} is issued and stays as it is. Changes are made in the new revision.`} action="New revision" busy={act.isPending} onClose={close} onConfirm={() => act.mutate({ url: `${base}/revisions` })} />
        </>
      );
    }}</Loaded>
  );
}

function Verify({ item, busy, onClose, onVerify }: { item: Detail; busy: boolean; onClose: () => void; onVerify: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <FormDialog title={`Verify ${item.number}`} onClose={onClose} busy={busy} action="Verify entry" onSubmit={() => sure && onVerify()}>
      {!item.files.length && <Alert severity="warning">No file is linked yet, so this entry cannot be verified.</Alert>}
      {item.files.map((f) => <Typography key={f._id}><Num>{f.path}</Num>{!f.nameMatches && ' (file name is different from the number)'}</Typography>)}
      <FormControlLabel control={<Checkbox checked={sure} onChange={(e) => setSure(e.target.checked)} />} label="I have checked that the number, the title and the files belong together." />
    </FormDialog>
  );
}
function LinkTask({ item, onClose }: { item: Detail; onClose: () => void }) {
  const [task, setTask] = useState('');
  const admin = useIsAdmin();
  const tasks = (useApi<Task[]>(admin ? `/tasks?projectId=${item.project._id}` : '/tasks/mine').data ?? []).filter((t) => t.projectId._id === item.project._id && t.status !== 'COMPLETED' && !item.tasks.some((x) => x._id === t._id));
  const save = useAction(() => api.post(`/tasks/${task}/link-item`, { registerItemId: item._id }), 'Linked', onClose);
  return (
    <FormDialog title={admin ? 'Link to a task' : 'Link to my task'} onClose={onClose} busy={save.isPending} action="Link" onSubmit={() => task && save.mutate()}>
      {tasks.length ? <TextField select label={admin ? 'Task' : 'My task'} value={task} onChange={(e) => setTask(e.target.value)}>{tasks.map((t) => <MenuItem key={t._id} value={t._id}>{t.title}{admin && ` (${t.ownerId.name})`}</MenuItem>)}</TextField> : <Alert severity="info">{admin ? 'There is no other open task in this project. Assign one on the Tasks page.' : 'You have no other open task in this project. Ask the Senior Architect to assign one.'}</Alert>}
    </FormDialog>
  );
}
function SubmitReview({ item, me, onClose }: { item: Detail; me: string; onClose: () => void }) {
  const go = useNavigate();
  const [path, setPath] = useState(item.files.find((f) => f.path.toLowerCase().endsWith('.pdf') && f.state !== 'MISSING')?.path ?? '');
  const [reviewerId, setReviewer] = useState('');
  const tasks = item.tasks.filter((t) => (t.ownerId?._id === me || t.draftsmanIds?.includes(me!)) && t.status !== 'COMPLETED');
  const [taskId, setTask] = useState(tasks.length === 1 ? tasks[0]._id : '');
  const reviewers = useMembers(item.project._id).filter((m) => m.active && m.flags.canReview && m.userId !== me);
  const send = useAction(() => api.post<{ reviewId: string }>(`/revisions/${item.revisions[0]._id}/submit`, { path, reviewerId, taskId }), 'Submitted for review. A line was added to your daily report.', (r) => go(`/reviews/${r.reviewId}`));
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md"><DialogTitle>Submit {item.number} for review</DialogTitle>
      <DialogContent><Stack sx={{ gap: 2, pt: 1 }}>
        {!tasks.length && <Alert severity="warning">This item is not in any of your open tasks. Link it to a task first.</Alert>}
        <TextField select label="Reviewer" value={reviewerId} onChange={(e) => setReviewer(e.target.value)} helperText={reviewers.length ? '' : 'No reviewer is set up for this project. Ask the administrator.'}>{reviewers.map((m) => <MenuItem key={m.userId} value={m.userId}>{m.name}</MenuItem>)}</TextField>
        {tasks.length > 1 && <TextField select label="Task" value={taskId} onChange={(e) => setTask(e.target.value)}>{tasks.map((t) => <MenuItem key={t._id} value={t._id}>{t.title}</MenuItem>)}</TextField>}
        {path ? <Alert severity="success" icon={false} action={<Button color="inherit" onClick={() => setPath('')}>Choose another</Button>}>PDF: <Num>{path}</Num></Alert>
          : <><Typography>Choose the PDF to review:</Typography><FileBrowser projectId={item.project._id} pdfOnly onPick={setPath} /></>}
      </Stack></DialogContent>
      <DialogActions><Button onClick={onClose}>Go back</Button><Button variant="contained" loading={send.isPending} disabled={!path || !reviewerId || !taskId} onClick={() => send.mutate()}>Submit for review</Button></DialogActions>
    </Dialog>
  );
}
