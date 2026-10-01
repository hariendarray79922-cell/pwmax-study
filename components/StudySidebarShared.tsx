"use client";

import { useState } from "react";
import StudySidebar from "./StudySidebar";

export default function StudySidebarShared() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <style>{CSS}</style>
      <StudySidebar open={open} onClose={() => setOpen(false)} />
      <button className="ss-mobile-button" type="button" aria-label="Open navigation" onClick={() => setOpen(true)}>☰</button>
      <div className="ss-spacer" aria-hidden="true" />
    </>
  );
}

const CSS = `
.ss-spacer{width:256px;min-width:256px;min-height:1px}
.ss-mobile-button{display:none}
@media(max-width:1279px){
 .ss-spacer{display:none}
 .ss-mobile-button{
   display:grid;place-items:center;position:fixed;left:10px;top:10px;z-index:380;
   width:36px;height:36px;border:1px solid #e2e8f0;border-radius:10px;
   background:#fff;color:#0f172a;box-shadow:0 3px 12px rgba(15,23,42,.08)
 }
 html[data-pw-theme="dark"] .ss-mobile-button{background:#111827;border-color:#334155;color:#f8fafc}
}
`;
