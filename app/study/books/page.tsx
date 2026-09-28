"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const BOOKS_URL = "https://books.streamfiles.eu.org/";
const TELEGRAM = "https://t.me/pw_max";

export default function BooksPortalPage() {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [title, setTitle] = useState("");

  useEffect(() => {
    try {
      setTitle(new URLSearchParams(window.location.search).get("bookName")?.trim() || "");
    } catch {}
  }, []);

  return (
    <div className="books-app">
      <style>{CSS}</style>
      <button className={open ? "mask show" : "mask"} onClick={() => setOpen(false)} aria-label="Close navigation" />
      <aside className={open ? "side open" : "side"}>
        <div className="brand"><span>PW</span><div><b>PW MAX</b><small>Study</small></div></div>
        <nav onClick={() => setOpen(false)}>
          <Nav href="/study" icon="⌂" label="Study" />
          <Nav href="/tracker" icon="◫" label="Tracker" />
          <Nav href="/study/batches" icon="▦" label="Batches" />
          <Nav href="/study/mybatches" icon="◈" label="My Batches" />
          <Nav href={TELEGRAM} icon="➤" label="Join Telegram" external />
          <Nav href="/study/donate-batch" icon="♡" label="Donate Batch" />
          <Nav href="/study/test-series" icon="✓" label="Test Series" />
          <Nav href="/study/books" icon="▤" label="Digital Books" active />
          <Nav href="/contact" icon="@" label="Contact Us" />
        </nav>
      </aside>

      <div className="main">
        <header className="top">
          <div><button className="hamb" onClick={() => setOpen(true)}>☰</button><Link href="/study">‹ Back</Link><span>Digital Books</span></div>
          <a className="external" href={BOOKS_URL} target="_blank" rel="noopener noreferrer">Open full portal ↗</a>
        </header>

        <main className="content">
          <section className="books-head">
            <div><small>PWMAX BOOKS</small><h1>{title || "Digital Book Library"}</h1><p>Books portal opens inside PWMAX. If your browser/provider blocks embedded viewing, use “Open full portal”.</p></div>
            <span className="secure">↗ books.streamfiles.eu.org</span>
          </section>

          <section className="frame-card">
            {!loaded ? <div className="loading"><span /><b>Opening book library…</b><small>External portal may take a moment to load.</small></div> : null}
            <iframe
              src={BOOKS_URL}
              title="PWMAX Digital Books"
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => setLoaded(true)}
              allow="fullscreen; clipboard-read; clipboard-write"
            />
            <div className="frame-fallback"><span>If nothing appears above, the provider may block embedded frames.</span><a href={BOOKS_URL} target="_blank" rel="noopener noreferrer">Open Books Portal ↗</a></div>
          </section>
        </main>
      </div>
    </div>
  );
}

function Nav({ href, icon, label, active, external }: { href: string; icon: string; label: string; active?: boolean; external?: boolean }) {
  const body = <><span>{icon}</span><b>{label}</b></>;
  if (external) return <a href={href} target="_blank" rel="noopener noreferrer" className={active ? "active" : ""}>{body}</a>;
  return <Link href={href} className={active ? "active" : ""}>{body}</Link>;
}

const CSS = `
*{box-sizing:border-box}html,body{margin:0;background:#f6f8fc}.books-app{min-height:100dvh;display:flex;background:#f6f8fc;color:#101828;font-family:Inter,system-ui,sans-serif}.side{width:248px;min-width:248px;height:100dvh;position:sticky;top:0;background:#fff;border-right:1px solid #e4e7ec;z-index:90}.brand{height:72px;padding:0 20px;display:flex;align-items:center;gap:10px;border-bottom:1px solid #f0f1f4}.brand>span{width:38px;height:38px;border-radius:12px;background:#6941c6;color:#fff;display:grid;place-items:center;font-size:11px;font-weight:950}.brand div{display:grid}.brand b{font-size:13px}.brand small{font-size:8px;color:#98a2b3}.side nav{padding:13px 8px;display:grid;gap:3px}.side nav a{height:43px;border-radius:9px;padding:0 13px;display:flex;align-items:center;gap:11px;color:#344054;text-decoration:none}.side nav a>span{width:23px;text-align:center}.side nav a>b{font-size:10px}.side nav a:hover{background:#f9fafb}.side nav a.active{background:#101828;color:#fff}.main{min-width:0;flex:1}.top{height:58px;position:sticky;top:0;z-index:80;display:flex;align-items:center;justify-content:space-between;padding:0 17px;background:#ffffffed;border-bottom:1px solid #e4e7ec;backdrop-filter:blur(12px)}.top>div{display:flex;align-items:center;gap:11px}.top a{color:#344054;text-decoration:none;font-size:9px;font-weight:850}.top>div>span{padding-left:10px;border-left:1px solid #e4e7ec;color:#98a2b3;font-size:9px}.hamb{display:none;border:0;background:transparent}.external{padding:8px 10px;border:1px solid #e4e7ec;border-radius:9px;background:#fff}.content{width:min(1200px,calc(100% - 26px));margin:auto;padding:16px 0 28px}.books-head{display:flex;align-items:end;justify-content:space-between;gap:20px;padding:16px 2px}.books-head small{font-size:7px;color:#6941c6;font-weight:950;letter-spacing:1.2px}.books-head h1{margin:5px 0 4px;font-size:24px;letter-spacing:-.7px}.books-head p{margin:0;max-width:650px;color:#667085;font-size:9px;line-height:1.55}.secure{padding:7px 9px;border-radius:999px;background:#ecfdf3;color:#027a48;font-size:7px;font-weight:850}.frame-card{position:relative;border:1px solid #e4e7ec;border-radius:17px;background:#fff;overflow:hidden;box-shadow:0 12px 38px #1018280c}.frame-card iframe{display:block;width:100%;height:calc(100dvh - 190px);min-height:600px;border:0;background:#fff}.loading{position:absolute;inset:0 0 42px;z-index:2;display:grid;place-content:center;justify-items:center;gap:7px;background:#fff}.loading>span{width:31px;height:31px;border:3px solid #ede9fe;border-top-color:#6941c6;border-radius:50%;animation:spin .8s linear infinite}.loading b{font-size:11px}.loading small{font-size:8px;color:#98a2b3}@keyframes spin{to{transform:rotate(360deg)}}.frame-fallback{min-height:42px;padding:8px 11px;border-top:1px solid #f0f1f4;display:flex;align-items:center;justify-content:space-between;gap:10px;color:#98a2b3;font-size:7px}.frame-fallback a{padding:6px 8px;border-radius:7px;background:#f4f3ff;color:#6941c6;text-decoration:none;font-weight:850}.mask{display:none}
@media(max-width:820px){.side{position:fixed;left:0;transform:translateX(-105%);transition:.2s;box-shadow:20px 0 50px #10182822}.side.open{transform:translateX(0)}.mask.show{display:block;position:fixed;inset:0;z-index:85;border:0;background:#10182866}.hamb{display:block}.books-head{display:block}.secure{display:inline-block;margin-top:10px}.frame-card iframe{height:calc(100dvh - 220px);min-height:520px}.content{width:calc(100% - 14px)}}
@media(max-width:520px){.external{font-size:0!important}.external:after{content:"↗";font-size:15px}.frame-fallback span{display:none}.frame-fallback{justify-content:flex-end}}
`;
