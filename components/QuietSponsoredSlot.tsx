"use client";

import { useEffect, useRef, useState } from "react";

type Placement = "batches" | "contact" | "donate";
type AgeBand = "adult" | "minor" | null;
type Variant = "single" | "slider";

const AGE_KEY = "pwmax:optional-sponsor-age-band:v1";
const AGE_EVENT = "pwmax:sponsor-age-updated";
const AGE_TTL = 30 * 24 * 60 * 60 * 1000;
const VPS_BASE = "https://stage-data.pwmax.live/v1/studyelite-ads/";
const FALLBACK_BASE = "https://ads.studyelite.shop/";

function readAgeBand(): AgeBand {
  try {
    const stored = JSON.parse(window.localStorage.getItem(AGE_KEY) || "null");
    if (
      (stored?.band === "adult" || stored?.band === "minor") &&
      Number.isFinite(stored.savedAt) &&
      stored.savedAt > 0 &&
      Date.now() - stored.savedAt < AGE_TTL
    ) return stored.band;
  } catch {}
  return null;
}

/** Age is self-declared, not identity verified. No ad network is requested
 * until the visitor opts in as an adult and the public admin switch is on.
 * An under-18 visitor keeps ordinary study, batch and support access.
 */
export default function QuietSponsoredSlot({
  placement,
  variant = "single",
}: {
  placement: Placement;
  variant?: Variant;
}) {
  const holder = useRef<HTMLElement | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [ageBand, setAgeBand] = useState<AgeBand>(null);
  const [visible, setVisible] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [slide, setSlide] = useState(0);
  const isSlider = variant === "slider" && placement === "batches";

  useEffect(() => {
    const update = () => setAgeBand(readAgeBand());
    update();
    window.addEventListener("storage", update);
    window.addEventListener(AGE_EVENT, update);
    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener(AGE_EVENT, update);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/access-config", {
          credentials: "omit",
          cache: "no-cache",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const config = await response.json();
        if (!controller.signal.aborted) setEnabled(config?.ads?.enabled === true);
      } catch {
        // Fail closed for ads. Batch discovery and support must keep working.
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!enabled || ageBand !== "adult" || !holder.current) return;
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
  }, [enabled, ageBand]);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)");
    const update = () => {
      setMobile(query.matches);
      setFallback(false);
      setFailed(false);
    };
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  function chooseAge(band: Exclude<AgeBand, null>) {
    try {
      window.localStorage.setItem(AGE_KEY, JSON.stringify({ band, savedAt: Date.now() }));
      window.dispatchEvent(new Event(AGE_EVENT));
    } catch {
      setAgeBand(band);
    }
    setAgeBand(band);
    setVisible(false);
    setSlide(0);
    setFailed(false);
    setFallback(false);
    setHidden(false);
  }

  function changeAge() {
    try {
      window.localStorage.removeItem(AGE_KEY);
      window.dispatchEvent(new Event(AGE_EVENT));
    } catch {}
    setAgeBand(null);
    setVisible(false);
    setHidden(false);
  }

  function changeSlide(next: number) {
    setSlide((next + 2) % 2);
    setFallback(false);
    setFailed(false);
  }

  if (!enabled || hidden) return null;

  const slides = [
    { label: "Display banner", format: mobile ? "mobile" : "banner" },
    { label: "Native sponsor", format: "native" },
  ];
  const selected = isSlider ? slides[slide] : slides[0];
  const format = selected.format;
  const width = format === "native" ? 720 : format === "mobile" ? 320 : 300;
  const height = format === "native" ? 320 : format === "mobile" ? 50 : 250;
  const file = "ad-" + format + ".html";
  const asset = (fallback ? FALLBACK_BASE : VPS_BASE) + file;
  const outline = "1px solid var(--pwm-border, var(--border, #dbe5f1))";
  const buttonStyle = {
    border: outline, borderRadius: 9, background: "transparent",
    color: "inherit", padding: "7px 11px", cursor: "pointer", fontSize: 12,
    fontWeight: 700 as const,
  };

  return (
    <aside
      ref={holder}
      data-quiet-sponsor={placement}
      data-sponsor-variant={isSlider ? "slider" : "single"}
      aria-label="Optional sponsored content"
      style={{
        display: "flex", flexDirection: "column", alignItems: "center",
        gap: 10, width: "100%", maxWidth: "100%", margin: "18px auto",
        padding: "14px 12px", border: outline, borderRadius: 14,
        background: "var(--pwm-surface, var(--panel, #fff))",
        color: "var(--pwm-text, var(--text, #334155))",
        boxSizing: "border-box",
      }}
    >
      <div style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <span style={{ fontSize: 11, letterSpacing: ".08em", fontWeight: 800 }}>
          SPONSORED · OPTIONAL
        </span>
        {ageBand !== null ? (
          <button type="button" onClick={changeAge} style={{ ...buttonStyle, fontSize: 10 }}>
            Change age choice
          </button>
        ) : null}
      </div>
      {ageBand === null ? (
        <div data-ad-age-check="pending" style={{ textAlign: "center", width: "100%", maxWidth: 460 }}>
          <strong style={{ display: "block", marginBottom: 6, fontSize: 15 }}>Optional ads: age check</strong>
          <p style={{ margin: "0 0 12px", fontSize: 12, lineHeight: 1.6 }}>
            Are you 18 or older? Choose once to control optional sponsor ads. Study access does not depend on your choice.
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
            <button type="button" onClick={() => chooseAge("adult")} style={buttonStyle}>I am 18 or older</button>
            <button type="button" onClick={() => chooseAge("minor")} style={buttonStyle}>Under 18</button>
          </div>
        </div>
      ) : ageBand === "minor" ? (
        <p data-ad-age-check="minor" style={{ margin: 0, fontSize: 12, textAlign: "center" }}>
          Optional third-party ads are hidden for under-18 visitors. You can continue studying normally.
        </p>
      ) : (
        <div data-ad-age-check="adult" style={{ width: "100%", display: "grid", justifyItems: "center", gap: 12 }}>
          {isSlider ? (
            <div
              aria-label="Sponsored banner slider"
              aria-roledescription="carousel"
              style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center", gap: 8 }}
            >
              <button type="button" aria-label="Previous sponsor" onClick={() => changeSlide(slide - 1)} style={buttonStyle}>‹</button>
              <span style={{ fontSize: 12, fontWeight: 800 }} aria-live="polite">
                {selected.label} · {slide + 1} / {slides.length}
              </span>
              <button type="button" aria-label="Next sponsor" onClick={() => changeSlide(slide + 1)} style={buttonStyle}>›</button>
            </div>
          ) : null}
          {!failed && visible ? (
            <iframe
              key={format + (fallback ? "-fallback" : "-vps")}
              title={"Sponsored " + selected.label}
              src={asset}
              loading="lazy"
              width={width}
              height={height}
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin"
              onError={() => { if (fallback) setFailed(true); else setFallback(true); }}
              style={{
                width: "min(" + width + "px, 100%)", maxWidth: "100%", height,
                border: 0, display: "block", overflow: "hidden",
              }}
            />
          ) : !failed ? (
            <div aria-hidden="true" style={{ width: "min(" + width + "px, 100%)", maxWidth: "100%", height }} />
          ) : (
            <p style={{ fontSize: 12 }}>Sponsor is temporarily unavailable.</p>
          )}
          {isSlider ? (
            <div style={{ display: "flex", gap: 9, alignItems: "center" }}>
              {slides.map((item, index) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => changeSlide(index)}
                  aria-label={"Show " + item.label}
                  aria-current={slide === index ? "true" : undefined}
                  style={{
                    border: 0, cursor: "pointer", borderRadius: 20,
                    width: slide === index ? 25 : 10, height: 7,
                    background: slide === index ? "#4f46e5" : "#a0aec0",
                  }}
                />
              ))}
            </div>
          ) : null}
          <span style={{ fontSize: 10, opacity: 0.75, textAlign: "center" }}>
            Ads are optional. No ad clicks are required to open batches or access support.
          </span>
          <button type="button" onClick={() => setHidden(true)} style={{ ...buttonStyle, fontSize: 11 }}>
            Hide this sponsor
          </button>
        </div>
      )}
    </aside>
  );
}
