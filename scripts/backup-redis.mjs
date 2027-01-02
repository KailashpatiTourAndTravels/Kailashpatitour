// Backup/export Redis data (enquiries, notifications, reviews) to a local JSON
// file. CONTAINS CUSTOMER PII (name/phone/email): never commit, never upload
// publicly. backups/ is gitignored. Run monthly and before hosting changes:
//   npm run backup            (needs UPSTASH_REDIS_REST_URL/TOKEN in env)
//   node scripts/backup-redis.mjs --restore backups/backup-<ts>.json          (dry-run)
//   node scripts/backup-redis.mjs --restore backups/backup-<ts>.json --apply  (write, skips existing)
import { Redis } from '@upstash/redis';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const redis = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN });
const PATTERNS = ['enquiries/*', 'notifications/*', 'requests/*', 'review:*', 'reviews:pending', 'reviews:approved', 'reviews:rejected'];

async function scanAll(pattern) {
  const keys = [];
  let cursor = 0;
  do {
    const [next, batch] = await redis.scan(cursor, { match: pattern, count: 100 });
    cursor = Number(next);
    keys.push(...batch);
  } while (cursor !== 0);
  return keys;
}

const restoreIdx = process.argv.indexOf('--restore');
if (restoreIdx !== -1) {
  const file = process.argv[restoreIdx + 1];
  const apply = process.argv.includes('--apply');
  const data = JSON.parse(await readFile(file, 'utf8'));
  let written = 0, skipped = 0;
  const allowed = /^(enquiries\/|notifications\/|requests\/|review:|reviews:(pending|approved|rejected)$)/;
  for (const entry of data.entries) {
    if (!allowed.test(entry.key)) { skipped++; continue; }
    const exists = await redis.exists(entry.key);
    if (exists) { skipped++; continue; }
    if (apply) {
      if (entry.type === 'list') { for (const item of [...entry.value].reverse()) await redis.lpush(entry.key, item); }
      else await redis.set(entry.key, entry.value);
      if (entry.ttlMs > 0) await redis.pexpire(entry.key, entry.ttlMs);
      written++;
    }
  }
  console.log(`${apply ? 'Restored' : 'Dry-run (use --apply to write)'}: ${apply ? written : data.entries.length - skipped} to write, ${skipped} existing skipped.`);
} else {
  const entries = [];
  for (const pattern of PATTERNS) {
    for (const key of await scanAll(pattern)) {
      const type = await redis.type(key);
      const value = type === 'list' ? await redis.lrange(key, 0, -1) : await redis.get(key);
      const ttlMs = await redis.pttl(key);
      entries.push({ key, type, value, ttlMs });
    }
  }
  await mkdir('backups', { recursive: true });
  const file = `backups/backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  await writeFile(file, JSON.stringify({ createdAt: new Date().toISOString(), entries }, null, 2), { mode: 0o600 });
  console.log(`Backup written: ${file} (${entries.length} keys). Contains PII - keep private, never commit.`);
}
