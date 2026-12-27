import type { ReactNode } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack, Tooltip, Typography } from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopy';
import { useToast } from './Feedback';
import { copyText } from './format';

export function PageHead({ title, note, children }: { title: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <Stack direction="row" sx={{ mb: 3, gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
      <Box sx={{ flex: 1, minWidth: 280 }}>
        <Typography variant="h1">{title}</Typography>
        {note && <Typography component="div" color="text.secondary" sx={{ mt: 0.5 }}>{note}</Typography>}
      </Box>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} className="no-print">{children}</Stack>
    </Stack>
  );
}
export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Paper component="section" variant="outlined" sx={{ p: 2.5, mb: 2.5, borderRadius: 1.4 }}>
      <Stack direction="row" sx={{ mb: 1.5, alignItems: 'center', gap: 1 }}><Typography variant="h2" sx={{ flex: 1 }}>{title}</Typography>{action}</Stack>
      {children}
    </Paper>
  );
}
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: '170px 1fr', rowGap: 1, columnGap: 2 }}>
      {items.map(([k, v]) => <Box key={k} sx={{ display: 'contents' }}><Typography component="dt" color="text.secondary">{k}</Typography><Box component="dd" sx={{ m: 0, overflowWrap: 'anywhere' }}>{v}</Box></Box>)}
    </Box>
  );
}
export function CopyButton({ text, label, variant = 'outlined' }: { text: string; label: string; variant?: 'outlined' | 'contained' | 'text' }) {
  const toast = useToast();
  return (
    <Tooltip title={text}>
      <Button size="small" variant={variant} startIcon={<ContentCopy />} onClick={() => copyText(text).then(() => toast('Copied', 'success'), () => toast('Copying was not possible.', 'error'))}>{label}</Button>
    </Tooltip>
  );
}
export function FormDialog({ title, onClose, onSubmit, busy, action = 'Save', children, wide }: {
  title: string; onClose: () => void; onSubmit: () => void; busy: boolean; action?: string; children: ReactNode; wide?: boolean;
}) {
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth={wide ? 'md' : 'sm'}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent><Stack sx={{ gap: 2, pt: 1 }}>{children}</Stack></DialogContent>
        <DialogActions><Button onClick={onClose}>Go back</Button><Button type="submit" variant="contained" loading={busy}>{action}</Button></DialogActions>
      </form>
    </Dialog>
  );
}
