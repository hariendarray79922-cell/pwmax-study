// Public Test Series LIST only. Never fetch or cache private questions, answers,
// mappings, student test status, or Submit/Review flows with this path.
// VPS prepares approved metadata in R2; students must never call the VPS.
const ID = /^[a-f0-9]{24}$/;
const R2 = "https://stage-r2.pwmax.live/public/metadata/";
const SAFE_KEYS = new Set(["_id", "id", "name", "slug", "type", "currentType",
  "totalQuestions", "totalMarks", "maxDuration", "startTime", "endTime", "maxStartTime"]);

function safeNumber(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 1_000_000
    ? Number(value) : 0;
}
function safeString(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function validatedPublicTestList(source: unknown, batchId: string) {
  if (!ID.test(batchId) || !source || typeof source !== "object" || Array.isArray(source)) return null;
  const data = source as Record<string, unknown>;
  if (data.success !== true || data.batchId !== batchId ||
      data.source !== "pwmax-public-test-list-r2-v1" || data.kind !== "tests" ||
      data.hasMore !== false || !Array.isArray(data.items) ||
      data.items.length > 29 || // VPS upstream source is limited to page=1&limit=30.
      data.count !== data.items.length) return null;
  const ids = new Set<string>();
  const items = [];
  for (const input of data.items) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const row = input as Record<string, unknown>;
    if (Object.keys(row).some(k => !SAFE_KEYS.has(k))) return null;
    const id = safeString(row._id || row.id, 24);
    const name = safeString(row.name, 180);
    if (!ID.test(id) || !name || ids.has(id)) return null;
    ids.add(id);
    items.push({
      _id: id, id, name, title: name,
      slug: safeString(row.slug, 180),
      type: safeString(row.type, 50), currentType: safeString(row.currentType, 50),
      totalQuestions: safeNumber(row.totalQuestions),
      totalMarks: safeNumber(row.totalMarks),
      maxDuration: safeNumber(row.maxDuration),
      startTime: safeString(row.startTime, 35),
      endTime: safeString(row.endTime, 35),
      maxStartTime: safeString(row.maxStartTime, 35),
    });
  }
  return { success: true, batchId, tests: items, items, data: items, count: items.length };
}

export async function tryPublicBatchTestsR2(batchId: string, signal?: AbortSignal) {
  if (!ID.test(batchId) || signal?.aborted) return null;
  try {
    const response = await fetch(R2 + batchId + "/tests.json", {
      method: "GET", credentials: "omit", cache: "default",
      headers: { Accept: "application/json" }, signal
    });
    if (!response.ok) return null;
    return validatedPublicTestList(await response.json().catch(() => null), batchId);
  } catch {
    return null;
  }
}
