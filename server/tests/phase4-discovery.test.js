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

test('Phase 4 Alerts Guards: GET /alerts/my and DELETE /alerts/:id require auth', async () => {
  const listRes = await fetch(`${baseUrl}/api/events/alerts/my`);
  assert.equal(listRes.status, 401);

  const delRes = await fetch(`${baseUrl}/api/events/alerts/alert-123`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 401);
});

test('Phase 4 Explore API route accepts multi-city, verifiedOnly, allInPriceMax, and recommended sort', async () => {
  const res = await fetch(
    `${baseUrl}/api/events?cities=Chennai,Mumbai&verifiedOnly=true&allInPriceMax=1000&sort=recommended`
  );
  assert.notEqual(res.status, 404);
  assert.ok([200, 503].includes(res.status));
});
