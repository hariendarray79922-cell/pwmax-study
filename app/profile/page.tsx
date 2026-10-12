"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchXpProfile, logoutAndClearPwmax, readXpSnapshot, subscribeXp } from "../../lib/pwmax-xp";
import StudySidebarShared from "../../components/StudySidebarShared";

export default function ProfilePage() {
  // Keep the server and first browser render identical. Cached profile data is
  // applied after hydration so React never has to reconcile different text.
  const [name, setName] = useState("PW MAX User");
  const [xp, setXp] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    const cached = readXpSnapshot();

    setXp(cached.total);
    if (cached.name) setName(cached.name);

    const stop = subscribeXp((snapshot) => {
      if (!active) return;
      setXp(snapshot.total);
      if (snapshot.name) setName(snapshot.name);
    });

    void fetchXpProfile().then((profile) => {
      if (!active) return;
      if (profile?.name) setName(String(profile.name));
      if (profile?.snapshot) setXp(profile.snapshot.total);
      setLoading(false);
    });

    return () => {
      active = false;
      stop();
    };
  }, []);

  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "PW";

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try { await logoutAndClearPwmax(); }
    catch (error) {
      window.alert(error instanceof Error ? error.message : "XP sync failed. Retry logout when online.");
      setLoggingOut(false);
    }
  }

  return (
    <div className="profile-app">
      <StudySidebarShared />
      <main className="profile-page">
      <style>{`
        *{box-sizing:border-box}.profile-app{display:flex;min-height:100dvh;width:100%}.profile-page{flex:1;min-width:0;min-height:100dvh;background:#f4f7fb;color:#111827;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px}.profile-shell{max-width:760px;margin:0 auto}.profile-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:20px}.profile-back{display:inline-flex;align-items:center;gap:7px;color:#374151;text-decoration:none;font-weight:750;font-size:14px}.profile-brand{font-weight:900;letter-spacing:.2px}.profile-card{background:#fff;border:1px solid #e5e7eb;border-radius:22px;padding:28px;box-shadow:0 14px 45px rgba(15,23,42,.07)}.profile-identity{display:flex;align-items:center;gap:16px}.profile-avatar{width:72px;height:72px;border-radius:24px;display:grid;place-items:center;background:linear-gradient(135deg,#6558e8,#8b7cf6);color:#fff;font-size:24px;font-weight:950;box-shadow:0 10px 25px rgba(101,88,232,.25)}.profile-name{font-size:24px;font-weight:900;margin:0 0 5px}.profile-sub{font-size:13px;color:#64748b}.xp-card{margin-top:24px;border-radius:18px;padding:20px;background:linear-gradient(135deg,#fff8df,#fff1b7);border:1px solid #fde68a;display:flex;align-items:center;justify-content:space-between;gap:16px}.xp-left{display:flex;align-items:center;gap:13px}.xp-icon{width:46px;height:46px;border-radius:15px;display:grid;place-items:center;background:#fff;color:#d97706;box-shadow:0 6px 20px rgba(217,119,6,.14)}.xp-icon svg{width:25px;height:25px}.xp-label{font-size:12px;color:#92400e;font-weight:800}.xp-total{font-size:30px;font-weight:950;color:#78350f;line-height:1}.xp-note{margin:16px 0 0;color:#64748b;font-size:13px;line-height:1.6}.profile-actions{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:24px}.profile-btn{min-height:48px;border-radius:13px;border:1px solid #dbe2ea;background:#fff;color:#111827;font-weight:850;font-size:14px;cursor:pointer;text-decoration:none;display:flex;align-items:center;justify-content:center;gap:8px}.profile-btn.primary{background:#111827;color:#fff;border-color:#111827}.profile-btn.danger{color:#b91c1c;border-color:#fecaca;background:#fff7f7}.profile-btn:disabled{opacity:.55;cursor:wait}.privacy-box{margin-top:16px;background:#eef6ff;border:1px solid #dbeafe;border-radius:14px;padding:14px;color:#475569;font-size:12px;line-height:1.55}@media(max-width:900px){.profile-page{padding-top:58px}}@media(max-width:560px){.profile-page{padding:58px 14px 14px}.profile-card{padding:20px;border-radius:18px}.profile-name{font-size:20px}.profile-actions{grid-template-columns:1fr}.xp-card{padding:16px}.xp-total{font-size:26px}}
      `}</style>
      <div className="profile-shell">
        <div className="profile-top"><Link className="profile-back" href="/study">← Study</Link><div className="profile-brand">PW MAX</div></div>
        <section className="profile-card">
          <div className="profile-identity">
            <div className="profile-avatar">{initials}</div>
            <div><h1 className="profile-name">{name}</h1><div className="profile-sub">{loading ? "Loading local XP…" : "Your PW MAX learning profile"}</div></div>
          </div>
          <div className="xp-card">
            <div className="xp-left"><div className="xp-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2 4.5 13H11l-1 9L19.5 11H13l0-9Z"/></svg></div><div><div className="xp-label">TOTAL XP</div><div className="xp-total">{xp.toLocaleString()}</div></div></div>
            <div className="xp-label">Learn • Practice • Grow</div>
          </div>
          <p className="xp-note">Active video watching earns 2 XP per full minute. Verified first Test/DPP attempts earn 3 XP per correct question (reattempts: 1 XP per correct answer once). XP stays on this browser only. No server sync. Clearing site data or changing device permanently loses XP; it is not suitable for trusted rankings.</p>
          <div className="profile-actions"><Link href="/study" className="profile-btn primary">Continue studying</Link><button className="profile-btn danger" disabled={loggingOut} onClick={logout}>{loggingOut ? "Logging out…" : "Logout"}</button></div>
          <div className="privacy-box">Logout clears session and non-XP caches. XP remains stored on this browser (including on shared devices), not on the server.</div>
        </section>
      </div>
      </main>
    </div>
  );
}
