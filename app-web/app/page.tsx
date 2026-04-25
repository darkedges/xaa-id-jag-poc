"use client";

import type { ReactNode } from "react";
import { useState, useEffect, useCallback } from "react";

// ── Types ──────────────────────────────────────────────────────────────────────

type StepId = 1 | 2 | 3 | 4;
type StepStatus = "idle" | "loading" | "success" | "error";
type ServiceState = "up" | "down" | "checking";
type StepTab = "request" | "response" | "token" | "code";

type RequestEntry = {
  title?: string;
  method: "GET" | "POST";
  url: string;
  copyText?: string;
  body?: Record<string, string>;
};

type StepResult = {
  step: string;
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
};

type StepPanels = {
  request: RequestEntry[];
  response: string;
  token: string;
};

type Tokens = {
  idToken: string;
  idJag: string;
  accessToken: string;
};

type ServiceStatuses = {
  idp: ServiceState;
  resourceAs: ServiceState;
  resourceServer: ServiceState;
  mcpServer: ServiceState;
};

type PersistedSessionState = {
  email?: string;
  sessionStarted?: boolean;
  tokens?: Tokens;
  stepStatus?: Record<StepId, StepStatus>;
  stepResults?: Record<StepId, StepResult | null>;
  stepPanels?: Record<StepId, StepPanels>;
  step4Mode?: Step4Mode;
  step4Endpoint?: Step4Endpoint;
};

const SESSION_STORAGE_KEY = "xaa_demo_session_state";

type Step4Mode = "rest" | "mcp";
type Step4Endpoint =
  | "todo0://todos"
  | "todo0://todos/completed"
  | "todo0://todos/incomplete"
  | "todo0://todos/stats"
  | "/api/todos"
  | "/api/todos/completed"
  | "/api/todos/incomplete"
  | "/api/todos/stats";

const STEP4_MCP_ENDPOINT_OPTIONS: Array<{ value: Step4Endpoint; label: string }> = [
  { value: "todo0://todos", label: "todo0://todos" },
  { value: "todo0://todos/completed", label: "todo0://todos/completed" },
  { value: "todo0://todos/incomplete", label: "todo0://todos/incomplete" },
  { value: "todo0://todos/stats", label: "todo0://todos/stats" },
];

const STEP4_REST_ENDPOINT_OPTIONS: Array<{ value: Step4Endpoint; label: string }> = [
  { value: "/api/todos", label: "/api/todos" },
  { value: "/api/todos/completed", label: "/api/todos/completed" },
  { value: "/api/todos/incomplete", label: "/api/todos/incomplete" },
  { value: "/api/todos/stats", label: "/api/todos/stats" },
];

// ── Step metadata ──────────────────────────────────────────────────────────────

const STEPS: Array<{
  id: StepId;
  title: string;
  badge: string;
  badgeColor: string;
  from: string;
  fromIcon: string;
  to: string;
  toIcon: string;
  description: string;
  why: string;
  requires: StepId | null;
}> = [
  {
    id: 1,
    title: "User Authentication (SSO)",
    badge: "ID Token",
    badgeColor: "#7c3aed",
    from: "User",
    fromIcon: "👤",
    to: "IDP",
    toIcon: "🔑",
    description: "The user proves their identity to their Identity Provider via SSO.",
    why: "Before any delegation can happen, the system needs to verify who the user is. The Identity Provider issues a signed ID Token that cryptographically proves the user's identity - like a digital passport. This token contains the user's identity claims (subject, email, etc.) and is signed so it can't be forged.",
    requires: null,
  },
  {
    id: 2,
    title: "Token Exchange",
    badge: "ID-JAG",
    badgeColor: "#0284c7",
    from: "Agent",
    fromIcon: "🤖",
    to: "IDP",
    toIcon: "🔑",
    description: "AgentO exchanges the user's ID Token for an Identity Assertion Authorization Grant.",
    why: "The agent can't use the user's ID Token directly - it's scoped to the IDP. Instead, the IDP issues an Identity Assertion JWT Authorization Grant (ID-JAG, IETF draft). This token says: 'This agent is authorised to act for this user, on this specific resource'. The ID-JAG is signed by the IDP and targets the Resource AS.",
    requires: 1,
  },
  {
    id: 3,
    title: "Access Token Request",
    badge: "Access Token",
    badgeColor: "#059669",
    from: "Agent",
    fromIcon: "🤖",
    to: "Auth Server",
    toIcon: "🔐",
    description: "AgentO presents the ID-JAG to the Resource's Authorization Server.",
    why: "The Resource AS validates the ID-JAG (checking the IDP's signature, audience, expiry, and that the requesting client matches). Once verified, it issues a standard OAuth 2.0 Bearer access token scoped to the resource server. The Resource AS acts as a trust bridge between IDP-world and resource-world.",
    requires: 2,
  },
  {
    id: 4,
    title: "Access Protected Resource",
    badge: "API Response",
    badgeColor: "#d97706",
    from: "Agent",
    fromIcon: "🤖",
    to: "Resource",
    toIcon: "📦",
    description: "AgentO calls the Resource API with the access token.",
    why: "The Resource Server validates the Bearer token against the Resource AS's JWKS (standard RFC 7519 JWT validation). No single point of trust - each service independently verifies the token chain. The API returns the user's data, completing the cross-app access flow without the user ever sharing credentials with the agent.",
    requires: 3,
  },
];

// ── PKCE helpers ───────────────────────────────────────────────────────────────

function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return btoa(String.fromCharCode(...array))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

// ── API helper ──────────────────────────────────────────────────────────────────

async function readViaRestDirect(resourceUrl: string, accessToken: string): Promise<StepResult> {
  const response = await fetch(resourceUrl, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const text = await response.text();
  let data: Record<string, unknown>;

  if (!text) {
    data = {};
  } else {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { raw: text };
    }
  }

  return {
    step: "resource-data",
    ok: response.ok,
    status: response.status,
    data,
  };
}

function ensureMcpPath(url: string): string {
  return url.endsWith("/mcp") ? url : `${url.replace(/\/$/, "")}/mcp`;
}

function resolveMcpUri(endpoint: Step4Endpoint): string {
  if (endpoint.startsWith("todo0://")) {
    return endpoint;
  }

  const map: Record<string, string> = {
    "/api/todos": "todo0://todos",
    "/api/todos/completed": "todo0://todos/completed",
    "/api/todos/incomplete": "todo0://todos/incomplete",
    "/api/todos/stats": "todo0://todos/stats",
  };
  return map[endpoint] ?? "todo0://todos";
}

function parseMcpRpcText(text: string): { result?: unknown; error?: unknown } {
  if (!text) return {};

  try {
    return JSON.parse(text) as { result?: unknown; error?: unknown };
  } catch {
    const lines = text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("data:"));

    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const raw = lines[i].slice("data:".length).trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        return JSON.parse(raw) as { result?: unknown; error?: unknown };
      } catch {
        continue;
      }
    }
  }

  return { error: { message: "Unable to parse MCP response", raw: text } };
}

async function readViaMcpDirect(mcpBaseUrl: string, accessToken: string, endpoint: Step4Endpoint): Promise<StepResult> {
  const mcpUrl = ensureMcpPath(mcpBaseUrl);
  const baseHeaders = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${accessToken}`,
  };

  const initializeResponse = await fetch(mcpUrl, {
    method: "POST",
    headers: baseHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "init-1",
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "xaa-ui", version: "1.0.0" },
      },
    }),
  });

  if (!initializeResponse.ok) {
    const text = await initializeResponse.text();
    return {
      step: "resource-data",
      ok: false,
      status: initializeResponse.status,
      data: parseMcpRpcText(text) as Record<string, unknown>,
    };
  }

  const sessionId = initializeResponse.headers.get("mcp-session-id");
  const sessionHeaders = sessionId
    ? { ...baseHeaders, "mcp-session-id": sessionId }
    : baseHeaders;

  await fetch(mcpUrl, {
    method: "POST",
    headers: sessionHeaders,
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  });

  const readResponse = await fetch(mcpUrl, {
    method: "POST",
    headers: sessionHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "read-1",
      method: "resources/read",
      params: { uri: resolveMcpUri(endpoint) },
    }),
  });

  const readText = await readResponse.text();
  const rpc = parseMcpRpcText(readText);
  if (!readResponse.ok || rpc.error) {
    return {
      step: "resource-data",
      ok: false,
      status: readResponse.status,
      data: (rpc.error ?? rpc) as Record<string, unknown>,
    };
  }

  const result = rpc.result as { contents?: Array<{ text?: string }> } | undefined;
  const bodyText = result?.contents?.[0]?.text;
  if (!bodyText) {
    return {
      step: "resource-data",
      ok: false,
      status: 502,
      data: { error: "MCP response missing resource contents" },
    };
  }

  // Validate that the embedded resource body is JSON, but keep the full
  // JSON-RPC envelope so Step 4 matches what curl returns.
  try {
    JSON.parse(bodyText);
  } catch {
    return {
      step: "resource-data",
      ok: true,
      status: readResponse.status,
      data: { raw: readText },
    };
  }

  return {
    step: "resource-data",
    ok: true,
    status: readResponse.status,
    data: rpc as Record<string, unknown>,
  };
}

// ── Main component ──────────────────────────────────────────────────────────────

type PublicConfig = {
  idpUrl: string;
  clientId: string;
  appUrl: string;
  idpAuthScopes: string;
  mcpUrl: string;
  resourceAsUrl: string;
  resourceServerUrl: string;
  resourceAsIssuer: string;
  resourceServerIssuer: string;
  resourceScopes: string;
  resourceScopeTodos: string;
  resourceScopeCompleted: string;
  resourceScopeIncomplete: string;
  resourceScopeStats: string;
  resourceClientId: string;
  idpClientId: string;
  idpClientSecret: string;
  resourceClientSecret: string;
};

function resolveResourceScope(endpoint: Step4Endpoint, cfg: PublicConfig): string {
  const legacyDefault = cfg.resourceScopes || "todos.read todos.completed.read todos.incomplete.read todos.stats.read";

  if (endpoint === "todo0://todos/completed" || endpoint === "/api/todos/completed") {
    return cfg.resourceScopeCompleted || legacyDefault;
  }
  if (endpoint === "todo0://todos/incomplete" || endpoint === "/api/todos/incomplete") {
    return cfg.resourceScopeIncomplete || legacyDefault;
  }
  if (endpoint === "todo0://todos/stats" || endpoint === "/api/todos/stats") {
    return cfg.resourceScopeStats || legacyDefault;
  }
  return cfg.resourceScopeTodos || legacyDefault;
}

function buildInitialStepPanels(): Record<StepId, StepPanels> {
  return {
    1: { request: [], response: "No response yet.", token: "No ID token issued yet." },
    2: { request: [], response: "No response yet.", token: "No ID-JAG issued yet." },
    3: { request: [], response: "No response yet.", token: "No access token issued yet." },
    4: { request: [], response: "No response yet.", token: "No bearer token used yet." },
  };
}

function serializePanel(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value, null, 2);
}

function quoteCurl(value: string): string {
  return `"${value.replace(/(["\\$`])/g, "\\$1")}"`;
}

function buildCurlGet(url: string, params?: Record<string, string>): string {
  const requestUrl = params ? `${url}?${new URLSearchParams(params).toString()}` : url;
  return `curl ${quoteCurl(requestUrl)}`;
}

function buildCurlPostJson(url: string, body: Record<string, string>): string {
  return [
    `curl -X POST ${quoteCurl(url)}`,
    `-H ${quoteCurl("Content-Type: application/json")}`,
    `--data-raw ${quoteCurl(JSON.stringify(body))}`,
  ].join(" \\\n+  ");
}

function base64UrlDecode(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return atob(padded);
}

function decodeJwtClaims(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length < 2) {
    return null;
  }

  try {
    const json = base64UrlDecode(parts[1]);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const TIMESTAMP_CLAIM_KEYS = new Set(["iat", "exp", "nbf", "auth_time", "updated_at"]);

function renderClaimValue(claimKey: string, value: unknown): ReactNode {
  if (Array.isArray(value)) {
    return (
      <span className="claim-array">
        {value.map((item, i) => (
          <span key={i} className="claim-pill">{String(item)}</span>
        ))}
      </span>
    );
  }
  if (value !== null && typeof value === "object") {
    return (
      <dl className="claim-nested">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="claim-nested-row">
            <dt>{k}</dt>
            <dd>{renderClaimValue(k, v)}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (typeof value === "number" && TIMESTAMP_CLAIM_KEYS.has(claimKey) && value > 1_000_000_000) {
    return (
      <span className="claim-timestamp">
        <span className="claim-timestamp-date">{new Date(value * 1000).toLocaleString()}</span>
        <span className="claim-timestamp-unix"> ({value})</span>
      </span>
    );
  }
  if (typeof value === "boolean") {
    return <span className={value ? "claim-bool-true" : "claim-bool-false"}>{String(value)}</span>;
  }
  if (value === null) {
    return <span className="claim-null-val">null</span>;
  }
  return <>{String(value)}</>;
}

function renderJsonHighlighted(text: string): ReactNode {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return <pre className="result-pre">{text}</pre>;
  }
  const pretty = JSON.stringify(parsed, null, 2);
  const tokenRegex = /"(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let idx = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(pretty)) !== null) {
    if (m.index > lastIndex) {
      parts.push(pretty.slice(lastIndex, m.index));
    }
    const t = m[0];
    let cls: string;
    if (t.startsWith('"')) {
      cls = pretty[m.index + t.length] === ":" ? "json-key" : "json-string";
    } else if (t === "true" || t === "false") {
      cls = "json-bool";
    } else if (t === "null") {
      cls = "json-null";
    } else {
      cls = "json-number";
    }
    parts.push(<span key={idx++} className={cls}>{t}</span>);
    lastIndex = m.index + t.length;
  }
  if (lastIndex < pretty.length) {
    parts.push(pretty.slice(lastIndex));
  }
  return <pre className="result-pre">{parts}</pre>;
}

function claimString(value: unknown): string {
  return typeof value === "string" ? value : "-";
}

function buildPanelsFromPersistedState(
  tokens: Tokens,
  stepResults: Record<StepId, StepResult | null>,
): Record<StepId, StepPanels> {
  const panels = buildInitialStepPanels();

  const stepIds: StepId[] = [1, 2, 3, 4];
  for (const id of stepIds) {
    const result = stepResults[id];
    if (result) {
      panels[id].response = serializePanel(result.data);
    }
  }

  if (tokens.idToken) panels[1].token = tokens.idToken;
  if (tokens.idJag) panels[2].token = tokens.idJag;
  if (tokens.accessToken) {
    panels[3].token = tokens.accessToken;
    panels[4].token = tokens.accessToken;
  }

  return panels;
}

export default function HomePage() {
  const [email, setEmail] = useState("");
  const [sessionStarted, setSessionStarted] = useState(false);
  const [tokens, setTokens] = useState<Tokens>({ idToken: "", idJag: "", accessToken: "" });
  const [stepStatus, setStepStatus] = useState<Record<StepId, StepStatus>>({
    1: "idle", 2: "idle", 3: "idle", 4: "idle",
  });
  const [stepResults, setStepResults] = useState<Record<StepId, StepResult | null>>({
    1: null, 2: null, 3: null, 4: null,
  });
  const [stepPanels, setStepPanels] = useState<Record<StepId, StepPanels>>(buildInitialStepPanels);
  const [activeTabs, setActiveTabs] = useState<Record<StepId, StepTab>>({
    1: "token", 2: "token", 3: "token", 4: "response",
  });
  const [copiedRequestStep, setCopiedRequestStep] = useState<StepId | null>(null);
  const [copiedTab, setCopiedTab] = useState<{ id: StepId; tab: "response" | "token" } | null>(null);
  const [expanded, setExpanded] = useState<Record<StepId, boolean>>({
    1: false, 2: false, 3: false, 4: false,
  });
  const [services, setServices] = useState<ServiceStatuses>({
    idp: "checking", resourceAs: "checking", resourceServer: "checking", mcpServer: "checking",
  });
  const [step4Mode, setStep4Mode] = useState<Step4Mode>("rest");
  const [step4Endpoint, setStep4Endpoint] = useState<Step4Endpoint>("/api/todos");
  const [publicConfig, setPublicConfig] = useState<PublicConfig>({
    idpUrl: "https://idp.xaa.darkedges.com",
    clientId: "xaa-client",
    appUrl: "https://app.xaa.darkedges.com",
    idpAuthScopes: "openid profile email",
    mcpUrl: "https://mcp.xaa.darkedges.com/mcp",
    resourceAsUrl: "https://auth.xaa.darkedges.com",
    resourceServerUrl: "https://api.xaa.darkedges.com",
    resourceAsIssuer: "https://auth.xaa.darkedges.com",
    resourceServerIssuer: "https://api.xaa.darkedges.com",
    resourceScopes: "todos.read todos.completed.read todos.incomplete.read todos.stats.read",
    resourceScopeTodos: "todos.read todos.completed.read todos.incomplete.read todos.stats.read",
    resourceScopeCompleted: "todos.completed.read",
    resourceScopeIncomplete: "todos.incomplete.read",
    resourceScopeStats: "todos.stats.read",
    resourceClientId: "xaa-resource-client",
    idpClientId: "xaa-client",
    idpClientSecret: "secret",
    resourceClientSecret: "secret",
  });

  const checkServices = useCallback(async () => {
    setServices({ idp: "checking", resourceAs: "checking", resourceServer: "checking", mcpServer: "checking" });
    try {
      const res = await fetch("/api/services/status", { cache: "no-store" });
      const data = (await res.json()) as ServiceStatuses;
      setServices(data);
    } catch {
      setServices({ idp: "down", resourceAs: "down", resourceServer: "down", mcpServer: "down" });
    }
  }, []);

  // ── Session persistence ──────────────────────────────────────────────────
  // Load persisted session state from localStorage on first mount.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as PersistedSessionState;
      const savedTokens: Tokens = saved.tokens ?? { idToken: "", idJag: "", accessToken: "" };
      const savedStepResults: Record<StepId, StepResult | null> = saved.stepResults ?? {
        1: null,
        2: null,
        3: null,
        4: null,
      };

      if (saved.email) setEmail(saved.email);
      if (saved.sessionStarted) setSessionStarted(saved.sessionStarted);
      setTokens(savedTokens);
      if (saved.stepStatus) setStepStatus(saved.stepStatus);
      setStepResults(savedStepResults);
      if (saved.step4Mode === "rest" || saved.step4Mode === "mcp") {
        setStep4Mode(saved.step4Mode);
      }
      if (
        typeof saved.step4Endpoint === "string" &&
        (
          saved.step4Endpoint.startsWith("todo0://") ||
          saved.step4Endpoint.startsWith("/api/todos")
        )
      ) {
        setStep4Endpoint(saved.step4Endpoint as Step4Endpoint);
      }
      if (saved.stepPanels) {
        setStepPanels(saved.stepPanels);
      } else {
        setStepPanels(buildPanelsFromPersistedState(savedTokens, savedStepResults));
      }
    } catch {
      // Ignore malformed localStorage values and start fresh
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save key session state to localStorage whenever it changes.
  // Debounced via useEffect dependency array — only fires after React commit.
  useEffect(() => {
    try {
      const body: PersistedSessionState = {
        email,
        sessionStarted,
        tokens,
        stepStatus,
        stepResults,
        stepPanels,
        step4Mode,
        step4Endpoint,
      };
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(body));
    } catch {
      // Ignore storage quota/availability errors
    }
  }, [email, sessionStarted, tokens, stepStatus, stepResults, stepPanels, step4Mode, step4Endpoint]);

  useEffect(() => {
    void checkServices();
    // Fetch public config from the server to avoid NEXT_PUBLIC build-time substitution issues
    fetch("/api/config/public")
      .then((r) => r.json())
      .then((cfg: PublicConfig) => setPublicConfig(cfg))
      .catch(() => { /* keep defaults */ });
  }, [checkServices]);

  function setStatus(id: StepId, s: StepStatus) {
    setStepStatus((prev) => ({ ...prev, [id]: s }));
  }
  function setResult(id: StepId, r: StepResult) {
    setStepResults((prev) => ({ ...prev, [id]: r }));
  }
  function setPanels(id: StepId, patch: Partial<StepPanels>) {
    setStepPanels((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }
  function setActiveTab(id: StepId, tab: StepTab) {
    setActiveTabs((prev) => ({ ...prev, [id]: tab }));
  }

  function prepareStep4AnotherRequest() {
    setStepStatus((prev) => ({ ...prev, 4: "idle" }));
    setStepResults((prev) => ({ ...prev, 4: null }));
    setActiveTabs((prev) => ({ ...prev, 4: "response" }));
  }

  async function copyRequestCommand(id: StepId) {
    const text = stepPanels[id].request
      .map((request) => request.copyText)
      .filter((value): value is string => Boolean(value))
      .join("\n\n");
    if (!navigator.clipboard || !text) {
      return;
    }

    await navigator.clipboard.writeText(text);
    setCopiedRequestStep(id);
    window.setTimeout(() => setCopiedRequestStep((current) => (current === id ? null : current)), 1500);
  }

  async function copyTabContent(id: StepId, tab: "response" | "token") {
    const text = tab === "response" ? stepPanels[id].response : stepPanels[id].token;
    if (!navigator.clipboard || !text) return;
    await navigator.clipboard.writeText(text);
    setCopiedTab({ id, tab });
    window.setTimeout(
      () => setCopiedTab((c) => (c?.id === id && c?.tab === tab ? null : c)),
      1500,
    );
  }

  function renderStepPanel(id: StepId, tab: StepTab): ReactNode {
    if (tab === "code") {
      const tokenPanel = stepPanels[id].token;
      return (
        <>
          <div className="panel-toolbar">
            <button
              type="button"
              className="copy-btn"
              disabled={!tokenPanel || tokenPanel.startsWith("No ")}
              onClick={() => void copyTabContent(id, "token")}
            >
              {copiedTab?.id === id && copiedTab.tab === "token" ? "Copied!" : "Copy"}
            </button>
          </div>
          <pre className="result-pre">{tokenPanel}</pre>
        </>
      );
    }

    if (tab === "request") {
      const requests = stepPanels[id].request;
      return (
        <>
          <div className="panel-toolbar">
            <button
              type="button"
              className="copy-btn"
              disabled={requests.length === 0}
              onClick={() => void copyRequestCommand(id)}
            >
              {copiedRequestStep === id ? "Copied" : "Copy command"}
            </button>
          </div>
          {requests.length === 0 ? (
            <pre className="result-pre">Step not executed yet.</pre>
          ) : (
            <div className="request-list">
              {requests.map((request, index) => (
                <div className="request-card" key={`${request.method}-${request.url}-${index}`}>
                  {request.title ? <div className="request-title">{request.title}</div> : null}
                  <div className="request-line">
                    <span className={`request-method request-method-${request.method.toLowerCase()}`}>{request.method}</span>
                    <code className="request-url">{request.url}</code>
                  </div>
                  {request.body ? (
                    <pre className="result-pre request-body">{serializePanel(request.body)}</pre>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </>
      );
    }

    if (tab === "token") {
      const tokenPanel = stepPanels[id].token;
      const claims = decodeJwtClaims(tokenPanel);
      const isCopiedToken = copiedTab?.id === id && copiedTab.tab === "token";
      if (claims) {
        if (id === 1 || id === 2 || id === 3) {
          const expiresUnix = typeof claims.exp === "number" ? claims.exp : null;
          const expiresAt = expiresUnix ? new Date(expiresUnix * 1000).toLocaleString() : "-";
          const tokenType = id === 1
            ? "urn:ietf:params:oauth:token-type:id_token"
            : id === 2
              ? "urn:ietf:params:oauth:token-type:id-jag"
              : "urn:ietf:params:oauth:token-type:access_token";
          return (
            <>
              <div className="step1-token-meta-row">
                <span className="step1-token-type-pill">Token Type: {tokenType}</span>
              </div>
              <div className="step1-payload-header">
                <span>PAYLOAD</span>
                <button
                  type="button"
                  className="copy-btn step1-copy-btn"
                  onClick={() => void copyTabContent(id, "token")}
                >
                  {isCopiedToken ? "Copied!" : "Copy"}
                </button>
              </div>
              {renderJsonHighlighted(JSON.stringify(claims, null, 2))}
              <div className="step1-claim-cards">
                <div className="step1-claim-card">
                  <div className="step1-claim-label">Issuer</div>
                  <div className="step1-claim-value">{claimString(claims.iss)}</div>
                </div>
                <div className="step1-claim-card">
                  <div className="step1-claim-label">Subject</div>
                  <div className="step1-claim-value">{claimString(claims.sub)}</div>
                </div>
                <div className="step1-claim-card">
                  <div className="step1-claim-label">Expires</div>
                  <div className="step1-claim-value">{expiresAt}</div>
                </div>
                <div className="step1-claim-card">
                  <div className="step1-claim-label">Scope</div>
                  <div className="step1-claim-value">{claimString(claims.scope)}</div>
                </div>
              </div>
            </>
          );
        }

        return (
          <>
            <div className="panel-toolbar">
              <button
                type="button"
                className="copy-btn"
                onClick={() => void copyTabContent(id, "token")}
              >
                {isCopiedToken ? "Copied!" : "Copy token"}
              </button>
            </div>
            <div className="claims-panel">
              <table className="claims-table">
                <thead>
                  <tr>
                    <th>Claim</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(claims).map(([key, value]) => (
                    <tr key={key}>
                      <td className="claims-key">{key}</td>
                      <td>{renderClaimValue(key, value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        );
      }
      return (
        <>
          <div className="panel-toolbar">
            <button
              type="button"
              className="copy-btn"
              disabled={!tokenPanel || tokenPanel.startsWith("No ")}
              onClick={() => void copyTabContent(id, "token")}
            >
              {isCopiedToken ? "Copied!" : "Copy token"}
            </button>
          </div>
          <pre className="result-pre">{tokenPanel}</pre>
        </>
      );
    }

    const isCopiedResponse = copiedTab?.id === id && copiedTab.tab === "response";

    if (id === 4) {
      const status = stepResults[id]?.status;
      const statusLabel = typeof status === "number" ? `${status} OK` : "Response";
      return (
        <>
          <div className="step4-status-row">
            <span className="step4-status-pill">{statusLabel}</span>
          </div>
          <div className="step1-payload-header">
            <span>BODY</span>
            <button
              type="button"
              className="copy-btn step1-copy-btn"
              disabled={!stepPanels[id].response || stepPanels[id].response.startsWith("No ") || stepPanels[id].response.startsWith("Waiting")}
              onClick={() => void copyTabContent(id, "response")}
            >
              {isCopiedResponse ? "Copied!" : "Copy"}
            </button>
          </div>
          <div className="step4-response-wrap">
            {renderJsonHighlighted(stepPanels[id].response)}
          </div>
          <div className="step4-footer">
            <span>Your access token is still valid. Try a different endpoint.</span>
            <button
              type="button"
              className="step4-try-btn"
              onClick={prepareStep4AnotherRequest}
            >
              Try another request
            </button>
          </div>
        </>
      );
    }

    return (
      <>
        <div className="panel-toolbar">
          <button
            type="button"
            className="copy-btn"
            disabled={!stepPanels[id].response || stepPanels[id].response.startsWith("No ") || stepPanels[id].response.startsWith("Waiting")}
            onClick={() => void copyTabContent(id, "response")}
          >
            {isCopiedResponse ? "Copied!" : "Copy"}
          </button>
        </div>
        {renderJsonHighlighted(stepPanels[id].response)}
      </>
    );
  }

  async function executeStep(id: StepId) {
    setStatus(id, "loading");

    if (id === 1) {
      // ── PKCE popup flow ──────────────────────────────────────────────────
      const idpUrl = publicConfig.idpUrl;
      const clientId = publicConfig.clientId;
      const redirectUri = `${window.location.origin}/auth/callback`;

      let verifier: string;
      let challenge: string;
      let state: string;
      try {
        verifier = generateCodeVerifier();
        challenge = await generateCodeChallenge(verifier);
        state = generateCodeVerifier().slice(0, 22); // reuse generator for random state
      } catch (e) {
        setResult(1, { step: "id-token", ok: false, status: 0, data: { error: `PKCE setup failed: ${String(e)}` } });
        setStatus(1, "error");
        return;
      }

      sessionStorage.setItem("pkce_verifier", verifier);
      sessionStorage.setItem("pkce_state", state);

      const authorizeParams = {
        client_id: clientId,
        response_type: "code",
        scope: publicConfig.idpAuthScopes || "openid profile email",
        login_hint: email.trim().toLowerCase(),
        code_challenge: challenge,
        code_challenge_method: "S256",
        redirect_uri: redirectUri,
        state,
      };

      setPanels(1, {
        request: [
          {
            title: "Authorize request",
            method: "GET",
            url: `${idpUrl}/oauth2/authorize?${new URLSearchParams(authorizeParams).toString()}`,
            copyText: buildCurlGet(`${idpUrl}/oauth2/authorize`, authorizeParams),
          },
        ],
        response: "Waiting for popup callback from the IDP...",
        token: "No ID token issued yet.",
      });

      const authUrl =
        idpUrl +
        "/oauth2/authorize?" +
        new URLSearchParams(authorizeParams).toString();

      const popupWidth = 480;
      const popupHeight = 680;
      const dualScreenLeft = window.screenLeft ?? window.screenX ?? 0;
      const dualScreenTop = window.screenTop ?? window.screenY ?? 0;
      const windowWidth = window.outerWidth || window.innerWidth || document.documentElement.clientWidth || screen.width;
      const windowHeight = window.outerHeight || window.innerHeight || document.documentElement.clientHeight || screen.height;
      const left = Math.max(0, dualScreenLeft + Math.round((windowWidth - popupWidth) / 2));
      const top = Math.max(0, dualScreenTop + Math.round((windowHeight - popupHeight) / 2));

      const popup = window.open(
        authUrl,
        "xaa-login",
        `width=${popupWidth},height=${popupHeight},left=${left},top=${top},popup=1,scrollbars=yes`
      );

      if (!popup) {
        setPanels(1, {
          response: serializePanel({ error: "Popup was blocked. Please allow popups for this site and try again." }),
        });
        setActiveTab(1, "token");
        setResult(1, {
          step: "id-token",
          ok: false,
          status: 0,
          data: { error: "Popup was blocked. Please allow popups for this site and try again." },
        });
        setStatus(1, "error");
        return;
      }

      let handled = false;

      // Detect popup closed without completing
      const closedCheck = setInterval(() => {
        if (popup.closed && !handled) {
          clearInterval(closedCheck);
          window.removeEventListener("message", handleMessage);
          setStatus(1, "idle"); // reset so the user can try again
        }
      }, 500);

      async function handleMessage(event: MessageEvent) {
        if (event.origin !== window.location.origin) return;
        const msg = event.data as { type?: string; ok?: boolean; code?: string; state?: string; error?: string };
        if (msg?.type !== "auth_callback") return;

        handled = true;
        clearInterval(closedCheck);
        window.removeEventListener("message", handleMessage);

        if (!msg.ok || !msg.code) {
          setPanels(1, {
            response: serializePanel({ error: `IDP error: ${msg.error ?? "no code"}` }),
          });
          setActiveTab(1, "token");
          setResult(1, { step: "id-token", ok: false, status: 0, data: { error: `IDP error: ${msg.error ?? "no code"}` } });
          setStatus(1, "error");
          return;
        }

        // Verify state to prevent CSRF
        const savedState = sessionStorage.getItem("pkce_state");
        if (msg.state !== savedState) {
          setPanels(1, {
            response: serializePanel({ error: "State mismatch - possible CSRF, aborting." }),
          });
          setActiveTab(1, "token");
          setResult(1, { step: "id-token", ok: false, status: 0, data: { error: "State mismatch - possible CSRF, aborting." } });
          setStatus(1, "error");
          return;
        }

        const savedVerifier = sessionStorage.getItem("pkce_verifier") ?? "";
        setPanels(1, {
          request: [
            {
              title: "Authorize request",
              method: "GET",
              url: `${idpUrl}/oauth2/authorize?${new URLSearchParams(authorizeParams).toString()}`,
              copyText: buildCurlGet(`${idpUrl}/oauth2/authorize`, authorizeParams),
            },
            {
              title: "Code exchange",
              method: "POST",
              url: `${idpUrl}/oauth2/token`,
              copyText: buildCurlPostJson(`${idpUrl}/oauth2/token`, {
                grant_type: "authorization_code",
                client_id: publicConfig.idpClientId,
                code: msg.code,
                code_verifier: savedVerifier,
                redirect_uri: redirectUri,
              }),
              body: {
                grant_type: "authorization_code",
                client_id: publicConfig.idpClientId,
                code: msg.code,
                code_verifier: savedVerifier,
                redirect_uri: redirectUri,
              },
            },
          ],
        });
        try {
          const exchangeBody = new URLSearchParams({
            grant_type: "authorization_code",
            client_id: publicConfig.idpClientId,
            code: msg.code,
            code_verifier: savedVerifier,
            redirect_uri: redirectUri,
          });
          const res = await fetch(`${idpUrl}/oauth2/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: exchangeBody.toString(),
          });
          const resData = await res.json();
          const result: StepResult = {
            step: "id-token",
            ok: res.ok,
            status: res.status,
            data: resData,
          };
          if (result.ok && typeof result.data.id_token === "string") {
            setTokens((t) => ({ ...t, idToken: result.data.id_token as string }));
          }
          setPanels(1, {
            response: serializePanel(result.data),
            token: result.ok && typeof result.data.id_token === "string"
              ? result.data.id_token
              : "No ID token issued.",
          });
          setActiveTab(1, "token");
          setResult(1, result);
          setStatus(1, result.ok ? "success" : "error");
        } catch (e) {
          setPanels(1, { response: serializePanel({ error: String(e) }) });
          setActiveTab(1, "token");
          setResult(1, { step: "id-token", ok: false, status: 0, data: { error: String(e) } });
          setStatus(1, "error");
        }
      }

      window.addEventListener("message", handleMessage);
      return; // state is updated asynchronously by the message handler
    }

    try {
      let res: StepResult;
      if (id === 2) {
        // RFC 8693 Token Exchange - direct call to IDP with Basic auth
        const tokenUrl = `${publicConfig.idpUrl}/oauth2/token`;
        const selectedResourceScope = resolveResourceScope(step4Endpoint, publicConfig);
        
        // Construct Basic auth header
        const basicAuth = Buffer.from(
          `${publicConfig.idpClientId}:${publicConfig.idpClientSecret}`
        ).toString("base64");
        
        // Build token exchange request body
        const tokenExchangeBody = new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
          subject_token: tokens.idToken,
          subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
          requested_token_type: "urn:ietf:params:oauth:token-type:id-jag",
          audience: publicConfig.resourceAsIssuer,
          resource: publicConfig.resourceServerIssuer + "/",
          scope: selectedResourceScope,
        });
        
        const curlCommand = `curl '${tokenUrl}' \\
  -H 'authorization: Basic ${basicAuth}' \\
  -H 'content-type: application/x-www-form-urlencoded' \\
  --data-raw '${tokenExchangeBody.toString()}'`;
        
        setPanels(2, {
          request: [
            {
              method: "POST",
              url: tokenUrl,
              copyText: curlCommand,
              body: Object.fromEntries(tokenExchangeBody),
            },
          ],
          response: "Waiting for token exchange response...",
          token: "No ID-JAG issued yet.",
        });
        setActiveTab(2, "token");
        
        try {
          const response = await fetch(tokenUrl, {
            method: "POST",
            headers: {
              "Authorization": `Basic ${basicAuth}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: tokenExchangeBody.toString(),
          });
          
          const text = await response.text();
          const data = text ? JSON.parse(text) : {};
          
          res = {
            step: "token-exchange",
            ok: response.ok,
            status: response.status,
            data,
          };
          
          if (res.ok && typeof res.data.access_token === "string") {
            setTokens((t) => ({ ...t, idJag: res.data.access_token as string }));
          }
        } catch (error) {
          res = {
            step: "token-exchange",
            ok: false,
            status: 0,
            data: { error: String(error) },
          };
        }
        
        setPanels(2, {
          response: serializePanel(res.data),
          token: res.ok && typeof res.data.access_token === "string"
            ? res.data.access_token
            : "No ID-JAG issued.",
        });
        setActiveTab(2, "token");
      } else if (id === 3) {
        // JWT-Bearer Token Exchange - direct call to Resource AS with Basic auth
        const tokenUrl = `${publicConfig.resourceAsUrl}/oauth2/token`;
        
        // Construct Basic auth header for Resource AS
        const basicAuth = Buffer.from(
          `${publicConfig.resourceClientId}:${publicConfig.resourceClientSecret}`
        ).toString("base64");
        
        // Build JWT-Bearer request body
        const jwtBearerBody = new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: tokens.idJag,
        });
        
        const curlCommand = `curl '${tokenUrl}' \\
  -H 'authorization: Basic ${basicAuth}' \\
  -H 'content-type: application/x-www-form-urlencoded' \\
  --data-raw '${jwtBearerBody.toString()}'`;
        
        setPanels(3, {
          request: [
            {
              method: "POST",
              url: tokenUrl,
              copyText: curlCommand,
              body: Object.fromEntries(jwtBearerBody),
            },
          ],
          response: "Waiting for access token response...",
          token: "No access token issued yet.",
        });
        
        try {
          const response = await fetch(tokenUrl, {
            method: "POST",
            headers: {
              "Authorization": `Basic ${basicAuth}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: jwtBearerBody.toString(),
          });
          
          const text = await response.text();
          const data = text ? JSON.parse(text) : {};
          
          res = {
            step: "jwt-bearer",
            ok: response.ok,
            status: response.status,
            data,
          };
          
          if (res.ok && typeof res.data.access_token === "string") {
            setTokens((t) => ({ ...t, accessToken: res.data.access_token as string }));
          }
        } catch (error) {
          res = {
            step: "jwt-bearer",
            ok: false,
            status: 0,
            data: { error: String(error) },
          };
        }
        setPanels(3, {
          response: serializePanel(res.data),
          token: res.ok && typeof res.data.access_token === "string"
            ? res.data.access_token
            : "No access token issued.",
        });
        setActiveTab(3, "token");
      } else {
        const step4RestUrl = `${publicConfig.resourceServerUrl.replace(/\/$/, "")}${step4Endpoint}`;

        const step4Requests: RequestEntry[] = step4Mode === "mcp"
          ? [
              {
                title: "MCP initialize",
                method: "POST",
                url: publicConfig.mcpUrl,
                copyText: buildCurlPostJson(publicConfig.mcpUrl, {
                  jsonrpc: "2.0",
                  id: "init-1",
                  method: "initialize",
                }),
                body: {
                  jsonrpc: "2.0",
                  id: "init-1",
                  method: "initialize",
                },
              },
              {
                title: "MCP resources/read",
                method: "POST",
                url: publicConfig.mcpUrl,
                copyText: buildCurlPostJson(publicConfig.mcpUrl, {
                  jsonrpc: "2.0",
                  id: "read-1",
                  method: "resources/read",
                  uri: step4Endpoint,
                }),
                body: {
                  jsonrpc: "2.0",
                  id: "read-1",
                  method: "resources/read",
                  uri: step4Endpoint,
                },
              },
            ]
          : [
              {
                method: "GET",
                url: step4RestUrl,
                copyText: [
                  `curl ${quoteCurl(step4RestUrl)}`,
                  `-H ${quoteCurl(`Authorization: Bearer ${tokens.accessToken}`)}`,
                  `-H ${quoteCurl("Accept: application/json")}`,
                ].join(" \\\n+  "),
              },
            ];

        setPanels(4, {
          request: step4Requests,
          response: "Waiting for protected resource response...",
          token: tokens.accessToken,
        });
        setActiveTab(4, "response");
        res = step4Mode === "mcp"
          ? await readViaMcpDirect(publicConfig.mcpUrl, tokens.accessToken, step4Endpoint)
          : await readViaRestDirect(step4RestUrl, tokens.accessToken);
        setPanels(4, {
          response: serializePanel(res.data),
          token: tokens.accessToken,
        });
        setActiveTab(4, "response");
      }
      setResult(id, res);
      setStatus(id, res.ok ? "success" : "error");
    } catch (e) {
      setPanels(id, { response: serializePanel({ error: String(e) }) });
      setActiveTab(id, id === 4 ? "response" : "token");
      setResult(id, { step: String(id), ok: false, status: 0, data: { error: String(e) } });
      setStatus(id, "error");
    }
  }

  async function startOver() {
    const logoutUrl = `${publicConfig.idpUrl.replace(/\/$/, "")}/logout`;

    setSessionStarted(false);
    setTokens({ idToken: "", idJag: "", accessToken: "" });
    setStepStatus({ 1: "idle", 2: "idle", 3: "idle", 4: "idle" });
    setStepResults({ 1: null, 2: null, 3: null, 4: null });
    setStepPanels(buildInitialStepPanels());
    setActiveTabs({ 1: "token", 2: "token", 3: "token", 4: "response" });
    setStep4Mode("rest");
    setStep4Endpoint("/api/todos");
    window.localStorage.removeItem(SESSION_STORAGE_KEY);

    try {
      await fetch(logoutUrl, {
        method: "GET",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
      });
    } catch {
      // Local app reset already happened; ignore logout network issues.
    }
  }

  function resetFlowForMode(nextMode: Step4Mode) {
    setTokens({ idToken: "", idJag: "", accessToken: "" });
    setStepStatus({ 1: "idle", 2: "idle", 3: "idle", 4: "idle" });
    setStepResults({ 1: null, 2: null, 3: null, 4: null });
    setStepPanels(buildInitialStepPanels());
    setActiveTabs({ 1: "token", 2: "token", 3: "token", 4: "response" });
    setStep4Mode(nextMode);
    setStep4Endpoint(nextMode === "rest" ? "/api/todos" : "todo0://todos");
  }

  function isStepReady(id: StepId): boolean {
    if (!sessionStarted) return false;
    const step = STEPS.find((s) => s.id === id)!;
    if (step.requires === null) return true;
    return stepStatus[step.requires] === "success";
  }

  return (
    <div className="page">
      {/* ── Navigation bar ── */}
      <nav className="nav-bar">
        <span className="nav-home">← Home</span>
        <span className="nav-a11y" title="Accessibility">♿</span>
      </nav>

      <div className="content">
        {/* ── Page header ── */}
        <header className="page-header">
          <h1 className="page-title">Run a Cross App Access flow</h1>
          <p className="page-subtitle">
            Navigate through the pre-configured demo to watch real XAA tokens being issued
            and exchanged live.
          </p>

          <div className="service-bar">
            <span className="service-bar-label">Services</span>
            <ServiceDot label="IDP" status={services.idp} />
            <ServiceDot label="Auth Server" status={services.resourceAs} />
            <ServiceDot label="Resource" status={services.resourceServer} />
            <ServiceDot label="MCP Server" status={services.mcpServer} />
            <button className="refresh-btn" onClick={() => void checkServices()}>
              ↻ Refresh
            </button>
          </div>

          <div className="resource-app-bar">
            <span className="resource-app-label">Resource app</span>
            <span className="resource-app-dot" aria-hidden="true" />
            <span className="resource-app-mode-name">
              {step4Mode === "rest" ? "TodoO REST API" : "TodoO MCP Server"}
            </span>
            <div className="resource-mode-toggle" role="group" aria-label="Resource app mode">
              <button
                type="button"
                className={`resource-mode-btn${step4Mode === "rest" ? " resource-mode-btn-active" : ""}`}
                onClick={() => {
                  if (step4Mode !== "rest") {
                    resetFlowForMode("rest");
                  }
                }}
              >
                REST
              </button>
              <button
                type="button"
                className={`resource-mode-btn${step4Mode === "mcp" ? " resource-mode-btn-active" : ""}`}
                onClick={() => {
                  if (step4Mode !== "mcp") {
                    resetFlowForMode("mcp");
                  }
                }}
              >
                MCP
              </button>
            </div>
          </div>
        </header>

        {/* ── Flow card ── */}
        <section className="flow-card">
          <div className="flow-card-header">
            <h2 className="flow-card-title">XAA Flow</h2>
            <button className="start-over-btn" onClick={startOver}>↺ Start over</button>
          </div>

          {/* Scenario banner */}
          <div className="scenario-banner">
            <span className="scenario-label">THE SCENARIO</span>
            <p>
              You are the <strong>User</strong>. You have authorised <strong>AgentO</strong>,
              a pre-configured AI agent, to read your todos from <strong>TodoO</strong>,
              a protected API. Work through the 4 steps below to watch AgentO acquire
              the tokens it needs to access your data, all without you having to log in again.
            </p>
          </div>

          {/* ── Step 0: Start session ── */}
          <div className={`step-card step-0-card${sessionStarted ? " step-done" : ""}`}>
            <div className="step-left">
              <div className="step-circle step-circle-0">✦</div>
              <div className="step-connector" />
            </div>
            <div className="step-body step-0-body">
              <div className="step-title-row">
                <span className="step-title">Start your session</span>
              </div>
              {sessionStarted ? (
                <div className="session-active-row">
                  <span className="session-started-text">✓ Session active</span>
                  <span className="session-active-email">{email}</span>
                  <button
                    className="session-change-btn"
                    onClick={() => {
                      startOver();
                    }}
                  >
                    Change
                  </button>
                </div>
              ) : (
                <>
                  <p className="step-desc">
                    Enter any email to represent yourself as the User in this demo. The flow
                    will run using a pre-configured demo identity. No real credentials needed.
                  </p>
                  <div className="email-row">
                    <input
                      className="email-input"
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && email.trim()) setSessionStarted(true);
                      }}
                    />
                    <button
                      className="start-session-btn"
                      disabled={!email.trim()}
                      onClick={() => setSessionStarted(true)}
                    >
                      Start
                    </button>
                  </div>
                  <p className="email-note">
                    ○ This email is used as a login hint and prepopulates the IDP sign-in form.
                  </p>
                </>
              )}
            </div>
          </div>

          {/* ── Steps 1–4 ── */}
          {STEPS.map((step) => {
            const status = stepStatus[step.id];
            const result = stepResults[step.id];
            const ready = isStepReady(step.id);
            const isExpanded = expanded[step.id];
            const isLast = step.id === 4;
            const hasInlineRequestTab = step.id === 1 || step.id === 2 || step.id === 3 || step.id === 4;

            return (
              <div
                key={step.id}
                className={`step-card step-flow-card${status === "success" ? " step-done" : status === "error" ? " step-errored" : ""}`}
              >
                <div className="step-left">
                  <div
                    className={`step-circle step-circle-num${status === "success" ? " circle-done" : status === "error" ? " circle-err" : ""}`}
                  >
                    {status === "success" ? "✓" : step.id}
                  </div>
                  {!isLast && <div className="step-connector" />}
                </div>

                <div className="step-body step-flow-body">
                  <div className="step-title-row">
                    <span className="step-title">{step.title}</span>
                    <span
                      className="token-badge"
                      style={{ backgroundColor: step.badgeColor }}
                    >
                      {step.badge}
                    </span>
                  </div>

                  <div className="flow-arrow-row">
                    <span className="flow-party">
                      {step.fromIcon} {step.from}
                    </span>
                    <span className="flow-sep">→</span>
                    <span className="flow-party">
                      {step.toIcon} {step.to}
                    </span>
                  </div>

                  <p className="step-desc">{step.description}</p>

                  <button
                    className="why-toggle"
                    onClick={() =>
                      setExpanded((prev) => ({ ...prev, [step.id]: !prev[step.id] }))
                    }
                  >
                    {isExpanded ? "▾" : "▸"} Why this step?
                  </button>
                  {isExpanded && <p className="why-text">{step.why}</p>}

                  {step.id === 4 && sessionStarted && status === "idle" && (
                    <div className="step4-endpoint-group">
                      <label className="step4-endpoint-label" htmlFor="step4-endpoint">
                        {step4Mode === "mcp" ? "MCP Resource URI" : "REST Endpoint"}
                      </label>
                      <select
                        id="step4-endpoint"
                        className="step4-endpoint-select"
                        value={step4Endpoint}
                        onChange={(e) => setStep4Endpoint(e.target.value as Step4Endpoint)}
                      >
                        {(step4Mode === "mcp" ? STEP4_MCP_ENDPOINT_OPTIONS : STEP4_REST_ENDPOINT_OPTIONS).map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                      <p className="email-note">Step 2 will request scope: {resolveResourceScope(step4Endpoint, publicConfig)}</p>
                    </div>
                  )}

                  {/* Request panel - always shown for non-step-1 steps */}
                  {!hasInlineRequestTab && stepPanels[step.id].request.length > 0 && (
                    <div className="step-request-panel">
                      {renderStepPanel(step.id, "request")}
                    </div>
                  )}

                  {result && (
                    <div className={`step-result${result.ok ? " result-ok" : " result-err"}`}>
                      <div className="result-header">
                        {result.ok ? "✓" : "✗"} HTTP {result.status}
                      </div>
                      <div className="result-tabs" role="tablist" aria-label={`Step ${step.id} result views`}>
                        {(step.id === 2 || step.id === 3 || step.id === 4
                          ? (["request", "response", "token", "code"] as const)
                          : hasInlineRequestTab
                            ? (["request", "response", "token"] as const)
                            : (["response", "token"] as const)).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={activeTabs[step.id] === tab}
                            className={`result-tab${activeTabs[step.id] === tab ? " result-tab-active" : ""}`}
                            onClick={() => setActiveTab(step.id, tab)}
                          >
                            {tab === "request"
                              ? "Request"
                              : tab === "response"
                                ? "Response"
                                : tab === "token"
                                  ? "Token"
                                  : "Code"}
                          </button>
                        ))}
                      </div>
                      {renderStepPanel(step.id, activeTabs[step.id])}
                    </div>
                  )}

                  <div className="execute-row">
                    <button
                      className={`execute-btn${ready && status === "idle" ? " btn-accessible" : ""}${status === "loading" ? " btn-loading" : ""}${status === "success" ? " btn-done" : ""}${status === "error" ? " btn-err" : ""}`}
                      disabled={!ready || status === "loading"}
                      onClick={() => void executeStep(step.id)}
                    >
                      {status === "loading"
                        ? "⏳ Executing…"
                        : status === "success"
                        ? "✓ Executed"
                        : "⚡ Execute Step"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        {/* ── Understanding the Flow ── */}
        <section className="understanding">
          <h2 className="understanding-title">Understanding the Flow</h2>
          <div className="understanding-grid">
            <div>
              <h3 className="understanding-h3">Key Concepts</h3>
              <dl className="concept-list">
                <dt>ID Token</dt>
                <dd>Proves who the user is (identity)</dd>
                <dt>ID-JAG</dt>
                <dd>Proves the agent is authorized to act for the user</dd>
                <dt>Access Token</dt>
                <dd>Grants specific permissions (scopes) to resources</dd>
              </dl>
            </div>
            <div>
              <h3 className="understanding-h3">Why This Matters</h3>
              <p className="understanding-body">
                This flow ensures agents can only access what users explicitly allow, with
                each service verifying trust independently. No single point of compromise
                can grant unauthorized access.
              </p>
            </div>
            <div>
              <h3 className="understanding-h3">Demo Assumptions</h3>
              <dl className="concept-list">
                <dt>You</dt>
                <dd>The User - your demo email is your identity</dd>
                <dt>AgentO</dt>
                <dd>Pre-configured AI agent acting as the requesting app</dd>
                <dt>IdentO</dt>
                <dd>Built-in demo Identity Provider (IDP)</dd>
                <dt>TodoO</dt>
                <dd>Pre-configured API acting as the resource server</dd>
              </dl>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

// ── ServiceDot ──────────────────────────────────────────────────────────────────

function ServiceDot({ label, status }: { label: string; status: ServiceState }) {
  const color =
    status === "up" ? "#22c55e" : status === "down" ? "#ef4444" : "#f59e0b";
  return (
    <span className="service-dot-item">
      <span className="dot" style={{ backgroundColor: color }} />
      <span>{label}</span>
    </span>
  );
}
