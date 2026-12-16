import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/index.js';
import { signToken } from '../dist/middleware/auth.js';

let server;
let baseUrl;

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('GET /api/health returns service metadata', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'event-ghuru-api');
});

test('Protected endpoints reject unauthenticated requests with 401', async () => {
  for (const path of ['/api/auth/me', '/api/bookings/my', '/api/organizer/dashboard', '/api/admin/dashboard']) {
    const res = await fetch(`${baseUrl}${path}`);
    assert.equal(res.status, 401, `Expected 401 for ${path}`);
  }
});

test('Role-based access control enforces ORGANIZER and ADMIN scopes', async () => {
  const userToken = signToken({
    id: 'user-test-1',
    email: 'user@example.com',
    name: 'Test User',
    role: 'USER',
  });

  const orgRes = await fetch(`${baseUrl}/api/organizer/dashboard`, {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(orgRes.status, 403);

  const adminRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(adminRes.status, 403);
});

test('Validation guards return 400 on incomplete payloads', async () => {
  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'only@email.com' }),
  });
  assert.equal(regRes.status, 400);

  const adminLoginRes = await fetch(`${baseUrl}/api/auth/admin-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@eventghuru.in', password: 'pw' }),
  });
  assert.equal(adminLoginRes.status, 400);

  const orgToken = signToken({
    id: 'org-test-1',
    email: 'org@example.com',
    name: 'Org User',
    role: 'ORGANIZER',
  });
  const scanRes = await fetch(`${baseUrl}/api/organizer/scanner/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${orgToken}`,
    },
    body: JSON.stringify({}),
  });
  assert.equal(scanRes.status, 400);
});
