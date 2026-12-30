import { useRef, useState, type ReactNode } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Paper, Stack, TextField, Typography } from '@mui/material';
import AddPhotoAlternate from '@mui/icons-material/AddPhotoAlternate';
import Close from '@mui/icons-material/Close';
import { IMAGE_TYPES, MAX_IMAGE_MB, MAX_IMAGES, shortTokenNo } from '@pims/shared';
import { api } from '../api/client';
import type { MyToken, TokenBase } from '../api/types';
import { useAction } from '../hooks/data';
import { Confirm, useToast } from './Feedback';
import { Num } from './Table';

type Image = NonNullable<TokenBase['images']>[number];
/** Small pictures. A click shows the picture large. */
function Pictures({ token: t, size, onRemove }: { token: Pick<TokenBase, '_id' | 'images'>; size: number; onRemove?: (image: Image) => void }) {
  const [open, setOpen] = useState<Image | null>(null);
  const url = (image: Image) => `/api/tokens/${t._id}/images/${image._id}`;
  return (
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
      {t.images?.map((image) => (
        <Box key={image._id} sx={{ position: 'relative' }}>
          <Box component="button" type="button" onClick={() => setOpen(image)} aria-label={`Open picture ${image.name}`} sx={{ p: 0, width: size, height: size, border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden', cursor: 'zoom-in', display: 'block' }}>
            <img src={url(image)} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </Box>
          {onRemove && <IconButton size="small" color="error" title="Delete picture" aria-label={`Delete picture ${image.name}`} onClick={() => onRemove(image)} sx={{ position: 'absolute', top: 3, right: 3, p: 0.25, backgroundColor: 'background.paper', '&:hover': { backgroundColor: 'background.paper' } }}><Close fontSize="small" /></IconButton>}
        </Box>
      ))}
      <Dialog open={Boolean(open)} onClose={() => setOpen(null)} maxWidth="xl">
        {open && <><DialogTitle sx={{ overflowWrap: 'anywhere' }}>{open.name || 'Picture'}</DialogTitle><DialogContent><img src={url(open)} alt={open.name} style={{ maxWidth: '100%', maxHeight: '75vh', display: 'block', margin: 'auto' }} /></DialogContent></>}
        <DialogActions><Button variant="contained" onClick={() => setOpen(null)}>Close</Button></DialogActions>
      </Dialog>
    </Stack>
  );
}
/** What the draftsman did, for everybody who sees the token. */
export function WorkDone({ token: t, size }: { token: Pick<TokenBase, '_id' | 'workNote' | 'images'>; /** Given where the column is called "Work done" already. */ size?: number }) {
  if (!t.workNote && !t.images?.length) return null;
  return (
    <Box sx={size ? undefined : { mt: 0.75, pl: 1, borderLeft: 3, borderColor: 'success.main' }}>
      {!size && <Typography color="success.main" sx={{ fontSize: '.85rem', fontWeight: 600 }}>Work done</Typography>}
      {t.workNote && <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '.95em', mb: 0.5 }}>{t.workNote}</Typography>}
      <Pictures token={t} size={size ?? 48} />
    </Box>
  );
}
/** The draftsman describes the work of an approved token here and adds pictures. */
export function WorkForm({ token: t, onDone }: { token: MyToken; onDone?: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState(t.workNote ?? '');
  const [removing, setRemoving] = useState<Image | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const changed = note.trim() !== (t.workNote ?? '');
  const saveNote = async () => { if (changed) await api.put(`/tokens/${t._id}/work`, { note }); };
  const save = useAction(saveNote, 'Work saved', onDone);
  const complete = useAction(async () => { await saveNote(); await api.post(`/tokens/${t._id}/complete`); }, 'Work completed');
  const upload = useAction(async (files: File[]) => { for (const file of files) await api.post(`/tokens/${t._id}/images?name=${encodeURIComponent(file.name)}`, file); }, 'Pictures added');
  const remove = useAction((image: Image) => api.delete(`/tokens/${t._id}/images/${image._id}`), 'Picture deleted', () => setRemoving(null));
  const count = t.images?.length ?? 0;
  const choose = (files: File[]) => {
    if (!files.length) return;
    if (files.some((f) => !(IMAGE_TYPES as readonly string[]).includes(f.type))) return toast('Only JPG, PNG and WebP pictures can be added.', 'error');
    if (files.some((f) => f.size > MAX_IMAGE_MB * 1024 * 1024)) return toast(`A picture can have at most ${MAX_IMAGE_MB} MB.`, 'error');
    if (count + files.length > MAX_IMAGES) return toast(`A token can have at most ${MAX_IMAGES} pictures.`, 'error');
    upload.mutate(files);
  };
  const busy = save.isPending || complete.isPending || upload.isPending;
  return (
    <Stack sx={{ gap: 1.5 }}>
      <TextField label="What work was done?" value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={3} fullWidth slotProps={{ htmlInput: { maxLength: 5000 } }} />
      {count > 0 && <Pictures token={t} size={96} onRemove={setRemoving} />}
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <input ref={picker} type="file" accept={IMAGE_TYPES.join(',')} multiple hidden aria-label={`Pictures of ${shortTokenNo(t.tokenNo)}`} onChange={(e) => { choose([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <Button variant="outlined" startIcon={<AddPhotoAlternate />} loading={upload.isPending} loadingPosition="start" disabled={busy || count >= MAX_IMAGES} onClick={() => picker.current!.click()}>Add images</Button>
        <Box sx={{ flex: 1 }} />
        <Button variant={t.can.complete ? 'outlined' : 'contained'} loading={save.isPending} disabled={busy || !changed} onClick={() => save.mutate()}>Save</Button>
        {t.can.complete && <Button variant="contained" color="success" loading={complete.isPending} disabled={busy} onClick={() => complete.mutate()}>Mark completed</Button>}
      </Stack>
      <Confirm open={Boolean(removing)} title="Delete this picture?" text="This cannot be undone." action="Delete picture" danger busy={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => remove.mutate(removing!)} />
    </Stack>
  );
}
export function WorkCard({ token: t, details }: { token: MyToken; details: { name: string; value: ReactNode }[] }) {
  return (
    <Paper component="article" aria-label={t.title} variant="outlined" sx={{ p: 2, borderRadius: 1.4, borderLeft: '6px solid', borderLeftColor: 'success.main' }}>
      <Typography color="text.secondary"><Num>{shortTokenNo(t.tokenNo)}</Num> · {t.taskId?.projectId?.code} {t.taskId?.projectId?.name}</Typography>
      <Typography sx={{ fontWeight: 600, fontSize: '1.1rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mb: 1 }}>{t.title}</Typography>
      {t.description && <Typography color="text.secondary" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mb: 1 }}>{t.description}</Typography>}
      <Box component="dl" sx={{ m: 0, mb: 2, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1.5 }}>
        {details.map((d, i) => <Box key={i}><Typography component="dt" color="text.secondary" sx={{ fontSize: '.85rem' }}>{d.name}</Typography><Box component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>{d.value}</Box></Box>)}
      </Box>
      <WorkForm token={t} />
    </Paper>
  );
}
