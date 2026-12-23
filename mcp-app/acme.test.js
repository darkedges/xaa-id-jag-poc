import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createAcmeApp } from "./acme.js";

const issuer = "https://auth.xaa.darkedges.com";
const resourceOf = (name) => `https://mcp.xaa.darkedges.com/${name}/mcp`;
const urls = {};
const running = [];
let privateKey;

async function listen(handler) {
    const server = http.createServer(handler);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    running.push(server);
    return `http://127.0.0.1:${server.address().port}`;
}
const token = (name, scope, claims = {}) => new SignJWT({ sub: "erin", client_id: "finance-tools-gateway", jti: "1", scope, ...claims })
    .setProtectedHeader({ alg: "RS256", typ: "at+jwt", kid: "test" }).setIssuer(issuer).setAudience(resourceOf(name))
    .setIssuedAt().setExpirationTime("5m").sign(privateKey);
async function connect(name, bearer) {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(urls[name]), { requestInit: { headers: { Authorization: `Bearer ${bearer}` } } }));
    return client;
}
// Plain requests, so that a header such as Origin really is sent.
const post = (name, bearer, body, headers = {}) => new Promise((resolve, reject) => {
    const request = http.request(urls[name], { method: "POST", headers: {
        "Content-Type": "application/json", Accept: "application/json, text/event-stream",
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...headers } }, (response) => {
        response.resume().on("end", () => resolve({ status: response.statusCode, headers: response.headers }));
    });
    request.on("error", reject).end(JSON.stringify(body));
});
const call = (name, args = {}) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

before(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const jwk = { ...await exportJWK(pair.publicKey), kid: "test", alg: "RS256", use: "sig" };
    const keys = await listen((_req, res) => res.setHeader("Content-Type", "application/json").end(JSON.stringify({ keys: [jwk] })));
    for (const name of ["crm", "tickets", "services"]) {
        urls[name] = `${await listen(createAcmeApp({ server: name, resource: resourceOf(name), issuer, jwksUrl: keys }))}/${name}/mcp`;
    }
});
after(() => running.forEach((server) => { server.closeAllConnections(); server.close(); }));

test("each server has its own tools, scopes and address", async () => {
    const scopes = { crm: "crm.read", tickets: "tickets.read tickets.write", services: "services.read" };
    const counts = { crm: 2, tickets: 4, services: 1 };
    for (const name of Object.keys(urls)) {
        const client = await connect(name, await token(name, scopes[name]));
        assert.equal((await client.listTools()).tools.length, counts[name]);
        await client.close();
        const metadata = await (await fetch(new URL(`/.well-known/oauth-protected-resource/${name}/mcp`, urls[name]))).json();
        assert.equal(metadata.resource, resourceOf(name));
        assert.deepEqual(metadata.authorization_servers, [issuer]);
        assert.equal(metadata.scopes_supported.join(" "), scopes[name]);
    }
});

test("a token for one server is refused by the others", async () => {
    const crm = await token("crm", "crm.read tickets.read services.read");
    for (const name of ["tickets", "services"]) assert.equal((await post(name, crm, call("list_tickets"))).status, 401);
    const refused = await post("crm", null, call("get_customer", { id: "C-1001" }));
    assert.equal(refused.status, 401);
    assert.match(refused.headers["www-authenticate"], /oauth-protected-resource\/crm\/mcp"/);
});

test("reading does not allow writing, on its own or in a batch", async () => {
    const reader = await token("tickets", "tickets.read");
    const write = call("create_ticket", { subject: "x", customerId: "C-1001" });
    const refused = await post("tickets", reader, write);
    assert.equal(refused.status, 403);
    assert.match(refused.headers["www-authenticate"], /insufficient_scope.*tickets\.write/);
    assert.equal((await post("tickets", reader, [write])).status, 400);
    const client = await connect("tickets", reader);
    const { structuredContent } = await client.callTool({ name: "list_tickets", arguments: {} });
    assert.deepEqual(structuredContent.tickets.map((one) => one.id), ["T-1"]);
    await client.close();
});

test("a ticket says who opened it and which agent did it for them", async () => {
    const client = await connect("tickets", await token("tickets", "tickets.read tickets.write", { act: { sub: "invoice-review-agent" } }));
    const made = await client.callTool({ name: "create_ticket", arguments: { subject: "Check invoice 77", customerId: "C-1001" } });
    assert.equal(made.structuredContent.createdBy, "erin");
    assert.equal(made.structuredContent.createdThrough, "invoice-review-agent");
    const { id } = made.structuredContent;
    await client.callTool({ name: "add_comment", arguments: { id, text: "Looks right" } });
    assert.equal((await client.callTool({ name: "get_ticket", arguments: { id } })).structuredContent.comments.length, 1);
    assert.equal((await client.callTool({ name: "get_ticket", arguments: { id: "T-999" } })).isError, true);
    await client.close();
});

test("bad arguments and unknown tools are refused", async () => {
    const client = await connect("crm", await token("crm", "crm.read"));
    for (const [name, args] of [["get_customer", {}], ["get_customer", { id: 1 }], ["get_customer", { id: "C-1001", more: "x" }],
        ["get_customer", { id: "x".repeat(501) }], ["constructor", {}], ["list_tickets", {}]]) {
        await assert.rejects(client.callTool({ name, arguments: args }), undefined, name);
    }
    assert.equal((await client.callTool({ name: "find_customers", arguments: { name: "blue" } })).structuredContent.customers.length, 1);
    await client.close();
});

test("a session belongs to one person, client and agent", async () => {
    const good = await token("crm", "crm.read");
    const opened = await post("crm", good, { jsonrpc: "2.0", id: 1, method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
    const id = opened.headers["mcp-session-id"];
    assert.ok(id);
    const list = { jsonrpc: "2.0", id: 2, method: "tools/list" };
    const status = async (claims) => (await post("crm", await token("crm", "crm.read", claims), list, { "mcp-session-id": id })).status;
    assert.equal(await status({}), 200);
    for (const claims of [{ sub: "sam" }, { client_id: "other" }, { act: { sub: "agent" } }]) assert.equal(await status(claims), 404);
    assert.equal((await post("crm", good, list)).status, 400);
    assert.equal((await post("crm", good, list, { Origin: "https://page.example" })).status, 403);
});
