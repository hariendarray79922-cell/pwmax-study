import { youtubeEmbedUrl } from "./youtube-embed.mjs";
import { youtubeSourceFromPayload } from "./watch-youtube-source.mjs";

/**
 * Classify a trusted, successful /api/get-video-url response.
 * Requesting DASH/HLS does not prove that the returned URL uses that format.
 * @param {unknown} payload
 * @param {"recorded" | "live"} playbackKind
 */
export function classifyWatchMedia(payload, playbackKind) {
  const data = payload && typeof payload === "object" ? payload.data || {} : {};
  const embedUrl = youtubeEmbedUrl(youtubeSourceFromPayload(payload));
  if (embedUrl) return { kind: "youtube", url: embedUrl };

  const rawUrl = typeof data.url === "string" ? data.url.trim() : "";
  if (playbackKind !== "live" || !rawUrl) return { kind: "other", url: "" };

  let uri;
  try { uri = new URL(rawUrl); } catch { return { kind: "other", url: "" }; }
  if (!["https:", "http:"].includes(uri.protocol) || uri.username || uri.password) {
    return { kind: "other", url: "" };
  }
  const declared = String(data.format || data.videoContainerType || data.containerType || "").toLowerCase();
  const hasHlsPath = /\.m3u8$/i.test(uri.pathname);
  const hasDashPath = /\.mpd$/i.test(uri.pathname);
  if (hasHlsPath || (!hasDashPath && declared.includes("hls"))) {
    return { kind: "live-hls", url: rawUrl };
  }
  return { kind: "other", url: "" };
}
