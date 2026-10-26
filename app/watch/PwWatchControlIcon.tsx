"use client";

// The Poll icon is rendered inline so it remains visible even when PW's
// original image asset is unavailable. Other controls keep their provider SVG.
export const PW_WATCH_ICON_URLS = {
  polls: "https://www.pw.live/watch/polls.svg",
  settings: "https://www.pw.live/watch/settings.svg",
  threeDots: "https://www.pw.live/watch/threeDots.svg"
} as const;

type IconName = keyof typeof PW_WATCH_ICON_URLS;

export default function PwWatchControlIcon({name}: {name: IconName}) {
  if (name === "polls") {
    return (
      <svg
        className="pw-original-watch-icon pw-original-watch-icon-polls"
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <rect x="3.5" y="3" width="17" height="18" rx="2.2" />
        <path d="M7.5 16.5v-4M12 16.5V7.5M16.5 16.5v-6.2" />
        <path d="M7.2 7.3h1.3M7.2 9.6h1.3M14.5 18.2h3" />
      </svg>
    );
  }

  return <img
    className={"pw-original-watch-icon pw-original-watch-icon-" + name}
    src={PW_WATCH_ICON_URLS[name]}
    width={24}
    height={24}
    alt=""
    aria-hidden="true"
    draggable={false}
    decoding="async"
    referrerPolicy="no-referrer"
  />;
}
