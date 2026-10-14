/** Turn only genuine YouTube video URLs/IDs into a safe, first-party-selected embed URL.
 * DASH (.mpd) and HLS (.m3u8) links never match this parser.
 * @param {unknown} input
 * @returns {string}
 */
export function youtubeEmbedUrl(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw || raw.length > 2048) return "";
  const valid = id => /^[A-Za-z0-9_-]{11}$/.test(id);
  let id = "";
  let start = 0;
  if (valid(raw)) id = raw;
  else {
    let url;
    try { url = new URL(raw); } catch { return ""; }
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (url.username || url.password || url.port) return "";
    const hostname = url.hostname.toLowerCase();
    const isShort = hostname === "youtu.be" || hostname === "www.youtu.be";
    const isWatch = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(hostname);
    if (!isShort && !isWatch) return "";
    const segments = url.pathname.split("/").filter(Boolean);
    if (isShort) id = segments.length === 1 ? segments[0] : "";
    else if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
    else if (segments.length === 2 && ["embed", "shorts", "live", "v"].includes(segments[0])) id = segments[1];
    if (!valid(id)) return "";
    const rawTime = url.searchParams.get("start") || url.searchParams.get("t") || url.searchParams.get("time_continue") || "";
    const match = rawTime.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
    if (match && rawTime) {
      start = Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
    }
    if (!Number.isSafeInteger(start) || start < 0 || start > 86400) start = 0;
  }
  const url = new URL("https://www.youtube-nocookie.com/embed/" + id);
  url.searchParams.set("playsinline", "1");
  url.searchParams.set("rel", "0");
  if (start) url.searchParams.set("start", String(start));
  return url.href;
}

/**
 * Prefer muted inline autoplay for official YouTube embeds. Browsers may still
 * require a user click; never attempt to bypass autoplay or access policies.
 * Returns empty string for arbitrary/non-YouTube media.
 */
export function youtubeAutoplayEmbedUrl(input, pageOrigin = '', nativeControls = true, resumeSeconds = null) {
  const embed = youtubeEmbedUrl(input);
  if (!embed) return "";
  const url = new URL(embed);
  // The documented IFrame JS API uses an existing youtube.com/embed iframe.
  // Privacy-enhanced youtube-nocookie embeds remain the default for non-API use,
  // but have historically failed to deliver onReady/postMessage in some browsers.
  url.hostname = "www.youtube.com";
  url.searchParams.set("autoplay", "1");
  // Documented YouTube IFrame Player API controls mute/play reliably on ready.
  url.searchParams.set("enablejsapi", "1");
  // Officially supported controls parameter; never crop or cover attribution.
  url.searchParams.set("controls", nativeControls === false ? "0" : "1");
  if (Number.isFinite(resumeSeconds) && resumeSeconds > 0 && resumeSeconds <= 86400) {
    url.searchParams.set("start", String(Math.floor(resumeSeconds)));
  }
  if (typeof pageOrigin === "string" && pageOrigin) {
    try {
      const hostPage = new URL(pageOrigin);
      if (["https:", "http:"].includes(hostPage.protocol) &&
          !hostPage.username && !hostPage.password && !hostPage.port &&
          hostPage.origin === pageOrigin) {
        url.searchParams.set("origin", pageOrigin);
      } else if (hostPage.hostname === "localhost" &&
                 hostPage.protocol === "http:" && hostPage.origin === pageOrigin) {
        url.searchParams.set("origin", pageOrigin);
      }
    } catch {}
  }
  url.searchParams.set("mute", "1");
  url.searchParams.set("playsinline", "1");
  return url.href;
}
