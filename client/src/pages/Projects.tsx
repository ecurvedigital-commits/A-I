import { lazy, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogContent, DialogTitle, Tab, Tabs, Typography } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { createItemSchema, ITEM_TYPES, PROJECT_STATUSES, updateItemSchema, updateProjectSchema } from '@pims/shared';
import { api } from '../api/client';
import type { Item, ItemDetail, Project, Task } from '../api/types';
import { Confirm, Empty, Loaded } from '../components/Feedback';
import { enumOptions, SelectInput, TextInput } from '../components/fields';
import { FolderInput } from '../components/FolderInput';
import { FileBrowser } from '../components/FileBrowser';
import { label, showTime } from '../components/format';
import { CopyButton, Facts, FormDialog, PageHead, Section } from '../components/Page';
import { StatusChip, TaskChips } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { useAction, useApi, useDelete, useCodes, useFolders, useIsAdmin, useMe, useMembers } from '../hooks/data';
import { TaskTable } from './MyWork';
import { TaskForm } from './Tasks';

const PdfViewer = lazy(() => import('../components/PdfViewer').then((m) => ({ default: m.PdfViewer })));

export function Projects({ senior }: { senior: boolean }) {
  const admin = useIsAdmin();
  const [deleting, setDeleting] = useState<Project | null>(null);
  return (
    <>
      <PageHead title="Projects" note={admin ? 'All projects in the office.' : 'Projects where you are a member.'}>{senior && <Button component={Link} to="/projects/new" variant="contained">New project</Button>}</PageHead>
      <Section title="All projects"><Loaded query={useApi<Project[]>('/projects')}>{(rows) => (
        <DataTable rows={rows} rowKey={(p) => p._id} empty={admin ? 'There are no projects yet. Create the first one.' : 'You are not a member of any project yet. Ask the administrator to add you.'} search={(p) => `${p.code} ${p.serial ?? ''} ${p.name} ${p.category ?? ''} ${p.year ?? ''}`} columns={[
          { head: 'Code', width: 120, cell: (p) => <TextLink to={`/projects/${p._id}`}><Num>{p.code}</Num></TextLink> }, { head: 'Name', cell: (p) => `${p.serial ?? ''} ${p.name}`.trim() }, { head: 'Kind', width: 130, cell: (p) => (p.category ? label(p.category) : '–') }, { head: 'Year', width: 80, cell: (p) => p.year ?? '–' },
          { head: 'Client', cell: (p) => p.metadata?.clientName || '–' }, { head: 'Status', width: 120, cell: (p) => <StatusChip status={p.status} /> },
          ...(admin ? [{ head: 'Action', width: 110, cell: (p: Project) => <Button size="small" color="error" onClick={() => setDeleting(p)}>Delete</Button> }] : []),
        ]} />)}</Loaded></Section>
      {deleting && <DeleteProject project={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}
const emptyMeta = { clientName: '', location: '', description: '' };
function DeleteProject({ project, onClose }: { project: Project; onClose: () => void }) {
  const go = useNavigate();
  const remove = useDelete(project._id, (code: string) => api.post(`/projects/${project._id}/delete`, { code }), 'Project deleted', () => { onClose(); go('/projects'); });
  return <Confirm open title={`Delete ${project.code} ${project.name}?`} input={`Type ${project.code} to confirm`} action="Delete project" danger busy={remove.isPending} onClose={onClose} onConfirm={(code) => remove.mutate(code)}
    text="Its tasks, register entries, reviews and draft transmittals are deleted too. This cannot be undone. The folders and files on the server stay." />;
}
function EditProject({ project, onClose }: { project: Project; onClose: () => void }) {
  const { control, handleSubmit } = useForm({ resolver: zodResolver(updateProjectSchema), defaultValues: { name: project.name, folderPath: project.folderPath, status: project.status, metadata: { ...emptyMeta, ...project.metadata } } });
  const save = useAction((v: z.output<typeof updateProjectSchema>) => api.put(`/projects/${project._id}`, v), 'Project saved', onClose);
  return (
    <FormDialog title={`Edit ${project.code}`} onClose={onClose} busy={save.isPending} onSubmit={handleSubmit((v) => save.mutate(v))}>
      <TextInput control={control} name="name" label="Project name" /><TextInput control={control} name="folderPath" label="Project folder" /><SelectInput control={control} name="status" label="Status" options={enumOptions(PROJECT_STATUSES)} />
      <TextInput control={control} name="metadata.clientName" label="Client" /><TextInput control={control} name="metadata.location" label="Location" /><TextInput control={control} name="metadata.description" label="Description" multiline minRows={2} />
    </FormDialog>
  );
}

const tabs = ['Register', 'Tasks', 'Files', 'About'] as const;
export function ProjectDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = tabs.find((t) => t.toLowerCase() === params.get('tab')) ?? 'Register';
  return (
    <Loaded query={useApi<Project>(`/projects/${id}`)}>{(p) => (
      <>
        <PageHead title={`${p.code} ${p.name}`} note={p.status !== 'ACTIVE' && <StatusChip status={p.status} />} />
        <Tabs value={tab} onChange={(_e, t: string) => setParams({ tab: t.toLowerCase() }, { replace: true })} sx={{ mb: 2 }}>{tabs.map((t) => <Tab key={t} value={t} label={t} />)}</Tabs>
        {tab === 'Register' && <Register project={p} />}{tab === 'Tasks' && <ProjectTasks project={p} />}
        {tab === 'Files' && <ProjectFiles project={p} />}{tab === 'About' && <About project={p} />}
      </>
    )}</Loaded>
  );
}

/** With a folder: only the entries of that folder, and new ones go there. */
function Register({ project, folder }: { project: Project; folder?: string }) {
  const [creating, setCreating] = useState(false);
  return (
    <Section title={project.oversight ? 'Register' : 'My register entries'} action={project.myFlags.canCreateRegister && project.status === 'ACTIVE' && <Button variant="contained" onClick={() => setCreating(true)}>New entry</Button>}>
      <Loaded query={useApi<Item[]>(`/register-items?projectId=${project._id}`)}>{(rows) => (
        <DataTable rows={folder ? rows.filter((i) => i.folder === folder) : rows} rowKey={(i) => i._id} empty="There are no register entries yet." search={(i) => `${i.number} ${i.title} ${i.createdBy?.name}`} columns={[
          { head: 'Number', width: 230, cell: (i) => <TextLink to={`/items/${i._id}`}><Num>{i.number}</Num></TextLink> }, { head: 'Title', cell: (i) => i.title }, { head: 'Type', width: 120, cell: (i) => label(i.itemType) },
          { head: 'Entered by', cell: (i) => i.createdBy?.name }, { head: 'Rev.', width: 60, cell: (i) => i.revision?.revisionLabel },
          { head: 'Entry', width: 120, cell: (i) => <StatusChip status={i.entryStatus} /> }, { head: 'Issue status', width: 170, cell: (i) => i.revision && <StatusChip status={i.revision.issueStatus} /> },
        ]} />)}</Loaded>
      {creating && <NewItem project={project} folder={folder} onClose={() => setCreating(false)} />}
    </Section>
  );
}

function useCodeOptions() {
  const codes = useCodes().filter((c) => c.active);
  const options = (types: string[]) => codes.filter((c) => types.includes(c.type)).map((c) => ({ value: c.code, label: `${c.code} – ${c.label}` }));
  return { domains: options(['DOMAIN']), classes: options(['DISCIPLINE', 'DELIVERABLE']) };
}
export function NewItem({ project, folder, onClose }: { project: Project; folder?: string; onClose: () => void }) {
  const go = useNavigate();
  const { domains, classes } = useCodeOptions();
  const admin = useIsAdmin(); // may link the entry to anyone's task
  const mine = (useApi<Task[]>(admin ? `/tasks?projectId=${project._id}` : '/tasks/mine').data ?? []).filter((t) => t.projectId._id === project._id && t.status !== 'COMPLETED');
  const useFolder = !!useFolders(project._id).data?.length;
  const { control, handleSubmit } = useForm({ resolver: zodResolver(createItemSchema), defaultValues: { projectId: project._id, itemType: 'DRAWING', folder: folder ?? '', domainCode: '', classCode: '', title: '', taskId: '' } });
  const save = useAction((v: z.output<typeof createItemSchema>) => api.post<Item>('/register-items', v), 'Number created', (i) => go(`/items/${i._id}`));
  return (
    <FormDialog title="New register entry" onClose={onClose} busy={save.isPending} action="Create number" onSubmit={handleSubmit((v) => save.mutate(v))}>
      <TextInput control={control} name="title" label="Title" autoFocus /><SelectInput control={control} name="itemType" label="Type" options={enumOptions(ITEM_TYPES)} />
      {useFolder ? <FolderInput control={control} name="folder" projectId={project._id} /> : <><SelectInput control={control} name="domainCode" label="Domain" options={domains} /><SelectInput control={control} name="classCode" label="Classification" options={classes} /></>}
      {mine.length > 0 && <SelectInput control={control} name="taskId" label={admin ? 'Task' : 'My task'} options={[{ value: '', label: '' }, ...mine.map((t) => ({ value: t._id, label: admin ? `${t.title} (${t.ownerId.name})` : t.title }))]} helperText="Needed later to report hours and submit for review" />}
    </FormDialog>
  );
}
export function EditItem({ item, onClose }: { item: ItemDetail; onClose: () => void }) {
  const { domains, classes } = useCodeOptions();
  const { control, handleSubmit, watch } = useForm({ resolver: zodResolver(updateItemSchema), defaultValues: { itemType: item.itemType as 'DRAWING', folder: item.folder ?? '', domainCode: item.domainCode, classCode: item.classCode, title: item.title } });
  const save = useAction((v: z.output<typeof updateItemSchema>) => api.put(`/register-items/${item._id}`, v), 'Entry corrected', onClose);
  const useFolder = !!useFolders(item.project._id).data?.length;
  const renumber = watch('folder') !== (item.folder ?? '') || watch('domainCode') !== item.domainCode || watch('classCode') !== item.classCode;
  return (
    <FormDialog title={`Correct ${item.number}`} onClose={onClose} busy={save.isPending} onSubmit={handleSubmit((v) => save.mutate(v))}>
      <TextInput control={control} name="title" label="Title" /><SelectInput control={control} name="itemType" label="Type" options={enumOptions(ITEM_TYPES)} />
      {useFolder ? <FolderInput control={control} name="folder" projectId={item.project._id} /> : <><SelectInput control={control} name="domainCode" label="Domain" options={domains} /><SelectInput control={control} name="classCode" label="Classification" options={classes} /></>}
      {renumber && <Alert severity="warning">This gives the entry a new number. {item.number} stays on record and is never used again. Save the file under the new number yourself.</Alert>}
    </FormDialog>
  );
}

function ProjectTasks({ project, folder }: { project: Project; folder?: string }) {
  const role = useMe().data?.user.role;
  const manager = role === 'ADMIN' || role === 'SENIOR_ARCHITECT';
  const [creating, setCreating] = useState(false);
  return (
    <Section title={project.oversight ? 'Tasks' : 'My tasks'} action={manager && project.status === 'ACTIVE' && <Button variant="contained" onClick={() => setCreating(true)}>Assign task</Button>}>
      <Loaded query={useApi<Task[]>(`/tasks?projectId=${project._id}`)}>{(rows) => <TaskTable tasks={folder ? rows.filter((t) => t.folder === folder) : rows} owner={project.oversight} empty="There are no tasks yet." />}</Loaded>
      {creating && <TaskForm projectId={project._id} folder={folder} onClose={() => setCreating(false)} />}
    </Section>
  );
}
/** The LOGS folder of DPR or WORKING: every task and entry in all folders of that part, newest first. Nothing is stored twice. */
function WorkLog({ project, folder }: { project: Project; folder: string }) {
  const part = folder.split('\\')[0];
  const [creating, setCreating] = useState<'task' | 'entry' | null>(null);
  const role = useMe().data?.user.role;
  const manager = role === 'ADMIN' || role === 'SENIOR_ARCHITECT';
  const active = project.status === 'ACTIVE';
  const tasks = useApi<Task[]>(`/tasks?projectId=${project._id}`);
  const items = useApi<Item[]>(`/register-items?projectId=${project._id}`);
  const inPart = (row: { folder?: string }) => !!row.folder?.startsWith(`${part}\\`);
  const close = () => setCreating(null);
  return (
    <Section title={project.oversight ? `Log of ${part}` : `My log of ${part}`} action={active && <>
      {manager && <Button variant="contained" onClick={() => setCreating('task')}>Assign task</Button>}
      {project.myFlags.canCreateRegister && <Button variant="contained" onClick={() => setCreating('entry')}>New entry</Button>}</>}>
      <Loaded query={tasks}>{(allTasks) => <Loaded query={items}>{(allItems) => {
        const rows = [
          ...allTasks.filter(inPart).map((t) => ({ id: t._id, kind: 'Task', link: `/tasks/${t._id}`, number: t.number, title: t.title, folder: t.folder!, person: t.ownerId.name, at: t.createdAt, status: <TaskChips task={t} /> })),
          ...allItems.filter(inPart).map((i) => ({ id: i._id, kind: 'Register entry', link: `/items/${i._id}`, number: i.number, title: i.title, folder: i.folder!, person: i.createdBy?.name ?? '–', at: i.createdAt, status: <><StatusChip status={i.entryStatus} /> {i.revision && <StatusChip status={i.revision.issueStatus} />}</> })),
        ].sort((a, b) => b.at.localeCompare(a.at));
        return <DataTable rows={rows} rowKey={(r) => r.id} empty={`There are no tasks or entries in ${part} yet.`} search={(r) => `${r.number} ${r.title} ${r.folder} ${r.person} ${r.kind}`} columns={[
          { head: 'Added', width: 140, cell: (r) => showTime(r.at) }, { head: 'Number', width: 250, cell: (r) => <TextLink to={r.link}><Num>{r.number ?? 'Open'}</Num></TextLink> },
          { head: 'Kind', width: 130, cell: (r) => r.kind }, { head: 'Title', cell: (r) => r.title }, { head: 'Folder', cell: (r) => r.folder.slice(part.length + 1) },
          { head: 'Person', cell: (r) => r.person }, { head: 'Status', width: 230, cell: (r) => r.status },
        ]} />;
      }}</Loaded>}</Loaded>
      {creating === 'task' && <TaskForm projectId={project._id} folder={folder} onClose={close} />}
      {creating === 'entry' && <NewItem project={project} folder={folder} onClose={close} />}
    </Section>
  );
}
const isLogs = (folder: string) => /^\d+\s*LOGS?$/i.test(folder.split('\\')[1] ?? '');
function ProjectFiles({ project }: { project: Project }) {
  const [file, setFile] = useState('');
  const [page, setPage] = useState(1);
  const [folder, setFolder] = useState('');
  const folders = useFolders(project._id).data ?? [];
  const work = folders.find((f) => folder === f || folder.startsWith(`${f}\\`));
  return (
    <>
    <Section title="Project folder">
      <FileBrowser projectId={project._id} onFolder={setFolder} onOpen={(p) => { setPage(1); setFile(p); }} />
      <Dialog open={!!file} onClose={() => setFile('')} fullWidth maxWidth="xl"><DialogTitle>{file.split('\\').pop()}</DialogTitle>
        <DialogContent>{file && <PdfViewer url={`/api/files/preview?projectId=${project._id}&path=${encodeURIComponent(file)}`} page={page} onPage={setPage} />}</DialogContent></Dialog>
    </Section>
    {work && isLogs(work) && <WorkLog key={`l${work}`} project={project} folder={work} />}
    {work && !isLogs(work) && <><Typography variant="h2" sx={{ mb: 1.5 }}>Work in {work}</Typography><ProjectTasks key={`t${work}`} project={project} folder={work} /><Register key={`r${work}`} project={project} folder={work} /></>}
    </>
  );
}
function About({ project }: { project: Project }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const members = useMembers(project._id);
  const admin = useIsAdmin();
  return (
    <>
      <Section title="Project" action={<>{admin && <Button color="error" onClick={() => setDeleting(true)}>Delete project</Button>}{project.myFlags.isLead && <Button variant="outlined" onClick={() => setEditing(true)}>Edit</Button>}</>}>
        <Facts items={[['Client', project.metadata?.clientName || '–'], ['Location', project.metadata?.location || '–'], ['Description', project.metadata?.description || '–'], ...(project.category ? [['Kind and year', `${label(project.category)}, ${project.year}, number ${project.serial}`] as [string, string]] : []), ['Status', <StatusChip status={project.status} />],
          ['Folder', <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}><Num>{project.folderPath}</Num><CopyButton text={project.folderPath} label="Copy path" /></Box>]]} />
      </Section>
      <Section title="Members" action={admin && <Button component={Link} to={`/admin/members?project=${project._id}`} variant="outlined">Change members</Button>}>{members.length ? <DataTable rows={members} rowKey={(m) => m.userId} empty="" columns={[{ head: 'Name', cell: (m) => m.name }, { head: 'Role', cell: (m) => label(m.role) }]} /> : <Empty>No members.</Empty>}</Section>
      {deleting && <DeleteProject project={project} onClose={() => setDeleting(false)} />}
      {editing && <EditProject project={project} onClose={() => setEditing(false)} />}
    </>
  );
}
