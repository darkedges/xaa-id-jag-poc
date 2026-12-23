// Shows that nobody without the token can read the trust pages, and that the rest still answers. Only reads.
const pages = [
  ['https://auth.xaa.darkedges.com/admin/trust', [401]],
  ['https://api.xaa.darkedges.com/admin/trusted-issuers', [401, 404]],
  ['https://auth.xaa.darkedges.com/oauth2/jwks', [200]],
  ['https://api.xaa.darkedges.com/api/v1/todos', [401]],
];
let failed = false;
for (const [url, wanted] of pages) {
  let status;
  // Just after a deploy the route can answer 502 to 504 for a moment. Any other answer counts at once.
  for (let attempt = 1; attempt <= 10; attempt++) {
    try { status = (await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })).status; } catch (error) { status = error.message; }
    if (![502, 503, 504].includes(status)) break;
    if (attempt < 10) await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  const good = wanted.includes(status);
  failed ||= !good;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${status} ${url}${good ? '' : `  (expected ${wanted.join(' or ')})`}`);
}
process.exit(failed ? 1 : 0);
