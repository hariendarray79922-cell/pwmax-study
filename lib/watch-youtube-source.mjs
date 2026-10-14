import { youtubeEmbedUrl } from "./youtube-embed.mjs";

/** Return only a genuine YouTube URL/ID; ignore arbitrary CDN media and labels. */
export function firstYoutubeSource(...sources) {
  for (const candidate of sources) {
    if (typeof candidate !== "string") continue;
    const source = candidate.trim();
    if (youtubeEmbedUrl(source)) return source;
  }
  return "";
}

/** The resolver can identify an official YouTube lecture even if route labels did not. */
export function youtubeSourceFromPayload(payload) {
  const data = payload?.data || {};
  const declared = data.isYoutube === true || String(data.urlType || "").toLowerCase() === "youtube";
  return firstYoutubeSource(
    data.url,
    data.youtubeUrl,
    data.videoUrl,
    payload?.url,
    ...(declared ? [data.videoId] : [])
  );
}

export function isYoutubePayload(payload) {
  const data = payload?.data || {};
  return Boolean(youtubeSourceFromPayload(payload)) ||
    data.isYoutube === true ||
    String(data.urlType || "").toLowerCase() === "youtube";
}
