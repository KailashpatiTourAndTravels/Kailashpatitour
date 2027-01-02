import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEnquiryHandler, validateEnquiry } from './enquiry-service.mjs';

const destinations = JSON.parse(await readFile(new URL('../../data/destinations.published.json', import.meta.url), 'utf8'));
const placesByState = JSON.parse(await readFile(new URL('../../data/places.json', import.meta.url), 'utf8'));
const today = '2026-10-24';
const requestPayload = overrides => ({
  requestId: 'c1111111-1111-4111-8111-111111111111',
  state: 'Jharkhand', destinationId: 'jharkhand-deoghar-baidyanath',
  startDate: '2026-10-25', endDate: '2026-10-27',
  name: 'Asha Kumar', phone: '+919876543210', email: 'asha@example.com',
  travellers: 4, requirements: 'Please call after 5 pm.', consent: true, website: '',
  ...overrides
});

class MemoryStore {
  values = new Map();
  setOptions = [];
  async getJSON(key) { return this.values.get(key) ?? null; }
  async setJSON(key, value, options = {}) {
    this.setOptions.push({ key, options });
    if (options.onlyIfNew && this.values.has(key)) return { modified: false };
    this.values.set(key, structuredClone(value));
    return { modified: true };
  }
}

// Redis-like store with counters, as on the Vercel path.
class CountingStore extends MemoryStore {
  counters = new Map();
  expiries = new Map();
  async incr(key) {
    const next = (this.counters.get(key) || 0) + 1;
    this.counters.set(key, next);
    return next;
  }
  async expire(key, seconds) { this.expiries.set(key, seconds); }
}

function makeRequest(payload) {
  return new Request('https://kailashpatitourtravel.com/api/enquiries', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://kailashpatitourtravel.com' }, body: JSON.stringify(payload)
  });
}

test('selected destination must match the selected state and be verified', () => {
  const wrongState = validateEnquiry(requestPayload({state: 'Uttarakhand'}), destinations, today);
  assert.ok(wrongState.errors.destinationId);
  const valid = validateEnquiry(requestPayload(), destinations, today);
  assert.deepEqual(valid.errors, {});
  assert.equal(valid.enquiry.durationDays, 3);
});

test('dates, international WhatsApp number and consent are validated server side', () => {
  assert.ok(validateEnquiry(requestPayload({startDate: '', endDate: ''}), destinations, today).errors.startDate);
  assert.ok(validateEnquiry(requestPayload({endDate: '2026-10-24'}), destinations, today).errors.endDate);
  assert.ok(validateEnquiry(requestPayload({phone: '9876543210'}), destinations, today).errors.phone);
  assert.ok(validateEnquiry(requestPayload({consent: false}), destinations, today).errors.consent);
});

test('a valid enquiry is saved once with a reference and full owner notification details', async () => {
  const store = new MemoryStore();
  let calls = 0;
  let notified;
  const handler = createEnquiryHandler({
    store, destinations, env: {}, now: () => new Date('2026-10-24T06:30:00.000Z'),
    uuid: () => 'abcdef12-3456-4789-8123-abcdefabcdef',
    sendNotification: async (...args) => { calls += 1; notified = args[0]; return {results: {email: 'sent'}, status: 'sent', whatsappFallbackUrl: null}; }
  });
  const response = await handler(makeRequest(requestPayload()));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.reference, 'KTT-20261024-ABCDEF12');
  assert.equal(result.notificationStatus, 'sent');
  assert.equal(calls, 1);
  assert.equal(notified.phone, '+919876543210');
  assert.equal(notified.state, 'Jharkhand');
  assert.equal(notified.destinationName, 'Baidyanath Dham');
  assert.equal(notified.durationDays, 3);
  assert.equal(notified.travellers, 4);
  const stored = await store.getJSON(`enquiries/${result.reference}`);
  assert.equal(stored.requirements, 'Please call after 5 pm.');
});

test('repeated request token returns the existing reference without a second notification', async () => {
  const store = new MemoryStore();
  let notifications = 0;
  const handler = createEnquiryHandler({
    store, destinations, now: () => new Date('2026-10-24T06:30:00.000Z'),
    uuid: () => 'abcdef12-3456-4789-8123-abcdefabcdef',
    sendNotification: async () => { notifications += 1; return {results: {email: 'sent'}, status: 'sent', whatsappFallbackUrl: null}; }
  });
  const first = await (await handler(makeRequest(requestPayload()))).json();
  const second = await (await handler(makeRequest(requestPayload()))).json();
  assert.equal(second.reference, first.reference);
  assert.equal(second.duplicate, true);
  assert.equal(notifications, 1);
});

test('notification failure still confirms only the saved enquiry and provides an explicit WhatsApp fallback', async () => {
  const store = new MemoryStore();
  const handler = createEnquiryHandler({
    store, destinations, env: {}, now: () => new Date('2026-10-24T06:30:00.000Z'),
    uuid: () => 'abcdef12-3456-4789-8123-abcdefabcdef',
    sendNotification: async () => ({results: {email: 'failed'}, status: 'not_sent', whatsappFallbackUrl: 'https://wa.me/919135839746?text=test'})
  });
  const response = await handler(makeRequest(requestPayload()));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.notificationStatus, 'not_sent');
  assert.equal(result.whatsappFallbackUrl, 'https://wa.me/919135839746?text=test');
  assert.equal((await store.getJSON(`enquiries/${result.reference}`)).notificationStatus, 'not_sent');
});

test('foreign origins and non-POST requests are rejected', async () => {
  const handler = createEnquiryHandler({store: new MemoryStore(), destinations});
  const foreign = new Request('https://kailashpatitourtravel.com/api/enquiries', {
    method: 'POST', headers: {'content-type':'application/json', origin:'https://example.org'}, body: '{}'
  });
  assert.equal((await handler(foreign)).status, 403);
  assert.equal((await handler(new Request('https://kailashpatitourtravel.com/api/enquiries'))).status, 405);
});

test('enquiries are rate limited per IP when the store supports counters', async () => {
  const store = new CountingStore();
  let sequence = 0;
  const handler = createEnquiryHandler({
    store, destinations, env: {}, now: () => new Date('2026-10-24T06:30:00.000Z'),
    uuid: () => `abcdef${String(sequence).padStart(2, '0')}-3456-4789-8123-abcdefabcdef`,
    sendNotification: async () => ({ results: {}, status: 'not_sent', whatsappFallbackUrl: null })
  });
  const submit = () => {
    sequence += 1;
    const requestId = `c1111111-1111-4111-8111-${String(sequence).padStart(12, '0')}`;
    return handler(new Request('https://kailashpatitourtravel.com/api/enquiries', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://kailashpatitourtravel.com', 'x-real-ip': '203.0.113.7' },
      body: JSON.stringify(requestPayload({ requestId }))
    }));
  };
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    assert.equal((await submit()).status, 200, `submission ${attempt} should pass`);
  }
  assert.equal((await submit()).status, 429, 'sixth submission within the window is rejected');
  const [rateKey] = [...store.counters.keys()];
  assert.match(rateKey, /^enquiry-rate:[0-9a-f]{64}$/);
  assert.equal(store.expiries.get(rateKey), 600);
});

test('enquiry records carry a 180-day expiry and TTL', async () => {
  const store = new MemoryStore();
  const handler = createEnquiryHandler({
    store, destinations, env: {}, now: () => new Date('2026-10-24T06:30:00.000Z'),
    uuid: () => 'abcdef12-3456-4789-8123-abcdefabcdef',
    sendNotification: async () => ({ results: {}, status: 'not_sent', whatsappFallbackUrl: null })
  });
  const response = await handler(makeRequest(requestPayload()));
  const { reference } = await response.json();
  const stored = await store.getJSON(`enquiries/${reference}`);
  assert.equal(stored.expiresAt, '2027-04-22T06:30:00.000Z');
  const enquiryWrites = store.setOptions.filter(({ key }) => key.startsWith('enquiries/'));
  assert.ok(enquiryWrites.length >= 1);
  assert.ok(enquiryWrites.every(({ options }) => options.ttlSeconds === 180 * 24 * 60 * 60));
});

test('listed famous place and manual destination are accepted, bad ones rejected', () => {
  const listed = validateEnquiry(requestPayload({state: 'Bihar', destinationId: '', destinationName: 'Bodh Gaya', destinationSource: 'listed'}), destinations, today, placesByState);
  assert.deepEqual(listed.errors, {});
  assert.equal(listed.enquiry.destinationName, 'Bodh Gaya');
  const manual = validateEnquiry(requestPayload({state: 'Bihar', destinationId: '', destinationName: 'My Village Temple', destinationSource: 'manual'}), destinations, today, placesByState);
  assert.deepEqual(manual.errors, {});
  assert.equal(manual.enquiry.destinationName, 'My Village Temple');
  assert.ok(validateEnquiry(requestPayload({state: 'Bihar', destinationId: '', destinationName: 'Not A Listed Place', destinationSource: 'listed'}), destinations, today, placesByState).errors.destinationId);
  assert.ok(validateEnquiry(requestPayload({state: 'Bihar', destinationId: '', destinationName: '<script>x</script>', destinationSource: 'manual'}), destinations, today, placesByState).errors.destinationId);
  assert.ok(validateEnquiry(requestPayload({state: 'Bihar', destinationId: '', destinationName: 'x'.repeat(81), destinationSource: 'manual'}), destinations, today, placesByState).errors.destinationId);
});

test('places data covers all 28 states and 8 union territories with 8-15 places each', () => {
  const names = Object.keys(placesByState);
  assert.equal(names.length, 36);
  for (const [state, places] of Object.entries(placesByState)) {
    assert.ok(places.length >= 8 && places.length <= 15, state);
    assert.equal(new Set(places).size, places.length, state);
  }
  assert.equal(placesByState.Jharkhand[0], 'Baidyanath Dham, Deoghar');
  assert.ok(placesByState.Bihar.includes('Bodh Gaya'));
});
