/**
 * Resolve a fresh solution-video URL from an already authorized Review payload.
 * Never infer a lecture ID from an MPD filename, sign third-party URLs, or
 * accept arbitrary URL fields outside the matching question's video assets.
 */
export function freshSolutionVideoFromReview(
  payload: any, questionId: string, originalUrl = ""
): string {
  if (payload?.success !== true || payload?.answerKeyReady !== true ||
      payload?.data?.r !== 1 || !Array.isArray(payload?.data?.q) ||
      !/^[A-Za-z0-9._-]{1,180}$/.test(String(questionId || ""))) return "";

  const matching = payload.data.q.find((row: any) =>
    String(row?.i || row?.questionId || row?._id || "") === questionId
  );
  if (!matching) return "";
  const seen = new Set<string>();
  const candidates: string[] = [];
  const gather = (value: any, depth = 0) => {
    if (!value || depth > 3 || candidates.length > 12) return;
    if (Array.isArray(value)) { value.forEach(v => gather(v, depth + 1)); return; }
    if (typeof value === "string") { candidates.push(value); return; }
    if (typeof value !== "object") return;
    for (const key of ["u", "url", "videoUrl", "videoURL", "solutionVideoUrl", "streamUrl"]) {
      if (typeof value[key] === "string") candidates.push(value[key]);
    }
    if (value.b && value.k) candidates.push(String(value.b).replace(/\/+$/,"") + "/" + String(value.k).replace(/^\/+/, ""));
  };
  gather(matching.v || matching.videoSolution || matching.solutionVideos);
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (url.protocol !== "https:" || !/\.mpd$/i.test(url.pathname) ||
          url.username || url.password || seen.has(url.href)) continue;
      seen.add(url.href);
      if (url.href !== originalUrl) return url.href;
    } catch {}
  }
  return "";
}
