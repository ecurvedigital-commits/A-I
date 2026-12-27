import type { ReactNode } from 'react';
import { Button, Paper, Stack, Typography } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { changePasswordSchema, loginSchema } from '@pims/shared';
import { api } from '../api/client';
import type { Me } from '../api/types';
import { Lottie } from '../components/Lottie';
import { TextInput } from '../components/fields';
import { useAction } from '../hooks/data';

const Card = ({ title, note, children, plain }: { title: string; note?: string; children: ReactNode; plain?: boolean }) => {
  const form = <div className="w-full max-w-[380px]"><Typography variant="h1">{title}</Typography>{note && <Typography color="text.secondary" sx={{ mt: 1 }}>{note}</Typography>}{children}</div>;
  if (plain) return <Paper variant="outlined" sx={{ p: 4, display: 'inline-block' }}>{form}</Paper>;
  return (
    <main className="grid min-h-screen grid-cols-[1.15fr_1fr] bg-white max-[900px]:grid-cols-1">
      <div className="blueprint flex flex-col items-center justify-center p-10 text-white max-[900px]:hidden">
        <Lottie name="blueprint" size={440} loop={false} />
        <p className="mt-8 mb-0 max-w-[400px] text-center font-din text-2xl leading-snug">Drawings, tasks and daily reports in one place.</p>
      </div>
      <div className="flex items-center justify-center p-8">{form}</div>
    </main>
  );
};

export function Login({ onDone }: { onDone: (me: Me) => void }) {
  const { control, handleSubmit } = useForm({ resolver: zodResolver(loginSchema), defaultValues: { username: '', password: '' } });
  const login = useAction((v: z.output<typeof loginSchema>) => api.post<Me>('/auth/login', v), undefined, onDone);
  return (
    <Card title="A+I PIMS" note="Production Personnel Portal">
      <Stack component="form" noValidate sx={{ gap: 2, mt: 3 }} onSubmit={handleSubmit((v) => login.mutate(v))}>
        <TextInput control={control} name="username" label="Username" autoComplete="username" autoFocus />
        <TextInput control={control} name="password" label="Password" type="password" autoComplete="current-password" />
        <Button type="submit" variant="contained" size="large" loading={login.isPending}>Log in</Button>
        <Typography variant="body2" color="text.secondary">Forgot your password? Ask the administrator for a new one.</Typography>
      </Stack>
    </Card>
  );
}

const form = changePasswordSchema.extend({ repeat: z.string() }).refine((v) => v.newPassword === v.repeat, { path: ['repeat'], message: 'The two passwords are not the same' });
export function ChangePassword({ onDone, own }: { onDone: (me: Me) => void; own?: boolean }) {
  const { control, handleSubmit, reset } = useForm({ resolver: zodResolver(form), defaultValues: { currentPassword: '', newPassword: '', repeat: '' } });
  const save = useAction((v: z.output<typeof form>) => api.post<Me>('/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword }), 'Password changed', (me) => { reset(); onDone(me); });
  return (
    <Card plain={own} title={own ? 'Change password' : 'Choose your password'} note={own ? 'Other computers will be logged out.' : 'The password you received works only once. Choose your own to continue.'}>
      <Stack component="form" noValidate sx={{ gap: 2, mt: 3 }} onSubmit={handleSubmit((v) => save.mutate(v))}>
        <TextInput control={control} name="currentPassword" label="Current password" type="password" autoComplete="current-password" />
        <TextInput control={control} name="newPassword" label="New password" type="password" autoComplete="new-password" helperText="At least 10 characters" />
        <TextInput control={control} name="repeat" label="Repeat new password" type="password" autoComplete="new-password" />
        <Button type="submit" variant="contained" loading={save.isPending}>Save password</Button>
      </Stack>
    </Card>
  );
}
