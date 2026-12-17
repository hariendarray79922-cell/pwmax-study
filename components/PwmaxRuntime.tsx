"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const API = "https://api.pwmax.live";
const AUTH_MARKER = "pwmax:auth-ready:v1";
const AUTH_MARKER_TTL = 24 * 60 * 60 * 1000;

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
  const isWatch = /^\/watch\/?$/.test(usePathname() ?? "");
  useEffect(() => {
    if (isWatch) return;
    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      try {
        const marker = Number(localStorage.getItem(AUTH_MARKER) || 0);
        if (marker > 0 && Date.now() - marker < AUTH_MARKER_TTL) return;

        const response = await fetch(`${API}/api/auth/ensure`, {
          signal: controller.signal,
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

    return () => { cancelled = true; controller.abort(); };
  }, [isWatch]);

  // Study planner remains opt-in; no automatic background profile sync.

  // PWThor-style monetization: keep the study/watch experience clean.
  // Ads and verification are invoked only from explicit download actions.
  return null;
}
