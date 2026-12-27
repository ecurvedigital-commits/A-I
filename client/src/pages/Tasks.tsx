import { useState } from 'react';
import { Alert, Button } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import type { z } from 'zod';
import { createTaskSchema, WORK_TYPES } from '@pims/shared';
import { api } from '../api/client';
import type { Item, TaskDetail as Detail, User } from '../api/types';
import { Confirm, Loaded } from '../components/Feedback';
import { FolderInput } from '../components/FolderInput';
import { DateInput, enumOptions, MultiInput, SelectInput, TextInput } from '../components/fields';
import { label, showDate } from '../components/format';
import { Facts, FormDialog, PageHead, Section } from '../components/Page';
import { StatusChip, TaskChips } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { useAction, useApi, useDelete, useFolders, useIsAdmin, useMe, useMembers } from '../hooks/data';

/** Used to assign a new task and to change an existing one. */
export function TaskForm({ projectId, task, folder, onClose }: { projectId: string; task?: Detail; folder?: string; onClose: () => void }) {
  const me = useMe().data?.user.id;
  const admin = useIsAdmin();
  const members = useMembers(projectId).filter((m) => m.active);
  const users = (useApi<User[]>(admin ? '/users' : null).data ?? []).filter((u) => u.active);
  // An administrator can choose anyone; others choose from the members of the project.
  const everyone = admin ? users.map((u) => ({ id: u._id, name: u.name, role: u.role })) : members.map((m) => ({ id: m.userId, name: m.name, role: m.role }));
  const people = everyone.filter((p) => p.id !== me).map((p) => ({ value: p.id, label: `${p.name} (${label(p.role)})` }));
  const peopleHelp = !people.length ? (admin ? 'There are no other users yet. Add them on the Users page.' : 'This project has no other members yet. Ask the administrator to add them.')
    : admin && !task ? 'Someone who is not in the project yet is added to it.' : undefined;
  const items = (useApi<Item[]>(`/register-items?projectId=${projectId}`).data ?? []).filter((i) => i.entryStatus !== 'CANCELLED').map((i) => ({ value: i._id, label: `${i.number} ${i.title}` }));
  const inFolder = !!useFolders(projectId).data?.length; // the folder then says what kind of work it is
  const { control, handleSubmit } = useForm({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      projectId, folder: task?.folder ?? folder ?? '', ownerId: task?.ownerId._id ?? '', title: task?.title ?? '', scope: task?.scope ?? '', workType: (task?.workType ?? 'DRAWING') as 'DRAWING',
      expectedDeliverable: task?.expectedDeliverable ?? '', deadline: task?.deadline ?? '', registerItemIds: task?.registerItemIds.map((i) => i._id) ?? [],
    },
  });
  const save = useAction(({ projectId: p, ownerId, folder: f, ...rest }: z.output<typeof createTaskSchema>) => (task ? api.put(`/tasks/${task._id}`, rest) : api.post('/tasks', { projectId: p, ownerId, folder: f, ...rest })), task ? 'Task saved' : 'Task assigned', onClose);
  return (
    <FormDialog title={task ? 'Change task' : 'Assign task'} onClose={onClose} busy={save.isPending} action={task ? 'Save' : 'Assign task'} onSubmit={handleSubmit((v) => save.mutate(v))}>
      <TextInput control={control} name="title" label="Task" autoFocus />{!task && <FolderInput control={control} name="folder" projectId={projectId} />}<SelectInput control={control} name="ownerId" label="Person" options={people} disabled={!!task} helperText={peopleHelp} />
      {!inFolder && <SelectInput control={control} name="workType" label="Kind of work" options={enumOptions(WORK_TYPES)} />}<TextInput control={control} name="scope" label="Scope" multiline minRows={2} />
      <TextInput control={control} name="expectedDeliverable" label="Expected deliverable" /><DateInput control={control} name="deadline" label="Deadline" helperText="Leave empty if there is no deadline" />
      <MultiInput control={control} name="registerItemIds" label="Register items (none for meetings and site visits)" options={items} />
    </FormDialog>
  );
}

export function TaskDetail() {
  const { id } = useParams();
  const [dialog, setDialog] = useState<'submit' | 'accept' | 'return' | 'edit' | 'delete' | null>(null);
  const act = useAction(({ step, reason }: { step: string; reason?: string }) => api.post(`/tasks/${id}/${step}`, { reason }), 'Saved', () => setDialog(null));
  const go = useNavigate();
  const task = useApi<Detail>(`/tasks/${id}`);
  const remove = useDelete(id!, () => api.delete(`/tasks/${id}`), 'Task deleted', () => go(`/projects/${task.data?.projectId._id}?tab=tasks`));
  return (
    <Loaded query={task}>{(t) => (
      <>
        <PageHead title={<>{t.number && <><Num>{t.number}</Num> </>}{t.title}</>} note={<TaskChips task={t} />}>
          {t.can.own && t.status === 'PENDING' && <Button variant="contained" loading={act.isPending} onClick={() => act.mutate({ step: 'start' })}>Start task</Button>}
          {t.can.own && t.status === 'ACTIVE' && <Button variant="contained" onClick={() => setDialog('submit')}>Task is finished</Button>}
          {t.can.decide && t.status === 'SUBMITTED' && <><Button variant="outlined" color="error" onClick={() => setDialog('return')}>Return</Button><Button variant="contained" onClick={() => setDialog('accept')}>Accept task</Button></>}
          {t.can.decide && t.status !== 'COMPLETED' && <Button variant="outlined" onClick={() => setDialog('edit')}>Change task</Button>}
          {t.can.remove && <Button color="error" onClick={() => setDialog('delete')}>Delete task</Button>}
        </PageHead>
        {t.status === 'ACTIVE' && t.statusReason && <Alert severity="warning" sx={{ mb: 2 }}>Returned: {t.statusReason}</Alert>}
        <Section title="Details"><Facts items={[
          ['Project', <TextLink to={`/projects/${t.projectId._id}`}>{t.projectId.code} {t.projectId.name}</TextLink>], ...(t.folder ? [['Folder', t.folder] as [string, string]] : []), ['Person', t.ownerId.name], ['Assigned by', t.createdBy?.name ?? '–'], ...(t.folder ? [] : [['Kind of work', label(t.workType)] as [string, string]]),
          ['Deadline', showDate(t.deadline)], ...(t.latestForecast ? [['Latest forecast', `${showDate(t.latestForecast)}${t.delayReason ? ` – ${t.delayReason}` : ''}`] as [string, string]] : []),
          ['Scope', <span style={{ whiteSpace: 'pre-wrap' }}>{t.scope || '–'}</span>], ['Expected deliverable', t.expectedDeliverable || '–'],
        ]} /></Section>
        <Section title="Register items"><DataTable rows={t.registerItemIds} rowKey={(i) => i._id} empty="No register items are linked to this task." columns={[
          { head: 'Number', width: 190, cell: (i) => <TextLink to={`/items/${i._id}`}><Num>{i.number}</Num></TextLink> }, { head: 'Title', cell: (i) => i.title }, { head: 'Entry', width: 140, cell: (i) => i.entryStatus && <StatusChip status={i.entryStatus} /> },
        ]} /></Section>
        <Confirm open={dialog === 'submit'} title="Is this task finished?" text={`${t.createdBy?.name ?? 'The Senior Architect'} will be asked to accept it.`} action="Send for acceptance" busy={act.isPending} onClose={() => setDialog(null)} onConfirm={() => act.mutate({ step: 'submit' })} />
        <Confirm open={dialog === 'accept'} title="Accept this task?" text="The task is then completed and cannot be opened again." action="Accept task" busy={act.isPending} onClose={() => setDialog(null)} onConfirm={() => act.mutate({ step: 'accept' })} />
        <Confirm open={dialog === 'return'} title="Return this task" input="What still needs to be done?" action="Return task" danger busy={act.isPending} onClose={() => setDialog(null)} onConfirm={(reason) => act.mutate({ step: 'return', reason })} />
        <Confirm open={dialog === 'delete'} title="Delete this task?" text="This cannot be undone. Its register items stay." action="Delete task" danger busy={remove.isPending} onClose={() => setDialog(null)} onConfirm={() => remove.mutate()} />
        {dialog === 'edit' && <TaskForm projectId={t.projectId._id} task={t} onClose={() => setDialog(null)} />}
      </>
    )}</Loaded>
  );
}
