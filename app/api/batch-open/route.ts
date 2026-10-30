// One browser request for the four batch landing tabs. The server fans out
// to the SAME existing metadata endpoints in parallel; it does not grant
// lecture, test-start, DPP, or Infinity content access.
import { GET as infinityTreeGET } from "../infinity-tree/route";

export const dynamic = "force-dynamic";

const ID = /^[a-f0-9]{24}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PUBLIC_API = "https://api.pwmax.live";
const PRIVATE_API = "https://pwmax.live";

type JsonObject = Record<string, any>;
function object(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject : {};
}
function rows(value: unknown, names: string[] = []): unknown[] {
  const doc = object(value);
  for (const candidate of [...names.map(k => doc[k]), doc.items, doc.data, doc.data?.items, doc.data?.data]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}
function str(value: unknown, max = 240): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}
function dayIsValid(value: string) {
  if (!DAY.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function batchMatches(doc: JsonObject, id: string) {
  const declared = str(doc.requestedId || doc.batchId || "", 100);
  return !declared || declared === id;
}
function response(data: JsonObject, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // A composite can include per-user test-list status. Never share it in CDN/R2.
      "cache-control": "private, no-store, max-age=0",
      "cdn-cache-control": "no-store",
      "cloudflare-cdn-cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-pwmax-batch-open": "one-call-v1"
    }
  });
}
async function readJson(url: URL, cookie = ""): Promise<JsonObject> {
  // Fixed trusted origins only: no user-controlled fetch destination/SSRF.
  if (![PUBLIC_API, PRIVATE_API].includes(url.origin)) throw Error("Untrusted metadata origin");
  const headers = new Headers({accept: "application/json"});
  // Only the private test LIST gets the incoming same-origin session cookie.
  if (cookie && url.origin === PRIVATE_API && url.pathname === "/api/batch-tests") {
    headers.set("cookie", cookie);
    headers.set("origin", "https://study.pwmax.live");
    headers.set("referer", "https://study.pwmax.live/study");
  }
  const result = await fetch(url, {
    method: "GET", redirect: "manual", headers, cache: "no-store",
    signal: AbortSignal.timeout(14000)
  });
  if (!result.ok || result.status >= 300) throw Error("Metadata endpoint unavailable");
  if (!(result.headers.get("content-type") || "").toLowerCase().includes("json"))
    throw Error("Metadata did not return JSON");
  const raw = await result.text();
  if (raw.length > 5_000_000) throw Error("Metadata response too large");
  const payload = object(JSON.parse(raw));
  if (payload.success !== true) throw Error("Metadata fetch unsuccessful");
  return payload;
}
function publicDescription(payload: JsonObject, batchId: string): JsonObject {
  const row = object(payload.data || payload.batch || payload.item || payload.items?.[0]);
  const id = str(row.batchId || row._id || row.id || batchId, 48);
  if (id && id !== batchId) throw Error("Description batch ID mismatch");
  // Retain rich description, not unrelated credentials or permission flags.
  const allowed = [
    "name", "title", "shortDescription", "short_description",
    "description", "longDescription", "subtitle", "exam", "category",
    "language", "imageUrl", "image_url", "startDate", "start_date",
    "endDate", "end_date", "price", "isFree", "target"
  ] as const;
  const safe: JsonObject = {id:batchId, batchId};
  for (const k of allowed) {
    if (typeof row[k] === "string") safe[k] = row[k].slice(0, 80000);
    else if (typeof row[k] === "boolean" || typeof row[k] === "number") safe[k] = row[k];
  }
  if (!safe.name && !safe.title) throw Error("Missing batch description");
  return {success:true, data:safe};
}
function safeTests(payload: JsonObject, batchId: string): JsonObject {
  if (!batchMatches(payload, batchId)) throw Error("Tests batch ID mismatch");
  const input = rows(payload, ["tests"]);
  if (input.length > 5000) throw Error("Unusually large test list");
  const keys = [
    "_id", "id", "testId", "test_id", "name", "title", "testName",
    "totalQuestions", "questionsCount", "questionCount", "totalMarks", "marks",
    "maximumMarks", "maxDuration", "duration", "durationMinutes",
    "startTime", "startsAt", "startDate", "endTime", "endsAt", "endDate",
    "status", "testStatus", "attemptStatus", "testActivityStatus",
    "isAttempted", "attempted", "isCompleted", "completed",
    "categoryLabel", "categoryName", "testCategoryName",
    "categorySectionName", "categoryKey", "state", "currentType",
    "type", "slug", "tag1", "tag2", "toastMessage", "infoMessage",
    "attempts", "attemptCount", "isResultAwaiting", "sectionName",
    "seriesName", "testSeriesName", "testSeries", "groupName", "testGroupName"
  ];
  const tests = input.map(item => {
    const row = object(item);
    const safe: JsonObject = {};
    for (const k of keys) {
      const v = row[k];
      if (typeof v === "string") safe[k] = v.slice(0, 240);
      else if (typeof v === "number" && Number.isFinite(v)) safe[k] = v;
      else if (typeof v === "boolean") safe[k] = v;
    }
    // Preserve the current Tests tab's badge, action and series grouping
    // without copying nested student mappings, questions or answer objects.
    const nested = object(row.test || row.testDetails || row.testData);
    for (const k of keys) {
      if (safe[k] !== undefined) continue;
      const v = nested[k];
      if (typeof v === "string") safe[k] = v.slice(0, 240);
      else if (typeof v === "number" && Number.isFinite(v)) safe[k] = v;
      else if (typeof v === "boolean") safe[k] = v;
    }
    if (!safe.categoryName) safe.categoryName =
      str(row.category?.name || row.categorySection?.name || nested.category?.name, 180);
    return safe;
  });
  return {success:true, batchId, tests, items:tests, data:tests, count:tests.length};
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const batchId = query.get("batchId") || "";
  const date = query.get("date") || "";
  if (!ID.test(batchId) || !dayIsValid(date)) {
    return response({success:false, message:"Valid batchId and date (YYYY-MM-DD) required"}, 400);
  }
  const encoded = encodeURIComponent(batchId);
  const base = (path: string, privateApi = false) =>
    new URL(path, privateApi ? PRIVATE_API : PUBLIC_API);
  const scheduleParams = new URLSearchParams({
    batchId, batchSubjectId:"", startDate:date, endDate:date,
    date, page:"1", limit:"200", all:"1"
  });
  // Notice: this is ONE client HTTP call, not zero upstream requests.
  const tasks = {
    description: () => readJson(base("/api/batch-details?batchId=" + encoded)),
    schedule: () => readJson(base("/api/weekly-schedules?" + scheduleParams.toString())),
    subjects: () => readJson(base("/api/batch-subjects?batchId=" + encoded)),
    tests: () => readJson(base("/api/batch-tests?batchId=" + encoded, true),
      request.headers.get("cookie") || ""),
    infinity: async () => {
      // Reuse the existing strict batch-bound and display-only Infinity projection.
      const url = "https://study.pwmax.live/api/infinity-tree?batchId=" + encoded +
        "&level=overview&page=1&limit=20";
      const result = await infinityTreeGET(new Request(url));
      const value = object(await result.json());
      if (!result.ok || value.success !== true || value.level !== "overview")
        throw Error("Infinity overview unavailable");
      return value;
    }
  };
  const keys = Object.keys(tasks) as (keyof typeof tasks)[];
  const settled = await Promise.allSettled(keys.map(key => tasks[key]()));
  const data: JsonObject = {};
  const errors: JsonObject = {};
  for (let i=0; i<keys.length; i++) {
    const key = keys[i], result = settled[i];
    if (result.status === "rejected") {
      data[key] = null; errors[key] = "UNAVAILABLE"; continue;
    }
    try {
      const value = result.value;
      if (key === "description") data[key] = publicDescription(value, batchId);
      else if (key === "tests") data[key] = safeTests(value, batchId);
      else if (key === "schedule") {
        if (!batchMatches(value, batchId)) throw Error("Schedule batch ID mismatch");
        const list = rows(value, ["classes", "schedules", "lectures", "content"]);
        // Same no-store schedule rows that the existing All Classes tab already consumes.
        data[key] = {success:true, batchId, items:list};
      } else if (key === "subjects") {
        if (!batchMatches(value, batchId)) throw Error("Subject batch ID mismatch");
        const list = rows(value, ["subjects"]);
        if (list.length === 0 || list.length > 250) throw Error("Incomplete subject list");
        data[key] = {success:true, batchId, requestedId:batchId, subjects:list, items:list};
      } else data[key] = {...value, batchId};
      errors[key] = null;
    } catch {
      data[key] = null; errors[key] = "INVALID_METADATA";
    }
  }
  return response({success:true, batchId, date, data, errors});
}
