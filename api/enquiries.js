import { Redis } from '@upstash/redis';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEnquiryHandler } from '../netlify/functions/enquiry-service.mjs';
import { observe, log } from '../lib/observe.mjs';

// @upstash/redis reads UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN from env automatically
const kv = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Vercel KV store adapter ────────────────────────────────────────────────
// Mimics the @netlify/blobs store interface used by enquiry-service.mjs
const store = {
  /** Returns parsed JSON value or null */
  async getJSON(key) {
    return await kv.get(key); // kv.get already returns parsed JSON or null
  },

  /**
   * Sets a JSON value.
   * When opts.onlyIfNew is true, uses the NX flag (set only if key does not exist).
   * Returns { modified: true } if the key was set, { modified: false } if it already existed.
   */
  async setJSON(key, value, opts = {}) {
    const options = {};
    if (opts.onlyIfNew) options.nx = true;
    if (opts.ttlSeconds) options.ex = opts.ttlSeconds;
    // kv.set with nx returns 'OK' if set, null if key already existed
    const result = await kv.set(key, value, options);
    return { modified: opts.onlyIfNew ? result === 'OK' : true };
  },

  /** Atomic counter used by the enquiry rate limit. */
  async incr(key) {
    return await kv.incr(key);
  },

  async expire(key, seconds) {
    return await kv.expire(key, seconds);
  },

  async ttl(key) {
    return await kv.ttl(key);
  },
};

// ── Load destinations from filesystem ─────────────────────────────────────
const destinationsPath = resolve(__dirname, '..', 'data', 'destinations.published.json');
const placesPath = resolve(__dirname, '..', 'data', 'places.json');
let destinations;
let placesByState;
try {
  destinations = JSON.parse(await readFile(destinationsPath, 'utf-8'));
} catch (err) {
  log('error', 'destinations_load_failed', { errorName: err?.name || 'UnknownError' });
  destinations = [];
}
try {
  placesByState = JSON.parse(await readFile(placesPath, 'utf-8'));
} catch (err) {
  log('error', 'places_load_failed', { errorName: err?.name || 'UnknownError' });
  placesByState = {};
}

// ── Build the Fetch-API-based handler from enquiry-service ─────────────────
const enquiryHandler = observe('POST /api/enquiries', createEnquiryHandler({
  store,
  destinations,
  placesByState,
  env: process.env,
}));

// No CORS headers: the enquiry form is same-origin only, so other websites
// cannot submit enquiries from a visitor's browser.

// ── Adapter: Vercel (Node IncomingMessage/ServerResponse) ↔ Fetch API ──────
const MAX_BODY_BYTES = 16 * 1024;

async function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const error = new Error('Enquiry is too large.');
        error.statusCode = 413;
        req.destroy();
        reject(error);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ── Vercel serverless function entry point ─────────────────────────────────
export default async function handler(req, res) {
  try {
    // Read raw body before constructing the Fetch Request
    const body = await readBody(req);

    // Build a Fetch-API-compatible Request from the Vercel IncomingMessage
    const protocol = req.headers['x-forwarded-proto'] || 'https';
    // Host header only: x-forwarded-host is client-spoofable and would let a
    // foreign Origin pass the same-origin check in enquiry-service.
    const host = req.headers.host || 'localhost';
    const url = `${protocol}://${host}${req.url}`;

    const fetchRequest = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: req.method !== 'GET' && req.method !== 'HEAD' ? body : undefined,
    });

    // Delegate to the Fetch-API handler from enquiry-service
    const fetchResponse = await enquiryHandler(fetchRequest);

    // Forward status, headers, and body back to the Vercel response
    res.status(fetchResponse.status);
    fetchResponse.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const responseText = await fetchResponse.text();
    res.send(responseText);
  } catch (error) {
    if (error?.statusCode === 413) {
      return res.status(413).json({ error: 'Enquiry is too large.' });
    }
    log('error', 'enquiry_endpoint_failed', { errorName: error?.name || 'UnknownError' });
    res.status(503).json({
      error: 'We could not save your enquiry right now. Please retry or call 9135839746.',
    });
  }
}
