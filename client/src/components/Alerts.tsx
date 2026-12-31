import { useEffect, useRef, useState } from 'react';
import { Button, IconButton, Paper, Portal, Tooltip, Typography } from '@mui/material';
import Bell from '@mui/icons-material/NotificationsActiveOutlined';
import BellOff from '@mui/icons-material/NotificationsOffOutlined';
import Close from '@mui/icons-material/Close';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { shortTokenNo } from '@pims/shared';
import { api } from '../api/client';
import type { Inbox } from '../api/types';
import { useAction, useMe } from '../hooks/data';

type Message = Inbox['items'][number];
const OFF = 'pims-alerts-off';
const SOUNDED = 'pims-alerts-last';
let audio: AudioContext | undefined;

/** Browsers only allow sound after the person has clicked or typed something on the page. */
function unlock() {
  try { audio ??= new AudioContext(); if (audio.state === 'suspended') void audio.resume(); } catch { /* this browser has no sound */ }
}
/** Three rising notes. Made here, so no sound file has to be loaded. */
function chime() {
  unlock();
  if (audio?.state !== 'running') return;
  [659, 880, 1175].forEach((pitch, i) => {
    const at = audio!.currentTime + i * 0.16;
    const [tone, volume] = [audio!.createOscillator(), audio!.createGain()];
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
    tone.connect(volume).connect(audio!.destination);
    tone.start(at);
    tone.stop(at + 0.5);
  });
}
const canPopUp = () => 'Notification' in window && Notification.permission === 'granted';

/** Sound and a message as soon as something new is in the Inbox. The button turns the sound off and on. */
export function Alerts() {
  const go = useNavigate();
  const me = useMe().data?.user.id;
  const [off, setOff] = useState(() => localStorage.getItem(OFF) === '1');
  const [fresh, setFresh] = useState<Message[]>([]);
  const seen = useRef<{ user?: string; last: string } | null>(null);
  const read = useAction((id: string) => api.post(`/notifications/${id}/read`));
  // Also while another program or tab is in front: that is when a sound is needed most.
  const { data } = useQuery({ queryKey: ['/notifications'], queryFn: () => api.get<Inbox>('/notifications'), refetchInterval: 10_000, refetchIntervalInBackground: true });

  useEffect(() => {
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);

  const open = (m: Message) => { setFresh([]); if (!m.readAt) read.mutate(m._id); go(m.link || '/inbox'); };
  useEffect(() => {
    if (!data) return;
    const newest = data.items.reduce((max, m) => (m.createdAt > max ? m.createdAt : max), '');
    // What was already there when the page opened is not new.
    if (seen.current?.user !== me || !seen.current) { seen.current = { user: me, last: newest }; return; }
    const last = seen.current.last;
    const added = data.items.filter((m) => !m.readAt && m.createdAt > last);
    if (newest > last) seen.current.last = newest;
    if (!added.length) return;
    setFresh((old) => [...added, ...old]);
    // With the app open in two tabs, only one of them makes the sound.
    if (off || localStorage.getItem(SOUNDED) === added[0]!._id) return;
    localStorage.setItem(SOUNDED, added[0]!._id);
    chime();
    if (document.hidden && canPopUp()) {
      try {
        const note = new Notification(added.length > 1 ? `${added.length} new messages` : 'A+I PIMS', { body: shortTokenNo(added[0]!.message), icon: '/icon.svg', tag: added[0]!._id });
        note.onclick = () => { window.focus(); open(added[0]!); note.close(); };
      } catch { /* phones do not allow this; the sound and the message on the page are enough */ }
    }
  }, [data, me]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!fresh.length) return;
    const timer = setTimeout(() => setFresh([]), 20_000);
    return () => clearTimeout(timer);
  }, [fresh]);

  const toggle = () => {
    localStorage.setItem(OFF, off ? '0' : '1');
    setOff(!off);
    if (!off) return;
    chime(); // so the person hears what it sounds like
    if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
  };
  const ask = () => { unlock(); chime(); void Notification.requestPermission().then(() => setAsked(true)); };
  const [, setAsked] = useState(false);
  const mayAsk = !off && 'Notification' in window && Notification.permission === 'default';
  const [first] = fresh;
  return (
    <>
      {mayAsk && <Button size="small" onClick={ask}>Allow desktop alerts</Button>}
      <Tooltip title={off ? 'Sound is off. Click to turn it on.' : 'Sound is on. Click to turn it off.'}>
        <IconButton size="small" color={off ? 'default' : 'primary'} onClick={toggle} aria-label="Sound for new messages" aria-pressed={!off}>{off ? <BellOff /> : <Bell />}</IconButton>
      </Tooltip>
      {first && (
        <Portal><Paper elevation={8} role="status" aria-label="New message" className="no-print" sx={{ position: 'fixed', left: 12, bottom: 12, width: 330, p: 2, zIndex: 1400, borderLeft: 5, borderColor: 'secondary.main' }}>
          <div className="flex items-start gap-2"><Bell color="primary" /><Typography sx={{ flex: 1, fontWeight: 600, overflowWrap: 'anywhere' }}>{shortTokenNo(first.message)}</Typography>
            <IconButton size="small" aria-label="Close message" onClick={() => setFresh([])}><Close fontSize="small" /></IconButton></div>
          <div className="mt-1 flex justify-end gap-1">{fresh.length > 1 && <Button size="small" onClick={() => { setFresh([]); go('/inbox'); }}>{`${fresh.length - 1} more in Inbox`}</Button>}<Button size="small" variant="contained" onClick={() => open(first)}>Open</Button></div>
        </Paper></Portal>
      )}
    </>
  );
}
