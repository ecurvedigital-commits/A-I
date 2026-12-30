import { shortTokenNo } from '@pims/shared';
import { useState } from 'react';
import { Button, List, ListItem, ListItemButton, ListItemText, TextField, Typography } from '@mui/material';
import { useNavigate } from 'react-router';
import { api } from '../api/client';
import type { Entry, Inbox as InboxData, Item, ProjectRef } from '../api/types';
import { CreateInProject } from '../components/CreateInProject';
import { Confirm, Empty, Loaded } from '../components/Feedback';
import { label, showDate, showHours, showTime, today } from '../components/format';
import { PageHead, Section } from '../components/Page';
import { StatusChip } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { useAction, useApi } from '../hooks/data';
import { Amendments } from './DailyReport';
import { NewItem } from './Projects';

export function VerifyQueue() {
  return (
    <><PageHead title="Verify entries" note="New register entries by other people. Open an entry to verify, correct or return it." />
      <Section title="Waiting"><Loaded query={useApi<Item[]>('/register-items/verification-queue')}>{(rows) => <DataTable rows={rows} rowKey={(i) => i._id} empty="No entries are waiting." columns={[
        { head: 'Number', width: 190, cell: (i) => <TextLink to={`/items/${i._id}`}><Num>{i.number}</Num></TextLink> }, { head: 'Title', cell: (i) => i.title }, { head: 'Project', cell: (i) => (i.projectId as ProjectRef).code }, { head: 'Type', cell: (i) => label(i.itemType) }, { head: 'Entered by', cell: (i) => i.createdBy?.name }, { head: 'Entered', cell: (i) => showTime(i.createdAt) },
      ]} />}</Loaded></Section></>
  );
}
export function AllRegisters() {
  return (
    <><PageHead title="Registers" note="Register entries in all your projects, newest first."><CreateInProject text="New entry" right="canCreateRegister">{(p, close) => <NewItem project={p} onClose={close} />}</CreateInProject></PageHead>
      <Section title="All entries"><Loaded query={useApi<Item[]>('/register-items')}>{(rows) => <DataTable rows={rows} rowKey={(i) => i._id} empty="There are no register entries yet." search={(i) => `${i.number} ${i.title} ${i.createdBy?.name}`} columns={[
        { head: 'Number', width: 190, cell: (i) => <TextLink to={`/items/${i._id}`}><Num>{i.number}</Num></TextLink> }, { head: 'Title', cell: (i) => i.title }, { head: 'Entered by', cell: (i) => i.createdBy?.name },
        { head: 'Rev.', width: 60, cell: (i) => i.revision?.revisionLabel }, { head: 'Entry', width: 120, cell: (i) => <StatusChip status={i.entryStatus} /> }, { head: 'Issue status', width: 170, cell: (i) => i.revision && <StatusChip status={i.revision.issueStatus} /> },
      ]} />}</Loaded></Section></>
  );
}
export function Hurdles() {
  const [entry, setEntry] = useState<Entry | null>(null);
  const resolve = useAction((response: string) => api.post(`/reports/entries/${entry!._id}/resolve-hurdle`, { response }), 'Hurdle resolved', () => setEntry(null));
  return (
    <><PageHead title="Hurdles" note="Problems reported in your projects, oldest first." />
      <Section title="Open hurdles"><Loaded query={useApi<Entry[]>('/reports/hurdles')}>{(rows) => <DataTable rows={rows} rowKey={(e) => e._id} empty="There are no open hurdles." columns={[
        { head: 'Reported', width: 120, cell: (e) => showDate(e.date) }, { head: 'Person', cell: (e) => e.user?.name }, { head: 'Task', cell: (e) => <><TextLink to={`/tasks/${e.taskId._id}`}>{e.taskId.title}</TextLink> {e.taskId.projectId?.code}</> },
        { head: 'Hurdle', cell: (e) => e.hurdle }, { head: 'Outcome', width: 120, cell: (e) => <StatusChip status={e.outcome} /> }, { head: 'Action', width: 110, cell: (e) => <Button size="small" variant="contained" onClick={() => setEntry(e)}>Resolve</Button> },
      ]} />}</Loaded></Section>
      <Confirm open={!!entry} title="Resolve this hurdle" text={entry?.hurdle} input={`Answer to ${entry?.user?.name ?? 'the employee'}`} action="Resolve hurdle" busy={resolve.isPending} onClose={() => setEntry(null)} onConfirm={(r) => resolve.mutate(r)} /></>
  );
}
export function TeamReport() {
  const [date, setDate] = useState(today());
  return (
    <><PageHead title="Team reports" note="Submitted daily reports in your projects."><TextField type="date" label="Date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} /></PageHead>
      <Section title={showDate(date)}><Loaded query={useApi<Entry[]>(`/reports/team?date=${date}`)}>{(rows) => <DataTable rows={rows} rowKey={(e) => e._id} empty="No reports have been submitted for this day." columns={[
        { head: 'Person', cell: (e) => e.user?.name }, { head: 'Work', cell: (e) => <><TextLink to={`/tasks/${e.taskId._id}`}>{e.taskId.title}</TextLink> {e.registerItemId && <div><Num>{e.registerItemId.number}</Num></div>}</> },
        { head: 'Description', cell: (e) => <>{e.description}{e.hurdle && <Typography variant="body2" color="error.main">Hurdle: {e.hurdle}</Typography>}<Amendments entry={e} /></> }, { head: 'Outcome', width: 120, cell: (e) => <StatusChip status={e.outcome} /> }, { head: 'Hours', width: 80, align: 'right', cell: (e) => showHours(e.hours) },
      ]} />}</Loaded></Section></>
  );
}
export function Inbox() {
  const go = useNavigate();
  const read = useAction((id: string) => api.post(`/notifications/${id}/read`));
  const all = useAction(() => api.post('/notifications/read-all'), 'All marked as read');
  return (
    <Loaded query={useApi<InboxData>('/notifications')}>{(d) => (
      <><PageHead title="Inbox" note={d.unread ? `${d.unread} unread` : 'Everything is read.'}>{d.unread > 0 && <Button variant="outlined" onClick={() => all.mutate()}>Mark all as read</Button>}</PageHead>
        <Section title="Messages">{!d.items.length && <Empty>You have no messages.</Empty>}<List disablePadding>{d.items.map((n) => (
          <ListItem key={n._id} divider disablePadding><ListItemButton onClick={() => { if (!n.readAt) read.mutate(n._id); if (n.link) go(n.link); }}><ListItemText primary={shortTokenNo(n.message)} secondary={`${n.readAt ? '' : 'Unread, '}${showTime(n.createdAt)}`} slotProps={{ primary: { sx: { fontWeight: n.readAt ? 400 : 700 } } }} /></ListItemButton></ListItem>))}</List></Section></>
    )}</Loaded>
  );
}
