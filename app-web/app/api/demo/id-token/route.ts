import { NextResponse } from "next/server";
import { getDemoConfig, parseJsonSafe, toBasicAuth } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function POST() {
    const cfg = getDemoConfig();

    const url = `${cfg.idpUrl}/test/id-token?clientId=${encodeURIComponent(cfg.idpClientId)}`;
    const response = await fetch(url, {
        method: "GET",
        headers: {
            Authorization: `Basic ${toBasicAuth(cfg.demoUsername, cfg.demoPassword)}`
        },
        cache: "no-store"
    });

    const body = await parseJsonSafe(response);
    return NextResponse.json(
        {
            step: "id-token",
            ok: response.ok,
            status: response.status,
            data: body
        },
        { status: response.ok ? 200 : response.status }
    );
}
