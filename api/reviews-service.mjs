import { createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(scrypt);

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
});
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
const statusKey = status => `reviews:${status}`;
const reviewKey = id => `review:${id}`;
const sessionCookie = 'review_admin_session';
const sessionMaxAge = 8 * 60 * 60;

export function summarizeReviews(reviews) {
  const approved = reviews.filter(review => review.status === 'approved');
  const counts = [0, 0, 0, 0, 0];
  let total = 0;
  for (const review of approved) {
    const rating = Number(review.rating);
    if (Number.isInteger(rating) && rating >= 1 && rating <= 5) {
      counts[rating - 1] += 1;
      total += rating;
    }
  }
  const count = approved.length;
  return {
    totalReviews: count,
    averageRating: count ? Math.round((total / count) * 10) / 10 : null,
    distribution: Object.fromEntries([5, 4, 3, 2, 1].map(rating => {
      const number = counts[rating - 1];
      return [rating, { count: number, percentage: count ? Math.round(number / count * 100) : 0 }];
    }))
  };
}

function validateReview(input) {
  const errors = {};
  const name = clean(input?.name).slice(0, 81);
  const destination = clean(input?.destination).slice(0, 101);
  const reviewText = clean(input?.review).slice(0, 1001);
  const rating = Number(input?.rating);
  if (input?.website) errors.website = 'Invalid submission.';
  if (name.length < 2 || name.length > 80) errors.name = 'Enter a name between 2 and 80 characters.';
  if (destination.length < 2 || destination.length > 100) errors.destination = 'Enter a destination between 2 and 100 characters.';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Choose a rating from 1 to 5 stars.';
  if (reviewText.length < 20 || reviewText.length > 1000) errors.review = 'Write between 20 and 1,000 characters.';
  return { errors, review: Object.keys(errors).length ? null : { name, destination, rating, review: reviewText } };
}

function constantTimeEqual(left, right) {
  // Hash both sides first so length differences do not leak via early return.
  const a = createHash('sha256').update(String(left)).digest();
  const b = createHash('sha256').update(String(right)).digest();
  return timingSafeEqual(a, b);
}

// Password hashing: scrypt (node:crypto built-in, memory-hard, OWASP-accepted)
// instead of Argon2id, whose npm package needs native builds on Vercel.
// Stored format: scrypt$N$r$p$salt-b64url$hash-b64url
async function verifyPasswordHash(input, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, expected] = parts;
  try {
    const derived = await scryptAsync(String(input || ''), Buffer.from(salt, 'base64url'), 32,
      { N: Number(n), r: Number(r), p: Number(p), maxmem: 256 * 1024 * 1024 });
    const expectedBuf = Buffer.from(expected, 'base64url');
    return expectedBuf.length === derived.length && timingSafeEqual(derived, expectedBuf);
  } catch { return false; }
}

const ACTION_ROLE = { list: 'viewer', approve: 'moderator', reject: 'moderator', delete: 'admin' };
const ROLE_RANK = { viewer: 1, moderator: 2, admin: 3 };

function cookieSettings(request, maxAge = sessionMaxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${sessionCookie}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

// Signing key for admin session cookies. Fail-closed: a dedicated secret
// (>=32 chars) is mandatory. Deriving the key from the password (or an empty
// string in hash-only config) would let anyone forge an admin session from
// the public source code, so there is deliberately no fallback.
// OWNER ACTION BEFORE DEPLOY: set REVIEWS_SESSION_SECRET in hosting env.
function sessionSigningKey(env) {
  const secret = env.REVIEWS_SESSION_SECRET || '';
  return secret.length >= 32 ? secret : null;
}

function sessionValue(request, env, now) {
  const configured = (env.REVIEWS_ADMIN_PASSWORD_HASH || env.REVIEWS_MODERATOR_PASSWORD_HASH
    || (env.REVIEWS_ADMIN_PASSWORD || '').length >= 16) && sessionSigningKey(env);
  if (!configured) return null;
  const cookie = (request.headers.get('cookie') || '').split(';').map(part => part.trim()).find(part => part.startsWith(`${sessionCookie}=`));
  const token = cookie?.slice(sessionCookie.length + 1);
  if (!token) return null;
  const [encoded, signature] = token.split('.');
  if (!encoded || !signature) return null;
  const expected = createHmac('sha256', sessionSigningKey(env)).update(encoded).digest('base64url');
  if (!constantTimeEqual(signature, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return payload.exp > Math.floor(now().getTime() / 1000) ? payload : null;
  } catch { return null; }
}

function makeSession(env, now, role = 'admin') {
  if (!sessionSigningKey(env)) throw new Error('REVIEWS_SESSION_SECRET is not configured.');
  const payload = Buffer.from(JSON.stringify({ sub: role === 'admin' ? 'owner' : 'moderator', role, iat: Math.floor(now().getTime() / 1000), exp: Math.floor(now().getTime() / 1000) + sessionMaxAge, nonce: randomBytes(12).toString('hex') })).toString('base64url');
  const signature = createHmac('sha256', sessionSigningKey(env)).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function originAllowed(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; }
  catch { return false; }
}

async function readReviews(store, status, limit = 0) {
  const ids = await store.lrange(statusKey(status), 0, limit ? limit - 1 : -1);
  if (!ids.length) return [];
  const records = typeof store.mget === 'function'
    ? await store.mget(...ids.map(reviewKey))
    : await Promise.all(ids.map(id => store.get(reviewKey(id))));
  return records.filter(record => record && record.status === status);
}

async function rateLimit(store, key, limit, windowSeconds) {
  const count = await store.incr(key);
  if (count === 1) await store.expire(key, windowSeconds);
  else if (typeof store.ttl === 'function' && await store.ttl(key) === -1) await store.expire(key, windowSeconds);
  return count <= limit;
}

export function createPublicReviewsHandler({ store, now = () => new Date(), uuid = randomUUID }) {
  return async request => {
    if (request.method === 'GET') {
      try {
        const url = new URL(request.url);
        const limit = Math.min(24, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 6));
        const offset = Math.max(0, parseInt(url.searchParams.get('offset'), 10) || 0);
        let payload = typeof store.get === 'function' ? await store.get('reviews:public-cache') : null;
        if (!payload) {
          const reviews = await readReviews(store, 'approved', 200);
          payload = { reviews, stats: summarizeReviews(reviews) };
          if (typeof store.set === 'function') await store.set('reviews:public-cache', payload, { ex: 60 });
        }
        return json({ reviews: payload.reviews.slice(offset, offset + limit), stats: payload.stats,
          pagination: { limit, offset, total: payload.reviews.length } });
      } catch { return json({ error: 'Reviews are temporarily unavailable.' }, 503); }
    }
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    if (!originAllowed(request)) return json({ error: 'Request origin is not allowed.' }, 403);
    if (!(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) return json({ error: 'Send a JSON review.' }, 415);
    const raw = await request.text();
    if (raw.length > 12000) return json({ error: 'Review is too large.' }, 413);
    let input;
    try { input = JSON.parse(raw); } catch { return json({ error: 'Review data is invalid.' }, 400); }
    const { errors, review } = validateReview(input);
    if (Object.keys(errors).length) return json({ error: 'Please correct the highlighted fields.', fields: errors }, 400);
    try {
      const forwarded = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
      const ipHash = createHash('sha256').update(forwarded).digest('hex');
      if (!await rateLimit(store, `review-rate:${ipHash}`, 3, 86400)) return json({ error: 'You have reached the review submission limit. Please try again tomorrow.' }, 429, { 'Retry-After': '86400' });
      const duplicateHash = createHash('sha256').update(`${review.name.toLowerCase()}\n${review.destination.toLowerCase()}\n${review.review.toLowerCase()}`).digest('hex');
      const duplicate = await store.set(`review-dedupe:${duplicateHash}`, '1', { nx: true, ex: 604800 });
      if (duplicate !== 'OK') return json({ error: 'This review has already been submitted.' }, 409);
      const id = uuid();
      const record = { id, ...review, status: 'pending', submittedAt: now().toISOString(), approvedAt: null };
      await store.set(reviewKey(id), record);
      await store.lpush(statusKey('pending'), id);
      return json({ message: 'Thank you for sharing your experience! Your review has been submitted and will be published after approval.' }, 201);
    } catch { return json({ error: 'Your review could not be saved. Please try again later.' }, 503); }
  };
}

export function createAdminReviewsHandler({ store, env = {}, now = () => new Date() }) {
  return async request => {
    if (!originAllowed(request)) return json({ error: 'Request origin is not allowed.' }, 403);
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    if (!(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) return json({ error: 'Send JSON.' }, 415);
    const raw = await request.text();
    if (raw.length > 4000) return json({ error: 'Request is too large.' }, 413);
    let input;
    try { input = JSON.parse(raw); } catch { return json({ error: 'Request data is invalid.' }, 400); }
    const action = clean(input.action);
    if (action === 'login') {
      if (!sessionSigningKey(env)) return json({ error: 'Admin access is not configured. Set REVIEWS_SESSION_SECRET (at least 32 characters) in the hosting environment.' }, 503);
      const adminHash = env.REVIEWS_ADMIN_PASSWORD_HASH || '';
      const moderatorHash = env.REVIEWS_MODERATOR_PASSWORD_HASH || '';
      const password = env.REVIEWS_ADMIN_PASSWORD || '';
      if (!adminHash && password.length < 16) return json({ error: 'Admin access is not configured. Set REVIEWS_ADMIN_PASSWORD_HASH (scrypt) in the hosting environment.' }, 503);
      const clientIp = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
      const ipHash = createHash('sha256').update(clientIp).digest('hex');
      try {
        if (!await rateLimit(store, `review-login:${ipHash}`, 5, 900)) return json({ error: 'Too many login attempts. Try again in 15 minutes.' }, 429, { 'Retry-After': '900' });
      } catch { return json({ error: 'Admin access is temporarily unavailable.' }, 503); }
      let role = null;
      if (adminHash && await verifyPasswordHash(input.password || '', adminHash)) role = 'admin';
      else if (moderatorHash && await verifyPasswordHash(input.password || '', moderatorHash)) role = 'moderator';
      else if (!adminHash && constantTimeEqual(input.password || '', password)) role = 'admin';
      if (!role) return json({ error: 'Incorrect password.' }, 401);
      try { await store.del(`review-login:${ipHash}`); } catch { /* counter reset is best-effort */ }
      return json({ message: 'Signed in.', role }, 200, { 'Set-Cookie': `${sessionCookie}=${makeSession(env, now, role)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${sessionMaxAge}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}` });
    }
    if (action === 'logout') return json({ message: 'Signed out.' }, 200, { 'Set-Cookie': cookieSettings(request, 0) });
    const session = sessionValue(request, env, now);
    if (!session) return json({ error: 'Admin authentication required.' }, 401);
    if ((ROLE_RANK[session.role] || 0) < ROLE_RANK[ACTION_ROLE[action] || 'admin']) return json({ error: 'Insufficient permission.' }, 403);
    try {
      if (action === 'list') {
        const [pending, approved, rejected] = await Promise.all(['pending', 'approved', 'rejected'].map(status => readReviews(store, status, 500)));
        return json({ counts: { pending: pending.length, approved: approved.length, rejected: rejected.length, total: pending.length + approved.length + rejected.length }, reviews: [...pending, ...approved, ...rejected].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)) });
      }
      const id = clean(input.id);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json({ error: 'A valid review ID is required.' }, 400);
      const record = await store.get(reviewKey(id));
      if (!record || !['pending', 'approved', 'rejected'].includes(record.status)) return json({ error: 'Review not found.' }, 404);
      if (action === 'delete') {
        await store.lrem(statusKey(record.status), 0, id);
        await store.del(reviewKey(id));
        await store.del('reviews:public-cache');
        return json({ message: 'Review deleted.' });
      }
      if (!['approve', 'reject'].includes(action)) return json({ error: 'Unknown action.' }, 400);
      const nextStatus = action === 'approve' ? 'approved' : 'rejected';
      if (record.status !== nextStatus) {
        await store.lrem(statusKey(record.status), 0, id);
        record.status = nextStatus;
        record.approvedAt = nextStatus === 'approved' ? now().toISOString() : null;
        await store.set(reviewKey(id), record);
        await store.lpush(statusKey(nextStatus), id);
        await store.del('reviews:public-cache');
      }
      return json({ message: `Review ${nextStatus}.`, review: record });
    } catch { return json({ error: 'Review management is temporarily unavailable.' }, 503); }
  };
}
