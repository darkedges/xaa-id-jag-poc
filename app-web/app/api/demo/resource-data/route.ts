import { NextRequest, NextResponse } from "next/server";
import { getDemoConfig, parseJsonSafe } from "@/lib/config";

export const dynamic = "force-dynamic";

type ResourceMode = "rest" | "mcp";

const RESOURCE_ENDPOINT_MAP = {
  "todo0://todos": "/api/v1/todos",
  "todo0://todos/completed": "/api/v1/todos/completed",
  "todo0://todos/incomplete": "/api/v1/todos/incomplete",
  "todo0://todos/stats": "/api/v1/todos/stats",
  "/api/todos": "/api/v1/todos",
  "/api/todos/completed": "/api/v1/todos/completed",
  "/api/todos/incomplete": "/api/v1/todos/incomplete",
  "/api/todos/stats": "/api/v1/todos/stats",
} as const;

type ResourceEndpoint = keyof typeof RESOURCE_ENDPOINT_MAP;

const REST_TO_MCP_ENDPOINT: Record<string, ResourceEndpoint> = {
  "/api/todos": "todo0://todos",
  "/api/todos/completed": "todo0://todos/completed",
  "/api/todos/incomplete": "todo0://todos/incomplete",
  "/api/todos/stats": "todo0://todos/stats",
};

function resolveResourceEndpoint(endpoint: string | undefined): string {
  const selected = (endpoint ?? "/api/todos") as ResourceEndpoint;
  return RESOURCE_ENDPOINT_MAP[selected] ?? RESOURCE_ENDPOINT_MAP["/api/todos"];
}

function resolveMcpUri(endpoint: string | undefined): ResourceEndpoint {
  const selected = endpoint ?? "todo0://todos";
  if (selected in RESOURCE_ENDPOINT_MAP && selected.startsWith("todo0://")) {
    return selected as ResourceEndpoint;
  }
  return REST_TO_MCP_ENDPOINT[selected] ?? "todo0://todos";
}

function withMcpPath(baseUrl: string): string {
  return baseUrl.endsWith("/mcp") ? baseUrl : `${baseUrl.replace(/\/$/, "")}/mcp`;
}

function getMcpEndpoints(configuredBaseUrl: string): string[] {
  const candidates = [
    configuredBaseUrl,
    "http://mcp-app:3004",
    "http://xaa-id-jag-mcp-app:3004",
    "https://mcp.xaa.darkedges.com",
  ];

  return [...new Set(candidates.map(withMcpPath))];
}

async function parseMcpRpc(response: Response): Promise<{ result?: unknown; error?: unknown }> {
  const text = await response.text();
  if (!text) return {};

  try {
    return JSON.parse(text) as { result?: unknown; error?: unknown };
  } catch {
    // Streamable HTTP responses are often encoded as SSE data frames.
    const lines = text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("data:"));

    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const raw = lines[i].slice("data:".length).trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        return JSON.parse(raw) as { result?: unknown; error?: unknown };
      } catch {
        continue;
      }
    }
  }

  return { error: { message: "Unable to parse MCP response", raw: text } };
}

async function fetchViaMcp(accessToken: string, endpoint: string | undefined) {
  const cfg = getDemoConfig();
  const baseHeaders = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: `Bearer ${accessToken}`,
  };

  let lastError: unknown = { error: "No MCP endpoint candidates available" };

  for (const mcpUrl of getMcpEndpoints(cfg.mcpUrl)) {
    try {
      const initializeResponse = await fetch(mcpUrl, {
        method: "POST",
        headers: baseHeaders,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "init-1",
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "xaa-ui", version: "1.0.0" },
          },
        }),
        cache: "no-store",
      });

      if (!initializeResponse.ok) {
        lastError = await parseJsonSafe(initializeResponse);
        continue;
      }

      const sessionId = initializeResponse.headers.get("mcp-session-id");
      const sessionHeaders = sessionId
        ? { ...baseHeaders, "mcp-session-id": sessionId }
        : baseHeaders;

      await fetch(mcpUrl, {
        method: "POST",
        headers: sessionHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
        cache: "no-store",
      });

      const readResponse = await fetch(mcpUrl, {
        method: "POST",
        headers: sessionHeaders,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "read-1",
          method: "resources/read",
          params: {
            uri: resolveMcpUri(endpoint),
          },
        }),
        cache: "no-store",
      });

      const rpc = await parseMcpRpc(readResponse);
      if (!readResponse.ok || rpc.error) {
        lastError = rpc.error ?? { error: "MCP resource read failed", endpoint: mcpUrl };
        continue;
      }

      const result = rpc.result as { contents?: Array<{ text?: string; uri?: string }> } | undefined;
      const text = result?.contents?.[0]?.text;
      if (!text) {
        lastError = { error: "MCP resource did not return a text payload", result: rpc.result, endpoint: mcpUrl };
        continue;
      }

      try {
        return {
          ok: true,
          status: 200,
          data: JSON.parse(text),
        };
      } catch {
        return {
          ok: true,
          status: 200,
          data: { raw: text },
        };
      }
    } catch (error) {
      lastError = { error: String(error), endpoint: mcpUrl };
    }
  }

  return {
    ok: false,
    status: 502,
    data: lastError,
  };
}

export async function POST(request: NextRequest) {
  const cfg = getDemoConfig();
  const payload = (await request.json()) as { accessToken?: string; endpoint?: string; mode?: ResourceMode };

  if (!payload.accessToken) {
    return NextResponse.json(
      { ok: false, error: "accessToken is required" },
      { status: 400 }
    );
  }

  const mode: ResourceMode = payload.mode === "mcp" ? "mcp" : "rest";

  if (mode === "mcp") {
    const mcpResult = await fetchViaMcp(payload.accessToken, payload.endpoint);
    return NextResponse.json(
      {
        step: "resource-data",
        ok: mcpResult.ok,
        status: mcpResult.status,
        mode,
        data: mcpResult.data,
      },
      { status: mcpResult.ok ? 200 : mcpResult.status }
    );
  }

  const resourcePath = resolveResourceEndpoint(payload.endpoint);

  const response = await fetch(`${cfg.resourceServerUrl}${resourcePath}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${payload.accessToken}`
    },
    cache: "no-store"
  });

  const body = await parseJsonSafe(response);
  return NextResponse.json(
    {
      step: "resource-data",
      ok: response.ok,
      status: response.status,
      mode,
      data: body
    },
    { status: response.ok ? 200 : response.status }
  );
}
