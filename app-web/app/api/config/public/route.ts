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
    const defaultResourceScopes = "todos.read todos.completed.read todos.incomplete.read todos.stats.read";

    return NextResponse.json({
        idpUrl: process.env.NEXT_PUBLIC_IDP_URL ?? "https://idp.xaa.darkedges.com",
        clientId: process.env.NEXT_PUBLIC_APP_CLIENT_ID ?? "xaa-client",
        appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "https://app.xaa.darkedges.com",
        idpAuthScopes: process.env.NEXT_PUBLIC_IDP_AUTH_SCOPES ?? "openid profile email",
        mcpUrl: process.env.NEXT_PUBLIC_MCP_URL ?? "https://mcp.xaa.darkedges.com/mcp",
        resourceAsUrl: process.env.NEXT_PUBLIC_RESOURCE_AS_URL ?? "https://auth.xaa.darkedges.com",
        resourceServerUrl: process.env.NEXT_PUBLIC_RESOURCE_SERVER_URL ?? "https://api.xaa.darkedges.com",
        resourceAsIssuer: process.env.NEXT_PUBLIC_RESOURCE_AS_ISSUER ?? "https://auth.xaa.darkedges.com",
        resourceServerIssuer: process.env.NEXT_PUBLIC_RESOURCE_SERVER_ISSUER ?? "https://api.xaa.darkedges.com",
        resourceScopes: process.env.NEXT_PUBLIC_RESOURCE_SCOPES ?? defaultResourceScopes,
        resourceScopeTodos: process.env.NEXT_PUBLIC_RESOURCE_SCOPE_TODOS ?? process.env.NEXT_PUBLIC_RESOURCE_SCOPES ?? defaultResourceScopes,
        resourceScopeCompleted: process.env.NEXT_PUBLIC_RESOURCE_SCOPE_COMPLETED ?? process.env.NEXT_PUBLIC_RESOURCE_SCOPES ?? defaultResourceScopes,
        resourceScopeIncomplete: process.env.NEXT_PUBLIC_RESOURCE_SCOPE_INCOMPLETE ?? process.env.NEXT_PUBLIC_RESOURCE_SCOPES ?? defaultResourceScopes,
        resourceScopeStats: process.env.NEXT_PUBLIC_RESOURCE_SCOPE_STATS ?? process.env.NEXT_PUBLIC_RESOURCE_SCOPES ?? defaultResourceScopes,
        resourceClientId: process.env.NEXT_PUBLIC_RESOURCE_CLIENT_ID ?? "xaa-resource-client",
        resourceAsAdminUrl: process.env.NEXT_PUBLIC_RESOURCE_AS_ADMIN_URL ?? "https://auth.xaa.darkedges.com",
        // ⚠️ SECURITY WARNING: Exposing client secrets to the browser is a security anti-pattern.
        // This is only for demo purposes. In production, use server-side token exchange endpoints.
        idpClientId: process.env.NEXT_PUBLIC_IDP_CLIENT_ID ?? "xaa-client",
        idpClientSecret: process.env.NEXT_PUBLIC_IDP_CLIENT_SECRET ?? "secret",
        resourceClientSecret: process.env.NEXT_PUBLIC_RESOURCE_CLIENT_SECRET ?? "secret",
    });
}
