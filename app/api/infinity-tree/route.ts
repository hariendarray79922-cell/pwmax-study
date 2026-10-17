// Forward Khazana catalogue requests to the existing batch-bound D1 Worker.
// Do not forward visitor cookies, Authorization or arbitrary query parameters.
// Worker resolves authorized provider credentials internally and returns only
// sanitized catalogue metadata (never raw JWT, video, DRM or file identifiers).
export const dynamic = "force-dynamic";

const ID = /^[a-f0-9]{24}$/i;
const LEVELS = new Set(["overview", "subjects", "chapters", "topics", "subtopics", "contents"]);
const BACKEND = "https://pwmax.live/api/infinity-tree";

function json(data: unknown, status: number, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store, max-age=0",
      "cdn-cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders
    }
  });
}

// Never relay untrusted upstream retry values verbatim. Bound 429 backoff so
// the frontend can tell students when to retry instead of hammering the API.
function retryAfterSeconds(raw: string | null): number {
  if (!raw) return 30;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(1, Math.min(120, Math.ceil(seconds)));
  const date = Date.parse(raw);
  return Number.isFinite(date)
    ? Math.max(1, Math.min(120, Math.ceil((date - Date.now()) / 1000)))
    : 30;
}

export async function GET(request: Request) {
  const incoming = new URL(request.url);
  const batchId = incoming.searchParams.get("batchId") || "";
  const level = incoming.searchParams.get("level") || "overview";
  if (!ID.test(batchId) || !LEVELS.has(level)) {
    return json({ success: false, message: "Invalid Khazana batch or level." }, 400);
  }
  const page = Number(incoming.searchParams.get("page") || "1");
  const limit = Number(incoming.searchParams.get("limit") || "20");
  if (!Number.isSafeInteger(page) || page < 1 || page > 200 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    return json({ success: false, message: "Invalid Khazana pagination." }, 400);
  }
  const required: Record<string, string[]> = {
    overview: [], subjects: [],
    chapters: ["subjectId"],
    topics: ["subjectId", "chapterId"],
    subtopics: ["subjectId", "chapterId", "topicId"],
    contents: ["subjectId", "chapterId", "topicId", "subTopicId"]
  };
  if (required[level].some((key) => !ID.test(incoming.searchParams.get(key) || ""))) {
    return json({ success: false, message: "Invalid Khazana hierarchy." }, 400);
  }

  const target = new URL(BACKEND);
  for (const key of ["batchId", "level", "page", "limit"]) {
    target.searchParams.set(key, key === "batchId" ? batchId :
      key === "level" ? level : key === "page" ? String(page) : String(limit));
  }
  for (const key of ["subjectId", "chapterId", "topicId", "subTopicId"]) {
    const value = incoming.searchParams.get(key);
    if (value && ID.test(value)) target.searchParams.set(key, value);
  }

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 14000);
  try {
    const response = await fetch(target.toString(), {
      method: "GET", redirect: "manual", cache: "no-store", signal: abort.signal,
      headers: { accept: "application/json" }
    });
    if (response.status >= 300 && response.status < 400) {
      return json({ success: false, message: "Unexpected Khazana redirect." }, 502);
    }
    if (!(response.headers.get("content-type") || "").toLowerCase().includes("json")) {
      return json({ success: false, message: "Khazana backend unavailable." }, 502);
    }
    const payload: unknown = await response.json();
    const data = payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload as Record<string, unknown> : {};
    // Never copy raw backend responses into a public-facing API route.
    if (!response.ok || data.success !== true) {
      return json({
        success: false,
        code: typeof data.code === "string" ? data.code.slice(0, 80) : "BACKEND_UNAVAILABLE",
        message: typeof data.message === "string"
          ? data.message.slice(0, 240) : "Khazana catalogue unavailable."
      }, response.ok ? 502 : response.status,
        response.status === 429
          ? { "retry-after": String(retryAfterSeconds(response.headers.get("retry-after"))) }
          : {});
    }
    const items = Array.isArray(data.items) ? data.items.slice(0, 50).map((raw) => {
      const row = raw && typeof raw === "object" && !Array.isArray(raw)
        ? raw as Record<string, unknown> : {};
      const value = (key: string) =>
        typeof row[key] === "string" ? (row[key] as string).slice(0, 600) : "";
      const imageUrl = value("imageUrl");
      const fallbackImageUrl = value("fallbackImageUrl");
      return {
        id: value("id"), title: value("title"), subtitle: value("subtitle"),
        type: value("type"), section: value("section"), duration: value("duration"),
        teacherName: value("teacherName"), teacherId: value("teacherId"),
        subjectId: value("subjectId"), year: value("year"),
        courseType: value("courseType"), batchLabel: value("batchLabel"),
        imageUrl: imageUrl.startsWith("https://static.pw.live/") ? imageUrl : "",
        fallbackImageUrl: fallbackImageUrl.startsWith("https://static.pw.live/") ? fallbackImageUrl : "",
        url: "" // require a separate authorized media delivery flow
      };
    }) : [];
    const program = data.program && typeof data.program === "object"
      ? data.program as Record<string, unknown> : null;
    return json({
      success: true, level, page, hasMore: data.hasMore === true, items,
      program: program ? {
        id: typeof program.id === "string" ? program.id.slice(0, 24) : "",
        title: typeof program.title === "string" ? program.title.slice(0, 200) : ""
      } : undefined,
      source: typeof data.source === "string" ? data.source.slice(0, 80) : "batch-bound-worker",
      authMode: typeof data.authMode === "string" ? data.authMode.slice(0, 40) : undefined
    }, 200);
  } catch {
    return json({ success: false, message: "Khazana backend timed out or is unavailable." }, 502);
  } finally {
    clearTimeout(timer);
  }
}
