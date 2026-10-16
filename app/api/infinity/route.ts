import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const PW_API_ORIGIN = "https://api.penpencil.co";
const CHAPTER_LIMIT_MAX = 50;
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
type LooseRecord = Record<string, unknown>;

function obj(value: unknown): LooseRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as LooseRecord
    : {};
}

function positiveInteger(value: unknown, fallback: number, max: number): number | null {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : null;
}

function firstText(record: LooseRecord, fields: string[], maxLength = 200): string {
  for (const field of fields) {
    const candidate = record[field];
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim().slice(0, maxLength);
    }
  }
  return "";
}

function firstCount(...values: unknown[]): number | null {
  for (const value of values) {
    const numeric = Number(value);
    if (value !== null && value !== undefined && value !== "" &&
        Number.isSafeInteger(numeric) && numeric >= 0) return numeric;
  }
  return null;
}

function respond(status: number, body: LooseRecord) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/**
 * Proxy *only* the chapter-list path. Each user supplies their own authorized
 * PW bearer token for this request; the server neither stores nor logs it.
 *
 * POST body:
 * { programId, subjectId, page?: number, limit?: number, token: string }
 */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return respond(403, { success: false, error: "Cross-origin requests are not allowed." });
  }
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && !["same-origin", "none"].includes(fetchSite)) {
    return respond(403, { success: false, error: "Only same-origin requests are supported." });
  }

  let body: LooseRecord;
  try {
    body = obj(await request.json());
  } catch {
    return respond(400, { success: false, error: "A valid JSON body is required." });
  }

  const programId = String(body.programId || "").trim();
  const subjectId = String(body.subjectId || "").trim();
  const rawToken = typeof body.token === "string" ? body.token.trim() : "";
  const token = rawToken.replace(/^Bearer\s+/i, "").trim();
  const page = positiveInteger(body.page, 1, 1000);
  const limit = positiveInteger(body.limit, 10, CHAPTER_LIMIT_MAX);

  if (!/^[a-f0-9]{24}$/i.test(programId) || !/^[a-f0-9]{24}$/i.test(subjectId)) {
    return respond(400, { success: false, error: "Program and Subject IDs must be 24-character hexadecimal IDs." });
  }
  if (page == null || limit == null) {
    return respond(400, { success: false, error: "Invalid page or limit." });
  }
  if (!token || token.length > 8192 || /[\r\n]/.test(token)) {
    return respond(400, { success: false, error: "A valid personal PW access token is required." });
  }

  const upstream = new URL(
    "/v2/programs/" + encodeURIComponent(programId) +
    "/subjects/" + encodeURIComponent(subjectId) + "/chapters/list",
    PW_API_ORIGIN
  );
  upstream.searchParams.set("page", String(page));
  upstream.searchParams.set("limit", String(limit));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(upstream, {
      method: "GET",
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        "Accept": "application/json",
        "Authorization": "Bearer " + token,
        "client-type": "WEB",
        "client-id": "5eb393ee95fab7468a79d189",
        "client-version": "5.2.18",
        "X-SDK-Version": "0.0.28",
        "randomId": crypto.randomUUID(),
        "Referer": "https://www.pw.live/"
      }
    });

    if (response.status === 401 || response.status === 403) {
      return respond(response.status, {
        success: false,
        error: "PW declined this request. Check token validity and access to the selected program."
      });
    }
    if (response.status === 429) {
      return respond(429, { success: false, error: "PW rate limit reached. Try again later." });
    }
    if (!response.ok) {
      return respond(502, { success: false, error: "PW chapter service returned HTTP " + response.status + "." });
    }

    const contentType = response.headers.get("content-type") || "";
    const declaredBytes = Number(response.headers.get("content-length") || 0);
    if (!contentType.toLowerCase().includes("json") || declaredBytes > 2_000_000) {
      return respond(502, { success: false, error: "Unexpected chapter service response." });
    }

    const root = obj(await response.json());
    const data = obj(root.data);
    const nested = obj(data.data);
    const pagination = obj(data.pagination || nested.pagination);
    const candidates: unknown[] = [
      root.data,
      data.chapters,
      data.list,
      data.items,
      data.results,
      data.docs,
      data.rows,
      data.data,
      nested.chapters,
      nested.list,
      nested.items,
      nested.results,
      nested.docs,
      root.chapters,
      root.items,
      root.results
    ];
    const list = candidates.find((candidate) => Array.isArray(candidate));
    if (!Array.isArray(list)) {
      return respond(502, { success: false, error: "PW returned an unrecognized chapter-list format." });
    }

    const chapters = list.slice(0, limit).map((entry: unknown, index: number) => {
      const row = obj(entry);
      const id = firstText(row, ["_id", "id", "chapterId"], 100);
      return {
        id: id || "chapter-" + page + "-" + index,
        name: firstText(row, ["name", "title", "chapterName", "chapter_name", "chapter"]) || "Untitled Chapter",
        lectureCount: firstCount(row.lectureCount, row.lecturesCount, row.totalLectures),
      };
    });

    const total = firstCount(data.total, data.totalCount, data.count,
      nested.total, nested.totalCount, nested.count,
      pagination.total, root.total, root.totalCount, root.count);
    const moreFlag = typeof data.hasNextPage === "boolean" ? data.hasNextPage
      : typeof data.hasMore === "boolean" ? data.hasMore
      : typeof pagination.hasNextPage === "boolean" ? pagination.hasNextPage
      : null;
    const hasMore = moreFlag !== null ? moreFlag
      : total !== null ? page * limit < total
      : chapters.length === limit;

    return respond(200, {
      success: true,
      data: { chapters, page, limit, total, hasMore }
    });
  } catch {
    return respond(502, {
      success: false,
      error: "Could not reach PW chapter service. Check the connection and try again."
    });
  } finally {
    clearTimeout(timeout);
  }
}
