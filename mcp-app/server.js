import express from "express";
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const PORT = Number(process.env.PORT ?? 3004);
const RESOURCE_SERVER_URL = process.env.RESOURCE_SERVER_URL ?? "http://api.xaa.darkedges.com:9002";
const RESOURCE_AS_URL = process.env.RESOURCE_AS_URL ?? "http://auth.xaa.darkedges.com:9001";
const RESOURCE_CLIENT_ID = process.env.RESOURCE_CLIENT_ID ?? "xaa-resource-client";
const RESOURCE_CLIENT_SECRET = process.env.RESOURCE_CLIENT_SECRET ?? "secret";
const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
const CORS_ALLOW_ORIGINS = (process.env.CORS_ALLOW_ORIGINS ?? "https://app.xaa.darkedges.com,https://app.resource.xaa.dev,https://xaa.dev,https://www.xaa.dev,http://localhost:3000,http://localhost:3001")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

const MCP_RESOURCE_MAP = {
    "todo0://todos": "/api/v1/todos",
    "todo0://todos/completed": "/api/v1/todos/completed",
    "todo0://todos/incomplete": "/api/v1/todos/incomplete",
    "todo0://todos/stats": "/api/v1/todos/stats",
};

function listResources() {
    return [
        { uri: "todo0://todos", name: "All todos", mimeType: "application/json" },
        { uri: "todo0://todos/completed", name: "Completed todos", mimeType: "application/json" },
        { uri: "todo0://todos/incomplete", name: "Incomplete todos", mimeType: "application/json" },
        { uri: "todo0://todos/stats", name: "Todo stats", mimeType: "application/json" },
    ];
}

function listTools() {
    return [
        {
            name: "todo.read",
            description: "Read todos from a TodoO MCP resource URI",
            inputSchema: {
                type: "object",
                properties: {
                    uri: {
                        type: "string",
                        description: "MCP resource URI to read",
                        enum: Object.keys(MCP_RESOURCE_MAP),
                        default: "todo0://todos",
                    },
                },
                required: ["uri"],
                additionalProperties: false,
            },
        },
        {
            name: "todo.list_uris",
            description: "List available TodoO MCP resource URIs",
            inputSchema: {
                type: "object",
                properties: {},
                additionalProperties: false,
            },
        },
    ];
}

function listPrompts() {
    return [
        {
            name: "todo.summarize",
            description: "Prompt template to summarize todos after reading a URI",
            arguments: [
                {
                    name: "uri",
                    description: "Todo resource URI (for example todo0://todos)",
                    required: false,
                },
            ],
        },
    ];
}

function resolveResourcePathFromUri(uri) {
    return typeof uri === "string" ? (MCP_RESOURCE_MAP[uri] ?? null) : null;
}

function buildPromptResult(name, args) {
    if (name !== "todo.summarize") {
        return null;
    }

    const uri = typeof args?.uri === "string" && resolveResourcePathFromUri(args.uri)
        ? args.uri
        : "todo0://todos";

    return {
        description: "Summarize todos for the requested URI",
        messages: [
            {
                role: "user",
                content: {
                    type: "text",
                    text: [
                        "Read todos using tool `todo.read` with:",
                        `- uri: ${uri}`,
                        "Then provide:",
                        "- total count",
                        "- completed vs incomplete summary",
                        "- top 3 actionable next items",
                    ].join("\n"),
                },
            },
        ],
    };
}

async function parseJsonSafe(response) {
    const text = await response.text();
    if (!text) return {};
    try {
        return JSON.parse(text);
    } catch {
        return { raw: text };
    }
}

function bearerFromExtra(extra) {
    const auth = extra?.requestInfo?.headers?.get?.("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return null;
    return auth.slice("Bearer ".length).trim() || null;
}

function bearerFromRequest(req) {
    const auth = req.headers.authorization ?? "";
    if (!auth.startsWith("Bearer ")) return null;
    return auth.slice("Bearer ".length).trim() || null;
}

function toBasicAuth(username, password) {
    return Buffer.from(`${username}:${password}`).toString("base64");
}

function looksLikeJwt(token) {
    return typeof token === "string" && token.split(".").length === 3;
}

function base64UrlDecode(input) {
    const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    return Buffer.from(padded, "base64").toString("utf8");
}

function decodeJwtClaimsNoVerify(token) {
    if (!looksLikeJwt(token)) return null;
    try {
        const [, payload] = token.split(".");
        return JSON.parse(base64UrlDecode(payload));
    } catch {
        return null;
    }
}

function isLikelyIdJag(token) {
    const claims = decodeJwtClaimsNoVerify(token);
    if (!claims) return false;

    const markers = [
        claims.token_type,
        claims.typ,
        claims.jwt_typ,
        claims.grant_type,
    ]
        .filter(Boolean)
        .map((value) => String(value).toLowerCase());

    return markers.some((value) => value.includes("id-jag") || value.includes("identity-assertion"));
}

async function exchangeIdJagForAccessToken(idJagToken) {
    const form = new URLSearchParams();
    form.set("grant_type", JWT_BEARER_GRANT);
    form.set("assertion", idJagToken);

    const response = await fetch(`${RESOURCE_AS_URL}/oauth2/token`, {
        method: "POST",
        headers: {
            Authorization: `Basic ${toBasicAuth(RESOURCE_CLIENT_ID, RESOURCE_CLIENT_SECRET)}`,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form,
    });

    const body = await parseJsonSafe(response);
    const accessToken = typeof body?.access_token === "string" ? body.access_token : null;

    return {
        ok: response.ok && Boolean(accessToken),
        status: response.status,
        accessToken,
        body,
    };
}

async function fetchResource(path, token) {
    const response = await fetch(`${RESOURCE_SERVER_URL}${path}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
    });
    const body = await parseJsonSafe(response);
    return { response, body };
}

async function fetchResourceWithAuth(path, bearerToken) {
    const initial = await fetchResource(path, bearerToken);

    if (initial.response.ok) {
        return {
            ok: true,
            response: initial.response,
            body: initial.body,
            authMode: "access-token",
        };
    }

    const shouldAttemptExchange =
        looksLikeJwt(bearerToken) &&
        (isLikelyIdJag(bearerToken) || initial.response.status === 401 || initial.response.status === 403);

    if (!shouldAttemptExchange) {
        return {
            ok: false,
            response: initial.response,
            body: initial.body,
            authMode: "access-token",
        };
    }

    const exchange = await exchangeIdJagForAccessToken(bearerToken);
    if (!exchange.ok || !exchange.accessToken) {
        return {
            ok: false,
            response: initial.response,
            body: {
                error: "Token exchange failed",
                resourceResponse: initial.body,
                exchangeStatus: exchange.status,
                exchangeResponse: exchange.body,
            },
            authMode: "id-jag-exchange-failed",
        };
    }

    const retry = await fetchResource(path, exchange.accessToken);
    if (!retry.response.ok) {
        return {
            ok: false,
            response: retry.response,
            body: {
                error: "Resource request failed after ID-JAG exchange",
                resourceResponse: retry.body,
            },
            authMode: "id-jag-exchanged",
        };
    }

    return {
        ok: true,
        response: retry.response,
        body: retry.body,
        authMode: "id-jag-exchanged",
    };
}

function createMcpServer(getBearerToken) {
    const server = new McpServer({
        name: "todo0-mcp",
        version: "1.0.0",
    });

    for (const [uri, path] of Object.entries(MCP_RESOURCE_MAP)) {
        const name = uri.replace("todo0://", "");
        server.registerResource(
            name,
            uri,
            {
                title: name,
                description: `Todo resource for ${name}`,
                mimeType: "application/json",
            },
            async (_uri, extra) => {
                const bearerToken = getBearerToken() ?? bearerFromExtra(extra);
                if (!bearerToken) {
                    throw new Error("Missing bearer token: send Authorization: Bearer <access-token-or-id-jag>");
                }

                const result = await fetchResourceWithAuth(path, bearerToken);
                if (!result.ok) {
                    throw new Error(
                        `Resource fetch failed (${result.response.status}, mode=${result.authMode}): ${JSON.stringify(result.body)}`
                    );
                }

                return {
                    contents: [
                        {
                            uri: _uri.toString(),
                            mimeType: "application/json",
                            text: JSON.stringify(result.body, null, 2),
                        },
                    ],
                };
            },
        );
    }

    return server;
}

function getSessionId(req) {
    const header = req.headers["mcp-session-id"];
    return Array.isArray(header) ? header[0] : header ?? null;
}

function resolveCorsOrigin(origin) {
    if (!origin) return null;
    if (CORS_ALLOW_ORIGINS.includes("*")) return "*";
    return CORS_ALLOW_ORIGINS.includes(origin) ? origin : null;
}

function getRpcId(body) {
    if (body && Object.prototype.hasOwnProperty.call(body, "id")) {
        return body.id;
    }
    return null;
}

function sendRpcResult(res, id, result) {
    res.status(200).json({
        jsonrpc: "2.0",
        id,
        result,
    });
}

function sendRpcError(res, id, code, message, data, httpStatus = 200) {
    const error = data === undefined
        ? { code, message }
        : { code, message, data };
    res.status(httpStatus).json({
        jsonrpc: "2.0",
        id,
        error,
    });
}

async function main() {
    const transports = new Map();

    async function getOrCreateTransport(req, res, requestBody) {
        const sessionId = getSessionId(req);
        if (sessionId) {
            const session = transports.get(sessionId) ?? null;
            if (session) {
                const bearerToken = bearerFromRequest(req);
                if (bearerToken) {
                    session.bearerToken = bearerToken;
                }
            }
            return session;
        }

        if (requestBody?.method !== "initialize") {
            res.status(400).json({
                jsonrpc: "2.0",
                error: {
                    code: -32000,
                    message: "Missing MCP session. Send initialize first.",
                },
                id: requestBody?.id ?? null,
            });
            return null;
        }

        const session = { bearerToken: bearerFromRequest(req), server: null, transport: null };
        const server = createMcpServer(() => session.bearerToken);
        const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
        });

        await server.connect(transport);
        session.server = server;
        session.transport = transport;
        return session;
    }

    const app = express();
    app.use((req, res, next) => {
        const origin = typeof req.headers.origin === "string" ? req.headers.origin : null;
        const allowOrigin = resolveCorsOrigin(origin);

        if (allowOrigin) {
            res.setHeader("Access-Control-Allow-Origin", allowOrigin);
            res.setHeader("Vary", "Origin");
            res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
            res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept, MCP-Session-Id, mcp-session-id");
            res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");
            res.setHeader("Access-Control-Max-Age", "600");
        }

        if (req.method === "OPTIONS") {
            res.status(204).end();
            return;
        }

        next();
    });
    app.use(express.json({ limit: "1mb" }));

    app.get("/mcp", async (req, res, next) => {
        // Keep a simple discovery response for humans/curl while allowing MCP GET semantics.
        const accept = req.headers.accept ?? "";
        if (!accept.includes("text/event-stream")) {
            res.json({
                name: "todo0-mcp",
                endpoint: "/mcp",
                protocol: "mcp-streamable-http",
                resources: listResources(),
                tools: listTools(),
                prompts: listPrompts(),
            });
            return;
        }

        try {
            const session = transports.get(getSessionId(req));
            if (!session) {
                res.status(400).send("Unknown MCP session");
                return;
            }
            await session.transport.handleRequest(req, res);
        } catch (error) {
            console.error("MCP GET handler failed", error);
            if (!res.headersSent) {
                res.status(500).send("MCP GET failed");
            }
        }
        return next();
    });

    app.post("/mcp", async (req, res) => {
        try {
            const sessionId = getSessionId(req);
            const rpcId = getRpcId(req.body);
            const method = req.body?.method;

            // Protocol-level handlers available to both sessionless and session-based clients.
            if (method === "resources/list") {
                sendRpcResult(res, rpcId, { resources: listResources() });
                return;
            }

            if (method === "tools/list") {
                sendRpcResult(res, rpcId, { tools: listTools() });
                return;
            }

            if (method === "prompts/list") {
                sendRpcResult(res, rpcId, { prompts: listPrompts() });
                return;
            }

            if (method === "prompts/get") {
                const name = req.body?.params?.name;
                const args = req.body?.params?.arguments;
                if (typeof name !== "string") {
                    sendRpcError(res, rpcId, -32602, "Invalid params", {
                        message: "prompts/get requires params.name",
                    });
                    return;
                }

                const prompt = buildPromptResult(name, args);
                if (!prompt) {
                    sendRpcError(res, rpcId, -32602, "Invalid params", {
                        message: `Unknown prompt: ${name}`,
                    });
                    return;
                }

                sendRpcResult(res, rpcId, prompt);
                return;
            }

            if (method === "tools/call") {
                const name = req.body?.params?.name;
                const args = req.body?.params?.arguments;

                if (name === "todo.list_uris") {
                    sendRpcResult(res, rpcId, {
                        content: [
                            {
                                type: "text",
                                text: JSON.stringify({ uris: Object.keys(MCP_RESOURCE_MAP) }, null, 2),
                            },
                        ],
                        structuredContent: { uris: Object.keys(MCP_RESOURCE_MAP) },
                    });
                    return;
                }

                if (name !== "todo.read") {
                    sendRpcError(res, rpcId, -32602, "Invalid params", {
                        message: `Unknown tool: ${String(name)}`,
                    });
                    return;
                }

                const uri = args?.uri;
                const path = resolveResourcePathFromUri(uri);
                if (!path) {
                    sendRpcError(res, rpcId, -32602, "Invalid params", {
                        message: "tools/call todo.read requires arguments.uri with a known todo0:// URI",
                    });
                    return;
                }

                const bearerToken = bearerFromRequest(req);
                if (!bearerToken) {
                    sendRpcError(res, rpcId, -32000, "Missing bearer token", {
                        message: "Send Authorization: Bearer <access-token-or-id-jag>",
                    });
                    return;
                }

                const result = await fetchResourceWithAuth(path, bearerToken);
                if (!result.ok) {
                    const httpStatus = result.response.status === 401 || result.response.status === 403
                        ? result.response.status
                        : 200;
                    sendRpcError(res, rpcId, -32000, "Tool call failed", {
                        status: result.response.status,
                        authMode: result.authMode,
                        response: result.body,
                    }, httpStatus);
                    return;
                }

                sendRpcResult(res, rpcId, {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(result.body, null, 2),
                        },
                    ],
                    structuredContent: result.body,
                });
                return;
            }

            // Compatibility: some clients send notifications/initialized without
            // echoing mcp-session-id. Accept as a no-op instead of failing hard.
            if (!sessionId && method === "notifications/initialized") {
                res.status(202).end();
                return;
            }

            // Compatibility: allow one-shot resource calls from clients that skip
            // initialize/session handling.
            if (!sessionId && method === "resources/read") {
                const uri = req.body?.params?.uri;
                if (typeof uri !== "string" || !MCP_RESOURCE_MAP[uri]) {
                    sendRpcError(res, rpcId, -32602, "Invalid params", {
                        message: "Unknown or missing resource URI",
                    });
                    return;
                }

                const bearerToken = bearerFromRequest(req);
                if (!bearerToken) {
                    sendRpcError(res, rpcId, -32000, "Missing bearer token", {
                        message: "Send Authorization: Bearer <access-token-or-id-jag>",
                    });
                    return;
                }

                const result = await fetchResourceWithAuth(MCP_RESOURCE_MAP[uri], bearerToken);
                if (!result.ok) {
                    const httpStatus = result.response.status === 401 || result.response.status === 403
                        ? result.response.status
                        : 200;
                    sendRpcError(res, rpcId, -32000, "Resource fetch failed", {
                        status: result.response.status,
                        authMode: result.authMode,
                        response: result.body,
                    }, httpStatus);
                    return;
                }

                sendRpcResult(res, rpcId, {
                    contents: [
                        {
                            uri,
                            mimeType: "application/json",
                            text: JSON.stringify(result.body, null, 2),
                        },
                    ],
                });
                return;
            }

            // Authorization-aware handling for session-based resources/read.
            // This preserves MCP JSON-RPC semantics while surfacing 401/403 as HTTP status.
            if (method === "resources/read") {
                const uri = req.body?.params?.uri;
                if (typeof uri !== "string" || !MCP_RESOURCE_MAP[uri]) {
                    sendRpcError(res, rpcId, -32602, "Invalid params", {
                        message: "Unknown or missing resource URI",
                    });
                    return;
                }

                const session = sessionId ? transports.get(sessionId) : null;
                const bearerToken = bearerFromRequest(req) ?? session?.bearerToken ?? null;
                if (!bearerToken) {
                    sendRpcError(res, rpcId, -32000, "Missing bearer token", {
                        message: "Send Authorization: Bearer <access-token-or-id-jag>",
                    }, 401);
                    return;
                }

                const result = await fetchResourceWithAuth(MCP_RESOURCE_MAP[uri], bearerToken);
                if (!result.ok) {
                    const httpStatus = result.response.status === 401 || result.response.status === 403
                        ? result.response.status
                        : 200;
                    sendRpcError(res, rpcId, -32000, "Resource fetch failed", {
                        status: result.response.status,
                        authMode: result.authMode,
                        response: result.body,
                    }, httpStatus);
                    return;
                }

                sendRpcResult(res, rpcId, {
                    contents: [
                        {
                            uri,
                            mimeType: "application/json",
                            text: JSON.stringify(result.body, null, 2),
                        },
                    ],
                });
                return;
            }

            const session = await getOrCreateTransport(req, res, req.body);
            if (!session) {
                return;
            }

            await session.transport.handleRequest(req, res, req.body);

            if (session.transport.sessionId) {
                transports.set(session.transport.sessionId, session);
            }
        } catch (error) {
            console.error("MCP POST handler failed", error);
            if (!res.headersSent) {
                res.status(500).send("MCP POST failed");
            }
        }
    });

    // Optional cleanup endpoint for streamable-http sessions.
    app.delete("/mcp", async (req, res) => {
        try {
            const sessionId = getSessionId(req);
            const session = sessionId ? transports.get(sessionId) : null;
            if (!session) {
                res.status(400).send("Unknown MCP session");
                return;
            }

            await session.transport.handleRequest(req, res);
            if (sessionId) {
                transports.delete(sessionId);
            }
        } catch (error) {
            console.error("MCP DELETE handler failed", error);
            if (!res.headersSent) {
                res.status(500).send("MCP DELETE failed");
            }
        }
    });

    app.get("/health", (_req, res) => {
        res.json({ ok: true, name: "todo0-mcp", idJagSupport: true });
    });

    app.listen(PORT, () => {
        console.log(`todo0 MCP server (SDK) listening on :${PORT}`);
    });
}

main().catch((error) => {
    console.error("Failed to start MCP server", error);
    process.exit(1);
});
