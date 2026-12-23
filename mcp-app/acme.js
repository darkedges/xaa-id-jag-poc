// Acme's three MCP servers. ACME_SERVER says which one this is: crm, tickets or services. The data is made up and kept in memory.
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import express from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";
import { createAuth } from "./auth.js";

const MAX_TEXT = 500;
const MAX_TICKETS = 200;
const MAX_COMMENTS = 50;
const MAX_SESSIONS = 200;
const IDLE_MS = 30 * 60 * 1000;

const text = (description) => ({ type: "string", minLength: 1, maxLength: MAX_TEXT, description });
const tool = (scope, readOnlyHint, description, properties, run) => ({ scope, readOnlyHint, description, properties, run });
const found = (value, what) => value ?? { error: `There is no such ${what}.` };

const customers = [
    { id: "C-1001", name: "Harbour Freight Lines", owner: "Priya N", paymentTerms: "30 days", creditHold: false },
    { id: "C-1002", name: "Bluegum Office Supplies", owner: "Tom H", paymentTerms: "14 days", creditHold: false },
    { id: "C-1003", name: "Southern Cross Catering", owner: "Priya N", paymentTerms: "30 days", creditHold: true },
];
const suppliers = [
    { id: "S-201", name: "Bluegum Office Supplies", approved: true, costCentre: "FIN-04" },
    { id: "S-202", name: "Yarra Cleaning Co", approved: true, costCentre: "OPS-11" },
    { id: "S-203", name: "Quickprint Pty Ltd", approved: false, costCentre: null },
];

function ticketTools() {
    const tickets = new Map([["T-1", {
        id: "T-1", subject: "Invoice 4417 was charged twice", customerId: "C-1002", status: "open",
        createdBy: "acme-support", comments: [],
    }]]);
    let last = 1;
    // Who did it: the person, and the agent acting for them when there is one.
    const by = (caller) => ({ createdBy: caller.subject, ...(caller.actor ? { createdThrough: caller.actor } : {}) });
    return {
        list_tickets: tool("tickets.read", true, "List support tickets, newest first", {},
            () => ({ tickets: [...tickets.values()].reverse().map(({ comments, ...ticket }) => ({ ...ticket, comments: comments.length })) })),
        get_ticket: tool("tickets.read", true, "Read one ticket and its comments", { id: text("Ticket id, such as T-1") },
            ({ id }) => found(tickets.get(id), "ticket")),
        create_ticket: tool("tickets.write", false, "Open a ticket",
            { subject: text("What it is about"), customerId: text("Customer id, such as C-1001") }, ({ subject, customerId }, caller) => {
                if (!customers.some((one) => one.id === customerId)) return found(null, "customer");
                if (tickets.size >= MAX_TICKETS) return { error: "This demo holds no more tickets." };
                const ticket = { id: `T-${++last}`, subject, customerId, status: "open", ...by(caller), comments: [] };
                tickets.set(ticket.id, ticket);
                return ticket;
            }),
        add_comment: tool("tickets.write", false, "Add a comment to a ticket", { id: text("Ticket id, such as T-1"), text: text("The comment") },
            ({ id, text: comment }, caller) => {
                const ticket = tickets.get(id);
                if (!ticket) return found(null, "ticket");
                if (ticket.comments.length >= MAX_COMMENTS) return { error: "This demo holds no more comments on a ticket." };
                ticket.comments.push({ text: comment, ...by(caller) });
                return ticket;
            }),
    };
}

const servers = {
    crm: { title: "Acme CRM", tools: () => ({
        find_customers: tool("crm.read", true, "Find customers by part of their name", { name: text("Part of the name") },
            ({ name }) => ({ customers: customers.filter((one) => one.name.toLowerCase().includes(name.toLowerCase())) })),
        get_customer: tool("crm.read", true, "Read one customer", { id: text("Customer id, such as C-1001") },
            ({ id }) => found(customers.find((one) => one.id === id), "customer")),
    }) },
    tickets: { title: "Acme Tickets", tools: ticketTools },
    services: { title: "Internal Services", tools: () => ({
        lookup_supplier: tool("services.read", true, "Look up suppliers by part of their name", { name: text("Part of the name") },
            ({ name }) => ({ suppliers: suppliers.filter((one) => one.name.toLowerCase().includes(name.toLowerCase())) })),
    }) },
};

function checkArguments(properties, given) {
    const args = given ?? {};
    if (typeof args !== "object" || Array.isArray(args)) return "The arguments must be an object.";
    const unknown = Object.keys(args).find((name) => !Object.hasOwn(properties, name));
    if (unknown !== undefined) return `Unknown argument: ${unknown.slice(0, 50)}`;
    const wrong = Object.keys(properties).find((name) =>
        typeof args[name] !== "string" || !args[name].trim() || args[name].length > MAX_TEXT);
    return wrong ? `${wrong} must be text of 1 to ${MAX_TEXT} characters.` : null;
}

export function createAcmeApp({ server: name, resource, issuer, jwksUrl }) {
    if (!Object.hasOwn(servers, name)) throw new Error("ACME_SERVER must be crm, tickets or services");
    const { title, tools: makeTools } = servers[name];
    const tools = makeTools();
    const find = (wanted) => (typeof wanted === "string" && Object.hasOwn(tools, wanted) ? tools[wanted] : null);
    const auth = createAuth({
        resource, issuer, jwksUrl, scopes: [...new Set(Object.values(tools).map((one) => one.scope))],
        scopeFor: (body) => (body?.method === "tools/call" ? find(body.params?.name)?.scope : null),
    });
    const path = new URL(resource).pathname;
    const sessions = new Map();

    function connect() {
        const server = new Server({ name: `acme-${name}`, title, version: "1.0.0" }, { capabilities: { tools: {} } });
        server.setRequestHandler(ListToolsRequestSchema, () => ({
            tools: Object.entries(tools).map(([toolName, { description, properties, readOnlyHint }]) => ({
                name: toolName, description, annotations: { readOnlyHint },
                inputSchema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
            })),
        }));
        server.setRequestHandler(CallToolRequestSchema, ({ params }, { authInfo }) => {
            const wanted = find(params.name);
            if (!wanted) throw new McpError(ErrorCode.InvalidParams, "Unknown tool");
            if (!authInfo?.scopes.has(wanted.scope)) throw new McpError(ErrorCode.InvalidRequest, `This needs the scope ${wanted.scope}`);
            const problem = checkArguments(wanted.properties, params.arguments);
            if (problem) throw new McpError(ErrorCode.InvalidParams, problem);
            const result = wanted.run(params.arguments ?? {}, authInfo);
            console.log(JSON.stringify({ server: name, tool: params.name, subject: authInfo.subject, actor: authInfo.actor, client: authInfo.clientId }));
            return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: Boolean(result.error) };
        });
        return server;
    }

    function forgetIdle() {
        for (const session of sessions.values()) {
            if (Date.now() - session.used > IDLE_MS) void session.transport.close();
        }
    }

    const app = express();
    app.disable("x-powered-by");
    // Called by gateways and agents, never by a web page.
    app.use((req, res, next) => (req.headers.origin ? res.status(403).json({ error: "origin_not_allowed" }) : next()));
    app.get(`/.well-known/oauth-protected-resource${path}`, (_req, res) => res.json({ ...auth.metadata, resource_name: title }));
    app.use(path, auth.authenticate, express.json({ limit: "64kb" }));
    app.all(path, (req, res, next) => {
        // A batch would hide its calls from the scope check. The current protocol version has none.
        if (Array.isArray(req.body)) return res.status(400).json({ error: "batches_not_supported" });
        next();
    }, auth.authorize, async (req, res, next) => {
        try {
            forgetIdle();
            const id = req.headers["mcp-session-id"];
            let session = id ? sessions.get(id) : null;
            if (id && session?.identity !== req.auth.identity) return res.status(404).json({ error: "unknown_session" });
            if (!session) {
                if (req.method !== "POST" || req.body?.method !== "initialize") return res.status(400).json({ error: "initialize_first" });
                if (sessions.size >= MAX_SESSIONS) return res.status(503).json({ error: "too_many_sessions" });
                const made = { identity: req.auth.identity, used: Date.now() };
                made.transport = new StreamableHTTPServerTransport({
                    sessionIdGenerator: randomUUID,
                    onsessioninitialized: (sessionId) => { sessions.set(sessionId, made); },
                });
                made.transport.onclose = () => sessions.delete(made.transport.sessionId);
                await connect().connect(made.transport);
                session = made;
            }
            session.used = Date.now();
            await session.transport.handleRequest(req, res, req.body);
        } catch (error) {
            next(error);
        }
    });
    app.use((error, _req, res, _next) => {
        const status = error.status >= 400 && error.status < 500 ? error.status : 500;
        if (status === 500) console.error("Request failed", error);
        if (!res.headersSent) res.status(status).json({ error: status === 500 ? "server_error" : "invalid_request" });
    });
    return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { ACME_SERVER, MCP_RESOURCE, RESOURCE_AS_ISSUER, RESOURCE_AS_JWKS_URI, PORT = "3004" } = process.env;
    if (!MCP_RESOURCE || !RESOURCE_AS_ISSUER || !RESOURCE_AS_JWKS_URI) {
        throw new Error("MCP_RESOURCE, RESOURCE_AS_ISSUER and RESOURCE_AS_JWKS_URI are needed");
    }
    createAcmeApp({ server: ACME_SERVER, resource: MCP_RESOURCE, issuer: RESOURCE_AS_ISSUER, jwksUrl: RESOURCE_AS_JWKS_URI })
        .listen(Number(PORT), () => console.log(`${ACME_SERVER} listening on ${PORT} as ${MCP_RESOURCE}`));
}
