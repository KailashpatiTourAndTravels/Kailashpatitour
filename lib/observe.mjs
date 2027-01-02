import { randomUUID, randomBytes } from 'node:crypto';

// Structured JSON log. NEVER pass name/phone/email/body/password/token here.
export function log(level, event, fields = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields });
  (level === 'error' ? console.error : console.log)(line);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRACEPARENT = /^00-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/;

export function requestContext(headers) {
  const incomingId = headers.get('x-request-id');
  const tp = TRACEPARENT.exec(headers.get('traceparent') || '');
  return {
    requestId: UUID.test(incomingId || '') ? incomingId : randomUUID(),
    traceId: tp ? tp[1] : randomBytes(16).toString('hex')
  };
}

// Wraps a Fetch-API handler: timing + ids + one JSON log line per request.
export function observe(route, handler) {
  return async request => {
    const ctx = requestContext(request.headers);
    const start = performance.now();
    try {
      const res = await handler(request);
      const durationMs = Math.round(performance.now() - start);
      res.headers.set('x-request-id', ctx.requestId);
      res.headers.set('x-trace-id', ctx.traceId);
      res.headers.set('server-timing', `app;dur=${durationMs}`);
      log(res.status >= 500 ? 'error' : 'info', 'http_request',
        { route, method: request.method, status: res.status, durationMs, ...ctx });
      return res;
    } catch (error) {
      log('error', 'http_request_failed', { route, method: request.method,
        durationMs: Math.round(performance.now() - start), errorName: error?.name || 'UnknownError', ...ctx });
      throw error;
    }
  };
}
