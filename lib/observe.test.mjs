import test from 'node:test';
import assert from 'node:assert/strict';
import { observe, requestContext } from './observe.mjs';

test('observe adds request id, trace id and server-timing headers', async () => {
  const handler = observe('GET /test', async () => new Response('ok', { status: 200 }));
  const res = await handler(new Request('https://example.com/test'));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
  assert.match(res.headers.get('x-trace-id'), /^[0-9a-f]{32}$/);
  assert.match(res.headers.get('server-timing'), /^app;dur=\d+$/);
});

test('requestContext honours valid incoming ids and rejects junk', () => {
  const good = requestContext(new Headers({ 'x-request-id': '123e4567-e89b-42d3-a456-426614174000' }));
  assert.equal(good.requestId, '123e4567-e89b-42d3-a456-426614174000');
  const bad = requestContext(new Headers({ 'x-request-id': 'not-a-uuid; DROP' }));
  assert.notEqual(bad.requestId, 'not-a-uuid; DROP');
});
