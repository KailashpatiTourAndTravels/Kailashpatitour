// p95 latency from exported JSON logs:  vercel logs ... | npm run p95
// Reads JSON lines (stdin or file arg), groups http_request by route.
import { readFile } from 'node:fs/promises';
const input = process.argv[2] ? await readFile(process.argv[2], 'utf8')
  : await new Promise(resolve => { let d = ''; process.stdin.on('data', c => d += c); process.stdin.on('end', () => resolve(d)); });
const byRoute = new Map();
for (const line of input.split('\n')) {
  try {
    const row = JSON.parse(line);
    if (row.event !== 'http_request' || typeof row.durationMs !== 'number') continue;
    if (!byRoute.has(row.route)) byRoute.set(row.route, []);
    byRoute.get(row.route).push(row.durationMs);
  } catch { /* skip non-JSON lines */ }
}
if (!byRoute.size) { console.log('No http_request log lines found.'); process.exit(0); }
for (const [route, values] of byRoute) {
  values.sort((a, b) => a - b);
  const at = q => values[Math.min(values.length - 1, Math.ceil(q * values.length) - 1)];
  console.log(`${route}: count=${values.length} p50=${at(0.5)}ms p95=${at(0.95)}ms p99=${at(0.99)}ms max=${values[values.length - 1]}ms${values.length < 100 ? '  (count < 100, p95 not meaningful yet)' : ''}`);
}
