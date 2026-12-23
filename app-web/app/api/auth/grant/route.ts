import { NextRequest, NextResponse } from "next/server";
import { getDemoConfig, toBasicAuth } from "@/lib/config";

export const dynamic = "force-dynamic";

// Demo BFF: clients supply the assertion, never the confidential client credential.
export async function POST(req: NextRequest) {
    const expectedOrigin = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.xaa.darkedges.com";
    if (req.headers.get("origin") !== expectedOrigin) {
        return NextResponse.json({ error: "invalid_origin" }, { status: 403 });
    }
    const cfg = getDemoConfig();
    const form = new URLSearchParams(await req.text());
    const grant = form.get("grant_type");
    const exchange = grant === "urn:ietf:params:oauth:grant-type:token-exchange";
    if (!exchange && grant !== "urn:ietf:params:oauth:grant-type:jwt-bearer") {
        return NextResponse.json({ error: "unsupported_grant_type" }, { status: 400 });
    }
    const upstream = new URLSearchParams({ grant_type: grant! });
    if (exchange) {
        upstream.set("subject_token", form.get("subject_token") ?? "");
        upstream.set("subject_token_type", "urn:ietf:params:oauth:token-type:id_token");
        upstream.set("requested_token_type", "urn:ietf:params:oauth:token-type:id-jag");
        upstream.set("audience", cfg.resourceAsIssuer);
        upstream.set("resource", form.get("resource") ?? "");
        upstream.set("scope", form.get("scope") ?? "");
    } else {
        upstream.set("assertion", form.get("assertion") ?? "");
    }
    try {
        const response = await fetch(`${exchange ? cfg.idpUrl : cfg.resourceAsUrl}/oauth2/token`, {
            method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                Authorization: `Basic ${toBasicAuth(exchange ? cfg.idpClientId : cfg.resourceClientId,
                    exchange ? cfg.idpClientSecret : cfg.resourceClientSecret)}`,
            }, body: upstream,
        });
        return new NextResponse(await response.text(), { status: response.status,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    } catch {
        return NextResponse.json({ error: "authorization_server_unavailable" }, { status: 502 });
    }
}
