import { useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography } from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import { hasCodes } from '@pims/shared';
import { api } from '../api/client';
import type { Code } from '../api/types';
import { useAction, useCodes } from '../hooks/data';
import { Confirm, useToast } from './Feedback';
import { Num } from './Table';

/** The options of one list. Lists without visible codes keep the order in which they were made. */
export const inList = (codes: Code[], type: string) => {
  const list = codes.filter((c) => c.type === type);
  return hasCodes(type) ? list : list.sort((a, b) => a._id.localeCompare(b._id));
};

function Line({ code: c, onDelete }: { code: Code; onDelete: () => void }) {
  const [name, setName] = useState(c.label);
  const save = useAction((active: boolean) => api.put(`/codes/${c._id}`, { label: name, active }), 'Option saved');
  const changed = name.trim() && name.trim() !== c.label;
  return (
    <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); if (changed) save.mutate(c.active); }} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
      {hasCodes(c.type) && <Box sx={{ width: 110, flexShrink: 0, color: c.active ? undefined : 'text.secondary' }}><Num>{c.code}</Num></Box>}
      <TextField value={name} onChange={(e) => setName(e.target.value)} disabled={!c.active} sx={{ flex: 1 }} slotProps={{ htmlInput: { 'aria-label': `Name of ${c.label}`, maxLength: 100 } }} />
      {changed && c.active && <Button type="submit" size="small" variant="contained" disabled={save.isPending}>Save</Button>}
      {c.active
        ? <IconButton color="error" title="Delete" aria-label={`Delete ${c.label}`} onClick={onDelete}><DeleteOutline /></IconButton>
        : <><Typography color="text.secondary">Removed</Typography><Button size="small" disabled={save.isPending} onClick={() => save.mutate(true)} aria-label={`Use ${c.label} again`}>Use again</Button></>}
    </Box>
  );
}
/** Add, rename and delete the options of one dropdown. For the administrator. */
export function CodeList({ type }: { type: string }) {
  const toast = useToast();
  const list = inList(useCodes(), type);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<Code | null>(null);
  const withCode = hasCodes(type);
  const add = useAction(() => api.post('/codes', { type, code, label: name }), 'Option added', () => { setCode(''); setName(''); });
  const remove = useAction((c: Code) => api.delete<{ hidden: boolean }>(`/codes/${c._id}`), undefined, ({ hidden }) => {
    toast(hidden ? 'Option removed. Tokens and entries that use it keep it.' : 'Option deleted', 'success');
    setDeleting(null);
  });
  return (
    <Stack sx={{ gap: 1 }}>
      {list.map((c) => <Line key={`${c._id} ${c.label} ${c.active}`} code={c} onDelete={() => setDeleting(c)} />)}
      {!list.length && <Typography color="text.secondary">This list is empty.</Typography>}
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); if (name.trim() && (!withCode || code.trim())) add.mutate(); }} sx={{ display: 'flex', gap: 1, mt: 1, pt: 2, borderTop: 1, borderColor: 'divider' }}>
        {withCode && <TextField label="Code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} sx={{ width: 110 }} slotProps={{ htmlInput: { maxLength: 12 } }} />}
        <TextField label="New option" value={name} onChange={(e) => setName(e.target.value)} sx={{ flex: 1 }} slotProps={{ htmlInput: { maxLength: 100 } }} />
        <Button type="submit" variant="contained" disabled={!name.trim() || (withCode && !code.trim())} loading={add.isPending}>Add</Button>
      </Box>
      <Confirm open={Boolean(deleting)} title={`Delete "${deleting?.label}"?`} text="It can no longer be chosen. Tokens and register entries that already use it keep it." action="Delete option" danger busy={remove.isPending} onClose={() => setDeleting(null)} onConfirm={() => remove.mutate(deleting!)} />
    </Stack>
  );
}
export function CodeListDialog({ type, name, onClose }: { type: string; name: string; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="code-list">
      <DialogTitle id="code-list">{name} options</DialogTitle>
      <DialogContent><Box sx={{ pt: 1 }}><CodeList type={type} /></Box></DialogContent>
      <DialogActions><Button variant="contained" onClick={onClose}>Done</Button></DialogActions>
    </Dialog>
  );
}
