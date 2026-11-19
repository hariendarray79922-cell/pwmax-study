"use client";

/**
 * PWMax Android-only Downloads shortcut.
 *
 * The Android WebView appends "PWMaxAndroidApp/1.0" to its user agent
 * and handles pwmaxapp://downloads locally. Regular Chrome users
 * never see this shortcut, and the website's normal Study UI is unchanged.
 */
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const APP_UA_MARKER = "PWMaxAndroidApp/1.0";

export default function AppOnlyDownloads() {
  const pathname = usePathname() || "";
  const [insideApp, setInsideApp] = useState(false);

  useEffect(() => {
    setInsideApp(navigator.userAgent.includes(APP_UA_MARKER));
  }, []);

  if (!insideApp || !(pathname === "/study" || pathname.startsWith("/study/"))) {
    return null;
  }

  return (
    <button
      type="button"
      aria-label="Open downloaded videos and PDFs"
      title="My Downloads"
      onClick={() => { window.location.href = "pwmaxapp://downloads"; }}
      style={{
        position: "fixed",
        right: 16,
        bottom: "max(18px, env(safe-area-inset-bottom))",
        zIndex: 150,
        border: "1px solid rgba(226,232,240,.9)",
        borderRadius: 999,
        background: "#111827",
        color: "white",
        boxShadow: "0 6px 24px rgba(15,23,42,.22)",
        padding: "12px 16px",
        fontSize: 14,
        fontWeight: 700,
        display: "flex",
        alignItems: "center",
        gap: 8,
        cursor: "pointer"
      }}
    >
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none"
           stroke="currentColor" strokeWidth="2" strokeLinecap="round"
           strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v12" />
        <path d="m7 10 5 5 5-5" />
        <path d="M5 17v3h14v-3" />
      </svg>
      Downloads
    </button>
  );
}
