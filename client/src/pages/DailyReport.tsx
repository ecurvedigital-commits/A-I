import { useState } from 'react';
import { Alert, Box, Button, Collapse, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import type { z } from 'zod';
import { amendEntrySchema, checkEntry, updateEntrySchema } from '@pims/shared';
import { api } from '../api/client';
import type { Entry, Report, ReportTask } from '../api/types';
import { Confirm, Loaded } from '../components/Feedback';
import { DateInput, enumOptions, NumberInput, SelectInput, TextInput } from '../components/fields';
import { addDays, showDate, showHours, showTime, today } from '../components/format';
import { FormDialog, PageHead, Section } from '../components/Page';
import { StatusChip } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { useAction, useApi, useAppInfo } from '../hooks/data';

const names: Record<string, string> = { hours: 'Hours', description: 'Description', outcome: 'Outcome', hurdle: 'Hurdle', expectedCompletion: 'Expected completion', delayReason: 'Reason for delay' };
export const Amendments = ({ entry }: { entry: Pick<Entry, 'amendments'> }) => entry.amendments.map((a) => (
  <Typography key={a._id} variant="body2" color="text.secondary">Amended {showTime(a.createdAt)}: {a.oldValue ? Object.keys(a.newValue).map((k) => `${names[k]} ${(a.oldValue as Record<string, unknown>)[k] ?? 'empty'} → ${(a.newValue as Record<string, unknown>)[k] ?? 'empty'}`).join('; ') : 'line added'}. {a.reason}</Typography>
));

export function DailyReport() {
  const [params, setParams] = useSearchParams();
  const date = params.get('date') ?? today();
  const back = useAppInfo()?.reportBackdateDays ?? 0;
  const [form, setForm] = useState<{ entry?: Entry } | null>(null);
  const [sending, setSending] = useState(false);
  const submit = useAction(() => api.post(`/reports/${date}/submit`), 'Daily report submitted', () => setSending(false));
  const remove = useAction((id: string) => api.delete(`/reports/entries/${id}`), 'Line removed');
  const query = useApi<Report>(`/reports/${date}`);
  return (
    <>
      <PageHead title="Daily Report" note="One report per day. Your hours, progress and weekly report all come from here.">
        <TextField type="date" label="Date" value={date} onChange={(e) => e.target.value && setParams({ date: e.target.value })} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today(), min: addDays(today(), -back) } }} />
      </PageHead>
      <Loaded query={query}>{(r) => {
        const draft = r.status === 'DRAFT';
        const problems = draft ? r.entries.flatMap((e) => checkEntry(e, e.taskId.deadline, date).map((m) => ({ id: e._id, m }))) : [];
        const total = r.entries.reduce((s, e) => s + e.hours, 0);
        return (
          <Section title={showDate(date)} action={<Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}><StatusChip status={r.status} />{draft && <Button variant="outlined" onClick={() => setForm({})}>Add work</Button>}</Stack>}>
            {!draft && <Alert severity="info" sx={{ mb: 1 }}>Submitted {showTime(r.submittedAt)}. The report is permanent. Use Amend to correct a line; the original is kept.</Alert>}
            <DataTable rows={r.entries} rowKey={(e) => e._id} empty={'Nothing here yet. Choose "Add work" to enter what you did.'} columns={[
              { head: 'Work', cell: (e) => <><TextLink to={`/tasks/${e.taskId._id}`}>{e.taskId.title}</TextLink> <Typography component="span" color="text.secondary">{e.taskId.projectId?.code}</Typography>{e.registerItemId && <div><Num>{e.registerItemId.number}</Num> {e.registerItemId.title}</div>}</> },
              { head: 'Description', cell: (e) => <>{e.description}{e.hurdle && <Typography variant="body2" color="error.main">Hurdle: {e.hurdle}{e.hurdleResponse && ` (answer: ${e.hurdleResponse})`}</Typography>}
                {e.expectedCompletion && <Typography variant="body2" color="text.secondary">Expected {showDate(e.expectedCompletion)}{e.delayReason && `, ${e.delayReason}`}</Typography>}<Amendments entry={e} />
                {problems.filter((p) => p.id === e._id).map((p) => <Typography key={p.m} variant="body2" color="warning.main">{p.m}</Typography>)}</> },
              { head: 'Outcome', width: 120, cell: (e) => <StatusChip status={e.outcome} /> }, { head: 'Hours', width: 80, align: 'right', cell: (e) => showHours(e.hours) },
              { head: 'Actions', width: 170, cell: (e) => <Stack direction="row"><Button size="small" onClick={() => setForm({ entry: e })}>{draft ? 'Edit' : 'Amend'}</Button>{draft && <Button size="small" color="error" onClick={() => remove.mutate(e._id)}>Remove</Button>}</Stack> },
            ]} />
            <Stack direction="row" sx={{ mt: 2, gap: 2, alignItems: 'center', justifyContent: 'flex-end' }}>
              <Typography>Total <strong>{showHours(total)}</strong></Typography>
              {draft && <Button variant="contained" size="large" disabled={!r.entries.length || problems.length > 0 || total > 24} onClick={() => setSending(true)}>Submit report</Button>}
            </Stack>
            {draft && problems.length > 0 && <Typography color="warning.main" sx={{ textAlign: 'right', mt: 0.5 }}>Complete the marked lines before submitting.</Typography>}
            {total > 24 && <Typography color="error.main" sx={{ textAlign: 'right', mt: 0.5 }}>The total is more than 24 hours.</Typography>}
            {form && <EntryForm date={date} report={r} entry={form.entry} onClose={() => setForm(null)} />}
            <Confirm open={sending} title="Submit this report?" text={`${r.entries.length} line(s), ${showHours(total)}. After this, changes are kept as amendments.`} action="Submit report" busy={submit.isPending} onClose={() => setSending(false)} onConfirm={() => submit.mutate()} />
          </Section>
        );
      }}</Loaded>
      <History onOpen={(d) => setParams({ date: d })} />
    </>
  );
}
function History({ onOpen }: { onOpen: (date: string) => void }) {
  return <Section title="Earlier reports"><Loaded query={useApi<{ _id: string; date: string; status: string; submittedAt: string | null }[]>('/reports/history')}>{(rows) => <DataTable rows={rows} rowKey={(r) => r._id} empty="No reports yet." columns={[
    { head: 'Date', cell: (r) => <Button size="small" onClick={() => onOpen(r.date)}>{showDate(r.date)}</Button> }, { head: 'Status', cell: (r) => <StatusChip status={r.status} /> }, { head: 'Submitted', cell: (r) => showTime(r.submittedAt) },
  ]} />}</Loaded></Section>;
}

const entryForm = updateEntrySchema.extend({ reason: amendEntrySchema.shape.reason.or(updateEntrySchema.shape.description) });
function EntryForm({ date, report, entry, onClose }: { date: string; report: Report; entry?: Entry; onClose: () => void }) {
  const tasks = useApi<ReportTask[]>(entry ? null : '/reports/tasks');
  const [itemId, setItem] = useState('');
  const [taskId, setTask] = useState('');
  const amend = report.status === 'SUBMITTED';
  const { control, handleSubmit, watch, setError } = useForm({
    resolver: zodResolver(entryForm),
    defaultValues: { hours: entry?.hours ?? NaN, description: entry?.description ?? '', outcome: entry?.outcome ?? 'IN_PROGRESS', hurdle: entry?.hurdle ?? '', expectedCompletion: entry?.expectedCompletion ?? '', delayReason: entry?.delayReason ?? '', reason: '' },
  });
  const list = tasks.data ?? [];
  const items = [...new Map(list.flatMap((t) => t.items).map((i) => [i._id, i])).values()];
  const fitting = itemId ? list.filter((t) => t.items.some((i) => i._id === itemId)) : list;
  // Pre-filled when only one task fits the chosen item.
  const chosen = fitting.length === 1 ? fitting[0]._id : fitting.some((t) => t._id === taskId) ? taskId : '';
  const task = entry ? entry.taskId : list.find((t) => t._id === chosen);
  const [outcome, forecast] = [watch('outcome'), watch('expectedCompletion')];
  const open = outcome !== 'COMPLETED';
  const deadline = task?.deadline;
  const mustForecast = open && !!task && (!deadline || deadline < date);
  const late = open && !!deadline && !!forecast && forecast > deadline;
  const already = !entry && report.entries.some((e) => e.taskId._id === chosen && (e.registerItemId?._id ?? '') === itemId);

  const save = useAction(({ reason, ...v }: z.output<typeof entryForm>) => amend ? api.post(`/reports/entries/${entry!._id}/amend`, { changes: v, reason })
    : entry ? api.put(`/reports/entries/${entry._id}`, v) : api.post(`/reports/${date}/entries`, { ...v, taskId: chosen, registerItemId: itemId }), amend ? 'Amendment saved' : 'Line saved', onClose);
  const send = handleSubmit((v) => {
    if (amend && !v.reason) return setError('reason', { message: 'Reason is required' });
    save.mutate({ ...v, ...(open ? {} : { expectedCompletion: null, delayReason: '' }), ...(late ? {} : { delayReason: '' }) });
  });

  return (
    <FormDialog title={amend ? 'Amend line' : entry ? 'Edit line' : 'Add work'} onClose={onClose} busy={save.isPending} action={amend ? 'Save amendment' : 'Save line'} onSubmit={() => (entry || (chosen && !already)) && void send()}>
      {!entry && (tasks.data && !list.length ? <Alert severity="info">You have no open tasks. Ask your Senior Architect to assign one.</Alert> : <>
        <TextField select label="Item (leave empty for meetings and site visits)" value={itemId} onChange={(e) => setItem(e.target.value)}><MenuItem value=""><em>No item</em></MenuItem>{items.map((i) => <MenuItem key={i._id} value={i._id}>{i.number} {i.title}</MenuItem>)}</TextField>
        <TextField select required label="Task" value={chosen} onChange={(e) => setTask(e.target.value)}>{fitting.map((t) => <MenuItem key={t._id} value={t._id}>{t.title} ({t.projectId.code})</MenuItem>)}</TextField>
        {already && <Alert severity="warning">This work is already on the report. Edit that line instead.</Alert>}
      </>)}
      {entry && <Typography>{entry.taskId.title}{entry.registerItemId && <>, <Num>{entry.registerItemId.number}</Num></>}</Typography>}
      <Stack direction="row" sx={{ gap: 2 }}><NumberInput control={control} name="hours" label="Hours" step={0.25} sx={{ width: 130 }} /><Box sx={{ flex: 1 }}><SelectInput control={control} name="outcome" label="Outcome" options={enumOptions(['IN_PROGRESS', 'COMPLETED', 'BLOCKED'])} /></Box></Stack>
      <TextInput control={control} name="description" label="What did you do?" multiline minRows={2} />
      <TextInput control={control} name="hurdle" label={outcome === 'BLOCKED' ? 'Hurdle (required)' : 'Hurdle, if any'} multiline />
      <Collapse in={open} unmountOnExit><Stack sx={{ gap: 2 }}>
        <DateInput control={control} name="expectedCompletion" label={mustForecast ? 'Expected completion (required)' : 'Expected completion, if different from the deadline'} helperText={deadline ? `Deadline: ${showDate(deadline)}. It stays unchanged.` : task ? 'This task has no deadline.' : ''} />
        {late && <TextInput control={control} name="delayReason" label="Reason for the delay (required)" />}
      </Stack></Collapse>
      {amend && <TextInput control={control} name="reason" label="Reason for this amendment (required)" />}
    </FormDialog>
  );
}
