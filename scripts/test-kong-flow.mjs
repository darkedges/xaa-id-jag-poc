// Run after starting the Kong Compose overlay.
import assert from "node:assert/strict";
import { signIn } from "./sign-in.mjs";
const idp = process.env.IDP_URL ?? "http://localhost:19000";
const as = process.env.RESOURCE_AS_URL ?? "http://localhost:19001";
const kong = process.env.KONG_URL ?? "http://localhost:18000";
const web = process.env.WEB_URL ?? "http://localhost:19003";
const resource = "https://mcp.xaa.darkedges.com/mcp";
const basic = value => `Basic ${Buffer.from(value).toString("base64")}`;
async function request(url, options = {}) {
    return fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
}
async function grant(url, credential, body) {
    const res = await request(`${url}/oauth2/token`, { method: "POST",
        headers: { Authorization: basic(credential), "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(body) });
    const data = await res.json();
    assert.equal(res.status, 200, `grant failed: ${data.error ?? res.status}`);
    return data;
}
async function rpc(token, method = "resources/read", params = { uri: "todo0://todos" }) {
    return request(`${kong}/mcp`, { method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream",
            ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
}
const metadata = await request(`${kong}/.well-known/oauth-protected-resource/mcp`);
assert.equal((await metadata.json()).resource, resource);
assert.equal((await rpc(null, "tools/list", {})).status, 401);
for (const [url, options] of [[`${idp}/test/id-token?clientId=xaa-client`], [`${web}/api/demo/id-token`, { method: "POST" }]])
    assert.equal((await request(url, options)).status, 404, "an ID token is only for somebody who signed in");
const id_token = await signIn({ idp, web });
const forged = await request(`${idp}/oauth2/token`, { method: "POST",
    headers: { Authorization: basic("xaa-client:secret"), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:token-exchange", subject_token: "e30.e30.e30",
        subject_token_type: "urn:ietf:params:oauth:token-type:id_token", requested_token_type: "urn:ietf:params:oauth:token-type:id-jag",
        audience: "https://auth.xaa.darkedges.com", resource, scope: "todos.read" }) });
assert.equal(forged.status, 400, "a token the identity provider did not sign must stop at the exchange");
const exchange = await grant(idp, "xaa-client:secret", {
    grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
    subject_token: id_token, subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
    requested_token_type: "urn:ietf:params:oauth:token-type:id-jag",
    audience: "https://auth.xaa.darkedges.com", resource, scope: "todos.read",
});
assert.equal(exchange.token_type, "N_A");
const body = { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: exchange.access_token };
const access = await grant(as, "xaa-resource-client:secret", body);
assert.equal(access.resource, resource);
assert.equal(access.scope, "todos.read");
// Draft-04 permits resubmission by the same authenticated client while the assertion is valid.
await grant(as, "xaa-resource-client:secret", body);
assert.equal((await rpc(id_token)).status, 401);
assert.equal((await rpc(exchange.access_token)).status, 401);
const read = await rpc(access.access_token);
assert.equal(read.status, 200);
assert.ok((await read.json()).result?.contents?.length, "read must return resource contents");
assert.equal((await rpc(access.access_token, "tools/call", {
    name: "todo.read", arguments: { uri: "todo0://todos/stats" },
})).status, 403);
const publicConfig = await (await request(`${web}/api/config/public`)).json();
assert.equal(publicConfig.idpClientSecret, "");
assert.equal(publicConfig.resourceClientSecret, "");
const bff = await request(`${web}/api/auth/grant`, { method: "POST",
    headers: { Origin: web, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body) });
assert.equal(bff.status, 200);
assert.ok((await bff.json()).access_token);
const crossOrigin = await request(`${web}/api/auth/grant`, { method: "POST",
    headers: { Origin: "https://other.example", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body) });
assert.equal(crossOrigin.status, 403);
console.log("PASS: no token without a sign-in, discovery, two grants, assertion reuse, Kong read, token rejection, scope denial and BFF credential isolation");
