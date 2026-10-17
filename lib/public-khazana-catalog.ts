/**
 * Read-only fallback for the publicly exposed Khazana *catalogue*.
 *
 * Use only when our own server cannot retrieve listing metadata. The provider
 * must permit this request from the visitor's browser under normal CORS and
 * access policies. Never send credentials/tokens, signed media, cookies or
 * proxy URLs to the provider, and never bypass a denied content entitlement.
 */
export type KhazanaLevel = "subjects" | "chapters" | "topics" | "subtopics" | "contents";
export type KhazanaEntry = {
  id: string;
  title: string;
  subtitle?: string;
  type?: string;
  section?: string;
  duration?: string;
  url?: string;
  teacherName?: string;
  teacherId?: string;
  subjectId?: string;
  imageUrl?: string;
  fallbackImageUrl?: string;
  year?: string;
  courseType?: string;
  batchLabel?: string;
};
export type KhazanaCatalog = {
  success: true;
  level: KhazanaLevel;
  page: number;
  hasMore: boolean;
  items: KhazanaEntry[];
  source: "browser-public-metadata";
  authMode: "public-browser";
};
export type KhazanaSelection = { id: string; title: string };

const ID = /^[0-9a-f]{24}$/i;
const API_BASE = "https://api.penpencil.co";
const MAX_ITEMS = 50;
type ObjectLike = Record<string, unknown>;
const obj = (value: unknown): ObjectLike =>
  value && typeof value === "object" && !Array.isArray(value)
    ? value as ObjectLike : {};
const str = (value: unknown, size = 220): string =>
  typeof value === "string" ? value.trim().slice(0, size) : "";
function field(record: ObjectLike, keys: string[]): string {
  for (const key of keys) {
    const value = str(record[key]);
    if (value) return value;
  }
  return "";
}
function bodyList(value: unknown, level: KhazanaLevel): unknown[] | null {
  const root = obj(value);
  const data = obj(root.data);
  if (level === "subjects" && Array.isArray(data.filters)) {
    const filter = data.filters.map(obj).find((x) => x.key === "subjectId");
    if (filter && Array.isArray(filter.options)) {
      return filter.options.map(obj)
        .filter((option) => ID.test(str(option.value)))
        .map((option) => ({ _id: option.value, name: option.name }));
    }
  }
  const nested = obj(data.data);
  for (const candidate of [
    root.data, root.items, root.results,
    data.data, data.items, data.results, data.chapters, data.topics,
    data.contents, data.subTopics, data.subtopics,
    nested.items, nested.results, nested.contents
  ]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return null;
}
function publicImage(imageValue: unknown): string {
  const image = obj(imageValue);
  const base = str(image.baseUrl, 120);
  const key = str(image.key, 420);
  // Restrict to public PW static images. No signed resources, API URLs,
  // traversal, arbitrary hosts, credentials, or user-provided media links.
  if (base !== "https://static.pw.live/" ||
      !/^[a-zA-Z0-9/._-]+[.](?:png|webp|jpe?g|avif)$/i.test(key) ||
      key.includes("..") || key.startsWith("/")) return "";
  return base + key;
}
function safeTeacherImage(item: ObjectLike): string {
  // Some legacy Khazana courses omit teacher.imageId but have a public
  // thumbnail at their top-level imageId.
  return publicImage(obj(item.teacher).imageId) ||
    publicImage(item.imageId);
}

function mapEntry(value: unknown, level: KhazanaLevel): KhazanaEntry | null {
  const item = obj(value);
  const content = obj(item.data);
  const id = field(item, ["_id", "id", "subjectId", "chapterId", "topicId", "subTopicId"]) ||
    (level === "contents" ? field(content, ["_id", "id"]) : "");
  if (!ID.test(id)) return null;
  const title = field(item, [
    "name", "title", "chapterName", "topicName", "subTopicName", "lectureName"
  ]) || (level === "contents" ? field(content, ["title", "name"]) : "") || "Untitled";
  return {
    id, title,
    subtitle: field(item, ["description", "teacherName"]),
    type: field(item, ["contentType", "type", "fileType"]) || field(content, ["type"]),
    section: field(item, ["section", "categoryName"]),
    duration: level === "contents" ? field(obj(content.videoDetails), ["duration"]) : "",
    teacherName: level === "chapters" ? field(item, ["teacherName"]) ||
      [field(obj(item.teacher), ["firstName"]), field(obj(item.teacher), ["lastName"])].filter(Boolean).join(" ") : "",
    teacherId: level === "chapters" && ID.test(field(obj(item.teacher), ["_id", "id"]))
      ? field(obj(item.teacher), ["_id", "id"]) : "",
    subjectId: level === "chapters" && ID.test(field(item, ["subjectId"]))
      ? field(item, ["subjectId"]) : "",
    imageUrl: level === "chapters" ? safeTeacherImage(item) : "",
    fallbackImageUrl: level === "chapters" ? publicImage(item.imageId) : "",
    year: level === "chapters" ? field(obj(item.year), ["name", "value"]) : "",
    courseType: level === "chapters" ? field(obj(item.courseType), ["name", "value"]) : "",
    batchLabel: level === "chapters" ? field(obj(item.batchType), ["name", "value"]) : "",
    url: "" // never relay fileId/videoUrl/signed media/DRM
  };
}
function targetUrl(level: KhazanaLevel, selected: KhazanaSelection[], page: number): URL {
  const ids = selected.map((item) => item.id);
  const depth = { subjects: 1, chapters: 2, topics: 3, subtopics: 4, contents: 5 }[level];
  if (ids.length < depth || ids.slice(0, depth).some((id) => !ID.test(id))) {
    throw new Error("Invalid Khazana selection. Return to the program and retry.");
  }
  const program = "/v2/programs/" + ids[0];
  const subject = program + "/subjects/" + ids[1];
  const chapter = subject + "/chapters/" + ids[2];
  const topic = chapter + "/topics/" + ids[3];
  const paths: Record<KhazanaLevel, string> = {
    subjects: program + "/subjects",
    chapters: subject + "/chapters/list",
    topics: chapter + "/topics/list",
    subtopics: topic + "/contents/sub-topic",
    contents: topic + "/sub-topic/" + ids[4] + "/contents"
  };
  const url = new URL(paths[level], API_BASE);
  if (level !== "subjects") url.searchParams.set("page", String(page));
  if (level === "chapters") url.searchParams.set("limit", "10");
  return url;
}

export async function fetchPublicKhazanaCatalog(
  level: KhazanaLevel,
  selected: KhazanaSelection[],
  page: number,
  signal: AbortSignal
): Promise<KhazanaCatalog> {
  if (!Number.isSafeInteger(page) || page < 1 || page > 200) {
    throw new Error("Invalid Khazana page.");
  }
  const url = targetUrl(level, selected, page);
  // A simple public GET matches the independently verified live 200 response
  // from /subjects. Avoid custom client headers, preflight, credentials and
  // attempts to impersonate pw.live's browser origin.
  const requestOptions: RequestInit = {
    method: "GET",
    mode: "cors",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal,
    headers: { "Accept": "application/json" }
  };
  let response = await fetch(url.toString(), requestOptions);
  // PW currently serves /subjects successfully while the older /filters
  // listing returns HTTP 400 on this program. Keep /filters as a documented
  // compatibility fallback ONLY for invalid/missing route (400/404), not for
  // explicit access denials (401/403) or rate limits.
  if (level === "subjects" && [400, 404].includes(response.status)) {
    const filterUrl = new URL("/v2/programs/" + selected[0].id + "/filters", API_BASE);
    response = await fetch(filterUrl.toString(), requestOptions);
  }
  if (!response.ok) {
    throw new Error("PW public catalogue denied browser access (HTTP " + response.status + ").");
  }
  const raw: unknown = await response.json();
  if (obj(raw).success === false) {
    throw new Error("PW returned a catalogue error.");
  }
  const entries = bodyList(raw, level);
  if (!entries) throw new Error("PW returned an unrecognized catalogue response.");
  const items = entries.slice(0, MAX_ITEMS).map((x) => mapEntry(x, level))
    .filter((x): x is KhazanaEntry => x !== null);
  const data = obj(obj(raw).data);
  const pagination = obj(data.pagination);
  const hasMoreField = [data.hasMore, data.hasNextPage, obj(raw).hasMore, pagination.hasNextPage]
    .find((x) => typeof x === "boolean");
  const total = [data.total, data.totalCount, obj(raw).total, pagination.total]
    .find((x) => typeof x === "number" && Number.isFinite(x)) as number | undefined;
  // Captured PW API paginates topic and content listings in groups of 20.
  // Using MAX_ITEMS=50 here incorrectly suppresses Load More after page 1.
  const limit = level === "chapters" ? 10 :
    level === "topics" || level === "contents" ? 20 : MAX_ITEMS;
  const hasMore = typeof hasMoreField === "boolean"
    ? hasMoreField
    : total !== undefined ? page * limit < total
      : level === "subjects" ? false : entries.length >= limit;
  return { success: true, level, page, hasMore, items,
    source: "browser-public-metadata", authMode: "public-browser" };
}


/**
 * User-supplied PW request: GET /v2/programs/:program/teacher/:teacherId/chapters?page=N.
 * The catalogue endpoint is sometimes public. Do not forward a visitor JWT;
 * a denied response stays denied. No media/file links are ever returned.
 */
export async function fetchPublicKhazanaTeacherCourses(
  programId: string, teacherId: string, page: number, signal: AbortSignal
): Promise<KhazanaCatalog> {
  if (![programId, teacherId].every((id) => ID.test(id)) ||
      !Number.isSafeInteger(page) || page < 1 || page > 200) {
    throw new Error("Invalid Khazana teacher or page.");
  }
  const url = new URL(
    "/v2/programs/" + programId + "/teacher/" + teacherId + "/chapters", API_BASE
  );
  url.searchParams.set("page", String(page));
  const response = await fetch(url.toString(), {
    method: "GET", mode: "cors", credentials: "omit",
    redirect: "error", cache: "no-store", signal,
    headers: { Accept: "application/json" }
  });
  if (!response.ok) throw new Error("PW teacher catalogue HTTP " + response.status);
  const body: unknown = await response.json();
  if (obj(body).success === false) throw new Error("PW teacher catalogue unavailable.");
  const entries = bodyList(body, "chapters");
  if (!entries) throw new Error("Unrecognized teacher catalogue response.");
  const items = entries.slice(0, MAX_ITEMS)
    .map((value) => mapEntry(value, "chapters"))
    .filter((value): value is KhazanaEntry => value !== null);
  const data = obj(obj(body).data);
  const pager = obj(data.pagination);
  const flag = [data.hasMore, data.hasNextPage, obj(body).hasMore, pager.hasNextPage]
    .find((value) => typeof value === "boolean");
  const total = [data.total, data.totalCount, obj(body).total, pager.total]
    .find((value) => typeof value === "number" && Number.isFinite(value)) as number | undefined;
  // Provider pages are capped at ten rows in the captured endpoint. A short
  // or empty page terminates fallback pagination (dedupe additionally guards
  // repeated pages upstream).
  const hasMore = typeof flag === "boolean" ? flag
    : total !== undefined ? page * 10 < total : entries.length >= 10;
  return { success: true, level: "chapters", page, hasMore,
    items, source: "browser-public-metadata", authMode: "public-browser" };
}

/**
 * GET /v2/programs/:id/filters?teacherId=:teacherId may return HTTP 400 to
 * anonymous browsers. Missing/denied facets are not fabricated: callers
 * derive filters from already fetched courses, and can retry when permitted.
 */
export async function fetchPublicKhazanaTeacherFilters(
  programId: string, teacherId: string, signal: AbortSignal
): Promise<Record<string, string[]>> {
  if (![programId, teacherId].every((id) => ID.test(id))) {
    throw new Error("Invalid Khazana teacher filters.");
  }
  const url = new URL("/v2/programs/" + programId + "/filters", API_BASE);
  url.searchParams.set("teacherId", teacherId);
  const response = await fetch(url.toString(), {
    method: "GET", mode: "cors", credentials: "omit",
    redirect: "error", cache: "no-store", signal,
    headers: { Accept: "application/json" }
  });
  if (!response.ok) throw new Error("PW teacher filters HTTP " + response.status);
  const body: unknown = await response.json();
  const data = obj(obj(body).data);
  const facets: Record<string, string[]> = {};
  for (const filter of Array.isArray(data.filters) ? data.filters : []) {
    const item = obj(filter);
    const key = field(item, ["key", "name"]);
    if (!/^(subjectId|courseType|year|batchType)$/i.test(key)) continue;
    const values = Array.isArray(item.options) ? item.options : [];
    facets[key] = values.map((value) => field(obj(value), ["name", "label", "value"]))
      .filter(Boolean);
  }
  return facets;
}
