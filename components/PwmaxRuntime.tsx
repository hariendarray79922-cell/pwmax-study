"use client";

import { useEffect } from "react";
import { maybeSyncTrackerProfile, trackerIndiaHour } from "../lib/pwmax-tracker";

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
    let timeout: number | null = null;
    let dailyTimer: number | null = null;

    const run = () => { void maybeSyncTrackerProfile(false); };
    const scheduleSixPm = () => {
      if (dailyTimer !== null) window.clearTimeout(dailyTimer);
      const now = new Date();
      const shifted = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
      let target = Date.UTC(
        shifted.getUTCFullYear(),
        shifted.getUTCMonth(),
        shifted.getUTCDate(),
        12,
        30,
        5
      );
      if (target <= Date.now()) target += 24 * 60 * 60 * 1000;
      dailyTimer = window.setTimeout(() => {
        run();
        scheduleSixPm();
      }, Math.max(1000, target - Date.now()));
    };

    timeout = window.setTimeout(run, trackerIndiaHour() >= 18 ? 4000 : 8000);
    scheduleSixPm();
    window.addEventListener("online", run);
    window.addEventListener("focus", run);

    return () => {
      if (timeout !== null) window.clearTimeout(timeout);
      if (dailyTimer !== null) window.clearTimeout(dailyTimer);
      window.removeEventListener("online", run);
      window.removeEventListener("focus", run);
    };
  }, []);

  // No ads or verification are injected globally. The Study homepage owns
  // its single optional, lazy in-content banner; watch, tests and notes stay clear.
  return null;
}
