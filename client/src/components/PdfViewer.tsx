import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ZoomIn from '@mui/icons-material/ZoomIn';
import ZoomOut from '@mui/icons-material/ZoomOut';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const MAX_PIXELS = 24_000_000; // keeps very large sheets within what browsers can draw

interface Props {
  url: string; page: number; onPage: (page: number) => void; tools?: ReactNode; height?: number | string;
  /** Drawn on top of the page, for example the markup layer. */
  overlay?: (size: { width: number; height: number }) => ReactNode;
}
export function PdfViewer({ url, page, onPage, tools, overlay, height = '72vh' }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    setDoc(null); setError(''); setBusy(true);
    const task = pdfjs.getDocument({
      url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/', isEvalSupported: false,
    } as Parameters<typeof pdfjs.getDocument>[0]);
    let live = true;
    task.promise.then((d) => live && setDoc(d), () => live && (setError('This PDF cannot be opened. The file may be missing or damaged.'), setBusy(false)));
    return () => { live = false; void task.destroy(); };
  }, [url]);

  useEffect(() => {
    if (!doc) return;
    let live = true;
    let render: pdfjs.RenderTask | undefined;
    setBusy(true);
    (async () => {
      const sheet = await doc.getPage(Math.min(page, doc.numPages));
      if (!live || !canvas.current || !box.current) return;
      const natural = sheet.getViewport({ scale: 1 });
      const fit = (box.current.clientWidth - 24) / natural.width;
      const view = sheet.getViewport({ scale: fit * zoom });
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (view.width * view.height)));
      const target = canvas.current;
      target.width = Math.floor(view.width * ratio);
      target.height = Math.floor(view.height * ratio);
      setSize({ width: view.width, height: view.height });
      render = sheet.render({ canvas: target, viewport: view, transform: [ratio, 0, 0, ratio, 0, 0] });
      await render.promise;
      if (live) setBusy(false);
    })().catch((err) => { if (live && err?.name !== 'RenderingCancelledException') { setError('This page cannot be shown.'); setBusy(false); } });
    return () => { live = false; render?.cancel(); };
  }, [doc, page, zoom]);

  const pages = doc?.numPages ?? 0;
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden', minWidth: 0 }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, px: 1, py: 0.5, borderBottom: 1, borderColor: 'divider', flexWrap: 'wrap', bgcolor: 'background.paper' }}>
        <IconButton aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft /></IconButton>
        <Typography sx={{ whiteSpace: 'nowrap' }}>Page {page} of {pages || '–'}</Typography>
        <IconButton aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight /></IconButton>
        <Tooltip title="Zoom out"><span><IconButton aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, z / 1.4))}><ZoomOut /></IconButton></span></Tooltip>
        <Tooltip title="Zoom in"><span><IconButton aria-label="Zoom in" disabled={zoom >= 7} onClick={() => setZoom((z) => Math.min(7.5, z * 1.4))}><ZoomIn /></IconButton></span></Tooltip>
        <Button size="small" onClick={() => setZoom(1)}>Fit width</Button>
        <Box sx={{ flex: 1 }} />{tools}
      </Stack>
      <Box ref={box} sx={{ height, overflow: 'auto', bgcolor: '#d9dfef', p: 1.5, position: 'relative' }}>
        {error && <Alert severity="error">{error}</Alert>}
        {busy && !error && <CircularProgress size={28} aria-label="Loading page" sx={{ position: 'absolute', top: 16, left: 16, zIndex: 2 }} />}
        <Box sx={{ position: 'relative', width: size.width, height: size.height, mx: 'auto', bgcolor: '#fff', display: error ? 'none' : 'block' }}>
          <canvas ref={canvas} style={{ width: '100%', height: '100%', display: 'block' }} />
          {size.width > 0 && overlay?.(size)}
        </Box>
      </Box>
    </Box>
  );
}
