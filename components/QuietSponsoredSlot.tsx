"use client";

import { useEffect, useRef, useState } from "react";
import { approvedSponsorFrame, type ApprovedFormat } from "./approvedSponsorFrame";

type Placement = "batches" | "contact" | "donate";
type AgeBand = "adult" | "minor" | null;
type Variant = "single" | "slider" | "gallery";
type Format = "banner" | "mobile" | "native" | "social" | "house";
type Slide = { label: string; format: Format };

const AGE_KEY = "pwmax:optional-sponsor-age-band:v1";
const AGE_EVENT = "pwmax:sponsor-age-updated";
const AGE_TTL = 30 * 24 * 60 * 60 * 1000;
const VPS_BASE = "https://stage-data.pwmax.live/v1/studyelite-ads/";
const FALLBACK_BASE = "https://ads.studyelite.shop/";
const SLIDE_INTERVAL_MS = 1000;

// Four real ad document formats exist. Fifth is an explicitly labelled
// first-party resource, NOT a fifth paid ad or a fabricated impression.
const BATCH_SLIDES: Slide[] = [
  { label: "Display banner", format: "banner" },
  { label: "Native sponsor", format: "native" },
  { label: "Mobile banner", format: "mobile" },
  { label: "Social sponsor", format: "social" },
  { label: "StudyElite resource", format: "house" },
];

// Five separate, user-visible ad opportunities. These do not guarantee
// five paid impressions: the ad provider decides fill and valid counts.
// The final native unit is a second placement, never an automatic refresh.
const CONTACT_DONATE_SLIDES: Slide[] = [
  { label: "Desktop sponsor", format: "banner" },
  { label: "Native sponsor", format: "native" },
  { label: "Mobile sponsor", format: "mobile" },
  { label: "Social sponsor", format: "social" },
  { label: "Additional native placement", format: "native" },
];

function readAgeBand(): AgeBand {
  try {
    const stored = JSON.parse(window.localStorage.getItem(AGE_KEY) || "null");
    if (
      (stored?.band === "adult" || stored?.band === "minor") &&
      Number.isFinite(stored.savedAt) && stored.savedAt > 0 &&
      Date.now() - stored.savedAt < AGE_TTL
    ) return stored.band;
  } catch {}
  return null;
}

/** Self-declared age gate, not identity verification. Under-18 users
 * access every batch, contact and donation feature without ad requests. */
export default function QuietSponsoredSlot({
  placement, variant = "single",
}: {
  placement: Placement;
  variant?: Variant;
}) {
  const holder = useRef<HTMLElement | null>(null);
  const pauseUntil = useRef(0);
  const [ageBand, setAgeBand] = useState<AgeBand>(null);
  const [visible, setVisible] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [slide, setSlide] = useState(0);
  const [mountedSlides, setMountedSlides] = useState<number[]>([]);
  const [sourceBySlide, setSourceBySlide] = useState<Record<number, "direct" | "vps" | "worker">>({});
  const [failedBySlide, setFailedBySlide] = useState<Record<number, boolean>>({});
  const isSlider = variant === "slider" && placement === "batches";
  const isGallery = variant === "gallery" && (placement === "contact" || placement === "donate");
  const slides = isGallery ? CONTACT_DONATE_SLIDES : isSlider ? BATCH_SLIDES : BATCH_SLIDES.slice(0, 1);
  const selected = slides[isSlider ? slide : 0];

  useEffect(() => {
    const syncAge = () => setAgeBand(readAgeBand());
    syncAge();
    window.addEventListener("storage", syncAge);
    window.addEventListener(AGE_EVENT, syncAge);
    return () => {
      window.removeEventListener("storage", syncAge);
      window.removeEventListener(AGE_EVENT, syncAge);
    };
  }, []);

  // These placements are independent of the Study access/ads switch.
  // They never block Study, Batches, Contact or Donate, and only request
  // third-party ad content after an explicit 18+ choice and visibility.

  useEffect(() => {
    if (ageBand !== "adult" || hidden || !holder.current) return;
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
  }, [ageBand, hidden]);

  // Mount each iframe ONCE when that slide first becomes visible.
  // Keeping it mounted across rotations avoids ad refresh / fake impressions.
  useEffect(() => {
    if (isGallery || ageBand !== "adult" || !visible || hidden) return;
    const index = isSlider ? slide : 0;
    setMountedSlides(previous => previous.includes(index) ? previous : [...previous, index]);
  }, [ageBand, visible, hidden, isSlider, isGallery, slide]);

  // Gallery ads load at most once, only when their OWN visible position
  // approaches the viewport. Off-screen iframes are not preloaded to
  // manufacture impressions.
  useEffect(() => {
    if (!isGallery || ageBand !== "adult" || hidden || !holder.current) return;
    const nodes = Array.from(holder.current.querySelectorAll<HTMLElement>("[data-sponsor-slide]"));
    if (!nodes.length) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      const indexes = entries
        .filter(entry => entry.isIntersecting)
        .map(entry => Number((entry.target as HTMLElement).dataset.sponsorSlide) - 1)
        .filter(index => Number.isInteger(index) && index >= 0 && index < CONTACT_DONATE_SLIDES.length);
      if (indexes.length) setMountedSlides(previous => Array.from(new Set([...previous, ...indexes])));
    }, { rootMargin: "80px 0px", threshold: 0.1 });
    nodes.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [ageBand, hidden, isGallery]);

  useEffect(() => {
    if (!isSlider || ageBand !== "adult" || hidden || !visible) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible" || Date.now() < pauseUntil.current) return;
      if (holder.current?.matches(":focus-within")) return;
      if (window.matchMedia("(hover: hover)").matches && holder.current?.matches(":hover")) return;
      setSlide(previous => (previous + 1) % BATCH_SLIDES.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [isSlider, ageBand, hidden, visible]);

  function chooseAge(band: Exclude<AgeBand, null>) {
    try {
      window.localStorage.setItem(AGE_KEY, JSON.stringify({ band, savedAt: Date.now() }));
      window.dispatchEvent(new Event(AGE_EVENT));
    } catch {}
    setAgeBand(band);
    setHidden(false);
    setVisible(false);
    setSlide(0);
    setMountedSlides([]);
    setSourceBySlide({});
    setFailedBySlide({});
  }

  function changeAge() {
    try {
      window.localStorage.removeItem(AGE_KEY);
      window.dispatchEvent(new Event(AGE_EVENT));
    } catch {}
    setAgeBand(null);
    setVisible(false);
    setMountedSlides([]);
    setHidden(false);
  }

  function changeSlide(next: number) {
    setSlide((next + BATCH_SLIDES.length) % BATCH_SLIDES.length);
    pauseUntil.current = Date.now() + 10000;
  }

  if (hidden) return null;

  const buttonStyle = {
    border: "1px solid #cbd5e1", borderRadius: 9, background: "#ffffff",
    color: "#1e293b", padding: "7px 11px", cursor: "pointer",
    fontSize: 12, fontWeight: 700 as const,
  };

  return (
    <aside
      ref={holder}
      data-quiet-sponsor={placement}
      data-sponsor-variant={isSlider ? "slider" : "single"}
      aria-label="Optional sponsored content"
      style={{
        display: "flex", flexDirection: "column", alignItems: "center", gap: 10,
        width: "100%", maxWidth: "100%", margin: "18px auto", padding: "14px 12px",
        border: "1px solid #dbe5f1", borderRadius: 14,
        background: "var(--pwm-surface, var(--panel, #fff))",
        color: "var(--pwm-text, var(--text, #334155))", boxSizing: "border-box",
      }}
    >
      <div style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <span style={{ fontSize: 11, letterSpacing: ".08em", fontWeight: 800 }}>SPONSORED · OPTIONAL</span>
        {ageBand !== null ? (
          <button type="button" onClick={changeAge} style={{ ...buttonStyle, fontSize: 10 }}>Change age choice</button>
        ) : null}
      </div>

      {ageBand === null ? (
        <div data-ad-age-check="pending" style={{ textAlign: "center", maxWidth: 460, width: "100%" }}>
          <strong style={{ display: "block", marginBottom: 6, fontSize: 15 }}>Optional ads: age check</strong>
          <p style={{ fontSize: 12, lineHeight: 1.6, margin: "0 0 12px" }}>
            Are you 18 or older? Ads are optional. Your age choice never restricts batches or support.
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
            <button type="button" onClick={() => chooseAge("adult")} style={buttonStyle}>I am 18 or older</button>
            <button type="button" onClick={() => chooseAge("minor")} style={buttonStyle}>Under 18</button>
          </div>
        </div>
      ) : ageBand === "minor" ? (
        <p data-ad-age-check="minor" style={{ margin: 0, fontSize: 12, textAlign: "center" }}>
          Optional third-party ads are hidden for under-18 visitors. All study features remain available.
        </p>
      ) : (
        <div data-ad-age-check="adult" style={{ width: "100%", display: "grid", justifyItems: "center", gap: 10 }}>
          {isSlider ? (
            <div
              aria-label="Sponsored banner slider"
              aria-roledescription="carousel"
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, width: "100%" }}
            >
              <button type="button" aria-label="Previous sponsor" onClick={() => changeSlide(slide - 1)} style={buttonStyle}>‹</button>
              <span aria-live="off" style={{ fontSize: 12, fontWeight: 800, textAlign: "center" }}>
                {selected.label} · {slide + 1} / {slides.length} · auto 1s
              </span>
              <button type="button" aria-label="Next sponsor" onClick={() => changeSlide(slide + 1)} style={buttonStyle}>›</button>
            </div>
          ) : null}

          <div
            data-sponsor-slide-track
            data-ad-opportunities={isGallery ? CONTACT_DONATE_SLIDES.length : undefined}
            style={{
              position: "relative", width: "100%", minHeight: isSlider ? 285 : 276,
              borderRadius: 12, overflow: "hidden", border: "1px solid #dbe5f1",
              background: "linear-gradient(115deg, #eaf1ff, #f8faff 55%, #e9f4ff)",
              display: "grid", placeItems: "center",
              gridTemplateColumns: isGallery ? "repeat(auto-fit, minmax(min(100%, 300px), 1fr))" : undefined,
              gap: isGallery ? 14 : undefined,
              padding: isGallery ? 12 : undefined,
            }}
          >
            {slides.map((item, index) => {
              const selectedSlide = isGallery || (isSlider ? slide : 0) === index;
              const format = item.format;
              const width = format === "native" || format === "social" ? 720 : format === "mobile" ? 320 : 300;
              const height = format === "native" ? 250 : format === "social" ? 180 : format === "mobile" ? 50 : 250;
              const sourceMode = sourceBySlide[index] || "direct";
              const source = (sourceMode === "vps" ? VPS_BASE : FALLBACK_BASE) + "ad-" + format + ".html";
              const mounted = mountedSlides.includes(index);
              return (
                <div
                  key={format + "-" + index}
                  data-sponsor-slide={index + 1}
                  aria-hidden={!selectedSlide}
                  style={{
                    display: selectedSlide ? "flex" : "none",
                    flexDirection: "column", alignItems: "center", justifyContent: "center",
                    width: "100%", minHeight: isGallery ? 295 : isSlider ? 285 : 276,
                    padding: "12px 8px", boxSizing: "border-box",
                  }}
                >
                  {format === "house" ? (
                    <div style={{ maxWidth: 560, padding: 16, textAlign: "center" }}>
                      <span style={{ fontSize: 10, fontWeight: 800, color: "#475569" }}>PW MAX · OWN RESOURCE · NOT A PAID AD</span>
                      <h3 style={{ margin: "14px 0 8px", fontSize: 20, color: "#1e3a8a" }}>Free StudyElite guides</h3>
                      <p style={{ fontSize: 13, lineHeight: 1.6, color: "#475569" }}>Revision, planning and study guides for your next study session.</p>
                      <a href="https://studyelite.shop/" target="_blank" rel="noopener noreferrer"
                        style={{ display: "inline-block", marginTop: 8, padding: "9px 15px", borderRadius: 9, background: "#2563eb", color: "#fff", fontSize: 12, fontWeight: 700 }}>Explore guides ↗</a>
                    </div>
                  ) : failedBySlide[index] ? (
                    <p role="status" style={{ color: "#475569", fontSize: 12, textAlign: "center", padding: 14 }}>
                      Sponsor unavailable in this browser. Batches will still work normally.
                    </p>
                  ) : mounted && (isGallery || visible) ? (
                    <iframe
                      key={format + "-" + sourceMode}
                      title={"Sponsored " + item.label}
                      src={sourceMode === "direct" ? undefined : source}
                      srcDoc={sourceMode === "direct" ? approvedSponsorFrame(format as ApprovedFormat) : undefined}
                      loading="eager"
                      width={width}
                      height={height}
                      referrerPolicy="strict-origin-when-cross-origin"
                      sandbox="allow-scripts"
                      onError={() => {
                        if (sourceMode === "worker") setFailedBySlide(previous => ({ ...previous, [index]: true }));
                        else setSourceBySlide(previous => ({ ...previous, [index]: sourceMode === "direct" ? "vps" : "worker" }));
                      }}
                      style={{ width: "min(" + width + "px, 100%)", maxWidth: "100%", height, border: 0, display: "block" }}
                    />
                  ) : (
                    <span style={{ fontSize: 12, color: "#64748b" }}>Preparing sponsor…</span>
                  )}
                </div>
              );
            })}
          </div>

          {isSlider ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {slides.map((item, index) => (
                <button
                  key={item.format}
                  type="button"
                  onClick={() => changeSlide(index)}
                  aria-label={"Show " + item.label}
                  aria-current={slide === index ? "true" : undefined}
                  style={{
                    border: 0, cursor: "pointer", borderRadius: 999,
                    width: slide === index ? 24 : 10, height: 7,
                    background: slide === index ? "#2563eb" : "#94a3b8",
                  }}
                />
              ))}
            </div>
          ) : null}
          {isGallery ? (
            <span style={{ fontSize: 11, opacity: .85, textAlign: "center" }}>
              Five ad positions are available as you scroll. Actual paid impressions depend on advertiser fill and network validation.
            </span>
          ) : null}
          <span style={{ fontSize: 10, opacity: .75, textAlign: "center" }}>
            Ads are optional. No ad clicks are required for batches, contact or donation.
          </span>
          <button type="button" onClick={() => setHidden(true)} style={{ ...buttonStyle, fontSize: 11 }}>Hide this sponsor</button>
        </div>
      )}
    </aside>
  );
}
