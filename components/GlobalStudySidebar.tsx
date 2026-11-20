"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const ASSET_BASE = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev";
const TELEGRAM = "https://t.me/pw_max";

type IconName = "study" | "tracker" | "batches" | "mybatches" | "telegram" | "donate" | "books" | "tests" | "contact";

function Icon({ name }: { name: IconName }) {
  const common = {
    width: 19,
    height: 19,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (name === "study") return <svg {...common}><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></svg>;
  if (name === "tracker") return <svg {...common}><path d="M4 19V9"/><path d="M10 19V5"/><path d="M16 19v-7"/><path d="M22 19H2"/><path d="m4 6 4-3 4 3 4-3 4 3"/></svg>;
  if (name === "batches") return <svg {...common}><path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/></svg>;
  if (name === "mybatches") return <svg {...common}><path d="M21.4 9.1 12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8Z"/><path d="M22 10v6"/><path d="M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5"/></svg>;
  if (name === "telegram") return <svg {...common}><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>;
  if (name === "donate") return <svg {...common}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21.3l7.8-7.8 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg>;
  if (name === "books") return <svg {...common}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5z"/><path d="M4 6v13.5"/><path d="M8 8h8M8 12h6"/></svg>;
  if (name === "tests") return <svg {...common}><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M9 11l2 2 4-4"/></svg>;
  return <svg {...common}><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M9 5V3h6v2M8 16c.7-1.5 2-2.3 4-2.3s3.3.8 4 2.3"/><circle cx="12" cy="10" r="2"/></svg>;
}

function shouldShow(path: string) {
  // /study owns its optimized six-link sidebar already; rendering the global sidebar
  // there duplicates navigation, CSS and logo work on the hottest route.
  if (path === "/study") return false;

  // Active Test/DPP attempts and the video watch surface are full-screen.
  // Keep the global Study sidebar (and mobile hamburger) completely out.
  if (path.startsWith("/study/tests/")) return false;
  if (path === "/watch" || path.startsWith("/watch/")) return false;

  return (
    path === "/study" ||
    path.startsWith("/study/") ||
    path === "/tracker" ||
    path.startsWith("/tracker/") ||
    path === "/profile" ||
    path.startsWith("/profile/") ||
    path === "/contact" ||
    path.startsWith("/contact/")
  );
}

function activeNavKey(path: string): IconName | "" {
  const clean = String(path || "").split("?")[0].replace(new RegExp("/+$"), "") || "/";

  // Digital-book routes physically live below /study/batches, but they belong
  // to the Digital Books navigation section. Resolve them before Batches so
  // the global sidebar can never highlight both items at once.
  if (clean === "/study/books" || clean.includes("/digital-books/")) return "books";

  if (clean === "/study") return "study";
  if (clean === "/tracker" || clean.startsWith("/tracker/")) return "tracker";
  if (clean === "/study/mybatches") return "mybatches";
  if (clean === "/study/donate-batch") return "donate";
  if (clean === "/study/test-series" || clean.startsWith("/study/tests/")) return "tests";
  if (clean === "/contact" || clean.startsWith("/contact/")) return "contact";
  if (clean === "/study/batches" || clean.startsWith("/study/batches/")) return "batches";
  return "";
}

export default function GlobalStudySidebar() {
  const path = usePathname() || "";
  const visible = shouldShow(path);
  const activeKey = activeNavKey(path);
  const [open, setOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [logo, setLogo] = useState(`${ASSET_BASE}/logos/logo.png`);

  useEffect(() => {
    if (!visible) {
      document.body.classList.remove("pwmax-shared-sidebar");
      return;
    }
    document.body.classList.add("pwmax-shared-sidebar");
    return () => document.body.classList.remove("pwmax-shared-sidebar");
  }, [visible]);

  useEffect(() => setOpen(false), [path]);

  // Match /study: outside tap or Escape closes the mobile navigation.
  // Capture-phase pointerdown also works on pages where header/content CSS
  // paints over the usual backdrop.
  useEffect(() => {
    if (!visible || !open) return;

    const onOutsidePointer = (event: PointerEvent) => {
      if (!window.matchMedia("(max-width: 900px)").matches) return;
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (sidebarRef.current?.contains(target)) return;
      if (menuButtonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("pointerdown", onOutsidePointer, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onOutsidePointer, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [visible, open]);

  if (!visible) return null;

  const items: Array<{ href: string; label: string; icon: IconName; external?: boolean }> = [
    { href: "/study", label: "Study", icon: "study" },
    { href: "/study/batches", label: "Batches", icon: "batches" },
    { href: "/study/mybatches", label: "My Batches", icon: "mybatches" },
    { href: TELEGRAM, label: "Join Telegram", icon: "telegram", external: true },
    { href: "/study/donate-batch", label: "Donate Batch", icon: "donate" },
    { href: "/contact", label: "Contact Us", icon: "contact" },
  ];

  return (
    <>
      <style>{CSS}</style>
      <button className={open ? "gss-overlay show" : "gss-overlay"} onClick={() => setOpen(false)} aria-label="Close navigation" />
      <aside ref={sidebarRef} className={open ? "gss-side open" : "gss-side"} aria-label="PW MAX study navigation">
        <div className="gss-brand">
          <img src={logo} onError={() => setLogo("/logo.png")} alt="PW MAX" />
          <span>PW MAX</span>
          <span className="gss-cap">🎓</span>
          <button type="button" className="gss-close" onClick={() => setOpen(false)} aria-label="Close navigation">×</button>
        </div>

        <nav>
          {items.map((item) => {
            const active = !item.external && item.icon === activeKey;
            const body = <><span className="gss-icon"><Icon name={item.icon} /></span><span>{item.label}</span></>;
            if (item.external) return <a key={item.label} href={item.href} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>{body}</a>;
            return (
              <Link
                key={item.label}
                href={item.href}
                prefetch={false}
                scroll={false}
                className={active ? "active" : ""}
                aria-current={active ? "page" : undefined}
                data-nav-key={item.icon}
                onClick={() => setOpen(false)}
              >
                {body}
              </Link>
            );
          })}
        </nav>
      </aside>
      <button type="button" className="gss-menu" ref={menuButtonRef} onClick={() => setOpen(true)} aria-label="Open navigation">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 7h14M5 12h14M5 17h14"/></svg>
      </button>
    </>
  );
}

const CSS = `
:root{--gss-bg:#fff;--gss-text:#0f172a;--gss-muted:#64748b;--gss-border:#d9e5f4;--gss-soft:#f1f5f9;--gss-active1:#2563eb;--gss-active2:#1d4ed8}
html[data-pw-theme="dark"]{--gss-bg:#111827;--gss-text:#f8fafc;--gss-muted:#94a3b8;--gss-border:#2b3a52;--gss-soft:#1e293b;--gss-active1:#3b82f6;--gss-active2:#2563eb}
body.pwmax-shared-sidebar{margin-left:256px!important;width:calc(100% - 256px)!important;overflow-x:hidden}
.gss-side{position:fixed;left:0;top:0;width:256px;height:100dvh;z-index:1000;background:var(--gss-bg);border-right:1px solid var(--gss-border);color:var(--gss-text);font-family:Inter,Arial,system-ui,sans-serif}
.gss-brand{height:74px;display:flex;align-items:center;gap:10px;padding:0 24px;border-bottom:1px solid var(--gss-border);font-size:16px;font-weight:800;letter-spacing:.02em}.gss-brand img{width:40px;height:40px;border-radius:50%;object-fit:cover;background:var(--gss-soft);box-shadow:0 5px 18px rgba(37,99,235,.14)}.gss-cap{margin-left:auto;font-size:16px}
.gss-side nav{padding:16px 7px;display:flex;flex-direction:column;gap:4px}.gss-side nav a{min-height:46px;display:flex;align-items:center;gap:12px;padding:13px 16px;border-radius:6px;color:var(--gss-text);text-decoration:none;font-size:14px;font-weight:500;transition:.15s}.gss-side nav a:hover{background:var(--gss-soft)}.gss-side nav a.active{background:linear-gradient(100deg,var(--gss-active1),var(--gss-active2));color:#fff;box-shadow:0 9px 22px rgba(37,99,235,.18)}.gss-side nav:has(a[data-nav-key="books"].active) a[data-nav-key="batches"].active{background:transparent!important;color:var(--gss-text)!important;box-shadow:none!important}.gss-icon{width:22px;height:22px;display:grid;place-items:center;flex:0 0 auto}
.gss-overlay,.gss-menu,.gss-close{display:none}
.gss-close{width:34px;height:34px;flex:0 0 34px;border:0;background:transparent;color:inherit;border-radius:8px;font-size:28px;line-height:1;cursor:pointer}
.gss-close:focus-visible,.gss-menu:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
body.pwmax-shared-sidebar .pw-side,body.pwmax-shared-sidebar .pwb-sidebar,body.pwmax-shared-sidebar .pwm-sidebar,body.pwmax-shared-sidebar .pws-side,body.pwmax-shared-sidebar .tracker-app>.sidebar,body.pwmax-shared-sidebar .books-app>.side,body.pwmax-shared-sidebar .app>.side{display:none!important}
body.pwmax-shared-sidebar .pw-mobile-overlay,body.pwmax-shared-sidebar .pwb-overlay,body.pwmax-shared-sidebar .pwm-overlay,body.pwmax-shared-sidebar .pws-overlay,body.pwmax-shared-sidebar .mobile-overlay,body.pwmax-shared-sidebar .tracker-app>.nav-mask,body.pwmax-shared-sidebar .books-app>.mask,body.pwmax-shared-sidebar .app>.backdrop{display:none!important}
body.pwmax-shared-sidebar .pw-mobile-menu,body.pwmax-shared-sidebar .pwb-menu-button,body.pwmax-shared-sidebar .pwm-menu-button,body.pwmax-shared-sidebar .tracker-app .hamb,body.pwmax-shared-sidebar .books-app .hamb,body.pwmax-shared-sidebar .app .hamb{display:none!important}
@media(max-width:900px){
 body.pwmax-shared-sidebar{margin-left:0!important;width:100%!important}
 .gss-close{display:grid;place-items:center}
 .gss-cap{display:none}
 .gss-brand{padding-right:12px}
 .gss-side{transform:translateX(-105%);transition:transform .2s ease;box-shadow:20px 0 45px rgba(15,23,42,.22)}.gss-side.open{transform:translateX(0)}
 .gss-overlay{display:block;position:fixed;inset:0;z-index:990;border:0;background:rgba(15,23,42,.45);opacity:0;pointer-events:none;transition:.2s}.gss-overlay.show{opacity:1;pointer-events:auto}
 .gss-menu{display:grid;place-items:center;position:fixed;left:10px;top:10px;z-index:980;width:38px;height:38px;border:1px solid var(--gss-border);border-radius:10px;background:color-mix(in srgb,var(--gss-bg) 94%,transparent);color:var(--gss-text);box-shadow:0 5px 18px rgba(15,23,42,.10);backdrop-filter:blur(10px)}.gss-menu svg{width:20px;height:20px}
 body.pwmax-shared-sidebar .pw-head,body.pwmax-shared-sidebar .pwb-header,body.pwmax-shared-sidebar .pwm-header,body.pwmax-shared-sidebar .tracker-app .topbar,body.pwmax-shared-sidebar .books-app .top,body.pwmax-shared-sidebar .app .top{padding-left:56px!important}
}
`;
