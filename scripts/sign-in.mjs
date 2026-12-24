// Signs a person in to the demo as a browser would (login pages, then the authorization code with PKCE) and gives their ID token.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";

const formHeaders = { "Content-Type": "application/x-www-form-urlencoded" };
export async function signIn({ idp, web }) {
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
    return idToken;
}
