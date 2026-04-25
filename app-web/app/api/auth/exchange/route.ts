import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getDemoConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object";
}

function parseJwtPayload(token: string): Record<string, unknown> | null {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    try {
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        const json = Buffer.from(padded, "base64").toString("utf8");
        const parsed = JSON.parse(json);
        return isRecord(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function computeAtHash(accessToken: string): string {
    const digest = createHash("sha256").update(accessToken, "ascii").digest();
    return digest.subarray(0, digest.length / 2).toString("base64url");
}

/**
 * POST /api/auth/exchange
 *
 * Server-side PKCE authorization code exchange.
 * Called by the main window after receiving the code from the popup's postMessage.
 *
 * Body: { code: string; codeVerifier: string; redirectUri: string }
 *
 * Calls the IDP's /oauth2/token endpoint with grant_type=authorization_code
 * and the PKCE code_verifier (no client_secret - NONE auth method).
 * Returns the full token response including id_token.
 */
export async function POST(req: NextRequest) {
    const cfg = getDemoConfig();

    let body: { code?: string; codeVerifier?: string; redirectUri?: string };
    try {
        body = (await req.json()) as typeof body;
    } catch {
        return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const { code, codeVerifier, redirectUri } = body;
    if (!code || !codeVerifier || !redirectUri) {
        return NextResponse.json(
            { error: "code, codeVerifier and redirectUri are required" },
            { status: 400 }
        );
    }

    // Exchange the authorization code for tokens at the IDP (server → IDP, stays internal)
    const tokenUrl = `${cfg.idpUrl}/oauth2/token`;

    const params = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: cfg.idpClientId,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
    });

    const response = await fetch(tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
        cache: "no-store",
    });

    const rawText = await response.text();
    let data: unknown;
    if (!rawText.trim()) {
        data = { _error: `IDP returned empty body`, _status: response.status, _statusText: response.statusText };
    } else {
        try {
            data = JSON.parse(rawText);
        } catch {
            data = { _error: "IDP returned non-JSON body", _status: response.status, _body: rawText.slice(0, 800) };
        }
    }

    // Validate at_hash binding when PKCE token response is successful.
    if (response.ok && isRecord(data)) {
        const idToken = typeof data.id_token === "string" ? data.id_token : null;
        const accessToken = typeof data.access_token === "string" ? data.access_token : null;

        if (idToken && accessToken) {
            const payload = parseJwtPayload(idToken);
            const actualAtHash = payload && typeof payload.at_hash === "string" ? payload.at_hash : null;

            if (!actualAtHash) {
                return NextResponse.json(
                    {
                        step: "id-token",
                        ok: false,
                        status: 502,
                        data: {
                            error: "id_token missing at_hash claim",
                            upstreamStatus: response.status,
                        },
                    },
                    { status: 502 }
                );
            }

            const expectedAtHash = computeAtHash(accessToken);
            if (actualAtHash !== expectedAtHash) {
                return NextResponse.json(
                    {
                        step: "id-token",
                        ok: false,
                        status: 502,
                        data: {
                            error: "id_token at_hash validation failed",
                            expectedAtHash,
                            actualAtHash,
                            upstreamStatus: response.status,
                        },
                    },
                    { status: 502 }
                );
            }
        }
    }

    return NextResponse.json(
        {
            step: "id-token",
            ok: response.ok,
            status: response.status,
            data,
        },
        { status: response.ok ? 200 : response.status }
    );
}
