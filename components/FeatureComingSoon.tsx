"use client";

import Link from "next/link";
import { useState } from "react";
import StudySidebar from "./StudySidebar";

/** Temporary feature gate, preserving the original implementations in Git history. */
export default function FeatureComingSoon({
  title,
  description,
}: {
  title: "PWMAX Tracker" | "Test Series";
  description: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="cs-root">
      <StudySidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="cs-main">
        <header className="cs-top">
          <button type="button" className="cs-hamb" aria-label="Open menu" onClick={() => setMenuOpen(true)}>☰</button>
          <Link href="/study" className="cs-back">‹ Back to Study</Link>
          <span className="cs-page-name">{title}</span>
        </header>
        <main className="cs-body">
          <section className="cs-card" aria-label={`${title} coming soon`}>
            <span className="cs-icon" aria-hidden="true">✦</span>
            <span className="cs-eyebrow">PW MAX • UNDER DEVELOPMENT</span>
            <h1>{title}</h1>
            <span className="cs-pill">Coming Soon</span>
            <p>{description}</p>
            <Link href="/study" className="cs-return">Back to Study</Link>
          </section>
        </main>
      </div>
      <style jsx>{`
        .cs-root { display:flex; min-height:100vh; background:var(--bg,#f8fafc); color:var(--text,#0f172a); }
        .cs-main { margin-left:256px; flex:1; min-width:0; min-height:100vh; display:flex; flex-direction:column; }
        .cs-top { display:flex; align-items:center; gap:16px; min-height:62px; padding:12px 24px; border-bottom:1px solid var(--border,#e2e8f0); background:var(--panel,#fff); }
        .cs-back { color:var(--muted,#475569); font-size:14px; text-decoration:none; font-weight:650; }
        .cs-page-name { margin-left:auto; font-size:14px; font-weight:800; }
        .cs-hamb { display:none; border:0; background:transparent; color:inherit; font-size:22px; cursor:pointer; }
        .cs-body { flex:1; display:grid; place-items:center; padding:24px; }
        .cs-card { max-width:550px; width:100%; background:var(--panel,#fff); border:1px solid var(--border,#e2e8f0); border-radius:22px; padding:50px 28px; text-align:center; box-shadow:0 14px 40px rgba(15,23,42,.06); display:flex; align-items:center; flex-direction:column; gap:14px; }
        .cs-icon { display:grid; place-items:center; width:62px; height:62px; border-radius:18px; background:#e9e7ff; color:#5147dc; font-size:32px; }
        .cs-eyebrow { letter-spacing:.12em; font-size:10px; color:var(--muted,#64748b); font-weight:800; }
        h1 { margin:0; font-size:clamp(25px,4vw,35px); letter-spacing:-.03em; }
        .cs-pill { padding:7px 15px; border-radius:999px; color:#5147dc; background:#eeedff; font-weight:800; font-size:13px; }
        p { margin:0 0 7px; max-width:390px; color:var(--muted,#64748b); line-height:1.65; font-size:14px; }
        .cs-return { display:inline-flex; align-items:center; justify-content:center; padding:12px 24px; border-radius:10px; background:#2859ed; text-decoration:none; font-weight:750; color:#fff; }
        @media(max-width:900px) { .cs-main { margin-left:0; } .cs-hamb { display:block; } }
        @media(max-width:560px) { .cs-card { padding:38px 16px; } .cs-top { padding:10px 14px; } .cs-page-name { font-size:12px; } }
      `}</style>
    </div>
  );
}
