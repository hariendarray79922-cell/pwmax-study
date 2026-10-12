// Public-only Test Series index from the R2 CDN custom domain.
// Never use VPS fallback on student reads; API fallback preserves functionality.
const ID = /^[a-f0-9]{24}$/;
const ROOT = "https://stage-r2.pwmax.live/public/metadata/";
const SAFE_COLS = new Set(["_id","id","name","slug","type","currentType","totalQuestions","totalMarks",
  "maxDuration","startTime","endTime","maxStartTime"]);
const UNSAFE = /(answer|result|score|attempt|mapping|solution|token|password|email|authorization|student|private)/i;

function safeText(value: unknown, max = 180) {
  return typeof value === "string" && value.length <= max;
}
function safeNumber(value: unknown) {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000;
}

/** Fail closed if a VPS/R2 snapshot ever starts carrying private fields or a truncated list. */
export function validatePublicTestIndex(payload: unknown, batchId: string) {
  if (!ID.test(batchId) || !payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const value = payload as Record<string, any>;
  if (value.success !== true || value.batchId !== batchId || value.kind !== "tests" ||
      value.source !== "pwmax-public-test-list-r2-v1" ||
      !Array.isArray(value.items) || value.items.length >= 30 ||
      // Current VPS test-list source requests 30 rows; 30 may be truncated.
      // Never claim a partial public list is complete.

      value.count !== value.items.length || value.hasMore !== false ||
      !value.meta || value.meta.version !== 1 ||
      !/^[a-f0-9]{64}$/.test(String(value.meta.hash || ""))) return null;
  const seen = new Set<string>();
  const tests: Record<string, any>[] = [];
  for (const row of value.items) {
    if (!row || typeof row !== "object" || Array.isArray(row) ||
        Object.keys(row).some((key) => !SAFE_COLS.has(key) || UNSAFE.test(key))) return null;
    const id = row._id || row.id;
    if (!ID.test(id) || row._id !== id || row.id !== id || seen.has(id) ||
        !safeText(row.name) || !row.name.trim()) return null;
    if (["slug","type","currentType"].some(key => !safeText(row[key] || "", 180))) return null;
    if (["totalQuestions","totalMarks","maxDuration"].some(key => !safeNumber(row[key]))) return null;
    if (["startTime","endTime","maxStartTime"].some(key => !safeText(row[key] || "", 40))) return null;
    seen.add(id);
    tests.push({
      id, _id: id, name: row.name, slug: row.slug, type: row.type,
      currentType: row.currentType, totalQuestions: row.totalQuestions,
      totalMarks: row.totalMarks, maxDuration: row.maxDuration,
      startTime: row.startTime, endTime: row.endTime, maxStartTime: row.maxStartTime
    });
  }
  return { success: true, batchId, tests, items: tests, data: tests, count: tests.length, hasMore: false };
}

export async function tryDirectPublicTestIndex(batchId: string, signal?: AbortSignal) {
  if (!ID.test(batchId) || signal?.aborted) return null;
  // Public R2 URL, not stage-data (VPS Tunnel) and not a Worker route.
  try {
    const response = await fetch(ROOT + batchId + "/tests.json", {
      method: "GET", credentials: "omit", cache: "default",
      signal, headers: { Accept: "application/json" }
    });
    if (!response.ok) return null;
    return validatePublicTestIndex(await response.json(), batchId);
  } catch {
    return null;
  }
}
