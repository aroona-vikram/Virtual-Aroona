const BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

/** Wrapper around fetch that always sends credentials (session cookie) */
export async function adminFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  // Don't force Content-Type for FormData — browser must set it with boundary
  const isFormData = init.body instanceof FormData;
  return fetch(`${BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: isFormData
      ? { ...(init.headers ?? {}) }
      : {
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
  });
}

/** Throws if response is not ok, returning the parsed JSON */
export async function adminJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await adminFetch(path, init);
  if (res.status === 401) {
    // Let the page handle redirect — throw a recognisable error
    throw new AuthError();
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string };
      if (data.message) msg = data.message;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export class AuthError extends Error {
  constructor() { super('Not authenticated'); }
}
