// Post-deploy smoke check:  npm run smoke -- https://www.kaliashpatitourandtravels.com
const base = (process.argv[2] || 'https://www.kaliashpatitourandtravels.com').replace(/\/$/, '');
let failed = 0;
for (const [path, check] of [
  ['/', async r => r.status === 200],
  ['/api/health', async r => r.status === 200 && (await r.json()).ok === true],
  ['/api/reviews', async r => r.status === 200]
]) {
  try {
    const res = await fetch(base + path, { signal: AbortSignal.timeout(10000) });
    const ok = await check(res);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${path} (${res.status})`);
    if (!ok) failed++;
  } catch (error) { console.log(`FAIL ${path} (${error.name})`); failed++; }
}
process.exit(failed ? 1 : 0);
