import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { generateKeyPair, exportJWK, SignJWT } from "jose";

let appServer, upstream, url, privateKey, publicKey;
let backendCalls = 0;
const issuer = "https://auth.xaa.darkedges.com";
const resource = "https://mcp.xaa.darkedges.com/mcp";
async function listen(server) {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${server.address().port}`;
}
async function token(claims = {}, typ = "at+jwt", signingKey = privateKey) {
    return new SignJWT({ sub: "alice", client_id: "client", jti: "token-1", scope: "todos.read", ...claims })
        .setProtectedHeader({ alg: "RS256", typ, kid: "test" }).setIssuer(claims.iss ?? issuer)
        .setAudience(claims.aud ?? resource).setIssuedAt().setExpirationTime(claims.exp ?? "5m")
        .sign(signingKey);
}
async function rpc(bearer, method = "resources/read", params = { uri: "todo0://todos" }, headers = {}) {
    return fetch(`${url}/mcp`, {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream",
            ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...headers },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
}
before(async () => {
    ({ privateKey, publicKey } = await generateKeyPair("RS256"));
    const jwk = { ...await exportJWK(publicKey), kid: "test", alg: "RS256", use: "sig" };
    upstream = http.createServer((req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/jwks") return res.end(JSON.stringify({ keys: [jwk] }));
        backendCalls++;
        res.end(JSON.stringify({ todos: [], authorization: req.headers.authorization }));
    });
    const upstreamUrl = await listen(upstream);
    process.env.RESOURCE_SERVER_URL = upstreamUrl;
    process.env.RESOURCE_AS_JWKS_URI = `${upstreamUrl}/jwks`;
    process.env.RESOURCE_AS_ISSUER = issuer;
    process.env.MCP_RESOURCE = resource;
    const { createApp } = await import("./server.js");
    appServer = http.createServer(await createApp());
    url = await listen(appServer);
});
after(async () => {
    for (const server of [appServer, upstream]) {
        server?.closeAllConnections();
        if (server) await new Promise(resolve => server.close(resolve));
    }
});
test("discovery is public and identifies the canonical resource", async () => {
    const res = await fetch(`${url}/.well-known/oauth-protected-resource/mcp`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).resource, resource);
});
test("missing credential gets a discovery challenge even on list", async () => {
    const res = await rpc(null, "tools/list", {});
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate"), /resource_metadata=/);
});
for (const [name, claims, typ] of [
    ["wrong audience", { aud: "https://api.example.com" }],
    ["wrong issuer", { iss: "https://idp.example.com" }],
    ["expired", { exp: 1 }], ["missing subject", { sub: "" }],
    ["ID-JAG", {}, "oauth-id-jag+jwt"], ["ID token", {}, "JWT"],
]) test(`rejects ${name}`, async () => {
    const calls = backendCalls;
    assert.equal((await rpc(await token(claims, typ))).status, 401);
    assert.equal(backendCalls, calls);
});
test("rejects a forged signature", async () => {
    const other = await generateKeyPair("RS256");
    assert.equal((await rpc(await token({}, "at+jwt", other.privateKey))).status, 401);
});
test("checks the URI scope for tools and resources before backend access", async () => {
    const bearer = await token();
    const calls = backendCalls;
    for (const [method, params] of [
        ["resources/read", { uri: "todo0://todos/stats" }],
        ["tools/call", { name: "todo.read", arguments: { uri: "todo0://todos/stats" } }],
    ]) {
        const res = await rpc(bearer, method, params);
        assert.equal(res.status, 403);
        assert.match(res.headers.get("www-authenticate"), /todos.stats.read/);
    }
    assert.equal(backendCalls, calls);
});
test("allows an authorized read", async () => {
    const bearer = await token();
    const res = await rpc(bearer);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(JSON.parse(body.result.contents[0].text).authorization, `Bearer ${bearer}`);
});
test("session identifiers cannot replace authentication or cross identities", async () => {
    const bearer = await token();
    const init = await rpc(bearer, "initialize", {
        protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" },
    });
    assert.equal(init.status, 200);
    const id = init.headers.get("mcp-session-id");
    assert.ok(id);
    await init.text();
    assert.equal((await rpc(null, "tools/list", {}, { "mcp-session-id": id })).status, 401);
    assert.equal((await rpc(await token({ sub: "bob" }), "tools/list", {}, { "mcp-session-id": id })).status, 404);
    assert.equal((await rpc(bearer, "tools/list", {}, { "mcp-session-id": id })).status, 200);
    const closed = await fetch(`${url}/mcp`, { method: "DELETE",
        headers: { Authorization: `Bearer ${bearer}`, "mcp-session-id": id } });
    assert.equal(closed.status, 200);
});
