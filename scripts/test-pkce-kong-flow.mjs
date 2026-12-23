// Exercise the actual login + authorization-code ID token, not the dev token endpoint.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";

const idp = process.env.IDP_URL ?? "http://localhost:19000";
const web = process.env.WEB_URL ?? "http://localhost:19003";
const kong = process.env.KONG_URL ?? "http://localhost:18000";
const cookies = new Map();
async function sessionRequest(path, options = {}) {
    const response = await fetch(`${idp}${path}`, {
        ...options, redirect: "manual", signal: AbortSignal.timeout(15000),
        headers: { ...options.headers,
            Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; ") },
    });
    for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";", 1)[0];
        const index = pair.indexOf("=");
        cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    return response;
}
const formHeaders = { "Content-Type": "application/x-www-form-urlencoded" };
await sessionRequest("/login/initiate", { method: "POST", headers: formHeaders,
    body: new URLSearchParams({ email: "alice@example.com" }) });
await sessionRequest("/login/otp", { method: "POST", headers: formHeaders,
    body: new URLSearchParams({ otp: "123456" }) });
const verifier = randomBytes(32).toString("base64url");
const state = randomBytes(16).toString("hex");
const redirectUri = `${web}/auth/callback`;
const authorization = await sessionRequest("/oauth2/authorize?" + new URLSearchParams({
    client_id: "xaa-client", response_type: "code", scope: "openid profile email",
    redirect_uri: redirectUri, state, nonce: randomBytes(16).toString("hex"),
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
}));
const location = new URL(authorization.headers.get("location"));
assert.equal(location.searchParams.get("state"), state);
assert.ok(location.searchParams.get("code"), `Authorization failed: ${location.searchParams.get("error")}`);
const login = await fetch(`${web}/api/auth/exchange`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: location.searchParams.get("code"), codeVerifier: verifier, redirectUri }),
});
const loginData = await login.json();
assert.equal(login.status, 200, `PKCE exchange failed: ${loginData.data?.error}`);
const idToken = loginData.data.id_token;
assert.ok(idToken);
const header = JSON.parse(Buffer.from(idToken.split(".")[0], "base64url"));
console.log(`PKCE ID token JOSE type: ${header.typ ?? "(absent)"}`);
async function grant(body) {
    const response = await fetch(`${web}/api/auth/grant`, {
        method: "POST", headers: { ...formHeaders, Origin: web }, body: new URLSearchParams(body),
    });
    const result = await response.json();
    assert.equal(response.status, 200, `Grant failed: ${result.error} ${result.error_description ?? ""}`);
    return result.access_token;
}
const jag = await grant({
    grant_type: "urn:ietf:params:oauth:grant-type:token-exchange", subject_token: idToken,
    resource: "https://mcp.xaa.darkedges.com/mcp", scope: "todos.read",
});
const access = await grant({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jag });
const read = await fetch(`${kong}/mcp`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${access}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "todo0://todos" } }),
});
assert.equal(read.status, 200);
assert.ok((await read.json()).result?.contents?.length);
console.log("PASS: login, PKCE ID token, BFF Step 2, BFF Step 3 and Kong MCP read");
