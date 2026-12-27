import { useState } from 'react';
import { Alert, Box, Breadcrumbs, Button, Link as MuiLink, Stack } from '@mui/material';
import Folder from '@mui/icons-material/Folder';
import InsertDriveFile from '@mui/icons-material/InsertDriveFileOutlined';
import PictureAsPdf from '@mui/icons-material/PictureAsPdfOutlined';
import type { Folder as FolderData } from '../api/types';
import { useApi } from '../hooks/data';
import { Loaded } from './Feedback';
import { showSize, showTime } from './format';
import { CopyButton } from './Page';
import { DataTable } from './Table';

export const isPdf = (name: string) => name.toLowerCase().endsWith('.pdf');
type FileEntry = FolderData['entries'][number];

/** Shows one project folder. With onPick it is a file chooser; pdfOnly limits what can be chosen. */
export function FileBrowser({ projectId, onOpen, onPick, onFolder, pdfOnly }: { projectId: string; onFolder?: (path: string) => void; onOpen?: (path: string) => void; onPick?: (path: string) => void; pdfOnly?: boolean }) {
  const [path, changePath] = useState('');
  const setPath = (next: string) => { changePath(next); onFolder?.(next); };
  const query = useApi<FolderData>(`/files?projectId=${projectId}&path=${encodeURIComponent(path)}`);
  const parts = path ? path.split('\\') : [];
  const icon = (e: FileEntry) => (e.folder ? <Folder color="primary" /> : isPdf(e.name) ? <PictureAsPdf color="error" /> : <InsertDriveFile color="action" />);
  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 2, mb: 1 }}>
        <Breadcrumbs sx={{ flex: 1 }} aria-label="Folder">
          <MuiLink component="button" type="button" onClick={() => setPath('')}>Project folder</MuiLink>
          {parts.map((part, i) => <MuiLink key={i} component="button" type="button" onClick={() => setPath(parts.slice(0, i + 1).join('\\'))}>{part}</MuiLink>)}
        </Breadcrumbs>
        {query.data && <CopyButton text={query.data.networkPath} label="Copy folder path" />}
      </Stack>
      {query.isError && path && <Alert severity="warning" sx={{ mb: 1 }} action={<Button color="inherit" onClick={() => setPath('')}>Project folder</Button>}>This folder cannot be opened.</Alert>}
      <Loaded query={query}>{(data) => (
        <DataTable rows={data.entries} rowKey={(e) => e.name} empty="There are no files in this folder." search={(e) => e.name} columns={[
          { head: 'Name', cell: (e) => (
            <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>{icon(e)}
              {e.folder ? <MuiLink component="button" type="button" onClick={() => setPath(e.path)} sx={{ fontWeight: 600 }}>{e.name}</MuiLink> : e.name}
            </Stack>) },
          { head: 'Size', width: 100, align: 'right', cell: (e) => (e.folder ? '' : showSize(e.size)) },
          { head: 'Changed', width: 140, cell: (e) => (e.folder ? '' : showTime(e.modifiedAt)) },
          { head: 'Actions', width: 250, cell: (e) => !e.folder && (
            <Stack direction="row" sx={{ gap: 1 }}>
              {onPick && (!pdfOnly || isPdf(e.name)) && <Button size="small" variant="contained" onClick={() => onPick(e.path)}>Choose</Button>}
              {onOpen && isPdf(e.name) && <Button size="small" variant="outlined" onClick={() => onOpen(e.path)}>View</Button>}
              {!onPick && <CopyButton text={`${data.networkPath}\\${e.name}`} label="Copy path" />}
            </Stack>) },
        ]} />
      )}</Loaded>
    </Box>
  );
}
