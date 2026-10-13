"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Stage = "checking" | "ready" | "opening" | "waiting" | "failed";

function safeNext(): string {
  const fallback = "https://study.pwmax.live/study";
  try {
    const raw = new URLSearchParams(window.location.search).get("next") || "/study";
    const url = new URL(raw, "https://study.pwmax.live");
    if (
      url.origin !== "https://study.pwmax.live" ||
      /^\/(?:key|api|access-unavailable)(?:\/|$)/.test(url.pathname) ||
      url.username || url.password
    ) return fallback;
    return url.href;
  } catch {
    return fallback;
  }
}

export default function StudyAccessKey() {
  const [stage, setStage] = useState<Stage>("checking");
  const [message, setMessage] = useState("Checking your 24-hour access...");
  const [steps, setSteps] = useState(5);
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  const checkAccess = useCallback(async () => {
    try {
      const r = await fetch("/api/study-access/verify", {
        method: "POST", credentials: "include", cache: "no-store"
      });
      if (!mounted.current) return false;
      if (r.ok) {
        const body = await r.json().catch(() => ({}));
        if (body?.valid === true) {
          setMessage("Access verified. Opening your study page...");
          window.location.replace(safeNext());
          return true;
        }
      }
      if (r.status !== 401) throw Error("Access service is temporarily unavailable.");
      setStage("ready");
      setMessage("No active key found. Complete the reading steps once for the configured access period.");
      return false;
    } catch {
      if (mounted.current) {
        setStage("failed");
        setMessage("Could not verify access right now. Please retry.");
      }
      return false;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void (async () => {
      try {
        const config = await fetch("/api/access-config", {
          credentials: "omit", cache: "no-cache"
        });
        if (!config.ok) throw Error("Access settings unavailable");
        const value = await config.json();
        if (!value?.ads?.enabled) {
          window.location.replace(safeNext());
          return;
        }
        setSteps(Math.max(1, Math.min(10, Number(value.ads.requiredSteps) || 5)));
        setHours(Math.max(1, Math.min(168, Number(value.ads.keyTtlHours) || 24)));
        const ensure = await fetch("/api/auth/ensure", {
          method: "POST", credentials: "include", cache: "no-store",
          headers: { "content-type": "application/json" }, body: "{}"
        });
        if (!ensure.ok) throw Error("Login initialization failed");
        await checkAccess();
      } catch {
        if (mounted.current) {
          setStage("failed");
          setMessage("Could not prepare your access. Please retry.");
        }
      }
    })();
    return () => { mounted.current = false; };
  }, [checkAccess]);

  async function begin() {
    if (busy) return;
    // Open the new tab in the direct user gesture, avoiding popup blockers.
    const tab = window.open("about:blank", "_blank");
    if (tab) {
      tab.opener = null;
      try {
        tab.document.body.innerHTML = '<p style="font:16px system-ui;padding:40px">Preparing StudyElite verification…</p>';
      } catch {}
    }
    setBusy(true);
    setStage("opening");
    setMessage("Preparing your StudyElite verification session...");
    try {
      const response = await fetch("/api/access/start", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ next: safeNext() })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(String(data?.message || "Could not start verification."));
      const target = new URL(String(data.url || ""));
      if (target.origin !== "https://studyelite.shop" || target.pathname !== "/access/start") {
        throw Error("Unexpected verification destination.");
      }
      setStage("waiting");
      setMessage("StudyElite opened in a new tab. Complete the reading steps there, then return here if needed.");
      if (tab && !tab.closed) tab.location.replace(target.href);
      else window.location.assign(target.href); // Popup blocked: do not strand the student.
    } catch (e) {
      if (tab && !tab.closed) tab.close();
      setStage("failed");
      setMessage(e instanceof Error ? e.message : "Verification could not start.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="access-page">
      <div className="access-wrap">
        <header className="access-brand"><span className="brand-logo">P</span><span><b>PW MAX</b><small>STUDY ACCESS</small></span><a href="https://study.pwmax.live/study">Study Home ↗</a></header>
        <div className="access-heading">
          <span className="eyebrow">GET FREE ACCESS</span>
          <h1>Generate your study access key</h1>
          <p>One secure verification gives you <strong>{hours} hours</strong> of access. Continue from your original study page after completion.</p>
        </div>
        <section className="access-card" aria-labelledby="key-title">
          <div className="access-notice"><span aria-hidden="true">ⓘ</span><p><strong>Free study access for {hours} hours.</strong> Your access is tied to your signed-in browser and expires automatically.</p></div>
          <div className="access-points"><div><b>{steps}</b><small>Reading steps</small></div><div><b>{hours}h</b><small>Access duration</small></div><div><b>0₹</b><small>No payment</small></div></div>
          <h2 id="key-title" className="card-title">Get your access key</h2>
          <p className="card-copy">Open StudyElite in a new tab, finish the guided steps, then return to Study. Your key is issued only by the server.</p>
          <div className="access-actions">
            <button type="button" className="primary" onClick={begin} disabled={busy || stage === "checking" || stage === "failed"}>
              {busy ? "Preparing secure link…" : stage === "waiting" ? "Open verification again →" : "Generate Access Key →"}
            </button>
            <button type="button" className="secondary" onClick={() => void checkAccess()} disabled={busy || stage === "checking"}>
              Check my access
            </button>
          </div>
          {stage === "failed" ? <button type="button" className="retry" onClick={() => window.location.reload()}>Retry connection</button> : null}
          <p className="status" role="status" aria-live="polite">{message}</p>
          <p className="safe-note">Sponsored content is clearly labelled. You never need to click ads, search Google, install apps, or join channels to unlock access.</p>
        </section>
        <section className="how-card" id="how-it-works" aria-labelledby="how-title">
          <div className="how-header"><h2 id="how-title">How it works</h2><span>3 easy stages</span></div>
          <ol className="how-steps">
            <li><b>01</b><div><strong>Generate key</strong><p>Start a secure StudyElite verification session.</p></div></li>
            <li><b>02</b><div><strong>Complete {steps} reading steps</strong><p>Follow the server countdown and use the Continue buttons. Ads are optional.</p></div></li>
            <li><b>03</b><div><strong>Unlock for {hours} hours</strong><p>Your signed key is saved in a protected browser cookie, not localStorage.</p></div></li>
          </ol>
        </section>
        <footer>PW MAX · Secure student access · <a href="https://studyelite.shop/">StudyElite</a></footer>
      </div>
      <style jsx>{`
        .access-page{min-height:100dvh;padding:25px 16px 50px;color:#16243f;font-family:Inter,system-ui,sans-serif;background:radial-gradient(circle at top left,#dce9ff,transparent 32%),#f6f9fe}
        .access-wrap{max-width:900px;margin:0 auto}.access-brand{display:flex;align-items:center;gap:10px;padding:12px 4px}
        .brand-logo{width:39px;height:39px;border-radius:12px;background:#0669ed;color:white;display:grid;place-items:center;font-weight:900}
        .access-brand b{display:block;font-size:13px}.access-brand small{display:block;font-size:9px;color:#70829c;letter-spacing:1px}.access-brand a{margin-left:auto;font-size:12px;color:#2665c3;text-decoration:none}
        .access-heading{text-align:center;margin:42px auto 26px}.eyebrow{font-size:11px;letter-spacing:2px;color:#2864d9;font-weight:900}
        h1{font-size:clamp(30px,6vw,45px);margin:12px 0;letter-spacing:-1.5px}.access-heading p{font-size:14px;line-height:1.65;color:#71819a;margin:0}
        .access-card{background:white;border:1px solid #dae4f2;padding:30px;border-radius:20px;box-shadow:0 24px 70px #1c438217}
        .access-notice{display:flex;align-items:center;gap:12px;background:#edf5ff;border:1px solid #c4dbff;border-radius:12px;padding:12px 16px}
        .access-notice span{color:#2864db;font-size:22px}.access-notice p{margin:0;font-size:13px;line-height:1.55}
        .access-points{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:21px 0}
        .access-points div{border-radius:13px;background:#f5f8fd;border:1px solid #e4edf8;text-align:center;padding:18px}
        .access-points b{display:block;font-size:24px;color:#0c56cb}.access-points small{display:block;margin-top:5px;font-size:11px;color:#71819a}
        .access-actions{display:grid;grid-template-columns:1fr 1fr;gap:12px}
        button{border-radius:12px;border:1px solid #176af1;padding:14px 12px;min-height:50px;font-weight:850;cursor:pointer;font:inherit}
        button:disabled{cursor:wait;opacity:.55}.primary{background:#0769f7;color:white}.secondary{background:white;color:#1765d1}
        .card-title{font-size:20px;margin:0 0 7px;letter-spacing:-.4px}.card-copy{font-size:13px;line-height:1.6;color:#70829d;margin:0 0 21px}
        .how-card{background:white;border:1px solid #e1e9f4;padding:24px 30px;border-radius:20px;margin-top:18px}
        .how-header{display:flex;justify-content:space-between;align-items:center;gap:12px}.how-header h2{font-size:17px;margin:0}.how-header span{font-size:11px;color:#71819a}
        .how-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;list-style:none;padding:0;margin:19px 0 0}
        .how-steps li{border:1px solid #e2eaf6;background:#f7faff;border-radius:13px;padding:15px;display:flex;gap:11px;align-items:flex-start}
        .how-steps li>b{background:#dfeaff;color:#1255ad;border-radius:8px;padding:6px;font-size:11px}
        .how-steps strong{font-size:12px}.how-steps p{font-size:11px;line-height:1.55;color:#71819a;margin:5px 0 0}
        .retry{width:100%;margin-top:12px;border-color:#c4d3e7;background:#f1f6fd;color:#1857a2}
        .status{font-size:12px;line-height:1.6;color:#526582;margin:18px 0 0}
        .safe-note{font-size:11px;color:#73849b;line-height:1.6;border-top:1px solid #e9eef7;padding-top:13px;margin:16px 0 0}
        footer{margin:20px 0;text-align:center;font-size:11px;color:#8794a7}footer a{color:#315fc0;text-decoration:none}
        @media(max-width:620px){.access-card,.how-card{padding:18px}.access-heading{margin:28px auto 21px}.access-actions,.how-steps{grid-template-columns:1fr}.access-points{gap:6px}.access-points div{padding:12px 6px}.access-points b{font-size:20px}}
      `}</style>
    </main>
  );
}
