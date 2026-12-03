// Minimal ESI client: auth header, pagination (X-Pages), error-limit back-off.

import { getAccessToken } from './auth';

export const ESI = 'https://esi.evetech.net/latest';

export class EsiError extends Error {
  constructor(public status: number, public path: string, msg: string) {
    super(msg);
  }
}

let errorLimitRemain = 100;
let errorLimitResetAt = 0;

async function request(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<Response> {
  if (errorLimitRemain < 10 && Date.now() < errorLimitResetAt) {
    await new Promise((r) => setTimeout(r, errorLimitResetAt - Date.now()));
  }
  const headers = new Headers(init.headers);
  if (init.auth) {
    const tok = await getAccessToken();
    if (!tok) throw new EsiError(401, path, 'Not logged in');
    headers.set('Authorization', `Bearer ${tok}`);
  }
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${ESI}${path}${sep}datasource=tranquility`, { ...init, headers });
  const remain = res.headers.get('x-esi-error-limit-remain');
  const reset = res.headers.get('x-esi-error-limit-reset');
  if (remain) errorLimitRemain = Number(remain);
  if (reset) errorLimitResetAt = Date.now() + Number(reset) * 1000;
  return res;
}

export async function esiGet<T>(path: string, auth = false): Promise<T> {
  const res = await request(path, { auth });
  if (!res.ok) throw new EsiError(res.status, path, `ESI ${path} → HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/** Fetches every page of a paginated endpoint. */
export async function esiGetAll<T>(path: string, auth = false, maxPages = 50): Promise<T[]> {
  const first = await request(path, { auth });
  if (!first.ok) throw new EsiError(first.status, path, `ESI ${path} → HTTP ${first.status}`);
  const pages = Math.min(Number(first.headers.get('x-pages') ?? '1') || 1, maxPages);
  const out: T[] = [...((await first.json()) as T[])];
  const sep = path.includes('?') ? '&' : '?';
  for (let p = 2; p <= pages; p += 4) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(4, pages - p + 1) }, (_, i) => esiGet<T[]>(`${path}${sep}page=${p + i}`, auth)),
    );
    batch.forEach((b) => out.push(...b));
  }
  return out;
}

export async function esiPost<T>(path: string, body: unknown, auth = false): Promise<T> {
  const res = await request(path, { method: 'POST', auth, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  if (!res.ok) throw new EsiError(res.status, path, `ESI ${path} → HTTP ${res.status}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}
