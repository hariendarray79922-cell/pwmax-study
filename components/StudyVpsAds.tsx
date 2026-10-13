"use client";

import { useEffect, useRef, useState } from "react";

// Static ad documents live behind the existing VPS + cloudflared gateway.
// StudyElite access/auth and PW MAX /api/* routes are never used for ad delivery.
const BASE = "https://stage-data.pwmax.live/v1/study-ads";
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
  const isBanner = name.startsWith("banner-");
  const isMobile = name === "mobile";
  const initialHeight = isMobile ? 72 : isBanner ? 272 : 270;

  useEffect(() => {
    const target = area.current;
    if (!target) return;
    if (!("IntersectionObserver" in window)) { setNear(true); return; }
    // Load only when within view: no hidden or synthetic ad loads.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "250px 0px", threshold: 0.01 }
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
    <aside ref={area} className={"study-vps-ad-slot " + (isMobile ? "compact" : "")} aria-label="Sponsored advertisement">
      <span className="study-vps-ad-label">SPONSORED</span>
      {near ? (
        <iframe
          ref={frame}
          title={"Advertisement - " + name}
          src={BASE + "/" + name + ".html?v=1"}
          loading="lazy"
          width={isMobile ? 320 : isBanner ? 300 : 720}
          height={initialHeight - 22}
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="strict-origin-when-cross-origin"
          scrolling="no"
        />
      ) : null}
      <style jsx>{`
        .study-vps-ad-slot{width:100%;max-width:100%;min-width:0;
          min-height:${initialHeight}px;padding:10px;background:var(--panel,#fff);
          border:1px solid var(--border,#d9e5f4);border-radius:10px;
          display:flex;align-items:center;flex-direction:column;gap:7px;
          overflow:hidden}
        .study-vps-ad-slot.compact{min-height:72px}
        .study-vps-ad-label{font-size:9px;font-weight:750;letter-spacing:.09em;
          color:var(--muted,#64748b);line-height:1}
        iframe{display:block;border:0;max-width:100%;background:transparent;
          overflow:hidden;flex:none}
      `}</style>
    </aside>
  );
}

export default function StudyVpsAds({ area }: { area: "inline" | "footer" }) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    void adsEnabled().then((value) => { if (active) setEnabled(value); });
    return () => { active = false; };
  }, []);
  if (!enabled) return null;
  return (
    <section className="study-vps-ads" aria-label="Sponsored content">
      {SLOTS[area].map((slot) => <AdSlot key={slot} name={slot} />)}
      <style jsx>{`
        .study-vps-ads{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
          gap:14px;margin-top:20px}
        @media(max-width:760px){.study-vps-ads{grid-template-columns:minmax(0,1fr)}}
      `}</style>
    </section>
  );
}
