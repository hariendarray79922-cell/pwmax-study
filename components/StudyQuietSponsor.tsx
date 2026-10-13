"use client";

import {useEffect, useRef, useState} from "react";
import css from "./StudyQuietSponsor.module.css";

const VPS_ORIGIN = "https://stage-data.pwmax.live";
const FALLBACK_ORIGIN = "https://ads.studyelite.shop";
type Delivery = "vps" | "fallback" | "unavailable";
type AdFormat = "banner" | "mobile";

/**
 * One opt-in, lazy, non-sticky sponsor after Study's class list.
 * Study never requires an ad interaction for lectures, tests or access.
 */
export default function StudyQuietSponsor() {
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [format, setFormat] = useState<AdFormat>("banner");
  const [delivery, setDelivery] = useState<Delivery>("vps");
  const [ready, setReady] = useState(false);
  const areaRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  // Admin controls delivery. Failure is invisible: learning always works.
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/access-config", {
          credentials: "omit", cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) return;
        const settings = await response.json();
        if (!controller.signal.aborted) {
          setFormat(window.matchMedia("(max-width: 640px)").matches ? "mobile" : "banner");
          setEnabled(settings?.ads?.enabled === true);
        }
      } catch {
        // Network and admin configuration errors never block studying.
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!enabled || !areaRef.current) return;
    const begin = () => setVisible(true);
    if (!("IntersectionObserver" in window)) {
      begin();
      return;
    }
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        watcher.disconnect();
        begin();
      }
    }, {rootMargin: "80px 0px", threshold: 0});
    watcher.observe(areaRef.current);
    return () => watcher.disconnect();
  }, [enabled]);

  // Both iframe identity and sender origin must agree; iframe load alone
  // cannot prove successful delivery because 404 pages also fire load.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const expected = delivery === "vps" ? VPS_ORIGIN : FALLBACK_ORIGIN;
      if (event.origin !== expected || event.source !== frameRef.current?.contentWindow) return;
      if (event.data?.type === "se-ad-ready") setReady(true);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [delivery]);

  useEffect(() => {
    if (!enabled || !visible || ready || delivery === "unavailable") return;
    const timeout = window.setTimeout(() => {
      if (delivery === "vps") {
        setDelivery("fallback");
      } else {
        setDelivery("unavailable");
      }
    }, 10000);
    return () => window.clearTimeout(timeout);
  }, [enabled, visible, delivery, ready]);

  if (!enabled || delivery === "unavailable") return null;
  const asset = format === "mobile" ? "ad-mobile.html" : "ad-banner.html";
  const src = delivery === "vps"
    ? `${VPS_ORIGIN}/v1/studyelite-ads/${asset}`
    : `${FALLBACK_ORIGIN}/${asset}`;

  return (
    <aside ref={areaRef} className={css.area} aria-label="Optional sponsored advertisement"
      data-study-sponsor="one-quiet-slot" data-ad-delivery={delivery}>
      <div className={css.meta}><span>SPONSORED</span><span>Optional partner message · Study access stays free</span></div>
      <div className={css.frameHolder} style={{minHeight: format === "mobile" ? 50 : 250}}>
        {visible ? (
          <iframe key={src} ref={frameRef} src={src} title="Sponsored advertisement"
            className={format === "mobile" ? css.mobile : css.desktop}
            width={format === "mobile" ? 320 : 300} height={format === "mobile" ? 50 : 250}
            loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin"
            onLoad={() => {
              // Probe trusted documents, but never mark a 404 as a loaded ad.
              const origin = delivery === "vps" ? VPS_ORIGIN : FALLBACK_ORIGIN;
              frameRef.current?.contentWindow?.postMessage({type: "se-ad-probe"}, origin);
            }}
          />
        ) : null}
      </div>
    </aside>
  );
}
