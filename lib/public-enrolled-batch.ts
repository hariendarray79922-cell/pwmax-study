// Use the already-published public static batch catalogue in place of
// per-enrolled-batch Worker /api/db-batch reads. Protected/private info is
// never accepted from public catalogues; ambiguous IDs fall back to the API.
function safeString(v: unknown, max = 180): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function safePublicUrl(v: unknown): string {
  if (typeof v !== "string" || v.length > 600) return "";
  try {
    const url = new URL(v);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : "";
  } catch { return ""; }
}
const ID = /^[a-zA-Z0-9_-]{6,128}$/;
type Row = Record<string, unknown>;

export function publicCatalogueEnrolledBatch(items: unknown, id: string): Row | null {
  if (!ID.test(id) || !Array.isArray(items) || items.length === 0) return null;
  const matching = items.filter(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const r = item as Row;
    const candidates = [r.id, r.batchId, r.scheduleBatchId, r.externalId];
    return candidates.some(v => v === id);
  }) as Row[];
  if (matching.length !== 1) return null;
  const source = matching[0];
  const name = safeString(source.name || source.title, 220);
  if (!name) return null;
  const projected: Row = { name, title: name };
  for (const k of ["description", "subtitle", "language", "exam", "category"]) {
    const s = safeString(source[k], 300);
    if (s) projected[k] = s;
  }
  for (const k of ["startDate", "endDate", "start_date", "end_date"]) {
    const s = safeString(source[k], 45);
    if (s) projected[k] = s;
  }
  for (const k of ["image_url", "imageUrl"]) {
    const url = safePublicUrl(source[k]);
    if (url) projected[k] = url;
  }
  // Never return private token flags or payload-internal batch ID aliases:
  // selected/enrolled batch identity always comes from the existing local row.
  return projected;
}
