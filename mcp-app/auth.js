import { createRemoteJWKSet, jwtVerify } from "jose";

export const resourceScopes = {
    "todo0://todos": "todos.read",
    "todo0://todos/completed": "todos.completed.read",
    "todo0://todos/incomplete": "todos.incomplete.read",
    "todo0://todos/stats": "todos.stats.read",
};

/** The scope a request to the todo server needs, if any. */
function todoScope(body) {
    const uri = body?.method === "resources/read" ? body.params?.uri
        : body?.method === "tools/call" && body.params?.name === "todo.read" ? body.params?.arguments?.uri : null;
    return resourceScopes[uri];
}

export function createAuth({ issuer, resource, jwksUrl, key, scopes = Object.values(resourceScopes), scopeFor = todoScope }) {
    const metadataUrl = new URL("/.well-known/oauth-protected-resource" + new URL(resource).pathname,
        resource).href;
    const jwks = key ?? createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 5000 });
    return {
        metadata: {
            resource, authorization_servers: [issuer],
            scopes_supported: scopes, bearer_methods_supported: ["header"],
        },
        async authenticate(req, res, next) {
            const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? "");
            const challenge = `Bearer resource_metadata="${metadataUrl}"`;
            if (!match) {
                return res.set("WWW-Authenticate", challenge).status(401).json({ error: "unauthorized" });
            }
            try {
                const { payload } = await jwtVerify(match[1], jwks, {
                    issuer, audience: resource, algorithms: ["RS256"], typ: "at+jwt",
                    requiredClaims: ["sub", "exp", "iat", "client_id", "jti"], clockTolerance: 5,
                });
                if (typeof payload.sub !== "string" || !payload.sub.trim()
                    || typeof payload.client_id !== "string" || !payload.client_id.trim()
                    || typeof payload.scope !== "string" || payload.iat > Date.now() / 1000 + 5) {
                    throw new Error("Invalid claims");
                }
                req.auth = {
                    token: match[1], identity: JSON.stringify([payload.iss, payload.sub, payload.client_id, payload.act?.sub]),
                    subject: payload.sub, clientId: payload.client_id, actor: payload.act?.sub,
                    scopes: new Set(payload.scope.split(/\s+/)),
                };
            } catch {
                return res.set("WWW-Authenticate", `${challenge}, error="invalid_token"`)
                    .status(401).json({ error: "invalid_token" });
            }
            next();
        },
        authorize(req, res, next) {
            const scope = scopeFor(req.body);
            if (scope && !req.auth.scopes.has(scope)) {
                return res.set("WWW-Authenticate",
                    `Bearer error="insufficient_scope", scope="${scope}", resource_metadata="${metadataUrl}"`)
                    .status(403).json({ error: "insufficient_scope" });
            }
            next();
        },
    };
}
