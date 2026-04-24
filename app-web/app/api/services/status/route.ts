import { NextResponse } from "next/server";
import { getDemoConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

type ServiceState = "up" | "down";

async function probe(url: string): Promise<ServiceState> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    // Any HTTP response (even 401/403) means the service is reachable
    return res.status < 500 ? "up" : "down";
  } catch {
    return "down";
  }
}

export async function GET() {
  const cfg = getDemoConfig();

  const [idp, resourceAs, resourceServer] = await Promise.all([
    probe(`${cfg.idpUrl}/.well-known/openid-configuration`),
    probe(`${cfg.resourceAsUrl}/.well-known/openid-configuration`),
    probe(`${cfg.resourceServerUrl}/api/v1/data`),
  ]);

  return NextResponse.json({ idp, resourceAs, resourceServer });
}
