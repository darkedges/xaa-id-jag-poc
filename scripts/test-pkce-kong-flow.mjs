// Exercise the actual login + authorization-code ID token.
import assert from "node:assert/strict";
import { signIn } from "./sign-in.mjs";

const idp = process.env.IDP_URL ?? "http://localhost:19000";
const web = process.env.WEB_URL ?? "http://localhost:19003";
const kong = process.env.KONG_URL ?? "http://localhost:18000";
const formHeaders = { "Content-Type": "application/x-www-form-urlencoded" };
const idToken = await signIn({ idp, web });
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
