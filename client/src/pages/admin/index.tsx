import { useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { createUserSchema, hasCodes, MEMBER_FLAGS, memberSchema, resetPasswordSchema, ROLES, ARCHITECT_ONLY_FLAGS, SERIAL_SCOPES, settingsSchema, updateUserSchema, type MemberFlag, type Role, type Settings } from '@pims/shared';
import { api } from '../../api/client';
import type { Member, ProjectRef, User } from '../../api/types';
import { CodeList } from '../../components/CodeList';
import { useCreating } from '../../components/CreateInProject';
import { Confirm, Empty, Loaded } from '../../components/Feedback';
import { CheckInput, enumOptions, NumberInput, SelectInput, TextInput } from '../../components/fields';
import { label } from '../../components/format';
import { FormDialog, PageHead, Section } from '../../components/Page';
import { DataTable, Num } from '../../components/Table';
import { useAction, useApi, useMe, useTokenColumns } from '../../hooks/data';

// --- Users ---
export function AdminUsers() {
  const [creating, setCreating] = useCreating();
  const [dialog, setDialog] = useState<{ kind: 'edit' | 'password' | 'delete'; user: User } | null>(null);
  const close = () => setDialog(null);
  const me = useMe().data?.user.id;
  const remove = useAction((id: string) => api.delete(`/users/${id}`), 'User deleted', close);
  return (
    <><PageHead title="Users"><Button variant="contained" onClick={() => setCreating(true)}>New user</Button></PageHead>
      <Section title="All users"><Loaded query={useApi<User[]>('/users')}>{(rows) => <DataTable rows={rows} rowKey={(u) => u._id} empty="No users." search={(u) => `${u.name} ${u.username}`} columns={[
        { head: 'Name', cell: (u) => u.name }, { head: 'Username', cell: (u) => u.username }, { head: 'Role', cell: (u) => label(u.role) }, { head: 'Account', cell: (u) => (u.active ? 'Active' : 'Deactivated') },
        { head: 'Actions', width: 300, cell: (u) => <Stack direction="row"><Button size="small" onClick={() => setDialog({ kind: 'edit', user: u })}>Edit</Button><Button size="small" onClick={() => setDialog({ kind: 'password', user: u })}>Reset password</Button>{u._id !== me && <Button size="small" color="error" onClick={() => setDialog({ kind: 'delete', user: u })}>Delete</Button>}</Stack> },
      ]} />}</Loaded></Section>
      {creating && <NewUser onClose={() => setCreating(false)} />}{dialog?.kind === 'edit' && <EditUser user={dialog.user} onClose={close} />}{dialog?.kind === 'password' && <ResetPassword user={dialog.user} onClose={close} />}
      <Confirm open={dialog?.kind === 'delete'} title={`Delete ${dialog?.user.name}?`} text="The user can no longer log in and is removed from every project. Finished work and history keep the name. This cannot be undone." action="Delete user" danger busy={remove.isPending} onClose={close} onConfirm={() => remove.mutate(dialog!.user._id)} /></>
  );
}
function NewUser({ onClose }: { onClose: () => void }) {
  const { control, handleSubmit } = useForm({ resolver: zodResolver(createUserSchema), defaultValues: { name: '', username: '', password: '', role: 'DRAFTSMAN' as Role } });
  const save = useAction((v: z.output<typeof createUserSchema>) => api.post('/users', v), 'User created', onClose);
  return <FormDialog title="New user" onClose={onClose} busy={save.isPending} action="Create user" onSubmit={handleSubmit((v) => save.mutate(v))}>
    <TextInput control={control} name="name" label="Name" autoFocus /><TextInput control={control} name="username" label="Username" autoComplete="off" /><SelectInput control={control} name="role" label="Role" options={enumOptions(ROLES)} />
    <TextInput control={control} name="password" label="First password" autoComplete="off" helperText="At least 10 characters. The user must change it at the first login." /></FormDialog>;
}
function EditUser({ user, onClose }: { user: User; onClose: () => void }) {
  const { control, handleSubmit } = useForm({ resolver: zodResolver(updateUserSchema), defaultValues: { name: user.name, role: user.role, active: user.active } });
  const save = useAction((v: z.output<typeof updateUserSchema>) => api.put(`/users/${user._id}`, v), 'User saved', onClose);
  return <FormDialog title={`Edit ${user.username}`} onClose={onClose} busy={save.isPending} onSubmit={handleSubmit((v) => save.mutate(v))}><TextInput control={control} name="name" label="Name" /><SelectInput control={control} name="role" label="Role" options={enumOptions(ROLES)} /><CheckInput control={control} name="active" label="Account is active" /></FormDialog>;
}
function ResetPassword({ user, onClose }: { user: User; onClose: () => void }) {
  const { control, handleSubmit } = useForm({ resolver: zodResolver(resetPasswordSchema), defaultValues: { password: '' } });
  const save = useAction((v: { password: string }) => api.post(`/users/${user._id}/reset-password`, v), 'Password reset', onClose);
  return <FormDialog title={`Reset password for ${user.name}`} onClose={onClose} busy={save.isPending} action="Reset password" onSubmit={handleSubmit((v) => save.mutate(v))}><TextInput control={control} name="password" label="New password" autoComplete="off" helperText="The user is logged out and must change it at the next login." /></FormDialog>;
}

// --- Code lists ---
export function AdminCodes() {
  const lists = (useTokenColumns() ?? []).filter((c) => c.list && (c.active || hasCodes(c.list)));
  return (
    <><PageHead title="Code lists" note="The options of the dropdowns in tokens and register entries. Codes are part of register numbers, so only the name can be changed." />
      {lists.map((c) => <Section key={c.key} title={c.name}><Box sx={{ maxWidth: 640 }}><CodeList type={c.list} /></Box></Section>)}</>
  );
}

// --- Project members ---
const flagText: Record<MemberFlag, string> = { canCreateRegister: 'Create register entries', canReview: 'Verify entries and review drawings', isLead: 'Lead the project', canApproveIssue: 'Approve for issue', canIssue: 'Prepare and publish transmittals', canStandardsCheck: 'Do the coordinator standards check' };
export function AdminMembers() {
  const [params] = useSearchParams();
  const [projectId, setProject] = useState(params.get('project') ?? '');
  const [edit, setEdit] = useState<Member | 'new' | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const projects = useApi<ProjectRef[]>('/projects');
  const members = useApi<Member[]>(projectId ? `/members/${projectId}` : null);
  const remove = useAction((userId: string) => api.delete(`/members/${projectId}/${userId}`), 'Member removed', () => setRemoving(null));
  return (
    <><PageHead title="Project members" note="People see a project only when they are a member. At least two Architects are needed, because nobody can check their own work. Administrators can work in every project.">{projectId && <Button variant="contained" onClick={() => setEdit('new')}>Add member</Button>}</PageHead>
      <Loaded query={projects}>{(list) => list.length ? <TextField select label="Project" value={projectId} onChange={(e) => setProject(e.target.value)} sx={{ mb: 2, width: 360 }}>{list.map((p) => <MenuItem key={p._id} value={p._id}>{p.code} {p.name}</MenuItem>)}</TextField> : <Empty>There are no projects yet. Create one on the Projects page.</Empty>}</Loaded>
      {projectId && <Section title="Members"><Loaded query={members}>{(rows) => <DataTable rows={rows.filter((m) => m.role !== 'ADMIN')} rowKey={(m) => m.userId} empty="No members yet." columns={[
        { head: 'Name', cell: (m) => `${m.name}${m.active ? '' : ' (deactivated)'}` }, { head: 'Role', cell: (m) => label(m.role) }, { head: 'Rights', cell: (m) => MEMBER_FLAGS.filter((f) => m.flags[f]).map((f) => flagText[f]).join(', ') || 'Own tasks only' },
        { head: 'Actions', width: 170, cell: (m) => <Stack direction="row"><Button size="small" onClick={() => setEdit(m)}>Edit</Button><Button size="small" color="error" onClick={() => setRemoving(m)}>Remove</Button></Stack> },
      ]} />}</Loaded></Section>}
      {edit && <MemberForm projectId={projectId} member={edit === 'new' ? undefined : edit} existing={members.data ?? []} onClose={() => setEdit(null)} />}
      <Confirm open={!!removing} title={`Remove ${removing?.name}?`} text="They can no longer open this project. Their past work stays on record." action="Remove member" danger busy={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => remove.mutate(removing!.userId)} /></>
  );
}
function MemberForm({ projectId, member, existing, onClose }: { projectId: string; member?: Member; existing: Member[]; onClose: () => void }) {
  const users = (useApi<User[]>('/users').data ?? []).filter((u) => u.role !== 'ADMIN' && (member ? u._id === member.userId : u.active && !existing.some((m) => m.userId === u._id)));
  const { control, handleSubmit, watch } = useForm({ resolver: zodResolver(memberSchema), defaultValues: { userId: member?.userId ?? '', flags: member?.flags ?? { canCreateRegister: true, canReview: false, isLead: false, canApproveIssue: false, canIssue: false, canStandardsCheck: false } } });
  const architect = users.find((u) => u._id === watch('userId'))?.role === 'ARCHITECT';
  const save = useAction((v: z.output<typeof memberSchema>) => api.put(`/members/${projectId}`, architect ? v : { ...v, flags: { ...v.flags, ...Object.fromEntries(ARCHITECT_ONLY_FLAGS.map((f) => [f, false])) } }), 'Member saved', onClose);
  return <FormDialog title={member ? `Rights of ${member.name}` : 'Add member'} onClose={onClose} busy={save.isPending} onSubmit={handleSubmit((v) => save.mutate(v))}>
    <SelectInput control={control} name="userId" label="Person" disabled={!!member} options={users.map((u) => ({ value: u._id, label: `${u.name} (${label(u.role)})` }))} />
    <div>{MEMBER_FLAGS.map((f) => { const locked = ARCHITECT_ONLY_FLAGS.includes(f) && !architect; return <div key={f}><CheckInput control={control} name={`flags.${f}`} disabled={locked} label={flagText[f] + (locked ? ' (Architect only)' : '')} /></div>; })}</div></FormDialog>;
}

// --- Settings ---
const settingsForm = settingsSchema.extend({ folderTemplate: z.string().transform((t) => t.split('\n').map((l) => l.trim()).filter(Boolean)) });
export function AdminSettings() {
  return <><PageHead title="Settings" note="Rules that the client has not confirmed yet can be changed here." /><Loaded query={useApi<Settings & { currentRoot: string }>('/settings')}>{(s) => <SettingsForm key={JSON.stringify(s)} settings={s} />}</Loaded></>;
}
function SettingsForm({ settings: { currentRoot, ...settings } }: { settings: Settings & { currentRoot: string } }) {
  const { control, handleSubmit, formState } = useForm({ resolver: zodResolver(settingsForm), defaultValues: { ...settings, folderTemplate: settings.folderTemplate.join('\n') } });
  const save = useAction((v: z.output<typeof settingsForm>) => api.put('/settings', v), 'Settings saved');
  const scopes = { PROJECT_DOMAIN_CLASS: 'Per project, domain and classification', PROJECT_DOMAIN: 'Per project and domain', PROJECT: 'Per project' };
  return (
    <Paper variant="outlined" component="form" noValidate onSubmit={handleSubmit((v) => save.mutate(v))} sx={{ p: 3, maxWidth: 720 }}><Stack sx={{ gap: 2.5 }}>
      <TextInput control={control} name="studioName" label="Studio name" helperText="Shown at the top of the app and on transmittals" />
      <Typography variant="h2">Numbering</Typography><Alert severity="info">Decide these two before real work starts. They are locked after the first number is issued.</Alert>
      <SelectInput control={control} name="serialScope" label="Serial numbers run" options={SERIAL_SCOPES.map((s) => ({ value: s, label: scopes[s] }))} /><NumberInput control={control} name="serialStart" label="First serial number" sx={{ width: 220 }} />
      <TextInput control={control} name="revisionPrefix" label="Revision prefix" helperText="R gives R0, R1, R2" /><TextInput control={control} name="transmittalFormat" label="Transmittal number format" helperText="{YYYY} is the year, {NNNN} the running number" />
      <Typography variant="h2">Review and reports</Typography>
      <CheckInput control={control} name="coordinatorCheckEnabled" label="Studio Coordinator standards check is needed before a check can be confirmed" /><CheckInput control={control} name="keepLockedCopyUntilIssued" label="Keep the reviewed PDF copy until the revision is issued (otherwise it is deleted when the review cycle closes)" />
      <NumberInput control={control} name="reportBackdateDays" label="Late reports allowed (days)" sx={{ width: 220 }} />
      <Typography variant="h2">Folders</Typography>
      <TextInput control={control} name="saveFolderPattern" label="Save folder inside the project" helperText="Shown on each register item. You can use {DOMAIN} and {CLASS}, for example CAD\{CLASS}. Empty means the project folder." />
      <Alert severity={currentRoot.startsWith('\\\\') ? 'success' : 'warning'}>New projects are made in <Num>{currentRoot}</Num>.{!currentRoot.startsWith('\\\\') && ' This is a folder on this computer only. Enter the path of the office server below.'}</Alert>
      <TextInput control={control} name="projectsRoot" label="Projects folder on the office server" helperText="For example \\Server007\d\projects. It is checked when you save. Existing projects keep their folder." />
      <TextInput control={control} name="categoryFolders.GOVERNMENT" label="Folder for government projects" /><TextInput control={control} name="categoryFolders.RESIDENTIAL" label="Folder for residential projects" /><TextInput control={control} name="categoryFolders.COMMERCIAL" label="Folder for commercial projects" />
      <TextInput control={control} name="folderTemplate" label="Standard folders for new projects" multiline minRows={4} helperText="Made in every new project, one folder per line. {BUILDING} becomes the building name." />
      <Button type="submit" variant="contained" disabled={!formState.isDirty} loading={save.isPending} sx={{ alignSelf: 'flex-start' }}>Save settings</Button>
    </Stack></Paper>
  );
}
