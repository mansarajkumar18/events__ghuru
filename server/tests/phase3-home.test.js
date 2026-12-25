import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/index.js';
import { parseNaturalSearchQuery } from '../dist/utils/searchParser.js';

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

test('Phase 3 NLP Search Parser handles city, category, time, budget, and clean keyword fallback', () => {
  const comedy = parseNaturalSearchQuery('comedy tonight under 500');
  assert.equal(comedy.category, 'Comedy');
  assert.equal(comedy.timeBucket, 'TODAY');
  assert.equal(comedy.priceMax, 500);
  assert.equal(comedy.priceMaxStrict, true);
  assert.equal(comedy.hasStructuredIntent, true);
  assert.equal(comedy.cleanKeyword, '');

  const freeTech = parseNaturalSearchQuery('free tech meetup in hyderabad');
  assert.equal(freeTech.city, 'Hyderabad');
  assert.equal(freeTech.category, 'Tech & Meetups');
  assert.equal(freeTech.freeOnly, true);
  assert.equal(freeTech.hasStructuredIntent, true);

  const artistCity = parseNaturalSearchQuery('anirudh live chennai');
  assert.equal(artistCity.city, 'Chennai');
  assert.equal(artistCity.cleanKeyword, 'anirudh live');

  const pureKeyword = parseNaturalSearchQuery('Anirudh');
  assert.equal(pureKeyword.hasStructuredIntent, false);
  assert.equal(pureKeyword.cleanKeyword, 'Anirudh');
});

test('Phase 3 Home routes: /api/events/home-insights registered and /api/events/alerts validates email', async () => {
  const invalidAlert = await fetch(`${baseUrl}/api/events/alerts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email', city: 'Mumbai' }),
  });
  assert.equal(invalidAlert.status, 400);

  // Verify /home-insights is NOT matched as /:idOrSlug when Express routes it before /:idOrSlug
  const insightsRes = await fetch(`${baseUrl}/api/events/home-insights`);
  assert.notEqual(insightsRes.status, 404);
  assert.ok([200, 503].includes(insightsRes.status));
});
