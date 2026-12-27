import { useState, type ReactNode } from 'react';
import { Alert, Button, MenuItem, TextField } from '@mui/material';
import { useSearchParams } from 'react-router';
import type { Project } from '../api/types';
import { useApi } from '../hooks/data';
import { FormDialog } from './Page';

/** Opens a "new" form straight away when the address ends in ?new=1, as the dashboard buttons do. */
export function useCreating() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.has('new'));
  const change = (next: boolean) => { setOpen(next); if (!next && params.has('new')) setParams({}, { replace: true }); };
  return [open, change] as const;
}

/** A button for work that belongs to a project: first asks for the project, then shows the form. */
export function CreateInProject({ text, children }: { text: string; children: (project: Project, close: () => void) => ReactNode }) {
  const [open, setOpen] = useCreating();
  const [chosen, setChosen] = useState('');
  const [ready, setReady] = useState(false);
  const query = useApi<Project[]>(open ? '/projects' : null);
  const projects = (query.data ?? []).filter((p) => p.status === 'ACTIVE');
  const project = projects.length === 1 ? projects[0] : projects.find((p) => p._id === chosen);
  const close = () => { setOpen(false); setReady(false); setChosen(''); };
  return (
    <>
      <Button variant="contained" onClick={() => setOpen(true)}>{text}</Button>
      {open && query.data && (project && (ready || projects.length === 1) ? children(project, close) : (
        <FormDialog title={text} onClose={close} busy={false} action="Continue" onSubmit={() => project && setReady(true)}>
          {projects.length ? <TextField select required label="Project" value={chosen} onChange={(e) => setChosen(e.target.value)}>{projects.map((p) => <MenuItem key={p._id} value={p._id}>{p.code} {p.name}</MenuItem>)}</TextField>
            : <Alert severity="info">There is no active project yet. Create a project first.</Alert>}
        </FormDialog>
      ))}
    </>
  );
}
