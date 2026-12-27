import type { Response } from 'express';
import { fileError } from '../utils/safePath.ts';

/** Sends a PDF for viewing. Supports range requests, so large drawings open page by page. */
export function sendPdf(res: Response, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    res.type('application/pdf').set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' });
    res.sendFile(file, { dotfiles: 'allow', cacheControl: false }, (err) => {
      if (!err || res.headersSent) return resolve(); // the browser may stop a download at any time
      reject(fileError(err));
    });
  });
}
