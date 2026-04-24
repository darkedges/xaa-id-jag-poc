"use client";

import { useEffect, useState } from "react";

/**
 * OAuth2 PKCE Callback Page
 *
 * This page runs inside the IDP popup window. After the IDP redirects back here
 * with ?code=&state=, it posts the code and state to the opener (the main app
 * window) via postMessage, then closes itself.
 */
export default function AuthCallbackPage() {
  const [message, setMessage] = useState("Completing authentication…");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const error = params.get("error");

    if (error || !code) {
      setMessage(`Authentication failed: ${error ?? "no code returned"}`);
      // Let the opener know about the error
      if (window.opener) {
        window.opener.postMessage(
          { type: "auth_callback", ok: false, error: error ?? "no_code" },
          window.location.origin
        );
      }
      return;
    }

    // Send the code back to the main window
    if (window.opener) {
      window.opener.postMessage(
        { type: "auth_callback", ok: true, code, state },
        window.location.origin
      );
      setMessage("Authentication complete. Closing…");
      // Small delay so the user sees the message before the window closes
      setTimeout(() => window.close(), 400);
    } else {
      // Popup was opened without an opener (e.g., direct navigation)
      setMessage("Authentication complete — you can close this window.");
    }
  }, []);

  return (
    <div
      style={{
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        background: "#0b0f1e",
        color: "#94a3b8",
        fontSize: "0.9rem",
        textAlign: "center",
        padding: "2rem",
      }}
    >
      <p>{message}</p>
    </div>
  );
}
