import { useState } from 'react';
import { Button, MenuItem, TextField, Typography } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import type { z } from 'zod';
import { ISSUE_MODES, publishTransmittalSchema, transmittalSchema } from '@pims/shared';
import { api } from '../api/client';
import type { Issuable, Project, Transmittal } from '../api/types';
import { useCreating } from '../components/CreateInProject';
import { Confirm, Loaded } from '../components/Feedback';
import { DateInput, enumOptions, MultiInput, SelectInput, TextInput } from '../components/fields';
import { label, showDate, today } from '../components/format';
import { Facts, FormDialog, PageHead, Section } from '../components/Page';
import { StatusChip } from '../components/StatusChip';
import { DataTable, Num, TextLink } from '../components/Table';
import { useAction, useApi } from '../hooks/data';

export function Transmittals() {
  const [creating, setCreating] = useCreating();
  return (
    <><PageHead title="Transmittals" note="A draft issues nothing. Items become issued only when a transmittal is published."><Button variant="contained" onClick={() => setCreating(true)}>New transmittal</Button></PageHead>
      <Section title="All transmittals"><Loaded query={useApi<Transmittal[]>('/transmittals')}>{(rows) => <DataTable rows={rows} rowKey={(t) => t._id} empty="There are no transmittals yet." search={(t) => `${t.number} ${t.recipient} ${t.projectId.code}`} columns={[
        { head: 'Number', width: 160, cell: (t) => <TextLink to={`/transmittals/${t._id}`}>{t.number ?? 'No number yet'}</TextLink> }, { head: 'Project', cell: (t) => t.projectId.code }, { head: 'Recipient', cell: (t) => t.recipient }, { head: 'Items', width: 70, cell: (t) => t.items.length }, { head: 'Issued', cell: (t) => showDate(t.issuedDate) }, { head: 'Status', width: 120, cell: (t) => <StatusChip status={t.status} /> },
      ]} />}</Loaded></Section>{creating && <TransmittalForm onClose={() => setCreating(false)} />}</>
  );
}
function TransmittalForm({ transmittal, onClose }: { transmittal?: Transmittal; onClose: () => void }) {
  const go = useNavigate();
  const [projectId, setProject] = useState(transmittal?.projectId._id ?? '');
  const projects = useApi<Project[]>('/projects').data ?? [];
  const items = useApi<Issuable[]>(projectId ? `/transmittals/issuable?projectId=${projectId}` : null);
  const { control, handleSubmit, setValue } = useForm({ resolver: zodResolver(transmittalSchema), defaultValues: { recipient: transmittal?.recipient ?? '', purpose: transmittal?.purpose ?? '', revisionIds: transmittal?.items.map((i) => i.revisionId) ?? [] } });
  const save = useAction((v: z.output<typeof transmittalSchema>) => (transmittal ? api.put<{ _id?: string }>(`/transmittals/${transmittal._id}`, v) : api.post<{ _id?: string }>('/transmittals', { ...v, projectId })), 'Draft saved', (r) => (r._id ? go(`/transmittals/${r._id}`) : onClose()));
  return (
    <FormDialog title={transmittal ? 'Change draft' : 'New transmittal'} onClose={onClose} busy={save.isPending} action="Save draft" onSubmit={() => projectId && void handleSubmit((v) => save.mutate(v))()}>
      <TextField select required label="Project" value={projects.some((p) => p._id === projectId) ? projectId : ''} disabled={!!transmittal} onChange={(e) => { setProject(e.target.value); setValue('revisionIds', []); }}>{projects.map((p) => <MenuItem key={p._id} value={p._id}>{p.code} {p.name}</MenuItem>)}</TextField>
      <TextInput control={control} name="recipient" label="Recipient" /><TextInput control={control} name="purpose" label="Purpose" />
      {items.isError ? <Typography color="error">{items.error.message}</Typography> : projectId && items.data && !items.data.length ? <Typography color="text.secondary">No items are approved for issue in this project.</Typography>
        : <MultiInput control={control} name="revisionIds" label="Items and revisions" options={(items.data ?? []).map((i) => ({ value: i.revisionId, label: `${i.number} ${i.revisionLabel} ${i.title}` }))} />}
    </FormDialog>
  );
}
export function TransmittalDetail() {
  const { id } = useParams();
  const [dialog, setDialog] = useState<'edit' | 'approve' | 'publish' | 'cancel' | null>(null);
  const close = () => setDialog(null);
  const act = useAction((step: string) => api.post(`/transmittals/${id}/${step}`), 'Saved', close);
  return (
    <Loaded query={useApi<Transmittal>(`/transmittals/${id}`)}>{(t) => (
      <><PageHead title={t.number ?? 'Transmittal draft'} note={<StatusChip status={t.status} />}>
        <Button variant="outlined" href={`/api/transmittals/${id}/pdf`} target="_blank">{t.status === 'ISSUED' ? 'Open PDF' : 'Preview PDF'}</Button>
        {t.can.edit && <Button variant="outlined" onClick={() => setDialog('edit')}>Change draft</Button>}{t.can.cancel && <Button color="error" onClick={() => setDialog('cancel')}>Cancel transmittal</Button>}
        {t.can.approve && <Button variant="contained" onClick={() => setDialog('approve')}>Approve</Button>}{t.can.publish && <Button variant="contained" onClick={() => setDialog('publish')}>Publish</Button>}
      </PageHead>
        <Section title="Details"><Facts items={[['Project', `${t.projectId.code} ${t.projectId.name}`], ['Recipient', t.recipient], ['Purpose', t.purpose], ['Prepared by', t.createdBy?.name], ['Approved by', t.approvedBy?.name ?? '–'], ['Issued', t.issuedDate ? `${showDate(t.issuedDate)}, ${label(t.issueMode).toLowerCase()}` : 'Not issued']]} /></Section>
        <Section title="Items"><DataTable rows={t.items} rowKey={(i) => i.revisionId} empty="" columns={[{ head: 'Number', width: 200, cell: (i) => <TextLink to={`/items/${i.registerItemId}`}><Num>{i.number}</Num></TextLink> }, { head: 'Title', cell: (i) => i.title }, { head: 'Revision', width: 100, cell: (i) => i.revisionLabel }]} /></Section>
        {dialog === 'edit' && <TransmittalForm transmittal={t} onClose={close} />}{dialog === 'publish' && <Publish id={t._id} count={t.items.length} onClose={close} />}
        <Confirm open={dialog === 'approve'} title="Approve this transmittal?" text="It gets its number and can no longer be changed." action="Approve" busy={act.isPending} onClose={close} onConfirm={() => act.mutate('approve')} />
        <Confirm open={dialog === 'cancel'} title="Cancel this transmittal?" text="This is final. Nothing is issued." action="Cancel transmittal" danger busy={act.isPending} onClose={close} onConfirm={() => act.mutate('cancel')} /></>
    )}</Loaded>
  );
}
function Publish({ id, count, onClose }: { id: string; count: number; onClose: () => void }) {
  const { control, handleSubmit } = useForm({ resolver: zodResolver(publishTransmittalSchema), defaultValues: { issuedDate: today(), issueMode: 'EMAIL' as (typeof ISSUE_MODES)[number] } });
  const save = useAction((v: z.output<typeof publishTransmittalSchema>) => api.post(`/transmittals/${id}/publish`, v), 'Transmittal published', onClose);
  return <FormDialog title="Publish this transmittal?" onClose={onClose} busy={save.isPending} action="Publish" onSubmit={handleSubmit((v) => save.mutate(v))}>
    <Typography>{count} item(s) become issued. This cannot be undone. Send the files to the recipient yourself.</Typography><DateInput control={control} name="issuedDate" label="Actual date of issue" /><SelectInput control={control} name="issueMode" label="How is it sent?" options={enumOptions(ISSUE_MODES)} /></FormDialog>;
}
