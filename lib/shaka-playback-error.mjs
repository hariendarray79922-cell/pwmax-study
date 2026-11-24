/**
 * Convert Shaka network errors to actionable, non-sensitive UI messages.
 * Never return the rejected URL, query string, request headers or key material.
 * Authentication/entitlement must be handled by the licensed provider.
 */
export function describeShakaPlaybackError(error, container = "DASH") {
  const detail = error?.detail || error;
  const code = Number(detail?.code || 0);
  const status = Number(detail?.data?.[1] || 0);
  const hls = container === "HLS";

  if (code === 1001 && (status === 401 || status === 403)) {
    const resource = hls ? "HLS playlist, segment or key" : "Video";
    const reason = status === 401 ? "authentication failed" : "access was denied";
    return `${resource} ${reason} (HTTP ${status}). Please use a provider-authorized playback session or contact support.`;
  }
  if (code === 1001 && status >= 400 && status <= 599) {
    return `Stream request failed (HTTP ${status}).`;
  }
  if (code === 1002) {
    return "Media network request failed (Shaka 1002). Check connectivity, CORS settings and the media provider response.";
  }
  return null;
}
