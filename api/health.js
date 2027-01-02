import { Redis } from '@upstash/redis';
import { observe } from '../lib/observe.mjs';
import pkg from '../package.json' with { type: 'json' };

// Health check: single-sample Redis latency (not p95). No env values leaked.
async function health() {
  const configured = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
  let redis = { ok: false, latencyMs: null };
  if (configured) {
    const client = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN });
    const start = performance.now();
    try {
      await Promise.race([client.ping(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000))]);
      redis = { ok: true, latencyMs: Math.round(performance.now() - start) };
    } catch { redis = { ok: false, latencyMs: Math.round(performance.now() - start) }; }
  }
  const ok = configured && redis.ok;
  return new Response(JSON.stringify({ ok, version: pkg.version, redis, ts: new Date().toISOString() }), {
    status: ok ? 200 : 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

const run = observe('GET /api/health', async request => {
  if (request.method !== 'GET') return new Response(JSON.stringify({ error: 'Method not allowed.' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
  return health();
});

export default async function handler(req, res) {
  const host = req.headers.host || 'localhost';
  const protocol = req.headers['x-forwarded-proto'] || 'https';
  const response = await run(new Request(`${protocol}://${host}${req.url || '/api/health'}`, { method: req.method, headers: req.headers }));
  res.status(response.status);
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.send(await response.text());
}
