"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { fetchWatchResume, flushXpQueue, queueWatchProgress } from "../lib/pwmax-xp";

const API = "https://api.pwmax.live";
const AUTH_MARKER = "pwmax:auth-ready:v1";
const AUTH_MARKER_TTL = 24 * 60 * 60 * 1000;

type AdsConfig = {
  enabled: boolean;
  provider: string;
  scriptUrl: string;
  slotId: string;
  requiredSteps: number;
  keyTtlHours: number;
  stepUrls: string[];
};

const EMPTY_ADS: AdsConfig = { enabled: false, provider: "", scriptUrl: "", slotId: "pwmax-global-ad-slot", requiredSteps: 1, keyTtlHours: 24, stepUrls: [] };

function readLocalProfile() {
  try {
    for (const key of ["pwmax_profile", "pw_profile", "user_profile", "profile"]) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const value = JSON.parse(raw);
      if (value && typeof value === "object") return value;
    }
    return {
      name: localStorage.getItem("pwmax_user_name") || "",
      mobile: localStorage.getItem("pwmax_user_mobile") || "",
      randomID: localStorage.getItem("pwmax_random_id") || "",
    };
  } catch {
    return {};
  }
}

function saveReturnedProfile(profile: any) {
  if (!profile || typeof profile !== "object") return;
  try {
    const stored = {
      name: String(profile.name || "PW MAX"),
      mobile: String(profile.mobile || ""),
      randomID: String(profile.randomID || ""),
      avatarText: "PW",
      authType: "direct_login",
      directLogin: true,
      createdAt: new Date().toISOString(),
    };
    const raw = JSON.stringify(stored);
    for (const key of ["pwmax_profile", "pw_profile", "user_profile", "profile"]) localStorage.setItem(key, raw);
    localStorage.setItem("pwmax_user_name", stored.name);
    localStorage.setItem("pwmax_user_mobile", stored.mobile);
    localStorage.setItem("pwmax_random_id", stored.randomID);
  } catch {}
}

export default function PwmaxRuntime() {
  const pathname = usePathname();
  const [ads, setAds] = useState<AdsConfig>(EMPTY_ADS);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const marker = Number(localStorage.getItem(AUTH_MARKER) || 0);
        if (marker > 0 && Date.now() - marker < AUTH_MARKER_TTL) return;

        const response = await fetch(`${API}/api/auth/ensure`, {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(readLocalProfile()),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.success === false || cancelled) return;
        saveReturnedProfile(payload?.profile);
        localStorage.setItem(AUTH_MARKER, String(Date.now()));
      } catch {
        // Keep rendering; authenticated API calls can retry naturally.
      }
    })();

    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(`${API}/api/settings/ads`, {
          credentials: "omit",
          cache: "no-cache",
          headers: { accept: "application/json" },
        });
        const payload = await response.json().catch(() => null);
        const raw = payload?.ads;
        if (!response.ok || !raw || cancelled) return;

        const config: AdsConfig = {
          enabled: raw.enabled === true,
          provider: String(raw.provider || ""),
          scriptUrl: String(raw.scriptUrl || ""),
          slotId: String(raw.slotId || "pwmax-global-ad-slot"),
          requiredSteps: Math.max(1, Math.min(10, Number(raw.requiredSteps) || 1)),
          keyTtlHours: Math.max(1, Math.min(168, Number(raw.keyTtlHours) || 24)),
          stepUrls: Array.isArray(raw.stepUrls) ? raw.stepUrls.map(String).filter((url: string) => /^https:\/\//i.test(url)) : [],
        };
        setAds(config);
        if (!config.enabled) return;

        if (config.scriptUrl && /^https:\/\//i.test(config.scriptUrl) && !document.querySelector('script[data-pwmax-ad="global"]')) {
          const script = document.createElement("script");
          script.src = config.scriptUrl;
          script.async = true;
          script.dataset.pwmaxAd = "global";
          script.referrerPolicy = "strict-origin-when-cross-origin";
          document.head.appendChild(script);
        }

        if (config.stepUrls.length) {
          const verify = await fetch(`${API}/api/access/verify`, {
            method: "POST",
            credentials: "include",
            cache: "no-store",
            headers: { accept: "application/json" },
          });
          if (!verify.ok && !cancelled) {
            window.location.replace(`https://studyelite.shop/key?next=${encodeURIComponent(window.location.href)}`);
          }
        }
      } catch {
        // Config outages fail open so students are not locked out.
      }
    })();

    return () => { cancelled = true; };
  }, [pathname]);

  useEffect(() => {
    if (pathname !== "/watch") return;
    const search = new URLSearchParams(window.location.search);
    const contentId = String(search.get("videoId") || search.get("childId") || search.get("contentId") || "").trim();
    const batchId = String(search.get("parentId") || search.get("batchId") || "").trim();
    if (!contentId) return;

    let cancelled = false;
    let resumeApplied = false;
    let savedPosition = 0;

    void fetchWatchResume(contentId).then((resume) => {
      if (cancelled || !resume) return;
      savedPosition = Math.max(0, Number(resume.positionSeconds) || 0);
    });

    const persist = () => {
      const video = document.querySelector("video");
      if (!video || !Number.isFinite(video.currentTime)) return;
      queueWatchProgress({
        contentId,
        batchId,
        positionSeconds: video.currentTime,
        durationSeconds: Number.isFinite(video.duration) ? video.duration : 0,
        title: document.title,
      });
    };

    const timer = window.setInterval(() => {
      const video = document.querySelector("video");
      if (!video) return;
      if (!resumeApplied && savedPosition >= 5 && Number.isFinite(video.duration) && savedPosition < video.duration - 10) {
        video.currentTime = savedPosition;
        resumeApplied = true;
      }
      persist();
    }, 15000);

    const leave = () => { persist(); void flushXpQueue({ keepalive: true }); };
    window.addEventListener("pagehide", leave);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [pathname]);

  if (!ads.enabled || !ads.scriptUrl) return null;

  return (
    <aside className="pwmax-global-ad" aria-label="Advertisement">
      <small>{ads.provider || "Sponsored"}</small>
      <div id={ads.slotId} data-pwmax-ad-slot={ads.slotId} />
      <style jsx>{`
        .pwmax-global-ad{position:fixed;left:50%;bottom:10px;z-index:70;transform:translateX(-50%);width:min(728px,calc(100vw - 20px));min-height:52px;padding:6px 10px;border:1px solid var(--border,#dbe3ee);border-radius:12px;background:color-mix(in srgb,var(--panel,#fff) 96%,transparent);box-shadow:0 10px 35px rgba(15,23,42,.14);backdrop-filter:blur(12px);text-align:center}
        small{display:block;margin-bottom:3px;color:var(--muted,#64748b);font:700 9px/1.2 system-ui;text-transform:uppercase;letter-spacing:.08em}
      `}</style>
    </aside>
  );
}
