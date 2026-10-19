"use client";

// Original PW Watch SVG references supplied by the user.
// If the remote site rejects a hotlinked SVG, render a local inline fallback.
export const PW_WATCH_ICON_URLS = {
  polls: "https://www.pw.live/watch/polls.svg",
  settings: "https://www.pw.live/watch/settings.svg",
  threeDots: "https://www.pw.live/watch/threeDots.svg"
} as const;

type IconName = keyof typeof PW_WATCH_ICON_URLS;

export default function PwWatchControlIcon({name}: {name: IconName}) {
  return (
    <span className={"pw-original-watch-icon pw-original-watch-icon-" + name} aria-hidden="true">
      {name === "polls" ? (
        <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
          <rect x="3" y="11" width="4" height="9" rx="1"/>
          <rect x="10" y="5" width="4" height="15" rx="1"/>
          <rect x="17" y="8" width="4" height="12" rx="1"/>
        </svg>
      ) : name === "settings" ? (
        <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
          <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.06-.94l2.03-1.58-1.92-3.32-2.39.96a8 8 0 0 0-1.62-.94L14.4 2.81h-3.84l-.36 2.54a8 8 0 0 0-1.62.94l-2.39-.96-1.92 3.32 2.03 1.58a8 8 0 0 0 0 1.88l-2.03 1.58 1.92 3.32 2.39-.96c.49.38 1.03.7 1.62.94l.36 2.54h3.84l.37-2.54c.59-.24 1.12-.56 1.62-.94l2.39.96 1.92-3.32-2.03-1.58zM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z"/>
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
          <circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/>
          <circle cx="12" cy="19" r="2"/>
        </svg>
      )}
      <img src={PW_WATCH_ICON_URLS[name]} alt="" width={24} height={24}
        decoding="async" referrerPolicy="no-referrer"
        onError={e => { e.currentTarget.style.display = "none"; }} />
    </span>
  );
}
