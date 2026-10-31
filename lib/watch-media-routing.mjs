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
  if (!rawUrl) return { kind: "other", url: "" };

  let uri;
  try { uri = new URL(rawUrl); } catch { return { kind: "other", url: "" }; }
  if (!["https:", "http:"].includes(uri.protocol) || uri.username || uri.password) {
    return { kind: "other", url: "" };
  }

  // The authorized backend must opt in explicitly *after* verifying that this
  // Cloudflare Stream asset is owned/licensed and the student can access it.
  // Never infer ownership from a user-supplied URL or a YouTube link.
  if (data.ownedMedia === true && data.mediaProvider === "cloudflare-stream") {
    const host = uri.hostname.toLowerCase();
    const providerHost = host === "videodelivery.net" || host.endsWith(".videodelivery.net") ||
      host === "cloudflarestream.com" || host.endsWith(".cloudflarestream.com");
    if (uri.protocol === "https:" && !uri.port && providerHost &&
        /\/manifest\/video\.m3u8$/i.test(uri.pathname)) {
      return { kind: "owned-hls", url: rawUrl };
    }
  }

  if (playbackKind !== "live") return { kind: "other", url: "" };
  const declared = String(data.format || data.videoContainerType || data.containerType || "").toLowerCase();
  const hasHlsPath = /\.m3u8$/i.test(uri.pathname);
  const hasDashPath = /\.mpd$/i.test(uri.pathname);
  // The signed resolver may return a DASH manifest even when HLS was
  // requested. Detect the actual URL rather than mislabelling the stream.
  if (hasDashPath) return { kind: "live-dash", url: rawUrl };
  if (hasHlsPath || (!hasDashPath && declared.includes("hls"))) {
    return { kind: "live-hls", url: rawUrl };
  }
  return { kind: "other", url: "" };
}
