export type DemoConfig = {
    idpUrl: string;
    resourceAsUrl: string;
    resourceServerUrl: string;
    mcpUrl: string;
    // Public-facing HTTPS URLs used as token claim values (aud, resource).
    // Defaults to the internal URL if the env var is not set (useful for local dev).
    resourceAsIssuer: string;
    resourceServerIssuer: string;
    idpClientId: string;
    idpClientSecret: string;
    resourceClientId: string;
    resourceClientSecret: string;
    demoUsername: string;
    demoPassword: string;
};

function required(name: string, fallback?: string): string {
    const value = process.env[name] ?? fallback;
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
}

export function getDemoConfig(): DemoConfig {
    const resourceAsUrl = required("RESOURCE_AS_URL", "http://auth.xaa.darkedges.com:9001");
    const resourceServerUrl = required("RESOURCE_SERVER_URL", "http://api.xaa.darkedges.com:9002");
    return {
        idpUrl: required("IDP_URL", "http://idp.xaa.darkedges.com:9000"),
        resourceAsUrl,
        resourceServerUrl,
        mcpUrl: required("MCP_URL", "https://mcp.xaa.darkedges.com"),
        resourceAsIssuer: process.env.RESOURCE_AS_ISSUER ?? resourceAsUrl,
        resourceServerIssuer: process.env.RESOURCE_SERVER_ISSUER ?? resourceServerUrl,
        idpClientId: required("IDP_CLIENT_ID", "xaa-client"),
        idpClientSecret: required("IDP_CLIENT_SECRET", "secret"),
        resourceClientId: required("RESOURCE_CLIENT_ID", "xaa-resource-client"),
        resourceClientSecret: required("RESOURCE_CLIENT_SECRET", "secret"),
        demoUsername: required("DEMO_USERNAME", "alice"),
        demoPassword: required("DEMO_PASSWORD", "password")
    };
}

export async function parseJsonSafe(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) {
        return {};
    }
    try {
        return JSON.parse(text);
    } catch {
        return { raw: text };
    }
}

export function toBasicAuth(username: string, password: string): string {
    return Buffer.from(`${username}:${password}`).toString("base64");
}
