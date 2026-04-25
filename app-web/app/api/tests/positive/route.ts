import { NextResponse } from "next/server";
import { getDemoConfig, parseJsonSafe, toBasicAuth } from "@/lib/config";

export const dynamic = "force-dynamic";

const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
const TOKEN_EXCHANGE_GRANT = "urn:ietf:params:oauth:grant-type:token-exchange";
const ALL_RESOURCE_SCOPES = "todos.read todos.completed.read todos.incomplete.read todos.stats.read";

const REST_CASES = [
    { name: "GET /api/v1/todos", path: "/api/v1/todos" },
    { name: "GET /api/v1/todos/completed", path: "/api/v1/todos/completed" },
    { name: "GET /api/v1/todos/incomplete", path: "/api/v1/todos/incomplete" },
    { name: "GET /api/v1/todos/stats", path: "/api/v1/todos/stats" },
];

const MCP_CASES = [
    { name: "MCP todo0://todos", uri: "todo0://todos" },
    { name: "MCP todo0://todos/completed", uri: "todo0://todos/completed" },
    { name: "MCP todo0://todos/incomplete", uri: "todo0://todos/incomplete" },
    { name: "MCP todo0://todos/stats", uri: "todo0://todos/stats" },
];

export type TestCaseResult = {
    name: string;
    type: "setup" | "rest" | "mcp" | "rest-negative" | "mcp-negative";
    ok: boolean;
    status: number;
    durationMs: number;
    error?: string;
    data?: unknown;
};

const NEGATIVE_SCOPE_CASES = [
    {
        name: "NEG scope typo for /api/v1/todos",
        requestedScope: "todos.reed",
        endpointPath: "/api/v1/todos",
        expectedStatus: 403,
    },
    {
        name: "NEG scope typo for /api/v1/todos/completed",
        requestedScope: "todos.completed.reed",
        endpointPath: "/api/v1/todos/completed",
        expectedStatus: 403,
    },
    {
        name: "NEG scope typo for /api/v1/todos/incomplete",
        requestedScope: "todos.incomplete.reed",
        endpointPath: "/api/v1/todos/incomplete",
        expectedStatus: 403,
    },
    {
        name: "NEG scope typo for /api/v1/todos/stats",
        requestedScope: "todos.stats.reed",
        endpointPath: "/api/v1/todos/stats",
        expectedStatus: 403,
    },
];

const MCP_NEGATIVE_SCOPE_CASES = [
    {
        name: "NEG MCP scope typo for todo0://todos",
        requestedScope: "todos.reed",
        uri: "todo0://todos",
    },
    {
        name: "NEG MCP scope typo for todo0://todos/completed",
        requestedScope: "todos.completed.reed",
        uri: "todo0://todos/completed",
    },
    {
        name: "NEG MCP scope typo for todo0://todos/incomplete",
        requestedScope: "todos.incomplete.reed",
        uri: "todo0://todos/incomplete",
    },
    {
        name: "NEG MCP scope typo for todo0://todos/stats",
        requestedScope: "todos.stats.reed",
        uri: "todo0://todos/stats",
    },
];

function ensureMcpPath(url: string): string {
    return url.endsWith("/mcp") ? url : `${url.replace(/\/$/, "")}/mcp`;
}

async function runMcpCase(mcpUrl: string, accessToken: string, uri: string): Promise<{ ok: boolean; status: number; data: unknown; error?: string }> {
    const baseHeaders = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${accessToken}`,
    };

    // Step 1: initialize
    const initRes = await fetch(mcpUrl, {
        method: "POST",
        headers: baseHeaders,
        body: JSON.stringify({
            jsonrpc: "2.0",
            id: "init-1",
            method: "initialize",
            params: {
                protocolVersion: "2025-03-26",
                capabilities: {},
                clientInfo: { name: "xaa-test-runner", version: "1.0.0" },
            },
        }),
    });

    if (!initRes.ok) {
        const text = await initRes.text();
        return { ok: false, status: initRes.status, data: {}, error: `MCP initialize failed (${initRes.status}): ${text.slice(0, 200)}` };
    }

    const sessionId = initRes.headers.get("mcp-session-id");
    const sessionHeaders: Record<string, string> = sessionId
        ? { ...baseHeaders, "mcp-session-id": sessionId }
        : baseHeaders;

    // Step 2: initialized notification
    await fetch(mcpUrl, {
        method: "POST",
        headers: sessionHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });

    // Step 3: resources/read
    const readRes = await fetch(mcpUrl, {
        method: "POST",
        headers: sessionHeaders,
        body: JSON.stringify({
            jsonrpc: "2.0",
            id: "read-1",
            method: "resources/read",
            params: { uri },
        }),
    });

    const readText = await readRes.text();
    let rpc: { result?: unknown; error?: unknown };
    try {
        rpc = JSON.parse(readText) as { result?: unknown; error?: unknown };
    } catch {
        // Try SSE
        const lines = readText.split("\n").filter((l) => l.startsWith("data:"));
        let parsed: { result?: unknown; error?: unknown } | null = null;
        for (let i = lines.length - 1; i >= 0; i--) {
            const raw = lines[i].slice("data:".length).trim();
            if (!raw || raw === "[DONE]") continue;
            try {
                parsed = JSON.parse(raw) as { result?: unknown; error?: unknown };
                break;
            } catch { continue; }
        }
        rpc = parsed ?? { error: { message: "Unable to parse MCP response", raw: readText.slice(0, 200) } };
    }

    if (rpc.error) {
        return { ok: false, status: readRes.status, data: rpc.error, error: `MCP error: ${JSON.stringify(rpc.error)}` };
    }

    const result = rpc.result as { contents?: Array<{ text?: string }> } | undefined;
    const bodyText = result?.contents?.[0]?.text;
    if (!bodyText) {
        return { ok: false, status: 502, data: rpc, error: "MCP response missing resource contents" };
    }

    try {
        const parsed = JSON.parse(bodyText);
        return { ok: true, status: readRes.status, data: parsed };
    } catch {
        return { ok: true, status: readRes.status, data: { raw: bodyText } };
    }
}

export async function GET() {
    const cfg = getDemoConfig();
    const results: TestCaseResult[] = [];

    // ── Step 1: Get ID Token ────────────────────────────────────────────────
    let idToken = "";
    {
        const t0 = Date.now();
        try {
            const res = await fetch(
                `${cfg.idpUrl}/test/id-token?clientId=${encodeURIComponent(cfg.idpClientId)}`,
                {
                    method: "GET",
                    headers: { Authorization: `Basic ${toBasicAuth(cfg.demoUsername, cfg.demoPassword)}` },
                    cache: "no-store",
                },
            );
            const body = (await parseJsonSafe(res)) as Record<string, unknown>;
            const ok = res.ok && typeof body.id_token === "string";
            idToken = ok ? (body.id_token as string) : "";
            results.push({
                name: "Step 1 — Get ID Token",
                type: "setup",
                ok,
                status: res.status,
                durationMs: Date.now() - t0,
                error: ok ? undefined : `Expected id_token in response (status ${res.status})`,
                data: ok ? undefined : body,
            });
        } catch (e) {
            results.push({ name: "Step 1 — Get ID Token", type: "setup", ok: false, status: 0, durationMs: Date.now() - t0, error: String(e) });
        }
    }

    if (!idToken) {
        return NextResponse.json({ ok: false, results }, { status: 200 });
    }

    // ── Step 2: Token Exchange (ID Token → ID-JAG) ─────────────────────────
    let idJag = "";
    {
        const t0 = Date.now();
        try {
            const body = new URLSearchParams({
                grant_type: TOKEN_EXCHANGE_GRANT,
                subject_token: idToken,
                subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
                requested_token_type: "urn:ietf:params:oauth:token-type:id-jag",
                audience: cfg.resourceAsIssuer,
                resource: `${cfg.resourceServerIssuer}/`,
                scope: ALL_RESOURCE_SCOPES,
            });
            const res = await fetch(`${cfg.idpUrl}/oauth2/token`, {
                method: "POST",
                headers: {
                    Authorization: `Basic ${toBasicAuth(cfg.idpClientId, cfg.idpClientSecret)}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: body.toString(),
                cache: "no-store",
            });
            const data = (await parseJsonSafe(res)) as Record<string, unknown>;
            const ok = res.ok && typeof data.access_token === "string";
            idJag = ok ? (data.access_token as string) : "";
            results.push({
                name: "Step 2 — Token Exchange (ID-JAG)",
                type: "setup",
                ok,
                status: res.status,
                durationMs: Date.now() - t0,
                error: ok ? undefined : `Expected access_token in response (status ${res.status})`,
                data: ok ? undefined : data,
            });
        } catch (e) {
            results.push({ name: "Step 2 — Token Exchange (ID-JAG)", type: "setup", ok: false, status: 0, durationMs: Date.now() - t0, error: String(e) });
        }
    }

    if (!idJag) {
        return NextResponse.json({ ok: false, results }, { status: 200 });
    }

    // ── Step 3: JWT-Bearer (ID-JAG → Access Token) ─────────────────────────
    let accessToken = "";
    {
        const t0 = Date.now();
        try {
            const body = new URLSearchParams({
                grant_type: JWT_BEARER_GRANT,
                assertion: idJag,
            });
            const res = await fetch(`${cfg.resourceAsUrl}/oauth2/token`, {
                method: "POST",
                headers: {
                    Authorization: `Basic ${toBasicAuth(cfg.resourceClientId, cfg.resourceClientSecret)}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: body.toString(),
                cache: "no-store",
            });
            const data = (await parseJsonSafe(res)) as Record<string, unknown>;
            const ok = res.ok && typeof data.access_token === "string";
            accessToken = ok ? (data.access_token as string) : "";
            results.push({
                name: "Step 3 — JWT-Bearer (Access Token)",
                type: "setup",
                ok,
                status: res.status,
                durationMs: Date.now() - t0,
                error: ok ? undefined : `Expected access_token in response (status ${res.status})`,
                data: ok ? undefined : data,
            });
        } catch (e) {
            results.push({ name: "Step 3 — JWT-Bearer (Access Token)", type: "setup", ok: false, status: 0, durationMs: Date.now() - t0, error: String(e) });
        }
    }

    if (!accessToken) {
        return NextResponse.json({ ok: false, results }, { status: 200 });
    }

    // ── Step 4a: REST positive cases ────────────────────────────────────────
    const resourceServerBase = cfg.resourceServerUrl.replace(/\/$/, "");
    for (const { name, path } of REST_CASES) {
        const t0 = Date.now();
        try {
            const res = await fetch(`${resourceServerBase}${path}`, {
                method: "GET",
                headers: {
                    Accept: "application/json",
                    Authorization: `Bearer ${accessToken}`,
                },
                cache: "no-store",
            });
            const data = await parseJsonSafe(res);
            results.push({
                name,
                type: "rest",
                ok: res.ok,
                status: res.status,
                durationMs: Date.now() - t0,
                error: res.ok ? undefined : `HTTP ${res.status}`,
                data: res.ok ? data : data,
            });
        } catch (e) {
            results.push({ name, type: "rest", ok: false, status: 0, durationMs: Date.now() - t0, error: String(e) });
        }
    }

    // ── Step 4b: MCP positive cases ─────────────────────────────────────────
    const mcpUrl = ensureMcpPath(cfg.mcpUrl);
    for (const { name, uri } of MCP_CASES) {
        const t0 = Date.now();
        try {
            const { ok, status, data, error } = await runMcpCase(mcpUrl, accessToken, uri);
            results.push({ name, type: "mcp", ok, status, durationMs: Date.now() - t0, error, data: ok ? data : data });
        } catch (e) {
            results.push({ name, type: "mcp", ok: false, status: 0, durationMs: Date.now() - t0, error: String(e) });
        }
    }

    // ── Step 5: Negative cases (incorrect scopes should be rejected) ───────
    for (const negative of NEGATIVE_SCOPE_CASES) {
        const t0 = Date.now();
        try {
            const exchangeBody = new URLSearchParams({
                grant_type: TOKEN_EXCHANGE_GRANT,
                subject_token: idToken,
                subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
                requested_token_type: "urn:ietf:params:oauth:token-type:id-jag",
                audience: cfg.resourceAsIssuer,
                resource: `${cfg.resourceServerIssuer}/`,
                scope: negative.requestedScope,
            });

            const exchangeRes = await fetch(`${cfg.idpUrl}/oauth2/token`, {
                method: "POST",
                headers: {
                    Authorization: `Basic ${toBasicAuth(cfg.idpClientId, cfg.idpClientSecret)}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: exchangeBody.toString(),
                cache: "no-store",
            });

            const exchangeData = (await parseJsonSafe(exchangeRes)) as Record<string, unknown>;
            if (!exchangeRes.ok || typeof exchangeData.access_token !== "string") {
                results.push({
                    name: negative.name,
                    type: "rest-negative",
                    ok: false,
                    status: exchangeRes.status,
                    durationMs: Date.now() - t0,
                    error: "Failed to obtain ID-JAG for negative scope case",
                    data: exchangeData,
                });
                continue;
            }

            const jwtBearerBody = new URLSearchParams({
                grant_type: JWT_BEARER_GRANT,
                assertion: exchangeData.access_token,
            });

            const jwtBearerRes = await fetch(`${cfg.resourceAsUrl}/oauth2/token`, {
                method: "POST",
                headers: {
                    Authorization: `Basic ${toBasicAuth(cfg.resourceClientId, cfg.resourceClientSecret)}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: jwtBearerBody.toString(),
                cache: "no-store",
            });

            const jwtBearerData = (await parseJsonSafe(jwtBearerRes)) as Record<string, unknown>;
            if (!jwtBearerRes.ok || typeof jwtBearerData.access_token !== "string") {
                results.push({
                    name: negative.name,
                    type: "rest-negative",
                    ok: false,
                    status: jwtBearerRes.status,
                    durationMs: Date.now() - t0,
                    error: "Failed to obtain access token for negative scope case",
                    data: jwtBearerData,
                });
                continue;
            }

            const resourceRes = await fetch(`${resourceServerBase}${negative.endpointPath}`, {
                method: "GET",
                headers: {
                    Accept: "application/json",
                    Authorization: `Bearer ${jwtBearerData.access_token}`,
                },
                cache: "no-store",
            });

            const resourceData = await parseJsonSafe(resourceRes);
            const ok = resourceRes.status === negative.expectedStatus;

            results.push({
                name: negative.name,
                type: "rest-negative",
                ok,
                status: resourceRes.status,
                durationMs: Date.now() - t0,
                error: ok
                    ? undefined
                    : `Expected HTTP ${negative.expectedStatus} for incorrect scope '${negative.requestedScope}', got ${resourceRes.status}`,
                data: {
                    requestedScope: negative.requestedScope,
                    endpoint: negative.endpointPath,
                    expectedStatus: negative.expectedStatus,
                    response: resourceData,
                },
            });
        } catch (e) {
            results.push({
                name: negative.name,
                type: "rest-negative",
                ok: false,
                status: 0,
                durationMs: Date.now() - t0,
                error: String(e),
            });
        }
    }

    // ── Step 6: MCP negative cases (incorrect scopes should be rejected) ───
    for (const negative of MCP_NEGATIVE_SCOPE_CASES) {
        const t0 = Date.now();
        try {
            const exchangeBody = new URLSearchParams({
                grant_type: TOKEN_EXCHANGE_GRANT,
                subject_token: idToken,
                subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
                requested_token_type: "urn:ietf:params:oauth:token-type:id-jag",
                audience: cfg.resourceAsIssuer,
                resource: `${cfg.resourceServerIssuer}/`,
                scope: negative.requestedScope,
            });

            const exchangeRes = await fetch(`${cfg.idpUrl}/oauth2/token`, {
                method: "POST",
                headers: {
                    Authorization: `Basic ${toBasicAuth(cfg.idpClientId, cfg.idpClientSecret)}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: exchangeBody.toString(),
                cache: "no-store",
            });

            const exchangeData = (await parseJsonSafe(exchangeRes)) as Record<string, unknown>;
            if (!exchangeRes.ok || typeof exchangeData.access_token !== "string") {
                results.push({
                    name: negative.name,
                    type: "mcp-negative",
                    ok: false,
                    status: exchangeRes.status,
                    durationMs: Date.now() - t0,
                    error: "Failed to obtain ID-JAG for MCP negative scope case",
                    data: exchangeData,
                });
                continue;
            }

            // Use ID-JAG intentionally so MCP exercises its exchange + fetch path.
            const mcpResult = await runMcpCase(mcpUrl, exchangeData.access_token, negative.uri);
            const denialSignal = JSON.stringify({
                error: mcpResult.error,
                data: mcpResult.data,
            }).toLowerCase();
            const denied = !mcpResult.ok && (denialSignal.includes("403") || denialSignal.includes("forbidden") || denialSignal.includes("insufficient"));

            results.push({
                name: negative.name,
                type: "mcp-negative",
                ok: denied,
                status: mcpResult.status,
                durationMs: Date.now() - t0,
                error: denied
                    ? undefined
                    : "Expected MCP request to be denied for incorrect scope",
                data: {
                    requestedScope: negative.requestedScope,
                    uri: negative.uri,
                    mcpResult,
                },
            });
        } catch (e) {
            results.push({
                name: negative.name,
                type: "mcp-negative",
                ok: false,
                status: 0,
                durationMs: Date.now() - t0,
                error: String(e),
            });
        }
    }

    const allOk = results.every((r) => r.ok);
    return NextResponse.json({ ok: allOk, results }, { status: 200 });
}
