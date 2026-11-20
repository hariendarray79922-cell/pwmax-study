"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const LOGO_URL = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";
const TELEGRAM = "https://t.me/pw_max";

type NavKey = "study" | "tracker" | "batches" | "mybatches" | "telegram" | "donate" | "books" | "tests" | "contact";

const items: Array<{href:string;label:string;icon:NavKey;external?:boolean}> = [
  { href:"/study", label:"Study", icon:"study" },
  { href:"/study/batches", label:"Batches", icon:"batches" },
  { href:"/study/mybatches", label:"My Batches", icon:"mybatches" },
  { href:TELEGRAM, label:"Join Telegram", icon:"telegram", external:true },
  { href:"/study/donate-batch", label:"Donate Batch", icon:"donate" },
  { href:"/contact", label:"Contact Us", icon:"contact" },
];

function activeNavKey(path:string):NavKey|""{
  const clean=String(path||"").split("?")[0].replace(/\/+$/,"")||"/";

  // Digital-book listing + chapter reader are a top-level Digital Books
  // destination even though their physical route lives below /study/batches.
  // Resolve this first so Batches and Digital Books can never be active together.
  if(clean==="/study/books" || clean.includes("/digital-books/")) return "books";

  if(clean==="/study") return "study";
  if(clean==="/tracker") return "tracker";
  if(clean==="/study/mybatches") return "mybatches";
  if(clean==="/study/donate-batch") return "donate";
  if(clean==="/study/test-series" || clean.startsWith("/study/tests/")) return "tests";
  if(clean==="/contact") return "contact";
  if(clean==="/study/batches" || clean.startsWith("/study/batches/")) return "batches";
  return "";
}

export default function StudySidebar({open,onClose}:{open:boolean;onClose:()=>void}){
  const path=usePathname() || "/study";
  const activeKey=activeNavKey(path);
  const previousPath = useRef(path);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (previousPath.current !== path) {
      previousPath.current = path;
      onClose();
    }
  }, [path, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    const mobile = window.matchMedia("(max-width: 900px)").matches;
    const oldOverflow = document.body.style.overflow;
    if (mobile) {
      document.body.style.overflow = "hidden";
      closeRef.current?.focus();
    }
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (mobile) document.body.style.overflow = oldOverflow;
    };
  }, [open, onClose]);

  return <>
    <style>{CSS}</style>
    <button type="button" aria-label="Close navigation" className={open?"pws-overlay show":"pws-overlay"} onClick={onClose}/>
    <aside className={open?"pws-side open":"pws-side"}>
      <div className="pws-brand">
        <img src={LOGO_URL} alt="PW MAX" onError={(e)=>{const img=e.currentTarget;if(!img.dataset.fallback){img.dataset.fallback="1";img.src="/logo.png";}}}/>
        <span>PW MAX</span>
        <span className="pws-cap">🎓</span>
        <button type="button" ref={closeRef} className="pws-close" onClick={onClose} aria-label="Close sidebar">×</button>
      </div>
      <nav className="pws-nav">
        {items.map((item)=>{
          const active=!item.external && item.icon===activeKey;
          const body=<><span className="pws-icon"><NavIcon type={item.icon}/></span><span>{item.label}</span></>;
          return item.external
            ? <a key={item.label} href={item.href} target="_blank" rel="noopener noreferrer" onClick={onClose}>{body}</a>
            : <Link
                key={item.label}
                href={item.href}
                prefetch={false}
                className={active?"active":""}
                aria-current={active?"page":undefined}
                data-nav-key={item.icon}
                onClick={onClose}
              >{body}</Link>;
        })}
      </nav>
    </aside>
  </>;
}

function NavIcon({type}:{type:NavKey}){
  const common={width:19,height:19,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.9,strokeLinecap:"round" as const,strokeLinejoin:"round" as const,"aria-hidden":true};
  if(type==="study") return <svg {...common}><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></svg>;
  if(type==="tracker") return <svg {...common}><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/><path d="m4 6 4-3 4 3 4-3 4 3"/></svg>;
  if(type==="batches") return <svg {...common}><path d="M2 3h20M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/></svg>;
  if(type==="mybatches") return <svg {...common}><path d="M21.4 9.1 12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8Z"/><path d="M22 10v6M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5"/></svg>;
  if(type==="telegram") return <svg {...common}><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>;
  if(type==="donate") return <svg {...common}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21.3l7.8-7.8 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/></svg>;
  if(type==="books") return <svg {...common}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5z"/><path d="M4 6v13.5M8 8h8M8 12h6"/></svg>;
  if(type==="tests") return <svg {...common}><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M9 11l2 2 4-4"/></svg>;
  return <svg {...common}><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M9 5V3h6v2M8 16c.7-1.5 2-2.3 4-2.3s3.3.8 4 2.3"/><circle cx="12" cy="10" r="2"/></svg>;
}

const CSS=`
.pws-side{
 width:256px;min-width:256px;max-width:256px;height:100dvh;
 position:sticky;top:0;flex:0 0 256px;
 background:#fff;color:#0f172a;
 border-right:1px solid #d9e5f4;
 box-shadow:none;z-index:400;
 font-family:Inter,Arial,system-ui,sans-serif
}
.pws-brand{
 height:74px;display:flex;align-items:center;gap:10px;
 padding:0 24px;border-bottom:1px solid #d9e5f4;
 font-size:16px;font-weight:900;letter-spacing:.02em
}
.pws-brand img{
 width:40px;height:40px;border-radius:50%;object-fit:cover;
 background:#f1f5f9;box-shadow:0 5px 18px rgba(37,99,235,.14)
}
.pws-brand>span:nth-child(2){flex:1}.pws-cap{font-size:17px}
.pws-nav{padding:16px 7px;display:flex;flex-direction:column;gap:4px}
.pws-nav a{
 min-height:46px;display:flex;align-items:center;gap:12px;
 padding:13px 16px;border-radius:6px;
 color:#0f172a;text-decoration:none;font-size:14px;font-weight:500;
 transition:.15s
}
.pws-nav a:hover{background:rgba(37,99,235,.08)}
.pws-nav a.active{
 background:linear-gradient(100deg,#2563eb,#1d4ed8);
 color:#fff;box-shadow:0 9px 22px rgba(37,99,235,.18)
}
.pws-nav a:not(.active){
 box-shadow:none
}
.pws-icon{width:20px;height:20px;display:grid;place-items:center;flex:0 0 20px}
/* Shared PDF controls in Study and batch schedule attachment panels. */
.attachment-item:has(> .study-attachment-actions){
 grid-template-columns:22px minmax(0,1fr) 80px!important;
}
.study-attachment-actions{
 display:flex;align-items:center;justify-content:flex-end;gap:4px;
 min-width:76px;grid-column:3;justify-self:end
}
.study-attachment-actions button{
 display:grid;place-items:center;width:34px;height:34px;
 border:1px solid #cbd5e1;border-radius:7px;
 background:var(--panel,#fff);color:var(--text,#0f172a);
 cursor:pointer;padding:0
}
.study-attachment-actions .study-attachment-save{
 background:#101827;border-color:#101827;color:#fff
}
.study-attachment-actions button:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
html[data-pw-theme="dark"] .study-attachment-actions button{
 background:#1e293b;color:#f8fafc;border-color:#475569
}
html[data-pw-theme="dark"] .study-attachment-actions .study-attachment-save{
 background:#2563eb;border-color:#2563eb;color:#fff
}
.pws-overlay{display:none}
.pws-close{display:none;border:0;background:transparent;color:inherit;cursor:pointer}
.pws-side nav a:focus-visible,.pws-close:focus-visible{outline:2px solid #2563eb;outline-offset:2px}

html[data-pw-theme="dark"] .pws-side{
 background:#111827;color:#f8fafc;border-right-color:#2b3a52
}
html[data-pw-theme="dark"] .pws-brand{border-bottom-color:#2b3a52}
html[data-pw-theme="dark"] .pws-nav a{color:#f8fafc}
html[data-pw-theme="dark"] .pws-nav a:hover{background:#1e293b}

/* Every Study sub-page starts at the same 16px content gap as /study. */
@media(min-width:901px){
 .pws-side + .main,
 .pws-side + .pw-main{
   margin-left:0!important;
   padding-left:0!important;
 }
 .pws-side + .main > .content{
   padding-left:16px!important;
   padding-right:16px!important;
 }
 .pws-side + .pw-main .pw-wrap{
   padding-left:16px!important;
   padding-right:16px!important;
 }
}

@media(max-width:900px){
 .pws-side{
   position:fixed;left:0;top:0;
   width:256px;min-width:256px;max-width:256px;
   transform:translateX(-105%);
   transition:transform .2s ease;
   box-shadow:20px 0 48px rgba(15,23,42,.22)
 }
 .pws-side.open{transform:translateX(0)}
 .pws-close{display:grid;place-items:center;width:34px;height:34px;margin-left:2px;flex:0 0 34px;border-radius:8px;font-size:27px;line-height:1}
 .pws-brand{padding-right:12px}
 .pws-cap{display:none}
 .pws-overlay.show{
   display:block;position:fixed;inset:0;z-index:390;
   border:0;background:rgba(15,23,42,.42)
 }
}
`;
