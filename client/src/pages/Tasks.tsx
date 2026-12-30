import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm } from 'react-hook-form';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { createTaskSchema, showFolder, TASK_PRIORITIES, TASK_STATUSES, updateTaskSchema, WORK_TYPES } from '@pims/shared';
import { api } from '../api/client';
import type { Item, ListedTask, Project, Task, TaskDetail as Detail, User } from '../api/types';
import { Confirm, Loaded } from '../components/Feedback';
import { FolderInput } from '../components/FolderInput';
import { DateInput, enumOptions, MultiInput, SelectInput, TextInput } from '../components/fields';
import { label, showDate } from '../components/format';
import { Facts, FormDialog, PageHead, Section } from '../components/Page';
import { StatusChip, TaskChips, TokenProgress } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { useAction, useApi, useDelete, useIsAdmin, useMe, useMembers, useStage } from '../hooks/data';
import { CompleteTask, useCanComplete } from './MyWork';
import { TaskCards } from './TaskCards';
import { TaskTokens } from './Tokens';

/** Who can be chosen: an administrator can choose anyone, others choose from the members of the project. */
export function usePeople(projectId: string) {
  const admin = useIsAdmin();
  const members = useMembers(projectId).filter((m) => m.active);
  const users = (useApi<User[]>(admin ? '/users' : null).data ?? []).filter((u) => u.active);
  const people = admin ? users.map((u) => ({ id: u._id, name: u.name, role: u.role })) : members.map((m) => ({ id: m.userId, name: m.name, role: m.role }));
  const options = (list: typeof people) => list.map((p) => ({ value: p.id, label: `${p.name} (${label(p.role)})` }));
  const leads = people.filter((p) => p.role === 'ARCHITECT');
  return { onlyArchitect: leads.length === 1 ? leads[0].id : undefined, architects: options(people.filter((p) => p.role !== 'DRAFTSMAN')), draftsmen: options(people.filter((p) => p.role === 'DRAFTSMAN')) };
}
const useItemOptions = (projectId: string) =>
  (useApi<Item[]>(`/register-items?projectId=${projectId}`).data ?? []).filter((i) => i.entryStatus !== 'CANCELLED').map((i) => ({ value: i._id, label: `${i.number} ${i.title}` }));

// --- Task list ---
export function TaskList() {
  const me = useMe().data!.user;
  const manager = me.role !== 'DRAFTSMAN';
  const [show, setShow] = useState(me.role === 'ARCHITECT' ? 'mine' : 'all');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const mine = (t: Task) => [t.createdBy, t.ownerId, ...(t.draftsmanIds ?? [])].some((p) => p?._id === me.id);
  const filter = (name: string, value: string, set: (v: string) => void, options: readonly string[]) => (
    <TextField select label={name} value={value} onChange={(e) => set(e.target.value)} sx={{ width: 160 }}><MenuItem value="">All</MenuItem>{options.map((o) => <MenuItem key={o} value={o}>{label(o)}</MenuItem>)}</TextField>
  );
  return (
    <>
      <PageHead title="Tasks" note={manager ? 'Each task is made of tokens. When every token is approved, the draftsman marks the task completed.' : 'Tasks that are assigned to you. When every token is approved, mark the task completed.'}>
        {manager && <Button component={Link} to="/tasks/new" variant="contained">Create task</Button>}
      </PageHead>
      <Section title={manager && show === 'all' ? 'All tasks' : 'My tasks'} action={<>
        {me.role === 'ARCHITECT' && <TextField select label="Show" value={show} onChange={(e) => setShow(e.target.value)} sx={{ width: 220 }}><MenuItem value="mine">My tasks</MenuItem><MenuItem value="all">All in my projects</MenuItem></TextField>}
        {filter('Status', status, setStatus, TASK_STATUSES)}{filter('Priority', priority, setPriority, TASK_PRIORITIES)}</>}>
        <Loaded query={useApi<ListedTask[]>('/tasks')}>{(rows) => (
          <TaskCards tasks={rows.filter((t) => (show === 'all' || mine(t)) && (!status || t.status === status) && (!priority || t.priority === priority))}
            empty={status || priority ? 'No tasks match these filters.' : 'There are no tasks yet.'} />)}</Loaded>
      </Section>
    </>
  );
}

// --- Create task ---
export function NewTask() {
  const [params, setParams] = useSearchParams();
  const projectId = params.get('project') ?? '';
  return (
    <>
      <PageHead title="Create task" note="Task and token numbers are given by the system." />
      <Loaded query={useApi<Project[]>('/projects')}>{(all) => {
        const projects = all.filter((p) => p.status === 'ACTIVE');
        const project = projects.find((p) => p._id === projectId) ?? (projects.length === 1 ? projects[0] : undefined);
        if (!projects.length) return <Alert severity="info">There is no active project yet. Create a project first.</Alert>;
        return (
          <>
            <TextField select required label="Project" value={project?._id ?? ''} onChange={(e) => setParams({ project: e.target.value }, { replace: true })} sx={{ mb: 2, width: 420, maxWidth: '100%' }}>
              {projects.map((p) => <MenuItem key={p._id} value={p._id}>{p.code} {p.name}</MenuItem>)}
            </TextField>
            {project && <NewTaskForm key={project._id} projectId={project._id} folder={params.get('folder') ?? ''} />}
          </>
        );
      }}</Loaded>
    </>
  );
}
/** Asks only for what is needed to start. Priority, description and the rest can be added with Change task. */
function NewTaskForm({ projectId, folder }: { projectId: string; folder: string }) {
  const go = useNavigate();
  const me = useMe().data!.user;
  const { architects, draftsmen, onlyArchitect } = usePeople(projectId);
  const admin = useIsAdmin();
  const stage = useStage(projectId);
  const { control, handleSubmit, watch, getValues, setValue } = useForm({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      projectId, folder, ownerId: me.role === 'ARCHITECT' ? me.id : '', draftsmanIds: [] as string[], title: '', scope: '', workType: 'DRAWING' as const, priority: 'MEDIUM' as const,
      expectedDeliverable: '', deadline: '', registerItemIds: [] as string[], tokens: [] as { title: string; description: string; assignedTo: string; dueDate: string }[],
    },
  });
  const tokens = useFieldArray({ control, name: 'tokens' });
  useEffect(() => { if (onlyArchitect && !getValues('ownerId')) setValue('ownerId', onlyArchitect); }, [onlyArchitect, getValues, setValue]);
  const chosen = watch('draftsmanIds') ?? [];
  const save = useAction((v: z.output<typeof createTaskSchema>) => api.post<Task>('/tasks', v), 'Task created', (t) => go(`/tasks/${t._id}`));
  return (
    <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
      <Section title="Task">
        <div className="grid grid-cols-2 gap-3 max-[900px]:grid-cols-1">
          <TextInput control={control} name="title" label="Title" autoFocus />
          <DateInput control={control} name="deadline" label="Due date" />
          {admin && <SelectInput control={control} name="ownerId" label="Assigned architect" options={architects} />}
          <MultiInput control={control} name="draftsmanIds" label="Assigned draftsmen" options={draftsmen} />
          <div className="col-span-full empty:hidden"><FolderInput control={control} name="folder" projectId={projectId} stage={stage.data} /></div>
        </div>
      </Section>
      <Section title="Tokens" action={<Button variant="outlined" onClick={() => tokens.append({ title: '', description: '', assignedTo: chosen.length === 1 ? chosen[0] : '', dueDate: '' })}>+ Add Token</Button>}>
        {!tokens.fields.length && <Typography color="text.secondary">Optional. You can also add tokens later.</Typography>}
        <Stack sx={{ gap: 1.5 }}>{tokens.fields.map((field, i) => (
          <Paper key={field.id} variant="outlined" role="group" aria-label={`Token ${i + 1}`} sx={{ p: 1.5, display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: '1fr', lg: '2fr 1fr auto' } }}>
            <TextInput control={control} name={`tokens.${i}.title`} label="Token title" />
            <SelectInput control={control} name={`tokens.${i}.assignedTo`} label="Assigned to" options={draftsmen} />
            <Button color="error" onClick={() => tokens.remove(i)} aria-label={`Remove token ${i + 1}`}>Remove</Button>
          </Paper>))}</Stack>
      </Section>
      <Stack direction="row" sx={{ gap: 1, justifyContent: 'flex-end' }}><Button onClick={() => go(-1)}>Go back</Button><Button type="submit" variant="contained" size="large" loading={save.isPending}>Create task</Button></Stack>
    </form>
  );
}

// --- Change task ---
function EditTask({ task, onClose }: { task: Detail; onClose: () => void }) {
  const projectId = task.projectId._id;
  const people = usePeople(projectId);
  // People who are already on the task can always stay on it.
  const withCurrent = (options: { value: string; label: string }[], current: { _id: string; name: string }[]) =>
    [...options, ...current.filter((c) => !options.some((o) => o.value === c._id)).map((c) => ({ value: c._id, label: c.name }))];
  const items = useItemOptions(projectId);
  const { control, handleSubmit } = useForm({
    resolver: zodResolver(updateTaskSchema),
    defaultValues: {
      ownerId: task.ownerId._id, draftsmanIds: (task.draftsmanIds ?? []).map((d) => d._id), title: task.title, scope: task.scope, workType: task.workType as 'DRAWING', priority: task.priority ?? 'MEDIUM',
      expectedDeliverable: task.expectedDeliverable, deadline: task.deadline ?? '', registerItemIds: task.registerItemIds.map((i) => i._id),
    },
  });
  const save = useAction((v: z.output<typeof updateTaskSchema>) => api.put(`/tasks/${task._id}`, v), 'Task saved', onClose);
  return (
    <FormDialog title="Change task" onClose={onClose} busy={save.isPending} onSubmit={handleSubmit((v) => save.mutate(v))}>
      <TextInput control={control} name="title" label="Title" autoFocus /><SelectInput control={control} name="priority" label="Priority" options={enumOptions(TASK_PRIORITIES)} />
      <SelectInput control={control} name="ownerId" label="Assigned architect" options={withCurrent(people.architects, [task.ownerId])} />
      <MultiInput control={control} name="draftsmanIds" label="Assigned draftsmen" options={withCurrent(people.draftsmen, task.draftsmanIds ?? [])} />
      <DateInput control={control} name="deadline" label="Due date" helperText="Leave empty if there is no due date" />
      {!task.folder && <SelectInput control={control} name="workType" label="Kind of work" options={enumOptions(WORK_TYPES)} />}
      <TextInput control={control} name="scope" label="Description" multiline minRows={2} /><TextInput control={control} name="expectedDeliverable" label="Expected deliverable" />
      <MultiInput control={control} name="registerItemIds" label="Register items" options={items} />
    </FormDialog>
  );
}

// --- Task detail ---
export function TaskDetail() {
  const { id } = useParams();
  const [dialog, setDialog] = useState<'submit' | 'accept' | 'return' | 'edit' | 'delete' | null>(null);
  const canComplete = useCanComplete();
  const act = useAction(({ step, reason }: { step: string; reason?: string }) => api.post(`/tasks/${id}/${step}`, { reason }), 'Saved', () => setDialog(null));
  const go = useNavigate();
  const task = useApi<Detail>(`/tasks/${id}`);
  const remove = useDelete(id!, () => api.delete(`/tasks/${id}`), 'Task deleted', () => go(`/projects/${task.data?.projectId._id}?tab=tasks`));
  return (
    <Loaded query={task}>{(t) => {
      const whole = !t.progress.total; // without tokens the task is submitted and accepted as a whole
      return (
      <>
        <PageHead title={<><Num>{t.taskNo ?? t.number}</Num> {t.title}</>} note={<TaskChips task={t} />}>
          {whole && t.can.own && t.status === 'PENDING' && <Button variant="contained" loading={act.isPending} onClick={() => act.mutate({ step: 'start' })}>Start task</Button>}
          {whole && t.can.own && t.status === 'ACTIVE' && <Button variant="contained" onClick={() => setDialog('submit')}>Task is finished</Button>}
          {whole && t.can.decide && t.status === 'SUBMITTED' && <><Button variant="outlined" color="error" onClick={() => setDialog('return')}>Return</Button><Button variant="contained" onClick={() => setDialog('accept')}>Accept task</Button></>}
          {canComplete(t) && <CompleteTask task={t}>Mark task completed</CompleteTask>}
          {t.can.edit && <Button variant="outlined" onClick={() => setDialog('edit')}>Change task</Button>}
          {t.can.remove && <Button color="error" onClick={() => setDialog('delete')}>Delete task</Button>}
        </PageHead>
        {whole && t.status === 'ACTIVE' && t.statusReason && <Alert severity="warning" sx={{ mb: 2 }}>Returned: {t.statusReason}</Alert>}
        <TaskTokens task={t} />
        <Section title="Details"><Facts items={[
          ['Project', <TextLink to={`/projects/${t.projectId._id}`}>{t.projectId.code} {t.projectId.name}</TextLink>], ...(t.number ? [['Work number', <Num>{t.number}</Num>] as [string, ReactNode]] : []), ...(t.folder ? [['Folder', showFolder(t.folder)] as [string, string]] : []),
          ['Assigned architect', t.ownerId.name], ['Draftsmen', t.draftsmanIds?.map((d) => d.name).join(', ') || '–'], ['Created by', `${t.createdBy?.name ?? '–'}, ${showDate(t.createdAt)}`], ...(t.folder ? [] : [['Kind of work', label(t.workType)] as [string, string]]),
          ['Priority', t.priority ? <StatusChip status={t.priority} /> : '–'], ['Due date', showDate(t.deadline)], ...(t.latestForecast ? [['Latest forecast', `${showDate(t.latestForecast)}${t.delayReason ? ` – ${t.delayReason}` : ''}`] as [string, string]] : []),
          ['Description', <span style={{ whiteSpace: 'pre-wrap' }}>{t.scope || '–'}</span>], ['Expected deliverable', t.expectedDeliverable || '–'], ['Progress', <TokenProgress progress={t.progress} wide />],
        ]} /></Section>
        <Section title="Register items"><DataTable rows={t.registerItemIds} rowKey={(i) => i._id} empty="No register items are linked to this task." columns={[
          { head: 'Number', width: 190, cell: (i) => <TextLink to={`/items/${i._id}`}><Num>{i.number}</Num></TextLink> }, { head: 'Title', cell: (i) => i.title }, { head: 'Entry', width: 140, cell: (i) => i.entryStatus && <StatusChip status={i.entryStatus} /> },
        ]} /></Section>
        <Confirm open={dialog === 'submit'} title="Is this task finished?" text="It is then sent for acceptance. Nobody can accept their own work." action="Send for acceptance" busy={act.isPending} onClose={() => setDialog(null)} onConfirm={() => act.mutate({ step: 'submit' })} />
        <Confirm open={dialog === 'accept'} title="Accept this task?" text="The task is then completed and cannot be opened again." action="Accept task" busy={act.isPending} onClose={() => setDialog(null)} onConfirm={() => act.mutate({ step: 'accept' })} />
        <Confirm open={dialog === 'return'} title="Return this task" input="What still needs to be done?" action="Return task" danger busy={act.isPending} onClose={() => setDialog(null)} onConfirm={(reason) => act.mutate({ step: 'return', reason })} />
        <Confirm open={dialog === 'delete'} title="Delete this task?" text="Its tokens are deleted too. This cannot be undone. Its register items stay." action="Delete task" danger busy={remove.isPending} onClose={() => setDialog(null)} onConfirm={() => remove.mutate()} />
        {dialog === 'edit' && <EditTask task={t} onClose={() => setDialog(null)} />}
      </>
      );
    }}</Loaded>
  );
}
