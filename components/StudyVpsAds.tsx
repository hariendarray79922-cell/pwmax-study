"use client";

import { useEffect, useRef, useState } from "react";

// Secondary, non-intrusive sponsored placements only on /study.
// StudyElite's server-side 24-hour access flow remains the main monetization path.
// Public ad HTML is delivered via VPS + cloudflared + scoped Cloudflare CDN cache.
const BASE = "https://stage-data.pwmax.live/v1/study-ads";
const DISMISSED_KEY = "pwmax:study-sponsors-dismissed:v1";
type SlotName = "banner-top" | "banner-inline" | "native-one" | "native-two" | "mobile";
const SLOTS: Record<"inline" | "footer", SlotName[]> = {
  inline: ["banner-top", "native-one"],
  footer: ["banner-inline", "native-two", "mobile"],
};

let lastConfig: { enabled: boolean; expires: number } | null = null;
let pendingConfig: Promise<boolean> | null = null;

async function adsEnabled(): Promise<boolean> {
  if (lastConfig && Date.now() < lastConfig.expires) return lastConfig.enabled;
  if (pendingConfig) return pendingConfig;
  pendingConfig = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      try {
        const response = await fetch(BASE + "/config.json", {
          credentials: "omit", signal: controller.signal, cache: "default",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) return false;
        const data = await response.json();
        // Five independent VPS ad documents. Count only genuine visible loads, never synthetic impressions.
        const enabled = data?.enabled === true && data?.placements === 5;
        lastConfig = { enabled, expires: Date.now() + (enabled ? 60_000 : 20_000) };
        return enabled;
      } finally { clearTimeout(timeout); }
    } catch {
      lastConfig = { enabled: false, expires: Date.now() + 15_000 };
      return false; // Never delay or block study on ad outages.
    }
  })();
  try { return await pendingConfig; }
  finally { pendingConfig = null; }
}

function AdSlot({ name }: { name: SlotName }) {
  const area = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [near, setNear] = useState(false);
  const isBanner = name === "banner-top" || name === "banner-inline";
  const isMobile = name === "mobile";
  const initialHeight = isMobile ? 86 : isBanner ? 282 : 290;

  useEffect(() => {
    const target = area.current;
    if (!target) return;
    if (!("IntersectionObserver" in window)) { setNear(true); return; }
    // Request ad HTML only when a real user scrolls near the visible placement.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(entry => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "100px 0px", threshold: 0.1 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (name !== "native-one" && name !== "native-two") return;
    function receive(event: MessageEvent) {
      if (event.origin !== "https://stage-data.pwmax.live") return;
      if (event.source !== frame.current?.contentWindow) return;
      if (event.data?.type !== "pwmax-study-ad-size") return;
      const height = Number(event.data?.height);
      if (Number.isFinite(height) && height >= 100 && height <= 600 && frame.current) {
        frame.current.style.height = height + "px";
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [name]);

  return (
    <aside ref={area} className={"study-sponsor-slot" + (isMobile ? " compact" : "")} aria-label="Sponsored advertisement">
      <span className="study-sponsor-label">SPONSORED</span>
      {near && (
        <iframe
          ref={frame}
          title={"Advertisement - " + name}
          src={BASE + "/" + name + ".html?v=1"}
          loading="lazy"
          width={isMobile ? 320 : isBanner ? 300 : 720}
          height={isMobile ? 50 : isBanner ? 250 : 240}
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="strict-origin-when-cross-origin"
          scrolling="no"
        />
      )}
      <style jsx>{`
        .study-sponsor-slot{
          display:flex;flex-direction:column;align-items:center;gap:8px;
          min-width:0;max-width:360px;width:100%;min-height:${initialHeight}px;
          padding:12px;border:1px solid var(--border,#d9e5f4);border-radius:12px;
          background:var(--panel,#fff);overflow:hidden;
        }
        .study-sponsor-label{
          color:var(--muted,#64748b);font-size:10px;font-weight:750;
          letter-spacing:.09em;line-height:1;
        }
        .study-sponsor-slot.compact{min-height:86px;justify-content:center}
        iframe{display:block;width:${isMobile ? "min(100%, 320px)" : isBanner ? "min(100%, 300px)" : "100%"};max-width:100%;border:0;overflow:hidden;flex:none}
      `}</style>
    </aside>
  );
}

export default function StudyVpsAds({ area }: { area: "inline" | "footer" }) {
  const [enabled, setEnabled] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    try { if (sessionStorage.getItem(DISMISSED_KEY) === "1") { setDismissed(true); return; } }
    catch { /* Private mode may restrict storage; advertising remains optional. */ }
    void adsEnabled().then(value => { if (active) setEnabled(value); });
    return () => { active = false; };
  }, []);

  function hideAll() {
    try { sessionStorage.setItem(DISMISSED_KEY, "1"); } catch {}
    // Other StudyVpsAds instances in this tab receive a local event.
    setDismissed(true);
    window.dispatchEvent(new Event("pwmax:study-ads-hidden"));
  }
  useEffect(() => {
    const hide = () => setDismissed(true);
    window.addEventListener("pwmax:study-ads-hidden", hide);
    return () => window.removeEventListener("pwmax:study-ads-hidden", hide);
  }, []);
  if (!enabled || dismissed) return null;

  return (
    <section className="study-secondary-sponsor" aria-label="Optional sponsored content">
      <div className="study-sponsor-header">
        <span>Sponsored content</span>
        <button type="button" onClick={hideAll} aria-label="Hide Study page ads for this tab">Hide for this tab</button>
      </div>
      <div className="study-sponsor-grid">
        {SLOTS[area].map((slot) => <AdSlot key={slot} name={slot} />)}
      </div>
      <style jsx>{`
        .study-secondary-sponsor{max-width:100%;margin:16px 0 22px}
        .study-sponsor-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start;justify-items:center}
        @media(max-width:700px){.study-sponsor-grid{grid-template-columns:minmax(0,1fr);gap:10px}}
        .study-sponsor-header{display:flex;justify-content:space-between;align-items:center;
          gap:10px;margin:0 2px 7px;color:var(--muted,#64748b);font-size:10px}
        button{background:transparent;border:0;color:var(--muted,#64748b);
          cursor:pointer;font:inherit;text-decoration:underline;text-underline-offset:2px}
        button:hover,button:focus-visible{color:var(--text,#111827)}
      `}</style>
    </section>
  );
}
