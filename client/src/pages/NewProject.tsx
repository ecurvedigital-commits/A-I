import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Box, Button, ButtonBase, Paper, Stack, Typography } from '@mui/material';
import AccountBalance from '@mui/icons-material/AccountBalanceOutlined';
import Apartment from '@mui/icons-material/ApartmentOutlined';
import Cottage from '@mui/icons-material/CottageOutlined';
import Folder from '@mui/icons-material/Folder';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { createProjectSchema, linkProjectSchema, projectCode, type ProjectCategory } from '@pims/shared';
import { api } from '../api/client';
import type { Project } from '../api/types';
import { Loaded } from '../components/Feedback';
import { NumberInput, TextInput } from '../components/fields';
import { label, today } from '../components/format';
import { FormDialog, PageHead, Section } from '../components/Page';
import { useAction, useApi } from '../hooks/data';

interface Options { yearFolder: string; folderTemplate: string[]; serial: string }
const kinds: [ProjectCategory, string, ReactNode][] = [
  ['GOVERNMENT', 'Departments, public buildings and tenders', <AccountBalance />],
  ['RESIDENTIAL', 'Houses, flats and private interiors', <Cottage />],
  ['COMMERCIAL', 'Offices, shops, hotels and other business work', <Apartment />],
];
const emptyMeta = { clientName: '', location: '', description: '' };

/** Step 1: the kind of project. Step 2: the details, beside the folders that will be made. */
export function NewProject() {
  const [kind, setKind] = useState<ProjectCategory | null>(null);
  const [linking, setLinking] = useState(false);
  if (kind) return <Details key={kind} category={kind} onBack={() => setKind(null)} />;
  return (
    <>
      <PageHead title="New project" note="What kind of project is it?" />
      <div className="grid grid-cols-3 gap-5 max-[1000px]:grid-cols-1">
        {kinds.map(([value, note, icon]) => (
          <ButtonBase key={value} onClick={() => setKind(value)} className="blueprint" sx={{ borderRadius: 1.8, p: 4, minHeight: 230, color: '#fff', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-end', textAlign: 'left', '& svg': { fontSize: 64, color: 'secondary.main', mb: 'auto' }, '&:hover': { outline: '3px solid', outlineColor: 'secondary.main' } }}>
            {icon}<Typography variant="h1" component="span">{label(value)}</Typography><span className="mt-1 text-[#cdd7fb]">{note}</span>
          </ButtonBase>))}
      </div>
      <Stack direction="row" sx={{ mt: 4, gap: 2, alignItems: 'center' }}><Typography color="text.secondary">Does the project already have a folder on the server?</Typography><Button variant="outlined" onClick={() => setLinking(true)}>Link existing folder</Button></Stack>
      {linking && <LinkProject onClose={() => setLinking(false)} />}
    </>
  );
}

const buildingFrom = (name: string) => {
  const first = name.split(',')[0].trim().toUpperCase();
  return !first || first.includes('BUILDING') ? first : `${first} BUILDING`;
};
function Details({ category, onBack }: { category: ProjectCategory; onBack: () => void }) {
  const go = useNavigate();
  const { control, handleSubmit, watch, setValue, formState } = useForm({
    resolver: zodResolver(createProjectSchema),
    defaultValues: { category, year: Number(today().slice(0, 4)), serial: '', name: '', buildingName: '', metadata: emptyMeta },
  });
  const [year, serial, name, building] = watch(['year', 'serial', 'name', 'buildingName']);
  const options = useApi<Options>(year >= 2000 && year <= 2100 ? `/projects/new-options?category=${category}&year=${year}` : null);
  const nextSerial = options.data?.serial;
  const { serial: ownSerial, buildingName: ownBuilding } = formState.dirtyFields;
  // Suggestions fill a field only until the person changes it.
  useEffect(() => { if (nextSerial && !ownSerial) setValue('serial', nextSerial); }, [nextSerial, ownSerial, setValue]);
  useEffect(() => { if (!ownBuilding) setValue('buildingName', buildingFrom(name)); }, [name, ownBuilding, setValue]);
  const save = useAction((v: z.output<typeof createProjectSchema>) => api.post<Project>('/projects', v), 'Project and folders created', (p) => go(`/projects/${p._id}?tab=files`));

  return (
    <>
      <PageHead title={`New ${label(category).toLowerCase()} project`} note="The folders are made on the file server when you create the project."><Button onClick={onBack}>Change kind</Button></PageHead>
      <div className="grid grid-cols-2 items-start gap-5 max-[1100px]:grid-cols-1">
        <Paper component="form" noValidate variant="outlined" sx={{ p: 3, borderRadius: 1.4 }} onSubmit={handleSubmit((v) => save.mutate(v))}><Stack sx={{ gap: 2 }}>
          <Stack direction="row" sx={{ gap: 2 }}><NumberInput control={control} name="year" label="Year" sx={{ width: 130 }} /><Box sx={{ width: 130 }}><TextInput control={control} name="serial" label="Number" /></Box>
            <div className="flex-1 rounded-[10px] bg-paper px-4 py-1"><span className="block text-xs text-muted">Project code</span><span className="font-din text-lg font-semibold">{Number(serial) > 0 ? projectCode(category, serial, year) : '–'}</span></div></Stack>
          <TextInput control={control} name="name" label="Project name" helperText="For example AUDITORIUM, Lakhanwala" autoFocus />
          <TextInput control={control} name="buildingName" label="Building name" helperText="Name of the building folder inside DPR and WORKING" />
          <TextInput control={control} name="metadata.clientName" label="Client" /><TextInput control={control} name="metadata.location" label="Location" /><TextInput control={control} name="metadata.description" label="Description" multiline minRows={2} />
          <Button type="submit" size="large" variant="contained" loading={save.isPending} disabled={!options.data} sx={{ alignSelf: 'flex-start' }}>Create project</Button>
        </Stack></Paper>
        <Section title="Folders that will be made">
          {options.isError ? <Alert severity="error">{options.error.message}</Alert> : <Loaded query={options}>{(o) => <>
            <Typography color="text.secondary" sx={{ overflowWrap: 'anywhere', mb: 1.5 }}>{o.yearFolder}</Typography>
            <FolderTree name={`${serial} ${name || 'Project name'}`} lines={o.folderTemplate.map((l) => l.replaceAll('{BUILDING}', building || 'BUILDING'))} />
          </>}</Loaded>}
        </Section>
      </div>
    </>
  );
}
function FolderTree({ name, lines }: { name: string; lines: string[] }) {
  // Every folder once, with its parents first.
  const paths = [...new Set(lines.flatMap((line) => { const parts = line.split(/[\\/]/).filter(Boolean); return parts.map((_, i) => parts.slice(0, i + 1).join('\\')); }))];
  const row = (key: string, text: string, depth: number) => <li key={key} className={`flex items-center gap-2 py-0.5 ${depth < 2 ? 'font-semibold' : ''}`} style={{ paddingLeft: depth * 26 }}><Folder fontSize="small" sx={{ color: depth < 2 ? 'primary.main' : 'secondary.dark' }} />{text}</li>;
  return <ul aria-label="New folders" className="m-0 list-none p-0">{row('', name, 0)}{paths.map((p) => { const parts = p.split('\\'); return row(p, parts[parts.length - 1], parts.length); })}</ul>;
}

function LinkProject({ onClose }: { onClose: () => void }) {
  const go = useNavigate();
  const { control, handleSubmit } = useForm({ resolver: zodResolver(linkProjectSchema), defaultValues: { code: '', name: '', folderPath: '', metadata: emptyMeta } });
  const save = useAction((v: z.output<typeof linkProjectSchema>) => api.post<Project>('/projects/link', v), 'Project created', (p) => go(`/projects/${p._id}?tab=files`));
  return (
    <FormDialog title="Link existing folder" onClose={onClose} busy={save.isPending} action="Create project" onSubmit={handleSubmit((v) => save.mutate(v))}>
      <TextInput control={control} name="folderPath" label="Project folder" helperText="Full network path. Nothing in the folder is changed." autoFocus />
      <TextInput control={control} name="code" label="Project code" helperText="Used in every number, for example G72_2026" /><TextInput control={control} name="name" label="Project name" />
      <TextInput control={control} name="metadata.clientName" label="Client" /><TextInput control={control} name="metadata.location" label="Location" />
    </FormDialog>
  );
}
