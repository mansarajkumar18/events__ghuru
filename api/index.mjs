import app from '../server/dist/index.js';

export default function handler(req, res) {
  const parsed = new URL(req.url || '/api', 'http://localhost');
  const rawPath = parsed.searchParams.get('__path');
  if (rawPath !== null) {
    parsed.searchParams.delete('__path');
    const cleanSub = rawPath.replace(/^\/+/, '');
    const qs = parsed.searchParams.toString();
    req.url = `/api${cleanSub ? `/${cleanSub}` : ''}${qs ? `?${qs}` : ''}`;
  } else if (parsed.pathname === '/api/index') {
    const qs = parsed.searchParams.toString();
    req.url = `/api${qs ? `?${qs}` : ''}`;
  }
  return app(req, res);
}
