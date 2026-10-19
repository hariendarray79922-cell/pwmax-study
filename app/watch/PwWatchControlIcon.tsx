"use client";

// Use only PW's original SVG files: never draw a second inline icon.
export const PW_WATCH_ICON_URLS = {
  polls: "https://www.pw.live/watch/polls.svg",
  settings: "https://www.pw.live/watch/settings.svg",
  threeDots: "https://www.pw.live/watch/threeDots.svg"
} as const;

type IconName = keyof typeof PW_WATCH_ICON_URLS;

export default function PwWatchControlIcon({name}: {name: IconName}) {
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
