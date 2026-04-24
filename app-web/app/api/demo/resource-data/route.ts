import { NextRequest, NextResponse } from "next/server";
import { getDemoConfig, parseJsonSafe } from "@/lib/config";

export const dynamic = "force-dynamic";

const RESOURCE_ENDPOINT_MAP = {
  "/api/todos": "/api/v1/todos",
  "/api/todos/completed": "/api/v1/todos/completed",
  "/api/todos/incomplete": "/api/v1/todos/incomplete",
  "/api/todos/stats": "/api/v1/todos/stats",
} as const;

type ResourceEndpoint = keyof typeof RESOURCE_ENDPOINT_MAP;

function resolveResourceEndpoint(endpoint: string | undefined): string {
  const selected = (endpoint ?? "/api/todos") as ResourceEndpoint;
  return RESOURCE_ENDPOINT_MAP[selected] ?? RESOURCE_ENDPOINT_MAP["/api/todos"];
}

export async function POST(request: NextRequest) {
  const cfg = getDemoConfig();
  const payload = (await request.json()) as { accessToken?: string; endpoint?: string };

  if (!payload.accessToken) {
    return NextResponse.json(
      { ok: false, error: "accessToken is required" },
      { status: 400 }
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
      data: body
    },
    { status: response.ok ? 200 : response.status }
  );
}
