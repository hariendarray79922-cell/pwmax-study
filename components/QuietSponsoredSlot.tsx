"use client";

import { useEffect, useRef, useState } from "react";

type Placement = "batches" | "contact" | "donate";

/**
 * One optional, clearly labelled sponsor placement on non-learning pages.
 * Nothing loads from an ad network unless the admin's public switch is ON
 * and the slot approaches the viewport. Third-party scripts stay in an
 * isolated cross-origin iframe. No forced clicks or intrusive new windows.
 */
export default function QuietSponsoredSlot({ placement }: { placement: Placement }) {
  const holder = useRef<HTMLElement | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/access-config", {
          credentials: "omit", cache: "no-cache", signal: controller.signal
        });
        if (!response.ok) return;
        const config = await response.json();
        if (!controller.signal.aborted) setEnabled(config?.ads?.enabled === true);
      } catch {
        // Never hold up navigation, batch discovery or support when ads fail.
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!enabled || !holder.current) return;
    const node = holder.current;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "320px 0px", threshold: 0.01 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const query = window.matchMedia("(max-width: 640px)");
    const update = () => { setMobile(query.matches); setFallback(false); setFailed(false); };
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, [enabled]);

  if (!enabled || failed) return null;

  const format = mobile ? "mobile" : "banner";
  const file = `ad-${format}.html`;
  const asset = fallback
    ? `https://ads.studyelite.shop/${file}`
    : `https://stage-data.pwmax.live/v1/studyelite-ads/${file}`;
  const height = mobile ? 50 : 250;

  return (
    <aside
      ref={holder}
      data-quiet-sponsor={placement}
      aria-label="Sponsored advertisement"
      style={{
        display: "flex", flexDirection: "column", alignItems: "center",
        gap: 8, width: "100%", maxWidth: "100%", margin: "20px auto",
        padding: "12px 10px", border: "1px solid var(--pwm-border, var(--border, #dbe5f1))",
        borderRadius: 14, background: "var(--pwm-surface, var(--panel, #fff))",
        color: "var(--pwm-text, var(--text, #334155))",
        boxSizing: "border-box"
      }}
    >
      <span style={{ fontSize: 10, fontWeight: 750, letterSpacing: "0.11em", opacity: 0.7 }}>
        SPONSORED · OPTIONAL
      </span>
      {visible ? (
        <iframe
          key={format}
          title="Sponsored advertisement"
          src={asset}
          loading="lazy"
          width={mobile ? 320 : 300}
          height={height}
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin"
          onError={() => { if (fallback) setFailed(true); else setFallback(true); }}
          style={{ width: mobile ? "min(320px, 100%)" : "min(300px, 100%)",
            maxWidth: "100%", height, border: 0, display: "block", overflow: "hidden" }}
        />
      ) : (
        <div aria-hidden="true" style={{ width: "min(300px, 100%)", height, maxWidth: "100%" }} />
      )}
    </aside>
  );
}
