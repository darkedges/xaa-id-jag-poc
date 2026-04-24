import { NextRequest, NextResponse } from "next/server";
import { getDemoConfig, parseJsonSafe, toBasicAuth } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const cfg = getDemoConfig();
  const payload = (await request.json()) as { idToken?: string };

  if (!payload.idToken) {
    return NextResponse.json(
      { ok: false, error: "idToken is required" },
      { status: 400 }
    );
  }

  const form = new URLSearchParams();
  form.set("grant_type", "urn:ietf:params:oauth:grant-type:token-exchange");
  form.set("requested_token_type", "urn:ietf:params:oauth:token-type:id-jag");
  form.set("audience", cfg.resourceAsIssuer);
  form.set("resource", cfg.resourceServerIssuer);
  form.set("scope", "openid profile email");
  form.set("subject_token", payload.idToken);
  form.set("subject_token_type", "urn:ietf:params:oauth:token-type:id_token");

  const response = await fetch(`${cfg.idpUrl}/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${toBasicAuth(cfg.idpClientId, cfg.idpClientSecret)}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: form,
    cache: "no-store"
  });

  const body = await parseJsonSafe(response);
  return NextResponse.json(
    {
      step: "token-exchange",
      ok: response.ok,
      status: response.status,
      data: body
    },
    { status: response.ok ? 200 : response.status }
  );
}
