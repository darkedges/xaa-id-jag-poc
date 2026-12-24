// Shows that the API behind the MCP server is not public, that removed pages are gone, and that the rest answers. Only reads.
const pages = [
  ['https://auth.xaa.darkedges.com/oauth2/jwks', [200]],
  ['https://api.xaa.darkedges.com/api/v1/todos', [404]],
  ['https://mcp.xaa.darkedges.com/mcp', [401]],
  ['https://mcp.xaa.darkedges.com/.well-known/oauth-protected-resource/mcp', [200]],
  ...['crm', 'tickets', 'services'].flatMap((name) => [
    [`https://mcp.xaa.darkedges.com/${name}/mcp`, [401]],
    [`https://mcp.xaa.darkedges.com/.well-known/oauth-protected-resource/${name}/mcp`, [200]],
  ]),
  ['https://app.xaa.darkedges.com/', [200]],
  // The trusted identity providers are fixed settings, with no page to change them.
  ['https://auth.xaa.darkedges.com/admin/trust', [404]],
  ['https://app.xaa.darkedges.com/admin', [404]],
  // Development pages: two gave out ID tokens, one ran tests. Gone.
  ['https://idp.xaa.darkedges.com/test/id-token?clientId=check', [404]],
  ['https://app.xaa.darkedges.com/api/demo/id-token', [404]],
  ['https://app.xaa.darkedges.com/tests', [404]],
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
