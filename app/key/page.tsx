"use client";

import { useEffect, useState } from "react";

const FALLBACK = "https://studyelite.shop/study";

function nextUrl() {
  try {
    const raw = new URLSearchParams(window.location.search).get("next") || FALLBACK;
    const u = new URL(raw);
    if (
      u.protocol === "https:" &&
      ["studyelite.shop", "study.pwmax.live", "pwmax.live"].includes(u.hostname) &&
      !u.port &&
      !u.username &&
      !u.password &&
      !/^\/(key|api|admin)(\/|$)/.test(u.pathname)
    ) return u.href;
  } catch {}
  return FALLBACK;
}

export default function KeyPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [steps, setSteps] = useState(6);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/access-config", { cache: "no-cache", credentials: "include" });
        if (!r.ok) throw new Error("Access settings are unavailable. Please reload.");
        const data = await r.json();
        if (!data.ads?.enabled) {
          window.location.replace(nextUrl());
          return;
        }
        setSteps(data.ads.requiredSteps || 6);

        const auth = await fetch("/api/auth/ensure", {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        if (!auth.ok) throw new Error("Could not prepare your profile. Please reload.");

        const valid = await fetch("/api/access/verify", {
          method: "POST",
          credentials: "include",
          cache: "no-store",
        });
        if (valid.ok) {
          window.location.replace(nextUrl());
          return;
        }
        if (valid.status !== 401) throw new Error("Access verification is unavailable. Please reload.");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Please reload and try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function begin() {
    if (busy || loading) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/access/start", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ next: nextUrl() }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || "Could not start access.");
      const target = new URL(data.url);
      if (!["https://guides.studyelite.shop", "https://studyelite.shop"].includes(target.origin)) {
        throw new Error("Unexpected destination.");
      }
      window.location.assign(target.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
      setBusy(false);
    }
  }

  return (
    <main className="key">
      <style>{`
        *{box-sizing:border-box}.key{min-height:100dvh;background:#f7f8fc;display:grid;place-items:center;padding:22px;font-family:system-ui,sans-serif;color:#14213d}
        .card{width:min(510px,100%);background:white;border:1px solid #e0e5ee;border-radius:22px;padding:34px;box-shadow:0 20px 65px #162b5410}
        .brand{font-weight:900;letter-spacing:1px;color:#2563eb;font-size:13px}.key h1{font-size:32px;line-height:1.2;margin:24px 0 12px}
        .key p{font-size:14px;line-height:1.8;color:#66738a}.facts{display:flex;gap:12px;padding:18px 0;margin:20px 0;border-block:1px solid #e5e9f0}
        .facts span{flex:1;font-size:12px;color:#64748b}.facts strong{display:block;color:#14213d;font-size:20px}
        button{width:100%;border:0;background:#2563eb;color:white;padding:16px;border-radius:12px;font-size:14px;font-weight:750;cursor:pointer}
        button:disabled{opacity:.6;cursor:wait}.error{color:#b42318!important}
      `}</style>
      <section className="card">
        <div className="brand">PW MAX · STUDY ACCESS</div>
        <h1>A few reading steps.<br />A full day of study.</h1>
        <p>Complete the StudyElite reading steps, then return to your class.</p>
        <div className="facts">
          <span><strong>{steps} steps</strong>Short reading guides</span>
          <span><strong>24 hours</strong>Study access</span>
        </div>
        <button onClick={begin} disabled={loading || busy}>
          {loading ? "Preparing your session…" : busy ? "Opening StudyElite…" : "Continue to StudyElite →"}
        </button>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </section>
    </main>
  );
}
