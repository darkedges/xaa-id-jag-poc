import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/config/public
 *
 * Returns the public (client-visible) configuration that the browser needs to
 * construct the OAuth2 PKCE authorization URL.
 *
 * Using a server-side API route avoids the NEXT_PUBLIC_* compilation-time
 * substitution issue in Next.js Docker dev mode where the .next cache may
 * contain stale values from before the env vars were added.
 */
export async function GET() {
  return NextResponse.json({
    idpUrl:   process.env.NEXT_PUBLIC_IDP_URL   ?? "https://idp.xaa.darkedges.com",
    clientId: process.env.NEXT_PUBLIC_APP_CLIENT_ID ?? "xaa-client",
    appUrl:   process.env.NEXT_PUBLIC_APP_URL   ?? "https://app.xaa.darkedges.com",
    mcpUrl:   process.env.NEXT_PUBLIC_MCP_URL   ?? "https://mcp.xaa.darkedges.com/mcp",
  });
}
