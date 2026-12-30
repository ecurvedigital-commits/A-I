import { useState } from 'react';
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import DragIndicator from '@mui/icons-material/DragIndicator';
import Visibility from '@mui/icons-material/Visibility';
import type { ColumnKind } from '@pims/shared';
import { api } from '../api/client';
import type { TokenColumn, User } from '../api/types';
import { useAction, useApi, useIsAdmin, useTokenColumns } from '../hooks/data';
import { CodeListDialog } from './CodeList';
import { Confirm, Loaded, useToast } from './Feedback';

const KIND_TEXT: Record<TokenColumn['kind'], string> = { TEXT: 'Text', LIST: 'Dropdown', DATE: 'Date', FIXED: '' };

/** Every token still needs these values, so they come from somewhere else. */
const NEEDED: Record<string, string> = {
  projectId: ' When there is more than one project, it is chosen next to the task or above the sheet.',
  title: ' New tokens are then named after their deliverable and type.',
  assignedTo: ' The person is then chosen above the sheet.',
};
const GROUPS = [['ARCHITECT', 'Architects'], ['DRAFTSMAN', 'Draftsmen']] as const;
/** The administrator ticks the people who see a column. */
function WhoSees({ column: c, people, onClose }: { column: TokenColumn; people: User[]; onClose: () => void }) {
  const [hidden, setHidden] = useState(() => new Set(c.hiddenFor));
  const save = useAction(() => api.put(`/token-columns/${c._id}`, { name: c.name, active: true, hiddenFor: people.map((p) => p._id).filter((id) => hidden.has(id)) }), 'Saved', onClose);
  const show = (list: User[], on: boolean) => setHidden((old) => { const next = new Set(old); for (const p of list) if (on) next.delete(p._id); else next.add(p._id); return next; });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="who-sees">
      <DialogTitle id="who-sees">Who sees "{c.name}"?</DialogTitle>
      <DialogContent>
        {GROUPS.map(([role, title]) => {
          const list = people.filter((p) => p.role === role);
          const seen = list.filter((p) => !hidden.has(p._id)).length;
          return list.length > 0 && (
            <Box key={role} sx={{ mb: 1.5 }}>
              <FormControlLabel label={<strong>All {title.toLowerCase()}</strong>} control={<Checkbox checked={seen === list.length} indeterminate={seen > 0 && seen < list.length} onChange={() => show(list, seen < list.length)} />} />
              <Stack sx={{ pl: 3.5 }}>{list.map((p) => <FormControlLabel key={p._id} label={p.name} control={<Checkbox size="small" checked={!hidden.has(p._id)} onChange={(e) => show([p], e.target.checked)} />} />)}</Stack>
            </Box>);
        })}
        <Alert severity="info">Administrators see every column. New users see it too, until you untick them here.</Alert>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Go back</Button><Button variant="contained" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></DialogActions>
    </Dialog>
  );
}
interface LineProps {
  column: TokenColumn; first: boolean; last: boolean; busy: boolean; target: boolean; people: User[]; onPeople: () => void; onOptions: () => void; onDelete: () => void; onMove: (by: -1 | 1) => void;
  onDrag: () => void; onOver: () => void; onDrop: () => void;
}
function Line({ column: c, first, last, busy, target, people, onPeople, onOptions, onDelete, onMove, onDrag, onOver, onDrop }: LineProps) {
  const [name, setName] = useState(c.name);
  const save = useAction(() => api.put(`/token-columns/${c._id}`, { name: name.trim(), active: true }), 'Column saved');
  const changed = name.trim() && name.trim() !== c.name;
  const seen = people.filter((p) => !c.hiddenFor?.includes(p._id)).length;
  return (
    <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); if (changed) save.mutate(); }} onDragOver={(e) => { e.preventDefault(); onOver(); }} onDrop={(e) => { e.preventDefault(); onDrop(); }}
      sx={{ display: 'flex', gap: 0.5, alignItems: 'center', borderRadius: 1, backgroundColor: target ? 'action.selected' : undefined }}>
      <Box draggable title="Drag to move" onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.name); onDrag(); }} sx={{ cursor: 'grab', color: 'text.secondary', display: 'flex' }}><DragIndicator /></Box>
      <IconButton size="small" title="Move up" aria-label={`Move ${c.name} up`} disabled={first || busy} onClick={() => onMove(-1)}><ArrowUpward fontSize="small" /></IconButton>
      <IconButton size="small" title="Move down" aria-label={`Move ${c.name} down`} disabled={last || busy} onClick={() => onMove(1)}><ArrowDownward fontSize="small" /></IconButton>
      <TextField value={name} onChange={(e) => setName(e.target.value)} sx={{ flex: 1 }} slotProps={{ htmlInput: { 'aria-label': `Name of column ${c.name}`, maxLength: 40 } }} />
      {changed && <Button type="submit" size="small" variant="contained" disabled={save.isPending}>Save</Button>}
      <Typography color="text.secondary" sx={{ width: 76, pl: 0.5, fontSize: '.92rem' }}>{KIND_TEXT[c.kind]}</Typography>
      <Box sx={{ width: 72 }}>{c.list && <Button size="small" onClick={onOptions} aria-label={`Options of ${c.name}`}>Options</Button>}</Box>
      <Button size="small" onClick={onPeople} title="Who sees this column" aria-label={`Who sees ${c.name}`} startIcon={<Visibility />} color={seen < people.length ? 'warning' : 'primary'} sx={{ width: 118, whiteSpace: 'nowrap', justifyContent: 'flex-start' }}>{seen === people.length ? 'Everyone' : seen ? `${seen} of ${people.length}` : 'Admin only'}</Button>
      <Box sx={{ width: 40 }}><IconButton color="error" title="Delete" aria-label={`Delete column ${c.name}`} onClick={onDelete}><DeleteOutline /></IconButton></Box>
    </Box>
  );
}
function ColumnsDialog({ onClose }: { onClose: () => void }) {
  const users = useApi<User[]>('/users');
  const people = (users.data ?? []).filter((u) => u.active && u.role !== 'ADMIN');
  const [showing, setShowing] = useState<TokenColumn | null>(null);
  const toast = useToast();
  const all = useTokenColumns() ?? [];
  const columns = all.filter((c) => c.active);
  const removed = all.filter((c) => !c.active);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const order = useAction((ids: string[]) => api.put('/token-columns/order', { ids }));
  const restore = useAction((c: TokenColumn) => api.put(`/token-columns/${c._id}`, { name: c.name, active: true }), 'Column is back');
  /** Puts a column at the place of another one. Deleted columns go to the end. */
  const move = (id: string, to: number) => {
    const ids = columns.map((c) => c._id).filter((x) => x !== id);
    ids.splice(to, 0, id);
    if (ids.some((x, i) => x !== columns[i]._id)) order.mutate([...ids, ...removed.map((c) => c._id)]);
  };
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ColumnKind>('TEXT');
  const [options, setOptions] = useState<TokenColumn | null>(null);
  const [deleting, setDeleting] = useState<TokenColumn | null>(null);
  // A new dropdown has no options yet, so its list opens straight away.
  const add = useAction(() => api.post<TokenColumn>('/token-columns', { name, kind }), 'Column added', (c) => { setName(''); if (c.list) setOptions(c); });
  const remove = useAction((c: TokenColumn) => api.delete<{ hidden: boolean }>(`/token-columns/${c._id}`), undefined, ({ hidden }) => {
    toast(hidden ? 'Column deleted. You can use it again from the list below.' : 'Column deleted', 'success');
    setDeleting(null);
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="token-columns" onDragEnd={() => { setDragged(null); setOver(null); }}>
      <DialogTitle id="token-columns">Edit columns<Typography color="text.secondary">For the token sheet and the token lists of everybody. Drag a column, or use the arrows, to change its place. The eye shows who sees it.</Typography></DialogTitle>
      <DialogContent>
        <Loaded query={users}>{() => <Stack sx={{ gap: 1, pt: 1 }}>
          {columns.map((c, i) => <Line key={`${c._id} ${c.name}`} column={c} first={i === 0} last={i === columns.length - 1} busy={order.isPending} target={Boolean(dragged) && over === c._id && dragged !== c._id}
            people={people} onPeople={() => setShowing(c)} onOptions={() => setOptions(c)} onDelete={() => setDeleting(c)} onMove={(by) => move(c._id, i + by)}
            onDrag={() => setDragged(c._id)} onOver={() => setOver(c._id)} onDrop={() => { if (dragged && !order.isPending) move(dragged, i); setDragged(null); setOver(null); }} />)}
        </Stack>}</Loaded>
        {removed.length > 0 && <>
          <Typography sx={{ mt: 2.5, mb: 0.5, fontWeight: 600 }}>Deleted columns</Typography>
          {removed.map((c) => <Stack key={c._id} direction="row" sx={{ alignItems: 'center', py: 0.25 }}><Typography color="text.secondary" sx={{ flex: 1 }}>{c.name}</Typography><Button size="small" disabled={restore.isPending} onClick={() => restore.mutate(c)} aria-label={`Use ${c.name} again`}>Use again</Button></Stack>)}
        </>}
      </DialogContent>
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(); }} sx={{ display: 'flex', gap: 1, px: 3, py: 2, borderTop: 1, borderColor: 'divider' }}>
        <TextField label="New column" value={name} onChange={(e) => setName(e.target.value)} sx={{ flex: 1 }} slotProps={{ htmlInput: { maxLength: 40 } }} />
        <TextField select label="Type" value={kind} onChange={(e) => setKind(e.target.value as ColumnKind)} sx={{ width: 130 }}>{(['TEXT', 'LIST', 'DATE'] as const).map((k) => <MenuItem key={k} value={k}>{KIND_TEXT[k]}</MenuItem>)}</TextField>
        <Button type="submit" variant="contained" disabled={!name.trim()} loading={add.isPending}>Add</Button>
      </Box>
      <DialogActions><Button variant="contained" onClick={onClose}>Done</Button></DialogActions>
      {showing && <WhoSees column={showing} people={people} onClose={() => setShowing(null)} />}
      {options && <CodeListDialog type={options.list} name={options.name} onClose={() => setOptions(null)} />}
      <Confirm open={Boolean(deleting)} title={`Delete the column "${deleting?.name}"?`} text={`It disappears from the sheet and the lists. Values that tokens have already are kept, and you can then use the column again.${deleting?.builtIn ? NEEDED[deleting.key] ?? '' : ''}`} action="Delete column" danger busy={remove.isPending} onClose={() => setDeleting(null)} onConfirm={() => remove.mutate(deleting!)} />
    </Dialog>
  );
}
/** Only the administrator sees this button. */
export function EditColumns() {
  const [open, setOpen] = useState(false);
  if (!useIsAdmin()) return null;
  return <><Button variant="outlined" onClick={() => setOpen(true)} sx={{ whiteSpace: 'nowrap' }}>Edit columns</Button>{open && <ColumnsDialog onClose={() => setOpen(false)} />}</>;
}
