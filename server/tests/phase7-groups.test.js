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

test('Phase 7 Group Ghuru guards enforce auth on host and list endpoints', async () => {
  assert.equal((await fetch(`${baseUrl}/api/groups/my`)).status, 401);
  assert.equal(
    (
      await fetch(`${baseUrl}/api/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId: 'ev-1', name: 'Crew' }),
      })
    ).status,
    401
  );
  assert.equal(
    (
      await fetch(`${baseUrl}/api/groups/GRP-TEST/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ option: 'VIP' }),
      })
    ).status,
    401
  );
  assert.equal(
    (await fetch(`${baseUrl}/api/groups/GRP-TEST/revoke`, { method: 'POST' })).status,
    401
  );
});
