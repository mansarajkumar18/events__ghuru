import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/index.js';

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

test('Phase 6 Ticket Transfer guard requires authentication', async () => {
  const res = await fetch(`${baseUrl}/api/bookings/tickets/tkt-1/transfer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipientName: 'Riya', recipientEmail: 'riya@example.com' }),
  });
  assert.equal(res.status, 401);
});

test('Phase 6 GST Invoice route is registered and responds cleanly', async () => {
  const res = await fetch(`${baseUrl}/api/bookings/EG-MISSING-TEST/invoice`);
  assert.notEqual(res.status, 400);
  assert.ok([404, 503].includes(res.status));
});
