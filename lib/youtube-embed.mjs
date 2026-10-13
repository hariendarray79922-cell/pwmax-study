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
