/**
 * Direct CDN-first read of the approved, non-personal R2 description snapshot.
 * Never reads status, encrypted response, DRM keys, raw provider data or token.
 * On missing/stale/blocked CDN object, caller keeps its existing API fallback.
 */
const CDN = "https://cdn.pwmax.live";
const ID = /^[a-f0-9]{24}$/i;

function rootSegments(root: string, batchName: string, id: string): string[] | null {
  if (typeof root !== "string" || typeof batchName !== "string" ||
      !batchName || root !== batchName + "(" + id + ")/" ||
      root.includes("..") || root.includes("\\") ||
      root.startsWith("/")) return null;
  const segments = root.split("/").filter(Boolean);
  if (segments.length !== 1 || segments[0].length > 220) return null;
  return segments;
}
async function getJson(url: string, signal?: AbortSignal): Promise<any | null> {
  try {
    const response = await fetch(url, {
      method:"GET", mode:"cors", credentials:"omit",
      redirect:"error", cache:"default", signal,
      headers: { accept:"application/json" }
    });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") || "";
    if (type && !type.includes("json")) return null;
    const raw = await response.text();
    if (raw.length > 200_000) return null;
    return JSON.parse(raw);
  } catch { return null; }
}
export async function archivedPublicBatchDescription(
  batchId: string, signal?: AbortSignal
): Promise<Record<string, unknown> | null> {
  const id = String(batchId || "").trim().toLowerCase();
  if (!ID.test(id)) return null;
  const registry = await getJson(
    CDN + "/_system/batch-registry/" + id + ".json", signal);
  if (registry?.batchId !== id) return null;
  const paths = rootSegments(registry.root, registry.batchName, id);
  if (!paths) return null;
  const key = paths.map(encodeURIComponent).join("/") + "/description.json";
  const doc = await getJson(CDN + "/" + key, signal);
  if (doc?.success !== true ||
      doc?.source !== "pwmax-approved-description-v1" ||
      doc?.schemaVersion !== 1 ||
      doc?.batchId !== id || doc?.data?.batchId !== id ||
      doc?.data?.id !== id ||
      typeof doc.data.name !== "string" ||
      !doc.data.name.trim()) return null;
  // Match the existing public batch-details response shape, but never
  // pretend that CDN metadata contains a fresh private access grant.
  return {
    success:true, source:"pwmax-r2-cdn-approved-description-v1",
    requestedId:id, batchId:id, data:doc.data
  };
}
