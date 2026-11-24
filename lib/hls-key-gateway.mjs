/**
 * Prepare Shaka HLS key requests for an authenticated same-origin gateway.
 * No provider token or raw key material is ever handled in the browser.
 *
 * IMPORTANT: Routing alone does not grant key access. The /api/hls-key Worker
 * must verify the actual provider entitlement before fetching/returning bytes.
 * The caller must keep this route disabled until that integration is deployed.
 */
const ID = /^[0-9a-f]{24}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rewriteProviderHlsKeyUri(uri, { batchId, scheduleId, origin } = {}) {
  if (typeof uri !== "string" || !ID.test(batchId || "") ||
      !ID.test(scheduleId || "")) return uri;

  let upstream;
  let gateway;
  try {
    upstream = new URL(uri);
    gateway = new URL(origin);
  } catch {
    return uri;
  }

  if (upstream.protocol !== "https:" ||
      upstream.hostname !== "api.penpencil.co" ||
      upstream.port ||
      upstream.pathname !== "/v1/videos/get-hls-key" ||
      upstream.username || upstream.password ||
      !UUID.test(upstream.searchParams.get("videoKey") || "") ||
      upstream.searchParams.get("key") !== "enc.key") return uri;

  if (gateway.protocol !== "https:" || gateway.username || gateway.password ||
      gateway.pathname !== "/" || gateway.search || gateway.hash) return uri;

  // No upstream authorization, signed policy, or unknown query values are
  // forwarded. The Worker accepts only these validated identifiers.
  const target = new URL("/api/hls-key", gateway.origin);
  target.searchParams.set("batchId", batchId);
  target.searchParams.set("scheduleId", scheduleId);
  target.searchParams.set("videoKey", upstream.searchParams.get("videoKey"));
  target.searchParams.set("key", "enc.key");
  return target.toString();
}
