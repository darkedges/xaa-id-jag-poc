import { NextRequest, NextResponse } from "next/server";
import { getDemoConfig, parseJsonSafe, toBasicAuth } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const cfg = getDemoConfig();
  const payload = (await request.json()) as { idJag?: string };

  if (!payload.idJag) {
    return NextResponse.json(
      { ok: false, error: "idJag is required" },
      { status: 400 }
    );
  }

  const form = new URLSearchParams();
  form.set("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer");
  form.set("assertion", payload.idJag);

  const response = await fetch(`${cfg.resourceAsUrl}/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${toBasicAuth(cfg.resourceClientId, cfg.resourceClientSecret)}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: form,
    cache: "no-store"
  });

  const body = await parseJsonSafe(response);
  return NextResponse.json(
    {
      step: "jwt-bearer",
      ok: response.ok,
      status: response.status,
      data: body
    },
    { status: response.ok ? 200 : response.status }
  );
}
