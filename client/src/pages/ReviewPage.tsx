import { useState } from 'react';
import { Alert, Box, Button, IconButton, List, ListItem, ListItemButton, ListItemText, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material';
import Cloud from '@mui/icons-material/CloudOutlined';
import CropSquare from '@mui/icons-material/CropSquare';
import Delete from '@mui/icons-material/DeleteOutlined';
import Place from '@mui/icons-material/PlaceOutlined';
import TextFields from '@mui/icons-material/TextFields';
import { useParams } from 'react-router';
import type { Shape } from '@pims/shared';
import { api } from '../api/client';
import type { ReviewDetail } from '../api/types';
import { Confirm, Empty, Loaded } from '../components/Feedback';
import { label, showTime } from '../components/format';
import { MarkupLayer, type Position } from '../components/MarkupLayer';
import { FormDialog, PageHead, Section } from '../components/Page';
import { PdfViewer } from '../components/PdfViewer';
import { StatusChip } from '../components/StatusChip';
import { Num, TextLink } from '../components/Table';
import { useAction, useApi, useMembers } from '../hooks/data';

const tools: [Shape, string, React.ReactNode][] = [['PIN', 'Pin: click a point', <Place />], ['RECTANGLE', 'Rectangle: drag over an area', <CropSquare />], ['CLOUD', 'Cloud: drag over an area', <Cloud />], ['TEXT', 'Text: click a point', <TextFields />]];

export default function ReviewPage() {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const [tool, setTool] = useState<Shape | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drawn, setDrawn] = useState<{ shape: Shape; position: Position } | null>(null);
  const [dialog, setDialog] = useState<'return' | 'confirm' | 'standards' | 'reassign' | null>(null);
  const act = useAction(({ step, comment }: { step: string; comment?: string }) => api.post(`/reviews/${id}/${step}`, { comment }), 'Saved', () => { setDialog(null); setTool(null); });
  const add = useAction((comment: string) => api.post(`/annotations/${id}`, { ...drawn, page, comment }), undefined, () => setDrawn(null));
  const remove = useAction((markId: string) => api.delete(`/annotations/${id}/${markId}`));

  return (
    <Loaded query={useApi<ReviewDetail>(`/reviews/${id}`)}>{(r) => {
      const marks = r.annotations.map((a, i) => ({ ...a, number: i + 1 }));
      return (
        <>
          <PageHead title={<><Num>{r.registerItemId.number}</Num> {r.registerItemId.title}</>} note={<Stack direction="row" component="span" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <StatusChip status={r.outcome} text={r.outcome === 'OPEN' ? 'Under review' : undefined} /> {r.revisionId.revisionLabel}, cycle {r.cycleNo}, sent by {r.submittedBy.name}, {showTime(r.createdAt)}, reviewer {r.reviewerId.name} <TextLink to={`/items/${r.registerItemId._id}`}>Open item</TextLink></Stack>}>
            {r.can.reassign && <Button onClick={() => setDialog('reassign')}>Change reviewer</Button>}
            {r.can.standardsCheck && <Button variant="contained" onClick={() => setDialog('standards')}>Standards check done</Button>}
            {r.can.review && <><Button variant="outlined" color="error" onClick={() => setDialog('return')}>Return for correction</Button><Button variant="contained" disabled={r.standardsRequired && !r.standardsCheckedAt} onClick={() => setDialog('confirm')}>Confirm check</Button></>}
          </PageHead>
          {r.fileState === 'CHANGED' && <Alert severity="warning" sx={{ mb: 2 }}>{r.lockedCopy ? 'The PDF on the file server has changed since it was submitted. You see the version that was submitted.' : 'The PDF on the file server has changed since this review. The markups below may no longer be in the right place.'}</Alert>}
          {r.fileState === 'MISSING' && <Alert severity="error" sx={{ mb: 2 }}>The PDF is no longer on the file server at <Num>{r.file.path}</Num>.{r.lockedCopy && ' You see the version that was submitted.'}</Alert>}
          {r.fileState === 'UNAVAILABLE' && <Alert severity="error" sx={{ mb: 2 }}>The file server cannot be reached, so the PDF could not be compared.</Alert>}
          {r.standardsRequired && r.outcome === 'OPEN' && !r.standardsCheckedAt && <Alert severity="info" sx={{ mb: 2 }}>The Studio Coordinator standards check is needed before the check can be confirmed.</Alert>}
          {r.standardsCheckedAt && <Alert severity="success" sx={{ mb: 2 }}>Standards check done by {r.standardsCheckedBy?.name}{r.standardsComment && `: ${r.standardsComment}`}</Alert>}
          {r.comment && <Alert severity={r.outcome === 'RETURNED' ? 'warning' : 'success'} sx={{ mb: 2 }}>{r.reviewerId.name}: {r.comment}</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 300px', gap: 2, alignItems: 'start' }}>
            <PdfViewer url={`/api/reviews/${id}/file`} page={page} onPage={setPage}
              tools={r.can.review && <ToggleButtonGroup size="small" exclusive value={tool} onChange={(_e, t) => setTool(t)} aria-label="Markup tools">{tools.map(([shape, text, icon]) => <ToggleButton key={shape} value={shape} aria-label={label(shape)}><Tooltip title={text}><span style={{ display: 'flex' }}>{icon}</span></Tooltip></ToggleButton>)}</ToggleButtonGroup>}
              overlay={(size) => <MarkupLayer size={size} annotations={marks.filter((m) => m.page === page)} tool={r.can.review ? tool : null} selected={selected} onSelect={setSelected} onDraw={(shape, position) => setDrawn({ shape, position })} />} />
            <Section title={`Markups (${marks.length})`}>
              {!marks.length && <Empty>{r.can.review ? 'Choose a tool above the drawing to add a markup.' : 'There are no markups.'}</Empty>}
              <List dense disablePadding sx={{ maxHeight: '60vh', overflow: 'auto' }}>{marks.map((m) => (
                <ListItem key={m._id} disablePadding secondaryAction={r.can.review && <IconButton edge="end" aria-label={`Delete markup ${m.number}`} onClick={() => remove.mutate(m._id)}><Delete /></IconButton>}>
                  <ListItemButton selected={selected === m._id} onClick={() => { setPage(m.page); setSelected(m._id); }}><ListItemText primary={`${m.number}. ${m.comment || label(m.shape)}`} secondary={`Page ${m.page}, ${label(m.shape).toLowerCase()}`} /></ListItemButton>
                </ListItem>))}</List>
            </Section>
          </Box>
          <Confirm key={drawn ? 'drawing' : 'idle'} open={!!drawn} title={drawn?.shape === 'TEXT' ? 'Text on the drawing' : 'Comment for this markup'} input={drawn?.shape === 'TEXT' ? 'Text' : 'Comment'} inputRequired={drawn?.shape === 'TEXT'} action="Add markup" busy={add.isPending} onClose={() => setDrawn(null)} onConfirm={(c) => add.mutate(c)} />
          <Confirm open={dialog === 'return'} title="Return for correction?" text={`${r.submittedBy.name} will see your ${marks.length} markup(s). You cannot change them afterwards.`} input="Comment (needed if there are no markups)" inputRequired={!marks.length} action="Return for correction" danger busy={act.isPending} onClose={() => setDialog(null)} onConfirm={(comment) => act.mutate({ step: 'return', comment })} />
          <Confirm open={dialog === 'confirm'} title="Confirm this check?" text="The drawing is then checked. It still needs approval before it can be issued." input="Comment (optional)" inputRequired={false} action="Confirm check" busy={act.isPending} onClose={() => setDialog(null)} onConfirm={(comment) => act.mutate({ step: 'confirm-check', comment })} />
          <Confirm open={dialog === 'standards'} title="Standards check done?" input="Comment (optional)" inputRequired={false} action="Standards check done" busy={act.isPending} onClose={() => setDialog(null)} onConfirm={(comment) => act.mutate({ step: 'standards-check', comment })} />
          {dialog === 'reassign' && <Reassign review={r} onClose={() => setDialog(null)} />}
        </>
      );
    }}</Loaded>
  );
}
function Reassign({ review, onClose }: { review: ReviewDetail; onClose: () => void }) {
  const [reviewerId, setReviewer] = useState('');
  const people = useMembers(review.projectId._id).filter((m) => m.active && m.flags.canReview && m.userId !== review.submittedBy._id && m.userId !== review.reviewerId._id);
  const save = useAction(() => api.post(`/reviews/${review._id}/reassign`, { reviewerId }), 'Reviewer changed', onClose);
  return <FormDialog title="Change reviewer" onClose={onClose} busy={save.isPending} onSubmit={() => reviewerId && save.mutate()}>
    <TextField select label="New reviewer" value={reviewerId} onChange={(e) => setReviewer(e.target.value)} helperText={people.length ? '' : 'There is no other reviewer in this project.'}>{people.map((m) => <MenuItem key={m.userId} value={m.userId}>{m.name}</MenuItem>)}</TextField></FormDialog>;
}
