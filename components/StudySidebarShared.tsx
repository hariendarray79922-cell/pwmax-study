"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const TELEGRAM = "https://t.me/pw_max";

const items = [
  ["/study", "Study", "▤", false],
  ["/tracker", "Tracker", "⌁", false],
  ["/study/batches", "Batches", "▦", false],
  ["/study/mybatches", "My Batches", "◇", false],
  [TELEGRAM, "Join Telegram", "➤", true],
  ["/study/donate-batch", "Donate Batch", "♡", false],
  ["/study/books", "Digital Books", "▥", false],
  ["/study/test-series", "Test Series", "✓", false],
  ["/contact", "Contact Us", "▣", false],
] as const;

export default function StudySidebarShared() {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <>
      <style>{CSS}</style>
      <button className="ss-mobile-button" type="button" aria-label="Open navigation" onClick={() => setOpen(true)}>☰</button>
      <button className={open ? "ss-overlay show" : "ss-overlay"} type="button" aria-label="Close navigation" onClick={() => setOpen(false)} />
      <aside className={open ? "ss-side open" : "ss-side"}>
        <div className="ss-brand">
          <img src="/logo.png" alt="PW MAX" />
          <b>PW MAX</b>
          <span>🎓</span>
        </div>
        <nav onClick={() => setOpen(false)}>
          {items.map(([href, label, icon, external]) => {
            const active = !external && (
              path === href ||
              (href === "/study/batches" && path.startsWith("/study/batches/"))
            );
            const body = <><i>{icon}</i><span>{label}</span></>;
            return external
              ? <a key={label} href={href} target="_blank" rel="noopener noreferrer">{body}</a>
              : <Link key={label} href={href} className={active ? "active" : ""}>{body}</Link>;
          })}
        </nav>
      </aside>
      <div className="ss-spacer" aria-hidden="true" />
    </>
  );
}

const CSS = `
.ss-side{width:256px;min-width:256px;height:100dvh;position:fixed;left:0;top:0;z-index:220;background:#fff;color:#0f172a;box-shadow:1px 0 0 #e2e8f0;overflow:auto}
.ss-brand{height:74px;display:flex;align-items:center;gap:10px;padding:0 24px}
.ss-brand img{width:40px;height:40px;border-radius:50%;object-fit:cover;background:#f1f5f9}
.ss-brand b{font-size:16px;font-weight:850}.ss-brand>span{margin-left:auto;font-size:16px}
.ss-side nav{padding:16px 7px;display:flex;flex-direction:column;gap:4px}
.ss-side nav a{min-height:46px;display:flex;align-items:center;gap:12px;padding:13px 16px;border-radius:6px;color:#0f172a;text-decoration:none;font-size:14px;font-weight:500}
.ss-side nav a:hover{background:#f1f5f9}.ss-side nav a.active{background:linear-gradient(100deg,#2563eb,#1d4ed8);color:#fff;box-shadow:0 9px 22px rgba(37,99,235,.18)}
.ss-side nav i{width:20px;min-width:20px;text-align:center;font-style:normal;font-size:15px}
.ss-spacer{width:256px;min-width:256px;min-height:1px}.ss-overlay,.ss-mobile-button{display:none}
@media(max-width:900px){
 .ss-spacer{display:none}.ss-side{transform:translateX(-105%);transition:transform .2s ease;width:min(256px,84vw);min-width:min(256px,84vw)}
 .ss-side.open{transform:translateX(0)}
 .ss-overlay.show{display:block;position:fixed;inset:0;z-index:210;border:0;background:rgba(15,23,42,.44)}
 .ss-mobile-button{display:grid;place-items:center;position:fixed;left:10px;top:10px;z-index:205;width:36px;height:36px;border:1px solid #e2e8f0;border-radius:10px;background:#fff;color:#0f172a;box-shadow:0 3px 12px rgba(15,23,42,.08)}
}
`;
