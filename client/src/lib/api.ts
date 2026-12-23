const TOKEN_KEY = 'event_ghuru_token';

const RAW_API_BASE = (import.meta.env.VITE_API_URL || '')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/api$/, '');

export function getApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (cleanPath.startsWith('/api/')) {
    return RAW_API_BASE ? `${RAW_API_BASE}${cleanPath}` : cleanPath;
  }
  return RAW_API_BASE ? `${RAW_API_BASE}/api${cleanPath}` : `/api${cleanPath}`;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const method = (options.method || 'GET').toUpperCase();
  let res = await fetch(getApiUrl(path), {
    ...options,
    headers,
  });

  // Safe idempotent single retry on transient 503 (e.g. serverless DB wake-up)
  if (method === 'GET' && res.status === 503) {
    await new Promise((r) => setTimeout(r, 900));
    res = await fetch(getApiUrl(path), {
      ...options,
      headers,
    });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}
