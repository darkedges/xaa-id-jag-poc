"use client";

import { useState, useCallback } from "react";
import type { TestCaseResult } from "@/app/api/tests/positive/route";

type RunState = "idle" | "running" | "done";

type TestRunResponse = {
    ok: boolean;
    results: TestCaseResult[];
};

const TYPE_LABELS: Record<string, string> = {
    setup: "Setup",
    rest: "REST",
    mcp: "MCP",
};

const TYPE_COLORS: Record<string, string> = {
    setup: "#7c3aed",
    rest: "#059669",
    mcp: "#0284c7",
};

function StatusBadge({ ok }: { ok: boolean }) {
    return (
        <span
            style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.3rem",
                padding: "0.2rem 0.65rem",
                borderRadius: "9999px",
                fontSize: "0.75rem",
                fontWeight: 700,
                backgroundColor: ok ? "rgba(5,150,105,0.15)" : "rgba(220,38,38,0.15)",
                color: ok ? "#059669" : "#dc2626",
                border: `1px solid ${ok ? "rgba(5,150,105,0.3)" : "rgba(220,38,38,0.3)"}`,
            }}
        >
            {ok ? "✓ PASS" : "✗ FAIL"}
        </span>
    );
}

function TypePill({ type }: { type: string }) {
    const color = TYPE_COLORS[type] ?? "#6b7280";
    return (
        <span
            style={{
                display: "inline-block",
                padding: "0.15rem 0.55rem",
                borderRadius: "4px",
                fontSize: "0.7rem",
                fontWeight: 700,
                backgroundColor: `${color}22`,
                color,
                border: `1px solid ${color}44`,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
            }}
        >
            {TYPE_LABELS[type] ?? type}
        </span>
    );
}

function SummaryBar({ results }: { results: TestCaseResult[] }) {
    const pass = results.filter((r) => r.ok).length;
    const fail = results.length - pass;
    const pct = results.length > 0 ? Math.round((pass / results.length) * 100) : 0;
    return (
        <div style={{ display: "flex", alignItems: "center", gap: "1.25rem", flexWrap: "wrap" }}>
            <span style={{ fontSize: "2rem", fontWeight: 800, color: fail === 0 ? "#059669" : "#dc2626" }}>
                {pct}%
            </span>
            <div>
                <div style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                    {pass} / {results.length} passed
                </div>
                {fail > 0 && (
                    <div style={{ fontSize: "0.8rem", color: "#dc2626" }}>{fail} failed</div>
                )}
            </div>
            <div
                style={{
                    flex: 1,
                    minWidth: "120px",
                    height: "8px",
                    borderRadius: "9999px",
                    backgroundColor: "#e5e7eb",
                    overflow: "hidden",
                }}
            >
                <div
                    style={{
                        width: `${pct}%`,
                        height: "100%",
                        borderRadius: "9999px",
                        backgroundColor: fail === 0 ? "#059669" : "#f59e0b",
                        transition: "width 0.4s ease",
                    }}
                />
            </div>
        </div>
    );
}

/** The ID token of whoever signed in on the demo page, which keeps it here. */
function signedInToken(): string {
    try {
        const saved = JSON.parse(window.localStorage.getItem("xaa_demo_session_state") ?? "{}") as { tokens?: { idToken?: string } };
        return saved.tokens?.idToken ?? "";
    } catch {
        return "";
    }
}

const problem = (error: string): TestRunResponse => ({
    ok: false,
    results: [{ name: "Test runner", type: "setup", ok: false, status: 0, durationMs: 0, error }],
});

export default function TestsPage() {
    const [runState, setRunState] = useState<RunState>("idle");
    const [runResult, setRunResult] = useState<TestRunResponse | null>(null);
    const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

    const run = useCallback(async () => {
        setRunState("running");
        setRunResult(null);
        setExpandedRows(new Set());
        try {
            const idToken = signedInToken();
            if (!idToken) {
                setRunResult(problem("Sign in on the demo page first. The tests run as you."));
                return;
            }
            const res = await fetch("/api/tests/positive", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ idToken }),
                cache: "no-store",
            });
            setRunResult(res.ok ? ((await res.json()) as TestRunResponse) : problem(`The tests did not start (${res.status}).`));
        } catch (e) {
            setRunResult(problem(String(e)));
        } finally {
            setRunState("done");
        }
    }, []);

    function toggleRow(i: number) {
        setExpandedRows((prev) => {
            const next = new Set(prev);
            if (next.has(i)) next.delete(i);
            else next.add(i);
            return next;
        });
    }

    return (
        <div
            style={{
                minHeight: "100vh",
                backgroundColor: "#0f172a",
                color: "#e2e8f0",
                fontFamily: "system-ui, -apple-system, sans-serif",
                padding: "2rem 1rem",
            }}
        >
            <div style={{ maxWidth: "860px", margin: "0 auto" }}>
                {/* Header */}
                <div style={{ marginBottom: "2rem" }}>
                    <a
                        href="/"
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.4rem",
                            fontSize: "0.8rem",
                            color: "#94a3b8",
                            textDecoration: "none",
                            marginBottom: "1rem",
                        }}
                    >
                        ← Back to demo
                    </a>
                    <h1 style={{ fontSize: "1.6rem", fontWeight: 800, margin: "0 0 0.35rem" }}>
                        Positive Case Test Suite
                    </h1>
                    <p style={{ color: "#94a3b8", margin: 0, fontSize: "0.9rem" }}>
                        Runs the full auth flow (ID Token → ID-JAG → Access Token) as the person
                        signed in on the demo page, then tests all REST and MCP endpoints with the
                        access token.
                    </p>
                </div>

                {/* Run button */}
                <button
                    type="button"
                    onClick={() => void run()}
                    disabled={runState === "running"}
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.5rem",
                        padding: "0.6rem 1.4rem",
                        borderRadius: "8px",
                        border: "none",
                        cursor: runState === "running" ? "not-allowed" : "pointer",
                        backgroundColor: runState === "running" ? "#334155" : "#7c3aed",
                        color: "#fff",
                        fontWeight: 700,
                        fontSize: "0.95rem",
                        marginBottom: "1.75rem",
                        transition: "background-color 0.15s",
                    }}
                >
                    {runState === "running" ? (
                        <>
                            <span
                                style={{
                                    display: "inline-block",
                                    width: "14px",
                                    height: "14px",
                                    border: "2px solid #94a3b8",
                                    borderTopColor: "#fff",
                                    borderRadius: "50%",
                                    animation: "spin 0.7s linear infinite",
                                }}
                            />
                            Running…
                        </>
                    ) : runState === "done" ? (
                        "Run Again"
                    ) : (
                        "Run Tests"
                    )}
                </button>

                {/* Summary */}
                {runResult && (
                    <div
                        style={{
                            backgroundColor: "#1e293b",
                            border: "1px solid #334155",
                            borderRadius: "10px",
                            padding: "1.25rem 1.5rem",
                            marginBottom: "1.5rem",
                        }}
                    >
                        <SummaryBar results={runResult.results} />
                    </div>
                )}

                {/* Results table */}
                {runResult && runResult.results.length > 0 && (
                    <div
                        style={{
                            backgroundColor: "#1e293b",
                            border: "1px solid #334155",
                            borderRadius: "10px",
                            overflow: "hidden",
                        }}
                    >
                        <table style={{ width: "100%", borderCollapse: "collapse" }}>
                            <thead>
                                <tr
                                    style={{
                                        backgroundColor: "#0f172a",
                                        borderBottom: "1px solid #334155",
                                    }}
                                >
                                    <th
                                        style={{
                                            padding: "0.65rem 1rem",
                                            textAlign: "left",
                                            fontSize: "0.75rem",
                                            fontWeight: 700,
                                            color: "#94a3b8",
                                            textTransform: "uppercase",
                                            letterSpacing: "0.05em",
                                            width: "90px",
                                        }}
                                    >
                                        Status
                                    </th>
                                    <th
                                        style={{
                                            padding: "0.65rem 0.5rem",
                                            textAlign: "left",
                                            fontSize: "0.75rem",
                                            fontWeight: 700,
                                            color: "#94a3b8",
                                            textTransform: "uppercase",
                                            letterSpacing: "0.05em",
                                            width: "68px",
                                        }}
                                    >
                                        Type
                                    </th>
                                    <th
                                        style={{
                                            padding: "0.65rem 0.5rem",
                                            textAlign: "left",
                                            fontSize: "0.75rem",
                                            fontWeight: 700,
                                            color: "#94a3b8",
                                            textTransform: "uppercase",
                                            letterSpacing: "0.05em",
                                        }}
                                    >
                                        Test
                                    </th>
                                    <th
                                        style={{
                                            padding: "0.65rem 1rem",
                                            textAlign: "right",
                                            fontSize: "0.75rem",
                                            fontWeight: 700,
                                            color: "#94a3b8",
                                            textTransform: "uppercase",
                                            letterSpacing: "0.05em",
                                            width: "90px",
                                        }}
                                    >
                                        HTTP
                                    </th>
                                    <th
                                        style={{
                                            padding: "0.65rem 1rem",
                                            textAlign: "right",
                                            fontSize: "0.75rem",
                                            fontWeight: 700,
                                            color: "#94a3b8",
                                            textTransform: "uppercase",
                                            letterSpacing: "0.05em",
                                            width: "80px",
                                        }}
                                    >
                                        ms
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {runResult.results.map((r, i) => (
                                    <>
                                        <tr
                                            key={`row-${i}`}
                                            onClick={() => toggleRow(i)}
                                            style={{
                                                borderBottom: "1px solid #1e293b",
                                                cursor: "pointer",
                                                backgroundColor: expandedRows.has(i)
                                                    ? "#0f172a"
                                                    : "transparent",
                                            }}
                                            onMouseEnter={(e) => {
                                                if (!expandedRows.has(i))
                                                    (e.currentTarget as HTMLTableRowElement).style.backgroundColor =
                                                        "rgba(255,255,255,0.03)";
                                            }}
                                            onMouseLeave={(e) => {
                                                if (!expandedRows.has(i))
                                                    (e.currentTarget as HTMLTableRowElement).style.backgroundColor =
                                                        "transparent";
                                            }}
                                        >
                                            <td style={{ padding: "0.7rem 1rem" }}>
                                                <StatusBadge ok={r.ok} />
                                            </td>
                                            <td style={{ padding: "0.7rem 0.5rem" }}>
                                                <TypePill type={r.type} />
                                            </td>
                                            <td
                                                style={{
                                                    padding: "0.7rem 0.5rem",
                                                    fontSize: "0.85rem",
                                                    color: "#e2e8f0",
                                                    fontFamily: "monospace",
                                                }}
                                            >
                                                {r.name}
                                            </td>
                                            <td
                                                style={{
                                                    padding: "0.7rem 1rem",
                                                    textAlign: "right",
                                                    fontSize: "0.8rem",
                                                    fontFamily: "monospace",
                                                    color: r.status >= 200 && r.status < 300
                                                        ? "#4ade80"
                                                        : r.status >= 400
                                                            ? "#f87171"
                                                            : "#94a3b8",
                                                }}
                                            >
                                                {r.status || "—"}
                                            </td>
                                            <td
                                                style={{
                                                    padding: "0.7rem 1rem",
                                                    textAlign: "right",
                                                    fontSize: "0.8rem",
                                                    fontFamily: "monospace",
                                                    color: "#64748b",
                                                }}
                                            >
                                                {r.durationMs}
                                            </td>
                                        </tr>
                                        {expandedRows.has(i) && (r.error || r.data !== undefined) && (
                                            <tr key={`detail-${i}`}>
                                                <td
                                                    colSpan={5}
                                                    style={{
                                                        padding: "0 1rem 0.75rem 2rem",
                                                        backgroundColor: "#0f172a",
                                                        borderBottom: "1px solid #334155",
                                                    }}
                                                >
                                                    {r.error && (
                                                        <div
                                                            style={{
                                                                color: "#f87171",
                                                                fontSize: "0.8rem",
                                                                marginBottom: r.data ? "0.5rem" : 0,
                                                                fontFamily: "monospace",
                                                            }}
                                                        >
                                                            {r.error}
                                                        </div>
                                                    )}
                                                    {r.data !== undefined && (
                                                        <pre
                                                            style={{
                                                                margin: 0,
                                                                fontSize: "0.75rem",
                                                                color: "#94a3b8",
                                                                overflowX: "auto",
                                                                maxHeight: "180px",
                                                                padding: "0.5rem",
                                                                backgroundColor: "#1e293b",
                                                                borderRadius: "6px",
                                                            }}
                                                        >
                                                            {JSON.stringify(r.data, null, 2)}
                                                        </pre>
                                                    )}
                                                </td>
                                            </tr>
                                        )}
                                    </>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Legend */}
                {runResult && (
                    <div
                        style={{
                            marginTop: "1.25rem",
                            fontSize: "0.75rem",
                            color: "#475569",
                        }}
                    >
                        Click any row to expand details. Setup steps must pass for endpoint tests to run.
                    </div>
                )}
            </div>

            <style>{`
                @keyframes spin {
                    to { transform: rotate(360deg); }
                }
            `}</style>
        </div>
    );
}
