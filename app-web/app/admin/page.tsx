"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type TrustEntry = {
    issuer: string;
    jwksUri: string;
};

export default function AdminTrustPage() {
    const [baseUrl, setBaseUrl] = useState<string | null>(null);
    const [entries, setEntries] = useState<TrustEntry[]>([]);
    // Kept in memory only: a reload asks for it again.
    const [token, setToken] = useState("");
    const [signedIn, setSignedIn] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [newTrustUrl, setNewTrustUrl] = useState("");
    const [saving, setSaving] = useState(false);
    const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);

    // Fetch the public config once to get the resource-as base URL
    useEffect(() => {
        fetch("/api/config/public")
            .then(r => r.json())
            .then((cfg: { resourceAsAdminUrl?: string }) => {
                setBaseUrl(cfg.resourceAsAdminUrl ?? "https://auth.xaa.darkedges.com");
            })
            .catch(() => setBaseUrl("https://auth.xaa.darkedges.com"));
    }, []);

    async function load() {
        if (!baseUrl || !token) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`${baseUrl}/admin/trust`, { headers: { Authorization: `Bearer ${token.trim()}` } });
            if (res.status === 401) {
                setSignedIn(false);
                throw new Error("That administrator token was not accepted.");
            }
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            setEntries(await res.json());
            setSignedIn(true);
        } catch (e) {
            setError(String(e));
        } finally {
            setLoading(false);
        }
    }

    async function handleAdd(e: React.FormEvent) {
        e.preventDefault();
        if (!baseUrl) return;
        setSaving(true);
        setSaveMsg(null);
        try {
            const res = await fetch(`${baseUrl}/admin/trust`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token.trim()}` },
                body: JSON.stringify({ trustUrl: newTrustUrl.trim() }),
            });
            const data = await res.json();
            if (!res.ok) {
                setSaveMsg({ ok: false, text: data.error ?? `HTTP ${res.status}` });
            } else {
                setSaveMsg({ ok: true, text: `Added: ${data.issuer ?? newTrustUrl}` });
                setNewTrustUrl("");
                await load();
            }
        } catch (e) {
            setSaveMsg({ ok: false, text: String(e) });
        } finally {
            setSaving(false);
        }
    }

    async function handleDelete(issuer: string) {
        if (!baseUrl) return;
        if (!confirm(`Remove trust for:\n${issuer}?`)) return;
        try {
            const res = await fetch(
                `${baseUrl}/admin/trust?issuer=${encodeURIComponent(issuer)}`,
                { method: "DELETE", headers: { Authorization: `Bearer ${token.trim()}` } }
            );
            if (!res.ok) {
                const d = await res.json();
                alert(d.error ?? `HTTP ${res.status}`);
            } else {
                await load();
            }
        } catch (e) {
            alert(String(e));
        }
    }

    return (
        <div className="page">
            {/* Nav */}
            <nav className="nav-bar">
                <span className="nav-home">XAA ID-JAG Admin</span>
                <Link href="/" style={{ color: "#fff", fontSize: "0.875rem", textDecoration: "none", opacity: 0.85 }}>
                    ← Demo
                </Link>
            </nav>

            <div className="content">
                <h1 className="page-title">Trust Registry</h1>
                <p className="page-subtitle">
                    Manage the Authorization Servers whose tokens the Resource Server accepts.
                    Changes take effect immediately without restarting.
                </p>

                {!signedIn && (
                    <form style={card} onSubmit={e => { e.preventDefault(); load(); }}>
                        <div style={fieldRow}>
                            <label style={label} htmlFor="admin-token">Administrator token</label>
                            <input id="admin-token" type="password" required autoComplete="off" value={token}
                                onChange={e => setToken(e.target.value)} style={input} />
                        </div>
                        <button type="submit" disabled={loading || !baseUrl} style={{ ...btnPrimary, marginTop: 12 }}>
                            {loading ? "Checking…" : "Open"}
                        </button>
                        {error && <p role="alert" style={{ color: "#dc2626", marginTop: 12 }}>{error}</p>}
                    </form>
                )}

                {signedIn && (<>
                {/* Add form */}
                <div style={card}>
                    <h2 style={sectionTitle}>Add Trusted Authorization Server</h2>
                    <form onSubmit={handleAdd} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        <div style={fieldRow}>
                            <label style={label}>Trust URL</label>
                            <input
                                type="url"
                                required
                                placeholder="https://auth.resource.xaa.dev"
                                value={newTrustUrl}
                                onChange={e => setNewTrustUrl(e.target.value)}
                                style={input}
                            />
                            <span style={{ color: "#64748b", fontSize: "0.8125rem" }}>
                                The server will discover issuer and jwks_uri via /.well-known/openid-configuration.
                            </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                            <button
                                type="submit"
                                disabled={saving}
                                style={btnPrimary}
                            >
                                {saving ? "Adding…" : "Add Trust"}
                            </button>
                            {saveMsg && (
                                <span style={{ color: saveMsg.ok ? "#16a34a" : "#dc2626", fontSize: "0.875rem" }}>
                                    {saveMsg.text}
                                </span>
                            )}
                        </div>
                    </form>
                </div>

                {/* Trust list */}
                <div style={card}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                        <h2 style={{ ...sectionTitle, margin: 0 }}>Trusted Authorization Servers</h2>
                        <button onClick={load} style={btnSecondary}>Refresh</button>
                    </div>

                    {loading && <p style={{ color: "#64748b" }}>Loading…</p>}
                    {error && <p style={{ color: "#dc2626" }}>Error: {error}</p>}

                    {!loading && !error && entries.length === 0 && (
                        <p style={{ color: "#64748b" }}>No trusted Authorization Servers configured.</p>
                    )}

                    {!loading && entries.length > 0 && (
                        <table style={table}>
                            <thead>
                                <tr>
                                    <th style={th}>Issuer</th>
                                    <th style={th}>JWKS URI</th>
                                    <th style={{ ...th, width: 80 }}></th>
                                </tr>
                            </thead>
                            <tbody>
                                {entries.map(e => (
                                    <tr key={e.issuer} style={{ borderTop: "1px solid #e2e8f0" }}>
                                        <td style={td}>
                                            <code style={code}>{e.issuer}</code>
                                        </td>
                                        <td style={td}>
                                            <code style={code}>{e.jwksUri}</code>
                                        </td>
                                        <td style={{ ...td, textAlign: "right" }}>
                                            <button
                                                onClick={() => handleDelete(e.issuer)}
                                                style={btnDanger}
                                                title="Remove trust"
                                            >
                                                Remove
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
                </>)}
            </div>
        </div>
    );
}

// ── Inline styles ─────────────────────────────────────────────────────────────

const card: React.CSSProperties = {
    background: "#fff",
    borderRadius: 8,
    border: "1px solid #e2e8f0",
    padding: "20px 24px",
    marginBottom: 20,
};

const sectionTitle: React.CSSProperties = {
    fontSize: "1rem",
    fontWeight: 600,
    margin: "0 0 16px",
    color: "#0f172a",
};

const fieldRow: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    gap: 4,
};

const label: React.CSSProperties = {
    fontSize: "0.8125rem",
    fontWeight: 600,
    color: "#374151",
};

const input: React.CSSProperties = {
    border: "1px solid #cbd5e1",
    borderRadius: 6,
    padding: "8px 12px",
    fontSize: "0.9375rem",
    color: "#0f172a",
    outline: "none",
    width: "100%",
};

const table: React.CSSProperties = {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "0.875rem",
};

const th: React.CSSProperties = {
    textAlign: "left",
    padding: "8px 12px",
    fontWeight: 600,
    color: "#64748b",
    background: "#f8fafc",
    border: "1px solid #e2e8f0",
};

const td: React.CSSProperties = {
    padding: "10px 12px",
    color: "#0f172a",
    verticalAlign: "middle",
};

const code: React.CSSProperties = {
    fontFamily: "monospace",
    fontSize: "0.8125rem",
    wordBreak: "break-all",
};

const btnPrimary: React.CSSProperties = {
    background: "#1d4ed8",
    color: "#fff",
    border: "none",
    borderRadius: 6,
    padding: "8px 20px",
    fontWeight: 600,
    fontSize: "0.875rem",
    cursor: "pointer",
};

const btnSecondary: React.CSSProperties = {
    background: "#f1f5f9",
    color: "#374151",
    border: "1px solid #cbd5e1",
    borderRadius: 6,
    padding: "6px 14px",
    fontWeight: 500,
    fontSize: "0.8125rem",
    cursor: "pointer",
};

const btnDanger: React.CSSProperties = {
    background: "#fff",
    color: "#dc2626",
    border: "1px solid #fca5a5",
    borderRadius: 5,
    padding: "4px 10px",
    fontWeight: 500,
    fontSize: "0.8125rem",
    cursor: "pointer",
};
