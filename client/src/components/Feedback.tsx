import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Snackbar, TextField, Typography } from '@mui/material';
import { Lottie } from './Lottie';
import type { UseQueryResult } from '@tanstack/react-query';

// --- Short messages at the bottom of the screen ---
type Toast = (message: string, kind: 'success' | 'error') => void;
const ToastContext = createContext<Toast>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const toast = useCallback<Toast>((message, kind) => setState({ message, kind }), []);
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <Snackbar open={!!state} autoHideDuration={state?.kind === 'error' ? 9000 : 3500} onClose={(_e, reason) => reason !== 'clickaway' && setState(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {state ? <Alert severity={state.kind} variant="filled" icon={state.kind === 'success' ? <Lottie name="success" size={30} loop={false} /> : undefined} sx={{ alignItems: 'center', borderRadius: 999 }} onClose={() => setState(null)}>{state.message}</Alert> : undefined}
      </Snackbar>
    </ToastContext.Provider>
  );
}

// --- Loading, error and empty states ---
export function Loaded<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) {
    return <Alert severity="error" action={<Button color="inherit" onClick={() => query.refetch()}>Try again</Button>}>{query.error.message}</Alert>;
  }
  return <Box sx={{ py: 6, textAlign: 'center' }}><Lottie name="loader" size={96} label="Loading" /></Box>;
}
export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex items-center gap-3 py-3"><Lottie name="empty" size={64} /><Typography color="text.secondary">{children}</Typography></div>
);

// --- Confirm before final actions, with an optional text field ---
interface ConfirmProps {
  open: boolean; title: string; text?: ReactNode; action: string; input?: string; inputRequired?: boolean; danger?: boolean;
  busy?: boolean; onClose: () => void; onConfirm: (text: string) => void;
}
export function Confirm({ open, title, text, action, input, inputRequired = true, danger, busy, onClose, onConfirm }: ConfirmProps) {
  const [value, setValue] = useState('');
  const close = () => { setValue(''); onClose(); };
  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="xs">
      <form onSubmit={(e) => { e.preventDefault(); onConfirm(value.trim()); setValue(''); }}>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          {text && <DialogContentText component="div" sx={{ mb: input ? 2 : 0 }}>{text}</DialogContentText>}
          {input && <TextField autoFocus label={input} value={value} onChange={(e) => setValue(e.target.value)} multiline minRows={2} fullWidth required={inputRequired} margin="dense" />}
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>Go back</Button>
          <Button type="submit" variant="contained" color={danger ? 'error' : 'primary'} disabled={busy || Boolean(input && inputRequired && !value.trim())}>{action}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
