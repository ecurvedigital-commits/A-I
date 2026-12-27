let csrfToken = '';
export const setCsrfToken = (token: string) => { csrfToken = token; };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}

async function send<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(method === 'GET' ? {} : { 'X-CSRF-Token': csrfToken }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'The PIMS server cannot be reached. Check the office network.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (data?.error?.code === 'LOGIN_REQUIRED' && url !== '/auth/me') window.dispatchEvent(new Event('pims-logged-out'));
    throw new ApiError(res.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? 'Something went wrong. Try again.', data?.error?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => send<T>('GET', url),
  post: <T = unknown>(url: string, body: unknown = {}) => send<T>('POST', url, body),
  put: <T = unknown>(url: string, body: unknown = {}) => send<T>('PUT', url, body),
  delete: <T = unknown>(url: string) => send<T>('DELETE', url),
};
