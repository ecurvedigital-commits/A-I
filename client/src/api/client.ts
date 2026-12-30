import { shortTokenNo } from '@pims/shared';

let csrfToken = '';
export const setCsrfToken = (token: string) => { csrfToken = token; };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(shortTokenNo(message)); }
}

async function send<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': body instanceof Blob ? body.type : 'application/json' }), ...(method === 'GET' ? {} : { 'X-CSRF-Token': csrfToken }) },
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'The PIMS server cannot be reached. Check the office network.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (data?.error?.code === 'LOGIN_REQUIRED' && url !== '/auth/me') window.dispatchEvent(new Event('pims-logged-out'));
    if (!data?.error && res.status >= 500) throw new ApiError(0, 'OFFLINE', 'The PIMS server is not answering. It may be starting again. Try again in a moment.');
    throw new ApiError(res.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? 'Something went wrong. Try again.', data?.error?.details);
  }
  return data as T;
}

/** A server that is starting again is back after a few seconds, so pages wait for it. */
export const retryOffline = (count: number, err: Error) => count < (err instanceof ApiError && err.code !== 'OFFLINE' ? 0 : 6);

export const api = {
  get: <T>(url: string) => send<T>('GET', url),
  post: <T = unknown>(url: string, body: unknown = {}) => send<T>('POST', url, body),
  put: <T = unknown>(url: string, body: unknown = {}) => send<T>('PUT', url, body),
  delete: <T = unknown>(url: string) => send<T>('DELETE', url),
};
