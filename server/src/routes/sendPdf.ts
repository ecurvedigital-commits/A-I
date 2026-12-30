import type { Response } from 'express';
import { fileError } from '../utils/safePath.ts';

function send(res: Response, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    res.sendFile(file, { dotfiles: 'allow', cacheControl: false }, (err) => {
      if (!err || res.headersSent) return resolve(); // the browser may stop a download at any time
      reject(fileError(err));
    });
  });
}
/** Sends a PDF for viewing. Supports range requests, so large drawings open page by page. */
export function sendPdf(res: Response, file: string) {
  res.type('application/pdf').set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' });
  return send(res, file);
}
/** A picture never changes, so the browser may keep it for a short time. */
export function sendImage(res: Response, { path, mime }: { path: string; mime: string }) {
  res.type(mime).set({ 'Cache-Control': 'private, max-age=600', 'Content-Disposition': 'inline' });
  return send(res, path);
}
