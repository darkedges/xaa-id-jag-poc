import { createRemoteJWKSet, jwtVerify } from "jose";

export const resourceScopes = {
    "todo0://todos": "todos.read",
    "todo0://todos/completed": "todos.completed.read",
    "todo0://todos/incomplete": "todos.incomplete.read",
    "todo0://todos/stats": "todos.stats.read",
};

export function createAuth({ issuer, resource, jwksUrl, key }) {
    const metadataUrl = new URL("/.well-known/oauth-protected-resource" + new URL(resource).pathname,
        resource).href;
    const jwks = key ?? createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 5000 });
    return {
        metadata: {
            resource, authorization_servers: [issuer],
            scopes_supported: Object.values(resourceScopes), bearer_methods_supported: ["header"],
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
                    token: match[1], identity: JSON.stringify([payload.iss, payload.sub, payload.client_id]),
                    scopes: new Set(payload.scope.split(/\s+/)),
                };
            } catch {
                return res.set("WWW-Authenticate", `${challenge}, error="invalid_token"`)
                    .status(401).json({ error: "invalid_token" });
            }
            next();
        },
        authorize(req, res, next) {
            const uri = req.body?.method === "resources/read" ? req.body.params?.uri
                : req.body?.method === "tools/call" && req.body.params?.name === "todo.read"
                    ? req.body.params?.arguments?.uri : null;
            const scope = resourceScopes[uri];
            if (scope && !req.auth.scopes.has(scope)) {
                return res.set("WWW-Authenticate",
                    `Bearer error="insufficient_scope", scope="${scope}", resource_metadata="${metadataUrl}"`)
                    .status(403).json({ error: "insufficient_scope" });
            }
            next();
        },
    };
}
