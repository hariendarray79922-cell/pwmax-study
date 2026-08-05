"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";

type TabKey = "description" | "classes" | "tests" | "infinity" | "announcements";

type Batch = {
  id: string;
  batchId?: string;
  scheduleBatchId?: string;
  externalId?: string;
  name: string;
  title?: string;
  imageUrl?: string;
  image_url?: string;
  language?: string;
  description?: string;
  shortDescription?: string;
  subtitle?: string;
  exam?: string;
  startDate?: string;
  start_date?: string;
  endDate?: string;
  end_date?: string;
  price?: number;
  isFree?: boolean;
  [key: string]: unknown;
};

type Subject = {
  id: string;
  name: string;
  slug?: string;
  imageUrl?: string;
  teacherNames?: string[];
  raw?: unknown;
};

type ClassItem = {
  id: string;
  childId?: string;
  subjectId?: string;
  title: string;
  teacherId?: string;
  teacherName?: string;
  teacherImageUrl?: string;
  scheduleImageUrl?: string;
  startTime?: string;
  endTime?: string;
  status?: string;
  raw?: unknown;
};

type TestItem = {
  id: string;
  title: string;
  totalQuestions?: number;
  totalMarks?: number;
  durationMinutes?: number;
  startTime?: string;
  endTime?: string;
  status?: string;
  attempted?: boolean;
  raw?: unknown;
};

type SyllabusModalState = {
  open: boolean;
  testId: string;
  title: string;
  loading: boolean;
  html: string;
  error: string;
};

type InfinityItem = {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl?: string;
  url?: string;
  raw?: unknown;
};

type Announcement = {
  id: string;
  title: string;
  message?: string;
  createdAt?: string;
  authorName?: string;
  authorImageUrl?: string;
  imageUrls: string[];
  raw?: unknown;
};

type LoadState = {
  loading: boolean;
  loaded: boolean;
  error: string;
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "";

const ASSET_BASE = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev";
const LOGO_URL = `${ASSET_BASE}/logos/logo.png`;
const TELEGRAM_URL = "https://t.me/pwmax";
const THEME_KEY = "pwmax_theme";

const ENROLLED_OBJECT_KEYS = [
  "pwmax:enrolled-batches",
  "enrolled_batches",
  "pwmax_enrolled_batches",
] as const;

const ENROLLED_ID_KEY = "pwmax:enrolled-batch-ids";
const SELECTED_ID_KEYS = [
  "selected_batch",
  "pwmax:selected-batch-id",
  "pwmax_selected_batch",
  "pwmax_selected_schedule_batch",
] as const;
const SELECTED_OBJECT_KEYS = [
  "pwmax:selected-batch-summary",
  "pwmax_selected_batch_object",
] as const;

const INITIAL_LOAD_STATE: Record<TabKey, LoadState> = {
  description: { loading: false, loaded: false, error: "" },
  classes: { loading: false, loaded: false, error: "" },
  tests: { loading: false, loaded: false, error: "" },
  infinity: { loading: false, loaded: false, error: "" },
  announcements: { loading: false, loaded: false, error: "" },
};

function apiUrl(path: string) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return API_BASE ? `${API_BASE.replace(/\/+$/, "")}${clean}` : clean;
}

function text(value: unknown, fallback = "") {
  if (value === null || value === undefined) return fallback;
  const result = String(value).trim();
  return result || fallback;
}

function firstText(...values: unknown[]) {
  for (const value of values) {
    const result = text(value);
    if (result) return result;
  }
  return "";
}

function numberValue(...values: unknown[]) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeBatch(raw: any, fallbackId = ""): Batch {
  const name = firstText(
    raw?.name,
    raw?.title,
    raw?.batchName,
    raw?.batch_name,
    raw?.displayName,
    "Selected Batch"
  );

  const id = firstText(
    raw?.id,
    raw?._id,
    raw?.batchId,
    raw?.batch_id,
    raw?.scheduleBatchId,
    raw?.externalId,
    fallbackId
  );

  const upstreamId = firstText(
    raw?.scheduleBatchId,
    raw?.schedule_batch_id,
    raw?.externalId,
    raw?.external_id,
    raw?.pwBatchId,
    raw?.pw_batch_id,
    raw?.penpencilBatchId,
    raw?.penpencil_batch_id,
    raw?.batchId,
    raw?.batch_id,
    id,
    fallbackId
  );

  const image = firstText(
    raw?.imageUrl,
    raw?.image_url,
    raw?.image,
    raw?.banner,
    raw?.bannerUrl,
    raw?.thumbnail,
    raw?.thumbnailUrl
  );

  return {
    ...raw,
    id: id || fallbackId,
    batchId: upstreamId || id || fallbackId,
    scheduleBatchId: upstreamId || id || fallbackId,
    externalId: upstreamId || id || fallbackId,
    name,
    title: name,
    imageUrl: image,
    image_url: image,
    language: firstText(raw?.language, raw?.lang, "Hinglish"),
    description: firstText(raw?.description, raw?.subtitle, raw?.exam),
    shortDescription: firstText(raw?.shortDescription, raw?.short_description),
    subtitle: firstText(raw?.subtitle, raw?.description, raw?.exam),
    exam: firstText(raw?.exam, raw?.category, raw?.target),
    startDate: firstText(raw?.startDate, raw?.start_date, raw?.startsAt),
    start_date: firstText(raw?.start_date, raw?.startDate, raw?.startsAt),
    endDate: firstText(raw?.endDate, raw?.end_date, raw?.endsAt),
    end_date: firstText(raw?.end_date, raw?.endDate, raw?.endsAt),
    price: numberValue(raw?.price, raw?.amount, 0),
    isFree: Boolean(raw?.isFree ?? raw?.is_free ?? numberValue(raw?.price) === 0),
  };
}

function batchIds(batch?: Partial<Batch> | null) {
  return Array.from(
    new Set(
      [
        batch?.id,
        batch?.batchId,
        batch?.scheduleBatchId,
        batch?.externalId,
      ]
        .map((value) => text(value))
        .filter(Boolean)
    )
  );
}

function sameBatch(batch: Partial<Batch> | null | undefined, id: string) {
  const needle = text(id);
  return Boolean(needle && batchIds(batch).includes(needle));
}

function readEnrolledBatches() {
  if (typeof window === "undefined") return [] as Batch[];

  const merged = new Map<string, Batch>();

  for (const key of ENROLLED_OBJECT_KEYS) {
    const rows = safeJsonParse<any[]>(localStorage.getItem(key), []);
    if (!Array.isArray(rows)) continue;

    for (const row of rows) {
      const batch = normalizeBatch(row);
      const keyId = batch.scheduleBatchId || batch.batchId || batch.id;
      if (keyId) merged.set(String(keyId), batch);
    }
  }

  for (const key of SELECTED_OBJECT_KEYS) {
    const row = safeJsonParse<any>(localStorage.getItem(key), null);
    if (!row || typeof row !== "object") continue;
    const batch = normalizeBatch(row);
    const keyId = batch.scheduleBatchId || batch.batchId || batch.id;
    if (keyId && !merged.has(String(keyId))) merged.set(String(keyId), batch);
  }

  return Array.from(merged.values());
}

function writeEnrolledBatches(rows: Batch[]) {
  const clean = rows.map((row) => normalizeBatch(row));
  const ids = Array.from(
    new Set(clean.flatMap((row) => batchIds(row)).filter(Boolean))
  );

  for (const key of ENROLLED_OBJECT_KEYS) {
    localStorage.setItem(key, JSON.stringify(clean));
  }
  localStorage.setItem(ENROLLED_ID_KEY, JSON.stringify(ids));
  window.dispatchEvent(new Event("pwmax_enrolled_update"));
}

function writeSelectedBatch(batch: Batch, routeId: string) {
  const normalized = normalizeBatch(batch, routeId);
  const selectedId =
    normalized.scheduleBatchId ||
    normalized.batchId ||
    normalized.externalId ||
    normalized.id ||
    routeId;

  for (const key of SELECTED_ID_KEYS) {
    localStorage.setItem(key, selectedId);
  }
  for (const key of SELECTED_OBJECT_KEYS) {
    localStorage.setItem(key, JSON.stringify(normalized));
  }

  document.cookie = `selected_batch=${encodeURIComponent(selectedId)}; path=/; max-age=7776000; SameSite=Lax`;
  window.dispatchEvent(new Event("pwmax_selected_batch_update"));
}

function clearSelectedBatch(routeId: string) {
  const selectedValues = SELECTED_ID_KEYS.map((key) => localStorage.getItem(key));
  if (!selectedValues.some((value) => value === routeId)) {
    const objects = SELECTED_OBJECT_KEYS.map((key) =>
      safeJsonParse<any>(localStorage.getItem(key), null)
    );
    if (!objects.some((value) => sameBatch(value, routeId))) return;
  }

  for (const key of SELECTED_ID_KEYS) localStorage.removeItem(key);
  for (const key of SELECTED_OBJECT_KEYS) localStorage.removeItem(key);
  document.cookie = "selected_batch=; path=/; max-age=0; SameSite=Lax";
}

function findLocalBatch(routeId: string) {
  const enrolled = readEnrolledBatches();
  const exact = enrolled.find((row) => sameBatch(row, routeId));
  if (exact) return exact;

  for (const key of SELECTED_OBJECT_KEYS) {
    const value = safeJsonParse<any>(localStorage.getItem(key), null);
    if (value && sameBatch(value, routeId)) return normalizeBatch(value, routeId);
  }

  return normalizeBatch({ id: routeId, batchId: routeId }, routeId);
}


function routeIdFromNavigation(
  params: Record<string, string | string[] | undefined> | null | undefined,
  pathname: string
) {
  const direct =
    params?.batchId ??
    params?.batchid ??
    params?.batchID ??
    Object.values(params || {}).find((value) =>
      Array.isArray(value) ? Boolean(value[0]) : Boolean(value)
    );

  const fromParams = Array.isArray(direct) ? text(direct[0]) : text(direct);
  if (fromParams) {
    try {
      return decodeURIComponent(fromParams);
    } catch {
      return fromParams;
    }
  }

  const parts = String(pathname || "")
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);

  const last = parts[parts.length - 1] || "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function localToday() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatTime(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function extractArray(payload: any, keys: string[] = []) {
  if (Array.isArray(payload)) return payload;

  const candidates = [
    ...keys.map((key) => payload?.[key]),
    payload?.items,
    payload?.data,
    payload?.results,
    payload?.data?.items,
    payload?.data?.data,
    payload?.data?.results,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

async function fetchJson(path: string, signal: AbortSignal) {
  const response = await fetch(apiUrl(path), {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    signal,
    headers: {
      accept: "application/json, text/plain, */*",
      "x-pwmax-client": "batch-tabs-starting-file-token-fallback-v2",
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    throw new Error(
      firstText(
        payload?.message,
        payload?.detail,
        payload?.error,
        `Request failed (${response.status})`
      )
    );
  }
  return payload;
}

function normalizeSubject(raw: any, index: number): Subject {
  const name = firstText(
    raw?.name,
    raw?.title,
    raw?.subject,
    raw?.subjectName,
    raw?.displayName,
    `Subject ${index + 1}`
  );

  const teachers = extractArray(raw?.teachers || raw?.faculties).map((item: any) =>
    firstText(item?.name, item?.teacherName, item)
  ).filter(Boolean);

  return {
    id: firstText(raw?._id, raw?.id, raw?.subjectId, raw?.batchSubjectId, raw?.slug, String(index)),
    name,
    slug: firstText(raw?.slug, raw?.subjectSlug),
    imageUrl: firstText(raw?.imageUrl, raw?.image, raw?.thumbnail, raw?.icon),
    teacherNames: teachers,
    raw,
  };
}

function normalizeClass(raw: any, index: number): ClassItem {
  const teacher =
    raw?.teacher ||
    raw?.faculty ||
    raw?.teacherDetails ||
    raw?.facultyDetails ||
    raw?.teacherData ||
    raw?.facultyData ||
    raw?.teachers?.[0] ||
    raw?.faculties?.[0] ||
    raw?.videoDetails?.teacher ||
    raw?.videoDetails?.faculty ||
    {};

  return {
    id: firstText(
      raw?.id,
      raw?._id,
      raw?.childId,
      raw?.scheduleId,
      String(index)
    ),
    childId: firstText(
      raw?.childId,
      raw?.videoId,
      raw?.videoDetails?._id,
      raw?.id,
      raw?._id
    ),
    subjectId: firstText(
      raw?.subjectId,
      raw?.batchSubjectId,
      raw?.subject?._id
    ),
    title: firstText(
      raw?.title,
      raw?.topic,
      raw?.name,
      raw?.videoDetails?.name,
      "Class"
    ),
    teacherId: firstText(
      raw?.teacherId,
      raw?.teacher_id,
      raw?.facultyId,
      raw?.faculty_id,
      teacher?._id,
      teacher?.id
    ),
    teacherName: firstText(
      raw?.teacherName,
      raw?.teacher_name,
      raw?.facultyName,
      raw?.faculty_name,
      teacher?.name,
      teacher?.fullName,
      teacher?.displayName,
      "PW Faculty"
    ),
    teacherImageUrl: mediaUrl([
      raw?.teacherImageUrl,
      raw?.teacher_image_url,
      raw?.teacherImage,
      raw?.teacher_image,
      raw?.facultyImageUrl,
      raw?.faculty_image_url,
      raw?.facultyImage,
      raw?.faculty_image,
      teacher?.imageUrl,
      teacher?.image_url,
      teacher?.image,
      teacher?.profilePic,
      teacher?.profileImage,
      teacher?.profileImageUrl,
      raw?.videoDetails?.teacherImageUrl,
      raw?.videoDetails?.facultyImageUrl
    ]),
    scheduleImageUrl: mediaUrl([
      raw?.scheduleImageUrl,
      raw?.schedule_image_url,
      raw?.thumbnailUrl,
      raw?.thumbnail_url,
      raw?.videoDetails?.thumbnailUrl,
      raw?.videoDetails?.imageUrl,
      raw?.imageUrl,
      raw?.image
    ]),
    startTime: firstText(
      raw?.startTime,
      raw?.start_time,
      raw?.date,
      raw?.scheduledAt
    ),
    endTime: firstText(
      raw?.endTime,
      raw?.end_time,
      raw?.endsAt,
      raw?.endDate
    ),
    status: firstText(raw?.status, raw?.tag, raw?.state),
    raw,
  };
}

function testDurationMinutes(raw: any) {
  const direct = numberValue(
    raw?.durationMinutes,
    raw?.durationInMinutes,
    raw?.testDurationMinutes,
    raw?.timeLimitMinutes
  );
  if (direct > 0) return Math.round(direct);

  const seconds = numberValue(
    raw?.durationInSeconds,
    raw?.durationSeconds,
    raw?.testDurationSeconds
  );
  if (seconds > 0) return Math.max(1, Math.round(seconds / 60));

  const generic = numberValue(raw?.duration, raw?.testDuration, raw?.timeLimit);
  if (generic > 0) {
    // PW payloads sometimes return seconds in the generic duration field.
    return generic > 1440 ? Math.max(1, Math.round(generic / 60)) : Math.round(generic);
  }

  const start = firstText(raw?.startTime, raw?.startsAt, raw?.startDate);
  const end = firstText(raw?.endTime, raw?.endsAt, raw?.endDate);
  const startMs = start ? new Date(start).getTime() : NaN;
  const endMs = end ? new Date(end).getTime() : NaN;
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
    return Math.max(1, Math.round((endMs - startMs) / 60000));
  }

  return 0;
}

function normalizeTest(raw: any, index: number): TestItem {
  const nested = raw?.test || raw?.testDetails || raw?.testData || {};
  return {
    id: firstText(raw?._id, raw?.id, raw?.testId, nested?._id, nested?.id, String(index)),
    title: firstText(raw?.title, raw?.name, raw?.testName, nested?.title, nested?.name, `Test ${index + 1}`),
    totalQuestions: numberValue(
      raw?.totalQuestions,
      raw?.questionsCount,
      raw?.questionCount,
      nested?.totalQuestions,
      nested?.questionsCount
    ),
    totalMarks: numberValue(
      raw?.totalMarks,
      raw?.marks,
      raw?.maximumMarks,
      nested?.totalMarks,
      nested?.marks
    ),
    durationMinutes: testDurationMinutes({ ...nested, ...raw }),
    startTime: firstText(raw?.startTime, raw?.startsAt, raw?.startDate, nested?.startTime, nested?.startDate),
    endTime: firstText(raw?.endTime, raw?.endsAt, raw?.endDate, nested?.endTime, nested?.endDate),
    status: firstText(
      raw?.status,
      raw?.testStatus,
      raw?.attemptStatus,
      raw?.testActivityStatus,
      nested?.status
    ),
    attempted: Boolean(
      raw?.isAttempted ||
      raw?.attempted ||
      raw?.isCompleted ||
      raw?.completed ||
      nested?.isAttempted
    ),
    raw,
  };
}

function normalizeInfinity(raw: any, index: number): InfinityItem {
  return {
    id: firstText(raw?._id, raw?.id, raw?.slug, String(index)),
    title: firstText(raw?.title, raw?.name, `Learning item ${index + 1}`),
    subtitle: firstText(raw?.subtitle, raw?.description, raw?.subjectName),
    imageUrl: firstText(raw?.imageUrl, raw?.image, raw?.thumbnail, raw?.banner),
    url: firstText(raw?.url, raw?.link, raw?.webUrl),
    raw,
  };
}

function mediaUrl(value: any): string {
  if (!value) return "";

  if (typeof value === "string") {
    const raw = value.trim();
    if (!raw) return "";
    if (raw.startsWith("//")) return `https:${raw}`;
    if (/^https?:\/\//i.test(raw) || raw.startsWith("/")) return raw;

    if (/\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(raw)) {
      const clean = raw.replace(/^\/+/, "");
      if (clean.startsWith("ADMIN/")) {
        return `https://static.pw.live/5eb393ee95fab7468a79d189/${clean}`;
      }
      return `https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/${clean}`;
    }
    return "";
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const url = mediaUrl(item);
      if (url) return url;
    }
    return "";
  }

  if (typeof value === "object") {
    const direct = firstText(
      value?.url,
      value?.imageUrl,
      value?.image_url,
      value?.fileUrl,
      value?.file_url,
      value?.downloadUrl,
      value?.download_url,
      value?.src
    );
    const directUrl = mediaUrl(direct);
    if (directUrl) return directUrl;

    const base = firstText(value?.baseUrl, value?.base_url, value?.host, value?.fileBaseUrl);
    const key = firstText(value?.key, value?.path, value?.fileKey, value?.file_key, value?.name);
    if (base && key) return `${base.replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`;

    const nested = mediaUrl(value?.image || value?.file || value?.media || value?.attachment);
    if (nested) return nested;
  }

  return "";
}

function teacherAvatarApi(item: ClassItem, batchId: string) {
  const params = new URLSearchParams({
    name: item.teacherName || "PW Faculty",
    id: item.teacherId || "",
    batchId,
  });

  return `/api/teacher-avatar?${params.toString()}`;
}

function classTeacherImage(item: ClassItem, batchId: string) {
  const direct = mediaUrl(item.teacherImageUrl);

  if (direct) return direct;

  return teacherAvatarApi(item, batchId);
}

function classTeacherFallback(item: ClassItem, batchId: string) {
  return mediaUrl(item.teacherImageUrl)
    ? teacherAvatarApi(item, batchId)
    : "";
}

function announcementImages(raw: any) {
  const candidates = [
    raw?.imageUrl,
    raw?.image_url,
    raw?.image,
    raw?.images,
    raw?.banner,
    raw?.bannerUrl,
    raw?.thumbnail,
    raw?.thumbnailUrl,
    raw?.noticeImage,
    raw?.notificationImage,
    raw?.attachment,
    raw?.attachments,
    raw?.attachmentIds,
    raw?.files,
    raw?.fileIds,
    raw?.media,
    raw?.data?.images,
    raw?.data?.attachments,
  ];

  const urls: string[] = [];
  const add = (value: any) => {
    if (Array.isArray(value)) {
      value.forEach(add);
      return;
    }
    const url = mediaUrl(value);
    if (url && !urls.includes(url)) urls.push(url);
  };

  candidates.forEach(add);
  return urls;
}

function announcementAuthor(raw: any) {
  const author = raw?.createdBy || raw?.author || raw?.user || raw?.sender || raw?.created_by || {};
  const fullName = [author?.firstName, author?.lastName].filter(Boolean).join(" ").trim();

  return {
    name: firstText(author?.name, author?.displayName, fullName, raw?.authorName, "PW Team"),
    imageUrl: mediaUrl(
      author?.imageUrl ||
      author?.image ||
      author?.profilePic ||
      author?.profileImage ||
      raw?.authorImageUrl
    ),
  };
}

function normalizeAnnouncement(raw: any, index: number): Announcement {
  const author = announcementAuthor(raw);
  return {
    id: firstText(raw?._id, raw?.id, raw?.announcementId, String(index)),
    title: firstText(raw?.title, raw?.subject, raw?.name, "Announcement"),
    message: firstText(raw?.message, raw?.description, raw?.content, raw?.body, raw?.text),
    createdAt: firstText(raw?.createdAt, raw?.date, raw?.publishedAt, raw?.updatedAt),
    authorName: author.name,
    authorImageUrl: author.imageUrl,
    imageUrls: announcementImages(raw),
    raw,
  };
}


function announcementUniqueKey(item: Announcement) {
  return [
    item.id,
    item.createdAt || "",
    item.title || "",
    item.message || "",
  ].join("|");
}

function mergeAnnouncements(
  current: Announcement[],
  incoming: Announcement[]
) {
  const seen = new Set(current.map(announcementUniqueKey));
  const merged = [...current];
  let added = 0;

  for (const item of incoming) {
    const key = announcementUniqueKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    added += 1;
  }

  return { merged, added };
}

function announcementPagination(payload: any, requestedPage: number, rowCount: number) {
  const page = Math.max(
    1,
    Number(
      payload?.page ||
      payload?.pagination?.page ||
      requestedPage
    ) || requestedPage
  );

  const rawNext =
    payload?.nextPage ??
    payload?.pagination?.nextPage ??
    payload?.data?.nextPage ??
    null;

  const nextPage =
    rawNext === null || rawNext === false || rawNext === ""
      ? page + 1
      : Math.max(page + 1, Number(rawNext) || page + 1);

  const explicitHasMore =
    payload?.hasMore ??
    payload?.pagination?.hasMore ??
    payload?.data?.hasMore;

  const hasMore =
    typeof explicitHasMore === "boolean"
      ? explicitHasMore
      : rowCount > 0;

  return {
    page,
    nextPage,
    hasMore,
  };
}

function formatAnnouncementDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function escapeHtmlText(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function announcementMessageHtml(value?: string) {
  const input = String(value || "").trim();
  if (!input) return "";

  const source = /<\/?[a-z][\s\S]*>/i.test(input)
    ? input
    : escapeHtmlText(input).replace(/\n/g, "<br />");

  return sanitizeDescription(source).replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
  );
}

function sanitizeDescription(html: string) {
  if (!html) return "";
  if (typeof window === "undefined") return html;

  const parser = new DOMParser();
  const documentValue = parser.parseFromString(html, "text/html");

  documentValue
    .querySelectorAll("script,style,link,meta,iframe,object,embed,form")
    .forEach((node) => node.remove());

  documentValue.querySelectorAll("*").forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      if (name.startsWith("on") || name === "srcdoc") {
        element.removeAttribute(attribute.name);
      }
      if ((name === "href" || name === "src") && value.startsWith("javascript:")) {
        element.removeAttribute(attribute.name);
      }
      if (name === "style") element.removeAttribute("style");
    }
  });

  return documentValue.body.innerHTML;
}

function getStoredUser() {
  if (typeof window === "undefined") return { name: "PWMax User", initials: "PW" };

  const candidates = [
    safeJsonParse<any>(localStorage.getItem("pwmax_user"), null),
    safeJsonParse<any>(localStorage.getItem("profile"), null),
    safeJsonParse<any>(localStorage.getItem("pwmax_profile"), null),
  ];
  const user = candidates.find((item) => item && typeof item === "object") || {};
  const name = firstText(user?.name, user?.fullName, user?.firstName, "PWMax User");
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "PW";
  return { name, initials };
}

function applyTheme(theme: string) {
  localStorage.setItem(THEME_KEY, theme);
  const resolved =
    theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;
  document.documentElement.setAttribute("data-pw-theme", resolved);
}

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  const paths: Record<string, React.ReactNode> = {
    study: <><path d="M12 7v14"/><path d="M3 18V4h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5v14h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></>,
    batches: <><path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/></>,
    cap: <><path d="m2 10 10-5 10 5-10 5z"/><path d="M6 12.5V16c3 2 9 2 12 0v-3.5"/><path d="M22 10v6"/></>,
    send: <><path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/></>,
    heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>,
    test: <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 3v4h6V3"/><path d="m8 14 2 2 5-5"/></>,
    contact: <><rect x="3" y="4" width="18" height="18" rx="2"/><circle cx="12" cy="11" r="3"/><path d="M7 22v-2a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2"/></>,
    menu: <><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/></>,
    back: <path d="m15 18-6-6 6-6"/>,
    moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>,
    share: <><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.7 6.8-4"/><path d="m8.6 13.3 6.8 4"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M10 21h4"/></>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    calendar: <><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4"/><path d="M16 2v4"/><path d="M3 10h18"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/></>,
    book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5z"/><path d="M4 6v13.5"/></>,
    retry: <><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></>,
  };

  return <svg {...common}>{paths[name] || <circle cx="12" cy="12" r="9"/>}</svg>;
}

const CSS = `
*{box-sizing:border-box}body{margin:0}
:root{--bg:#f8fafc;--panel:#fff;--panel2:#f8fafc;--text:#0f172a;--muted:#64748b;--border:#dbe3ee;--soft:#f1f5f9;--active:#24292f;--activeText:#fff;--purple:#6d5dfc;--green:#22c55e;--danger:#ef4444;--shadow:0 2px 9px rgba(15,23,42,.08)}
html[data-pw-theme="dark"]{--bg:#020617;--panel:#0b1220;--panel2:#111827;--text:#e5e7eb;--muted:#94a3b8;--border:#243244;--soft:#111827;--active:#e5e7eb;--activeText:#020617;--shadow:0 2px 14px rgba(0,0,0,.38)}
.pw-page{display:flex;min-height:100vh;background:var(--bg);color:var(--text);font-family:Inter,Arial,system-ui,sans-serif}
.pw-side{width:256px;min-width:256px;height:100vh;position:sticky;top:0;background:var(--panel);border-right:1px solid var(--border);z-index:45;overflow:auto}
.pw-brand{height:74px;display:flex;align-items:center;gap:11px;padding:0 24px;border-bottom:1px solid var(--border);font-size:18px;font-weight:900}
.pw-logo{width:34px;height:34px;border-radius:50%;object-fit:cover;background:var(--soft);flex:0 0 auto}
.pw-nav{padding:16px 7px;display:flex;flex-direction:column;gap:6px}
.pw-nav a{display:flex;align-items:center;gap:12px;padding:13px 16px;border-radius:7px;color:var(--text);text-decoration:none;font-size:14px;transition:.15s}
.pw-nav a:hover{background:var(--soft)}.pw-nav a.active{background:var(--active);color:var(--activeText)}
.pw-main{flex:1;min-width:0}.pw-head{height:58px;border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--panel) 94%,transparent);backdrop-filter:blur(12px);display:flex;align-items:center;justify-content:space-between;padding:0 24px;position:sticky;top:0;z-index:40}
.pw-head-left,.pw-right{display:flex;align-items:center;gap:13px}.pw-back,.pw-mobile-menu,.pw-icon-btn{border:0;background:transparent;color:var(--text);cursor:pointer;display:flex;align-items:center;justify-content:center}
.pw-back{gap:8px;font-size:14px}.pw-mobile-menu{display:none}.pw-icon-btn{width:34px;height:34px;border-radius:8px}.pw-icon-btn:hover{background:var(--soft)}
.pw-user-name{font-size:14px;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pw-avatar{width:34px;height:34px;border-radius:50%;border:0;background:var(--soft);color:var(--text);font-size:12px;font-weight:900}
.pw-wrap{max-width:1240px;margin:0 auto;padding:18px 18px 34px}.batch-shell{border:1px solid var(--border);border-radius:18px 18px 0 0;background:var(--panel);overflow:hidden;box-shadow:var(--shadow)}
.batch-hero{min-height:110px;padding:24px 28px;display:flex;align-items:center;justify-content:space-between;gap:20px;background:radial-gradient(circle at 85% 10%,rgba(255,255,255,.28),transparent 18%),linear-gradient(110deg,#5d4df3,#7868ff 58%,#8d7cff);color:#fff;position:relative;overflow:hidden}
.batch-hero:after{content:"";position:absolute;right:42px;bottom:-44px;width:150px;height:150px;border-radius:42px;background:rgba(255,255,255,.1);transform:rotate(14deg)}
.batch-hero-copy{position:relative;z-index:2;min-width:0}.batch-hero h1{font-size:28px;line-height:1.2;margin:0 0 8px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.batch-hero p{margin:0;font-size:13px;opacity:.88}
.batch-tabs-row{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid var(--border);padding:0 14px}.batch-tabs{display:flex;gap:17px;overflow-x:auto;scrollbar-width:none}.batch-tabs::-webkit-scrollbar{display:none}.batch-tab{border:0;border-bottom:4px solid transparent;background:transparent;color:var(--text);padding:14px 3px 11px;white-space:nowrap;font-size:12px;font-weight:800;cursor:pointer}.batch-tab.active{border-color:var(--purple);color:#5848dd}.batch-actions{display:flex;gap:8px;flex:0 0 auto}.outline-btn{height:32px;border:1px solid var(--border);background:var(--panel);color:var(--text);border-radius:7px;padding:0 11px;display:flex;align-items:center;gap:7px;font-size:11px;font-weight:800;cursor:pointer}.outline-btn:hover{background:var(--soft)}
.content-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;margin-top:18px}.content-card{border:1px solid var(--border);border-radius:10px;background:var(--panel);box-shadow:var(--shadow);padding:20px}.content-card h2,.content-card h3{margin-top:0}.section-heading{font-size:16px;margin:0 0 15px;font-weight:900}.big-heading{font-size:23px;margin:0 0 17px;font-weight:900}
.today-scroll{display:flex;gap:14px;overflow-x:auto;padding:2px 2px 10px;scroll-snap-type:x proximity}
.class-card{width:198px;min-width:198px;border:1px solid var(--border);border-radius:7px;background:var(--panel);overflow:hidden;text-align:left;color:var(--text);cursor:pointer;scroll-snap-align:start;box-shadow:0 3px 10px rgba(15,23,42,.05);transition:transform .12s ease-out,box-shadow .12s ease-out,border-color .12s ease-out}
.class-card:hover{transform:translateY(-2px);border-color:#c7d2fe;box-shadow:0 10px 24px rgba(15,23,42,.10)}
.class-image{height:105px;position:relative;background:radial-gradient(circle at 18% 20%,#d1d5db 0 6px,transparent 7px),radial-gradient(circle at 82% 27%,#d1d5db 0 8px,transparent 9px),radial-gradient(circle at 67% 68%,#d1d5db 0 5px,transparent 6px),linear-gradient(135deg,#ececec,#e3e5e8);display:grid;place-items:center;overflow:hidden}
.class-image img{position:absolute;inset:0;z-index:2;width:100%;height:100%;object-fit:contain;object-position:center bottom}
.class-avatar{position:relative;z-index:1;width:58px;height:58px;border-radius:50%;display:grid;place-items:center;background:#111827;color:#fff;font-size:20px;font-weight:900;margin:0}
.class-teacher-strip{min-height:27px;position:absolute;left:0;right:0;bottom:0;z-index:3;padding:6px 7px;background:rgba(8,15,28,.97);color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;font-size:11px;line-height:15px;font-weight:850}
.class-body{padding:9px}
.class-title{margin-top:8px;font-size:11px;font-weight:900;line-height:15px;height:30px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.class-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--border);font-size:10px;color:var(--muted)}
.status{padding:4px 7px;border-radius:5px;background:#9333ea;color:#fff;font-weight:900}
.status.live{background:#ef4444;color:#fff}
.status.ended{background:#10b981;color:#fff}
.empty-box{min-height:102px;border-radius:9px;background:var(--soft);color:var(--muted);display:grid;place-items:center;text-align:center;padding:18px;font-weight:800}.subjects-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.subject-card{border:1px solid var(--border);background:var(--panel2);border-radius:10px;padding:15px;min-height:112px;display:flex;flex-direction:column;justify-content:space-between}.subject-icon{width:34px;height:34px;border-radius:9px;background:#ede9fe;color:#6d28d9;display:grid;place-items:center}.subject-card h4{font-size:14px;margin:11px 0 5px}.subject-card p{font-size:11px;color:var(--muted);margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.simple-description-card{padding:22px 24px}.simple-description-title{margin:0 0 18px;font-size:20px;font-weight:900}.description-html{font-size:14px;line-height:1.7;color:var(--text);overflow-wrap:anywhere}.description-html>:first-child{margin-top:0}.description-html>:last-child{margin-bottom:0}.description-html p{margin:0 0 12px}.description-html h1,.description-html h2,.description-html h3,.description-html h4{margin:18px 0 9px;line-height:1.35;color:var(--text)}.description-html h1{font-size:21px}.description-html h2{font-size:19px}.description-html h3{font-size:17px}.description-html h4{font-size:15px}.description-html ul,.description-html ol{margin:8px 0 14px;padding-left:22px}.description-html li{margin:6px 0}.description-html img{max-width:100%;height:auto;border-radius:8px}.description-html table{width:100%;border-collapse:collapse;margin:12px 0;display:block;overflow-x:auto}.description-html th,.description-html td{border:1px solid var(--border);padding:8px 10px;text-align:left;white-space:nowrap}.description-html a{color:#2563eb;text-decoration:none}.description-html .description-meta-container{display:grid!important;gap:0!important}.description-html .child-container{display:flex!important;align-items:flex-start!important;gap:12px!important;padding:12px 0!important;border-bottom:1px solid var(--border)!important}.description-html .child-container:last-child{border-bottom:0!important}.description-html .icon{width:30px!important;height:30px!important;object-fit:contain!important;flex:0 0 30px!important}.description-html .text-container{display:grid!important;gap:3px!important;min-width:0!important}.description-html .main-text{font-size:14px!important;font-weight:800!important;color:var(--text)!important}.description-html .sub-text,.description-html .text{font-size:13px!important;font-weight:500!important;color:var(--text)!important;line-height:1.6!important}
.tests-head{display:flex;align-items:center;gap:9px;margin-bottom:16px}.tests-head h2{margin:0;font-size:24px}.test-filters{display:flex;flex-wrap:wrap;gap:12px;margin:4px 0 18px}.test-filter{min-height:32px;border:0;border-radius:5px;background:#111827;color:#fff;padding:0 13px;font-size:11px;font-weight:900;display:inline-flex;align-items:center}.tests-grid,.infinity-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.test-card,.infinity-card{border:1px solid var(--border);border-radius:9px;background:var(--panel);padding:16px;box-shadow:0 1px 4px rgba(15,23,42,.04)}.test-card-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.test-card h3,.infinity-card h3{font-size:15px;line-height:1.35;margin:0 0 12px}.test-info{display:grid;gap:7px;font-size:12px;color:var(--muted);padding-bottom:13px;border-bottom:1px solid var(--border)}.test-info span{display:flex;align-items:center;gap:6px}.test-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}.test-action{height:33px;border-radius:5px;font-size:11px;font-weight:900;cursor:pointer}.test-action.primary{border:1px solid #111827;background:#111827;color:#fff}.test-action.secondary{border:1px solid var(--border);background:var(--panel);color:var(--text)}.test-action:disabled{opacity:.55;cursor:not-allowed}.test-badge{flex:0 0 auto;padding:5px 8px;border-radius:999px;font-size:10px;font-weight:900;text-transform:capitalize}.test-badge.missed{background:#f1f5f9;color:#64748b}.test-badge.live{background:#dcfce7;color:#15803d}.test-badge.upcoming{background:#ede9fe;color:#6d28d9}.test-badge.attempted{background:#dbeafe;color:#1d4ed8}.small-pill{padding:5px 8px;border-radius:999px;background:#e0e7ff;color:#4338ca;font-size:10px;font-weight:900}.small-btn{height:30px;border:0;border-radius:6px;background:#111827;color:#fff;padding:0 12px;font-size:10px;font-weight:900}.infinity-card img{width:100%;height:122px;object-fit:cover;border-radius:8px;background:var(--soft);margin-bottom:12px}.infinity-card p{font-size:11px;color:var(--muted);line-height:1.5}.infinity-unavailable{min-height:260px;border:1px dashed var(--border);border-radius:12px;background:linear-gradient(180deg,var(--panel2),var(--panel));display:grid;place-items:center;text-align:center;padding:30px}.infinity-unavailable-icon{width:62px;height:62px;border-radius:50%;background:#ede9fe;color:#6d28d9;display:grid;place-items:center;font-size:30px;margin:0 auto 14px}.infinity-unavailable h3{margin:0 0 8px;font-size:20px}.infinity-unavailable p{margin:0;color:var(--muted);font-size:13px;line-height:1.6}.not-available-pill{display:inline-flex;margin-top:14px;padding:6px 11px;border-radius:999px;background:#f1f5f9;color:#64748b;font-size:11px;font-weight:900}.syllabus-overlay{position:fixed;inset:0;z-index:999;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:18px}.syllabus-modal{width:min(720px,100%);max-height:min(82vh,760px);overflow:hidden;border-radius:14px;background:var(--panel);border:1px solid var(--border);box-shadow:0 28px 90px rgba(0,0,0,.32);display:flex;flex-direction:column}.syllabus-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px;border-bottom:1px solid var(--border)}.syllabus-head h3{margin:0;font-size:17px}.syllabus-close{width:34px;height:34px;border:0;border-radius:50%;background:var(--soft);color:var(--text);font-size:22px;cursor:pointer}.syllabus-body{padding:18px;overflow:auto;font-size:14px;line-height:1.7}.syllabus-body h1,.syllabus-body h2,.syllabus-body h3{font-size:16px}.syllabus-loading{display:grid;gap:10px}.announcement-page{border:1px solid var(--border);border-radius:10px;background:var(--panel);box-shadow:var(--shadow);padding:20px;min-height:360px}.announcement-page-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:25px}.announcement-back{height:30px;border:0;border-radius:5px;background:#111827;color:#fff;padding:0 9px;font-size:11px;font-weight:900;cursor:pointer}.announcement-page-head h2{margin:0;font-size:18px}.announcement-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.announcement-card{border:1px solid var(--border);border-radius:8px;background:var(--panel);padding:13px;box-shadow:0 2px 8px rgba(15,23,42,.06);min-width:0;overflow:hidden}.announcement-author{display:flex;align-items:center;gap:11px;margin-bottom:14px}.announcement-avatar{width:36px;height:36px;border-radius:50%;object-fit:cover;background:var(--soft);border:1px solid var(--border);flex:0 0 auto}.announcement-avatar-fallback{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:#f1f5f9;color:#64748b;border:1px solid var(--border);font-size:11px;font-weight:900;flex:0 0 auto}.announcement-author-copy{min-width:0;display:grid;gap:2px}.announcement-author-copy strong{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.announcement-date{font-size:10px;color:#64748b}.announcement-title{font-size:13px!important;margin:0 0 8px!important;line-height:1.4}.announcement-message{font-size:12px;line-height:1.55;color:var(--text);overflow-wrap:anywhere;margin-bottom:12px}.announcement-message a{color:#2563eb;text-decoration:none}.announcement-media-grid{display:grid;grid-template-columns:1fr;gap:7px;margin-top:10px}.announcement-media-grid.multi{grid-template-columns:repeat(2,minmax(0,1fr))}.announcement-media-button{display:block;width:100%;border:3px solid #b45309;border-radius:4px;padding:0;background:#111827;cursor:zoom-in;overflow:hidden}.announcement-media-button img{display:block;width:100%;height:180px;object-fit:cover;background:#111827}.announcement-media-grid.multi .announcement-media-button img{height:120px}.announcement-image-overlay{position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:18px}.announcement-image-modal{position:relative;width:min(620px,94vw);max-height:88vh;border:14px solid #111827;border-radius:5px;background:#111827;box-shadow:0 28px 90px rgba(0,0,0,.5)}.announcement-image-modal img{display:block;width:100%;max-height:calc(88vh - 28px);object-fit:contain;background:#111827}.announcement-image-close{position:absolute;right:-10px;top:-10px;width:32px;height:32px;border:0;border-radius:50%;background:#fff;color:#111827;font-size:22px;line-height:1;cursor:pointer;box-shadow:0 3px 12px rgba(0,0,0,.3)}.announcement-load-more-wrap{display:flex;flex-direction:column;align-items:center;gap:9px;margin-top:22px}.announcement-load-more{min-width:170px;height:38px;border:0;border-radius:7px;background:#111827;color:#fff;padding:0 18px;font-size:12px;font-weight:900;cursor:pointer;box-shadow:0 4px 12px rgba(15,23,42,.14)}.announcement-load-more:hover{background:#1f2937}.announcement-load-more:disabled{opacity:.6;cursor:wait}.announcement-load-more-error{font-size:11px;color:#dc2626;font-weight:800;text-align:center}.batch-tab.infinity-blocked{color:#dc2626!important;border-color:#ef4444!important;background:#fef2f2!important;cursor:not-allowed!important}.batch-tab.infinity-blocked:hover{color:#dc2626!important}.infinity-unavailable{cursor:not-allowed;border-color:#fecaca!important;background:linear-gradient(180deg,#fff7f7,var(--panel))!important}.infinity-unavailable-icon{background:#fee2e2!important;color:#dc2626!important}.infinity-block-label{display:inline-flex;align-items:center;gap:7px;margin-top:14px;padding:7px 11px;border-radius:999px;background:#fee2e2;color:#b91c1c;font-size:11px;font-weight:900}
.skeleton{position:relative;overflow:hidden;background:var(--soft);border-radius:7px}.skeleton:after{content:"";position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);animation:shine 1.25s infinite}@keyframes shine{to{transform:translateX(100%)}}.skeleton-line{height:14px;margin-bottom:10px}.skeleton-card{height:130px}.error-box{border:1px solid #fecaca;background:#fef2f2;color:#b91c1c;border-radius:9px;padding:16px;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px}.retry-btn{height:32px;border:0;background:#b91c1c;color:#fff;border-radius:6px;padding:0 12px;font-size:11px;font-weight:900;display:flex;align-items:center;gap:6px}.toast{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:999;background:#111827;color:#fff;border-radius:8px;padding:11px 15px;font-size:12px;box-shadow:0 12px 35px rgba(0,0,0,.26)}.mobile-overlay{display:none}
@media(max-width:1050px){.subjects-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.tests-grid,.infinity-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.announcement-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:900px){.pw-side{position:fixed;left:0;top:0;transform:translateX(-105%);transition:.2s;z-index:90}.pw-side.open{transform:translateX(0)}.mobile-overlay.show{display:block;position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:85}.pw-mobile-menu{display:flex}.pw-head{padding:0 10px}.pw-wrap{padding:12px 9px 28px}.batch-tabs-row{align-items:flex-start;flex-direction:column;padding:0 10px 10px}.batch-actions{width:100%;justify-content:flex-end}.batch-hero{padding:20px}.batch-hero h1{font-size:22px}.subjects-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.pw-user-name{max-width:105px}}
@media(max-width:560px){.pw-side{width:256px;min-width:256px}.batch-hero{min-height:94px}.batch-hero h1{font-size:19px}.batch-tabs{gap:13px;width:100%}.batch-actions{justify-content:stretch}.outline-btn{flex:1;justify-content:center}.content-card{padding:14px}.subjects-grid,.tests-grid,.infinity-grid,.announcement-grid{grid-template-columns:1fr}.announcement-page{padding:13px}.announcement-page-head{align-items:flex-start;margin-bottom:17px}.announcement-media-button img{height:auto;max-height:260px}.test-actions{grid-template-columns:1fr 1fr}.class-card{width:198px;min-width:198px}.pw-user-name{display:none}}

/* Final batch-detail polish */
.batch-hero p{
  max-width:760px;
  line-height:1.55;
  white-space:normal;
  overflow:hidden;
  display:-webkit-box;
  -webkit-box-orient:vertical;
  -webkit-line-clamp:2;
}
.description-preview-loading{
  min-height:150px;
  padding:18px;
  border:1px solid var(--border);
  border-radius:11px;
  background:linear-gradient(135deg,var(--panel2),var(--panel));
}
.description-loading-status,
.syllabus-refresh-note{
  width:max-content;
  max-width:100%;
  margin-bottom:14px;
  padding:7px 10px;
  display:flex;
  align-items:center;
  gap:8px;
  border-radius:999px;
  background:#eef2ff;
  color:#4338ca;
  font-size:11px;
  font-weight:900;
}
.description-loading-dot{
  width:7px;
  height:7px;
  flex:0 0 auto;
  border-radius:50%;
  background:#6366f1;
  box-shadow:0 0 0 4px rgba(99,102,241,.12);
  animation:descriptionPulse 1s ease-in-out infinite alternate;
}
@keyframes descriptionPulse{
  to{opacity:.35;transform:scale(.75)}
}
.description-preview-copy{
  color:var(--text);
  opacity:.88;
}
.description-preview-copy p{
  margin:0;
}
.announcement-page{
  background:
    radial-gradient(circle at 95% 0%,rgba(109,93,252,.06),transparent 28%),
    var(--panel);
}
.announcement-page-head{
  position:sticky;
  top:70px;
  z-index:8;
  padding:4px 0 12px;
  background:color-mix(in srgb,var(--panel) 94%,transparent);
  backdrop-filter:blur(10px);
}
.announcement-page-head h2{
  display:flex;
  align-items:center;
  gap:9px;
}
.announcement-count{
  min-width:24px;
  height:24px;
  padding:0 7px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  border-radius:999px;
  background:#ede9fe;
  color:#6d28d9;
  font-size:10px;
  font-weight:900;
}
.announcement-card{
  transition:transform .14s ease-out,box-shadow .14s ease-out,border-color .14s ease-out;
}
.announcement-card:hover{
  transform:translateY(-2px);
  border-color:#c7d2fe;
  box-shadow:0 12px 28px rgba(15,23,42,.10);
}
.announcement-media-button{
  border-color:#92400e;
  transition:transform .12s ease-out,filter .12s ease-out;
}
.announcement-media-button:hover{
  transform:scale(1.01);
  filter:brightness(1.03);
}
.announcement-image-modal{
  width:min(760px,94vw);
  border-width:12px;
  border-radius:10px;
}
.syllabus-modal{
  width:min(806px,calc(100vw - 32px));
  max-height:min(76vh,700px);
  border-radius:10px;
}
.syllabus-head{
  padding:17px 16px;
}
.syllabus-head strong{
  font-size:20px;
}
.syllabus-head h3{
  margin:3px 0 0;
  color:var(--muted);
  font-size:12px;
  font-weight:700;
}
.syllabus-body{
  padding:20px 16px;
  font-size:14px;
  line-height:1.58;
}
.syllabus-content{
  white-space:normal;
}
.syllabus-content p{
  margin:0 0 7px;
}
.test-action.secondary{
  transition:background .12s ease-out,border-color .12s ease-out,transform .12s ease-out;
}
.test-action.secondary:hover{
  border-color:#94a3b8;
  background:var(--soft);
}
.test-action.secondary:active{
  transform:scale(.98);
}
html[data-pw-theme="dark"] .description-loading-status,
html[data-pw-theme="dark"] .syllabus-refresh-note{
  background:#24204a;
  color:#c4b5fd;
}
@media(max-width:700px){
  .announcement-page-head{
    top:62px;
  }
  .syllabus-modal{
    width:100%;
    max-height:88vh;
  }
}

/* FINAL: rounded batch detail design */
.content-card,
.description-card,
.batch-side-card,
.subject-card,
.test-card,
.infinity-card{
  border-radius:15px!important;
}
.class-card{
  border-radius:14px!important;
  box-shadow:0 4px 14px rgba(15,23,42,.06)!important;
}
.class-image{
  border-radius:13px 13px 0 0!important;
}
.announcement-page{
  padding:22px!important;
  border-radius:18px!important;
  background:
    radial-gradient(circle at 96% 0%,rgba(109,93,252,.07),transparent 30%),
    var(--panel)!important;
}
.announcement-grid{
  gap:18px!important;
}
.announcement-card{
  padding:16px!important;
  border-radius:16px!important;
  box-shadow:0 5px 18px rgba(15,23,42,.07)!important;
}
.announcement-media-button{
  overflow:hidden!important;
  border:0!important;
  border-radius:12px!important;
  background:#111827!important;
}
.announcement-media-button img{
  border-radius:11px!important;
}
.announcement-back,
.announcement-load-more,
.test-action,
.small-btn,
.outline-btn{
  border-radius:9px!important;
}
.syllabus-modal{
  border-radius:16px!important;
}
@media(max-width:560px){
  .announcement-page{
    padding:14px!important;
    border-radius:14px!important;
  }
  .announcement-card{
    padding:14px!important;
    border-radius:14px!important;
  }
}
`;

function Sidebar({ open, close }: { open: boolean; close: () => void }) {
  const links = [
    { href: "/study", icon: "study", label: "Study" },
    { href: "/study/batches", icon: "batches", label: "Batches", active: true },
    { href: "/study/mybatches", icon: "cap", label: "My Batches" },
    { href: TELEGRAM_URL, icon: "send", label: "Join Telegram", external: true },
    { href: "/study/donate-batch", icon: "heart", label: "Donate Batch" },
    { href: "/study/test-series", icon: "test", label: "Test Series" },
    { href: "/contact", icon: "contact", label: "Contact Us" },
  ];

  return (
    <>
      <div className={open ? "mobile-overlay show" : "mobile-overlay"} onClick={close} />
      <aside className={open ? "pw-side open" : "pw-side"}>
        <div className="pw-brand">
          <img src={LOGO_URL} alt="PW MAX" className="pw-logo" onError={(event) => { event.currentTarget.src = "/logo.png"; }} />
          <span>PW MAX</span>
          <Icon name="cap" size={21} />
        </div>
        <nav className="pw-nav" onClick={close}>
          {links.map((item) =>
            item.external ? (
              <a key={item.label} href={item.href} target="_blank" rel="noopener noreferrer" className={item.active ? "active" : ""}>
                <Icon name={item.icon} /><span>{item.label}</span>
              </a>
            ) : (
              <Link
                key={item.label}
                href={item.href}
                prefetch
                scroll={false}
                className={item.active ? "active" : ""}
              >
                <Icon name={item.icon} /><span>{item.label}</span>
              </Link>
            )
          )}
        </nav>
      </aside>
    </>
  );
}

function Header({ openMenu }: { openMenu: () => void }) {
  const router = useRouter();
  const [theme, setTheme] = useState("system");
  const [user, setUser] = useState({ name: "PWMax User", initials: "PW" });

  useEffect(() => {
    const saved = localStorage.getItem(THEME_KEY) || "system";
    setTheme(saved);
    applyTheme(saved);
    setUser(getStoredUser());
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
  }

  return (
    <header className="pw-head">
      <div className="pw-head-left">
        <button className="pw-mobile-menu pw-icon-btn" onClick={openMenu} aria-label="Open menu"><Icon name="menu" size={22} /></button>
        <button
          className="pw-back"
          onPointerEnter={() => router.prefetch("/study/batches")}
          onFocus={() => router.prefetch("/study/batches")}
          onClick={() => router.push("/study/batches", { scroll: false })}
        >
          <Icon name="back" /> Back
        </button>
      </div>
      <div className="pw-right">
        <button className="pw-icon-btn" onClick={toggleTheme} aria-label="Change theme"><Icon name="moon" /></button>
        <span className="pw-user-name">Hi, {user.name}</span>
        <button className="pw-avatar" aria-label="Profile">{user.initials}</button>
      </div>
    </header>
  );
}

function LoadingCards({ count = 4 }: { count?: number }) {
  return (
    <div className="subjects-grid">
      {Array.from({ length: count }).map((_, index) => <div key={index} className="skeleton skeleton-card" />)}
    </div>
  );
}

function classStatus(item: ClassItem) {
  const raw = text(item.status).toLowerCase();
  const now = Date.now();
  const start = item.startTime ? new Date(item.startTime).getTime() : NaN;
  const end = item.endTime ? new Date(item.endTime).getTime() : NaN;
  if (raw.includes("live") || (Number.isFinite(start) && now >= start && (!Number.isFinite(end) || now < end))) return "live";
  if (raw.includes("end") || raw.includes("complete") || (Number.isFinite(end) && now >= end)) return "ended";
  return "upcoming";
}


type TestBadgeStatus = "missed" | "live" | "upcoming" | "attempted";

function testBadgeStatus(item: TestItem): TestBadgeStatus {
  if (item.attempted) return "attempted";

  const raw = text(item.status).toLowerCase();
  const now = Date.now();
  const start = item.startTime ? new Date(item.startTime).getTime() : NaN;
  const end = item.endTime ? new Date(item.endTime).getTime() : NaN;

  if (
    raw.includes("missed") ||
    raw.includes("expired") ||
    raw.includes("closed") ||
    raw.includes("ended") ||
    raw.includes("complete")
  ) return "missed";

  if (
    raw.includes("live") ||
    raw.includes("ongoing") ||
    raw.includes("active") ||
    (Number.isFinite(start) && now >= start && (!Number.isFinite(end) || now <= end))
  ) return "live";

  if (
    raw.includes("upcoming") ||
    raw.includes("scheduled") ||
    raw.includes("not_started") ||
    (Number.isFinite(start) && now < start)
  ) return "upcoming";

  if (Number.isFinite(end) && now > end) return "missed";
  return "upcoming";
}

function testBadgeText(status: TestBadgeStatus) {
  if (status === "missed") return "Missed";
  if (status === "live") return "Live";
  if (status === "attempted") return "Attempted";
  return "Upcoming";
}

function syllabusValue(value: any): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(syllabusValue).filter(Boolean).join("<br/>");
  if (typeof value === "object") {
    return firstText(
      value?.en,
      value?.hi,
      value?.html,
      value?.text,
      value?.description,
      value?.content,
      value?.title
    );
  }
  return text(value);
}

function previewDescriptionHtml(...values: unknown[]) {
  const source = firstText(...values);
  if (!source) return "";

  const html = /<\/?[a-z][\s\S]*>/i.test(source)
    ? source
    : `<p>${escapeHtmlText(source)}</p>`;

  return sanitizeDescription(html);
}

function plainDescription(value: unknown, limit = 160) {
  const source = String(value || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();

  if (!source) return "";
  return source.length > limit ? `${source.slice(0, limit - 1).trim()}…` : source;
}

function syllabusFallbackFromTest(item: TestItem) {
  const raw: any = item.raw || {};
  const nested =
    raw?.test ||
    raw?.testDetails ||
    raw?.testData ||
    raw?.details ||
    {};

  const source = firstText(
    syllabusValue(raw?.syllabusHtml),
    syllabusValue(raw?.syllabusHTML),
    syllabusValue(raw?.syllabus),
    syllabusValue(raw?.testSyllabus),
    syllabusValue(raw?.instructionsHtml),
    syllabusValue(raw?.multiGeneralInstructions),
    syllabusValue(raw?.multiTestInstructions),
    syllabusValue(nested?.syllabusHtml),
    syllabusValue(nested?.syllabus),
    syllabusValue(nested?.testSyllabus),
    syllabusValue(nested?.instructionsHtml),
    syllabusValue(nested?.multiGeneralInstructions),
    syllabusValue(nested?.multiTestInstructions)
  );

  return source ? sanitizeDescription(source) : "";
}

export default function BatchDetailPage() {
  const router = useRouter();
  const params = useParams<Record<string, string | string[]>>();
  const pathname = usePathname();
  const routeId = useMemo(
    () => routeIdFromNavigation(params, pathname),
    [params, pathname]
  );

  const [sideOpen, setSideOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("description");
  const previousContentTab = useRef<TabKey>("description");
  const [batch, setBatch] = useState<Batch>(() => normalizeBatch({}, ""));
  const [resolvedBatchId, setResolvedBatchId] = useState("");
  const [hydratedRoute, setHydratedRoute] = useState("");
  const [enrolled, setEnrolled] = useState(false);
  const [loadStates, setLoadStates] = useState<Record<TabKey, LoadState>>(INITIAL_LOAD_STATE);
  const [descriptionHtml, setDescriptionHtml] = useState("");
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tests, setTests] = useState<TestItem[]>([]);
  const [infinityItems, setInfinityItems] = useState<InfinityItem[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [announcementPage, setAnnouncementPage] = useState(1);
  const [announcementNextPage, setAnnouncementNextPage] = useState(2);
  const [announcementHasMore, setAnnouncementHasMore] = useState(false);
  const [announcementLoadingMore, setAnnouncementLoadingMore] = useState(false);
  const [announcementLoadMoreError, setAnnouncementLoadMoreError] = useState("");
  const [announcementImage, setAnnouncementImage] = useState<{ src: string; alt: string } | null>(null);
  const [toast, setToast] = useState("");
  const [batchMetaLoading, setBatchMetaLoading] = useState(true);
  const [batchMetaError, setBatchMetaError] = useState("");
  const [syllabusModal, setSyllabusModal] = useState<SyllabusModalState>({
    open: false,
    testId: "",
    title: "",
    loading: false,
    html: "",
    error: "",
  });
  const metadataSequence = useRef(0);
  const syllabusController = useRef<AbortController | null>(null);
  const announcementMoreController = useRef<AbortController | null>(null);
  const syllabusCache = useRef<Record<string, string>>({});
  const loadStateRef = useRef<Record<TabKey, LoadState>>({
    description: { loading: false, loaded: false, error: "" },
    classes: { loading: false, loaded: false, error: "" },
    tests: { loading: false, loaded: false, error: "" },
    infinity: { loading: false, loaded: false, error: "" },
    announcements: { loading: false, loaded: false, error: "" },
  });
  const controllers = useRef<Partial<Record<TabKey, AbortController>>>({});
  const requestSequence = useRef<Partial<Record<TabKey, number>>>({});

  const apiBatchId = useMemo(
    () => resolvedBatchId || routeId,
    [resolvedBatchId, routeId]
  );

  useEffect(() => {
    [
      "/study",
      "/study/batches",
      "/study/mybatches",
      "/study/donate-batch",
      "/study/test-series",
      "/contact",
    ].forEach((href) => router.prefetch(href));
  }, [router]);

  const candidateBatchIds = useMemo(() => {
    const values = [
      routeId,
      resolvedBatchId,
      batch.scheduleBatchId,
      batch.batchId,
      batch.externalId,
      batch.id,
    ]
      .map((value) => text(value))
      .filter(Boolean);

    return Array.from(new Set(values));
  }, [batch, resolvedBatchId, routeId]);

  const descriptionPreview = useMemo(
    () =>
      previewDescriptionHtml(
        batch.shortDescription,
        batch.description,
        batch.subtitle,
        batch.exam,
        "Classes, notes, tests and complete batch resources are available here."
      ),
    [
      batch.shortDescription,
      batch.description,
      batch.subtitle,
      batch.exam,
    ]
  );

  const heroSummary = useMemo(
    () =>
      plainDescription(
        firstText(
          batch.shortDescription,
          batch.subtitle,
          batch.exam,
          batch.description,
          batch.language,
          "PW MAX Learning Batch"
        ),
        150
      ),
    [
      batch.shortDescription,
      batch.subtitle,
      batch.exam,
      batch.description,
      batch.language,
    ]
  );

  const updateLocalState = useCallback(() => {
    if (!routeId) return;
    const local = findLocalBatch(routeId);
    setBatch((current) => normalizeBatch({ ...current, ...local }, routeId));
    setEnrolled(readEnrolledBatches().some((row) => sameBatch(row, routeId)));
  }, [routeId]);

  useEffect(() => {
    if (!routeId) {
      setBatchMetaLoading(false);
      setBatchMetaError("Batch ID was not found in the URL.");
      return;
    }

    const controller = new AbortController();
    const sequence = metadataSequence.current + 1;
    metadataSequence.current = sequence;

    setHydratedRoute("");
    setResolvedBatchId(routeId);
    setBatchMetaLoading(true);
    setBatchMetaError("");
    updateLocalState();

    void (async () => {
      try {
        const payload = await fetchJson(
          `/api/db-batch?batchId=${encodeURIComponent(routeId)}`,
          controller.signal
        );

        if (metadataSequence.current !== sequence) return;

        const row =
          payload?.data ||
          payload?.batch ||
          payload?.item ||
          payload?.items?.[0] ||
          null;

        if (row && typeof row === "object") {
          const realBatchId = firstText(
            payload?.batchId,
            row?.scheduleBatchId,
            row?.schedule_batch_id,
            row?.batchId,
            row?.batch_id,
            row?.externalId,
            row?.external_id,
            routeId
          );

          const details = normalizeBatch(
            {
              ...row,
              batchId: realBatchId || routeId,
              scheduleBatchId: realBatchId || routeId,
              externalId: realBatchId || routeId,
            },
            routeId
          );

          setResolvedBatchId(realBatchId || routeId);
          setBatch((current) =>
            normalizeBatch({ ...current, ...details }, routeId)
          );
          writeSelectedBatch(details, routeId);
        } else {
          setResolvedBatchId(routeId);
        }
      } catch (error: any) {
        if (error?.name !== "AbortError") {
          setBatchMetaError(
            firstText(error?.message, "Batch information could not be loaded.")
          );
        }
      } finally {
        if (metadataSequence.current === sequence) {
          setBatchMetaLoading(false);
          setHydratedRoute(routeId);
        }
      }
    })();

    return () => controller.abort();
  }, [routeId, updateLocalState]);

  useEffect(() => {
    const update = () => updateLocalState();
    window.addEventListener("storage", update);
    window.addEventListener("pwmax_enrolled_update", update);
    window.addEventListener("pwmax_selected_batch_update", update);
    window.addEventListener("focus", update);

    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener("pwmax_enrolled_update", update);
      window.removeEventListener("pwmax_selected_batch_update", update);
      window.removeEventListener("focus", update);
    };
  }, [updateLocalState]);

  const setTabState = useCallback((tab: TabKey, patch: Partial<LoadState>) => {
    const next = { ...loadStateRef.current[tab], ...patch };
    loadStateRef.current = { ...loadStateRef.current, [tab]: next };
    setLoadStates((current) => ({ ...current, [tab]: next }));
  }, []);

  const loadTab = useCallback(async (tab: TabKey, force = false) => {
    if (!routeId || !apiBatchId) return;
    const currentState = loadStateRef.current[tab];
    if (!force && (currentState.loading || currentState.loaded)) return;

    controllers.current[tab]?.abort();
    const controller = new AbortController();
    controllers.current[tab] = controller;
    const sequence = (requestSequence.current[tab] || 0) + 1;
    requestSequence.current[tab] = sequence;
    setTabState(tab, { loading: true, error: "" });

    const encoded = encodeURIComponent(apiBatchId);

    try {
      if (tab === "description") {
        const payload = await fetchJson(`/api/batch-details?batchId=${encoded}`, controller.signal);
        const details = normalizeBatch(payload?.data || payload?.batch || payload, routeId);
        if (requestSequence.current[tab] !== sequence) return;
        setBatch((current) => normalizeBatch({ ...current, ...details }, routeId));
        writeSelectedBatch(details, routeId);
        setDescriptionHtml(
          sanitizeDescription(
            firstText(
              payload?.data?.shortDescription,
              payload?.data?.description,
              payload?.shortDescription,
              payload?.description,
              details.shortDescription,
              details.description
            )
          )
        );
      }

      if (tab === "classes") {
        const date = localToday();

        const [scheduleResult, subjectsResult] = await Promise.allSettled([
          fetchJson(
            `/api/study/fast-schedule?batchId=${encoded}&candidateBatchIds=${encodeURIComponent(candidateBatchIds.join(","))}&batchSubjectId=&date=${date}&startDate=${date}&endDate=${date}&type=video&page=1`,
            controller.signal
          ),
          fetchJson(
            `/api/batch-subjects?batchId=${encoded}`,
            controller.signal
          ),
        ]);

        if (requestSequence.current[tab] !== sequence) return;

        let classRows: any[] = [];

        if (scheduleResult.status === "fulfilled") {
          classRows = extractArray(scheduleResult.value, [
            "classes",
            "schedules",
            "lectures",
          ]);
        }

        if (!classRows.length && !controller.signal.aborted) {
          try {
            const weekly = await fetchJson(
              `/api/weekly-schedules?batchId=${encoded}&batchSubjectId=&startDate=${date}&endDate=${date}&type=video&page=1`,
              controller.signal
            );
            classRows = extractArray(weekly, [
              "classes",
              "schedules",
              "lectures",
            ]);
          } catch {}
        }

        if (requestSequence.current[tab] !== sequence) return;
        setClasses(classRows.map(normalizeClass));

        if (subjectsResult.status === "fulfilled") {
          const rows = extractArray(subjectsResult.value, ["subjects"]);
          setSubjects(rows.map(normalizeSubject));
        } else {
          setSubjects([]);
        }

        if (
          scheduleResult.status === "rejected" &&
          subjectsResult.status === "rejected" &&
          classRows.length === 0
        ) {
          throw scheduleResult.reason instanceof Error
            ? scheduleResult.reason
            : new Error("Classes and subjects could not be loaded");
        }
      }

      if (tab === "tests") {
        const payload = await fetchJson(`/api/batch-tests?batchId=${encoded}`, controller.signal);
        if (requestSequence.current[tab] !== sequence) return;
        setTests(extractArray(payload, ["tests"]).map(normalizeTest));
      }

      if (tab === "infinity") {
        const payload = await fetchJson(`/api/infinity-learning?batchId=${encoded}`, controller.signal);
        if (requestSequence.current[tab] !== sequence) return;
        setInfinityItems(extractArray(payload, ["courses", "content"]).map(normalizeInfinity));
      }

      if (tab === "announcements") {
        const requestedPage = 1;
        const payload = await fetchJson(
          `/api/batch-announcements?batchId=${encoded}&page=${requestedPage}`,
          controller.signal
        );
        if (requestSequence.current[tab] !== sequence) return;

        const rawRows = extractArray(payload, ["announcements"]);
        const rows = rawRows.map((row, index) =>
          normalizeAnnouncement(row, index)
        );
        const pagination = announcementPagination(
          payload,
          requestedPage,
          rawRows.length
        );

        setAnnouncements(mergeAnnouncements([], rows).merged);
        setAnnouncementPage(pagination.page);
        setAnnouncementNextPage(pagination.nextPage);
        setAnnouncementHasMore(
          pagination.hasMore && rawRows.length > 0
        );
        setAnnouncementLoadingMore(false);
        setAnnouncementLoadMoreError("");
      }

      setTabState(tab, { loading: false, loaded: true, error: "" });
    } catch (error: any) {
      if (error?.name === "AbortError") return;
      if (requestSequence.current[tab] !== sequence) return;
      setTabState(tab, {
        loading: false,
        loaded: false,
        error: firstText(error?.message, "Unable to load this tab"),
      });
    }
  }, [apiBatchId, candidateBatchIds, routeId, setTabState]);


  useEffect(() => {
    const fresh: Record<TabKey, LoadState> = {
      description: { loading: false, loaded: false, error: "" },
      classes: { loading: false, loaded: false, error: "" },
      tests: { loading: false, loaded: false, error: "" },
      infinity: { loading: false, loaded: false, error: "" },
      announcements: { loading: false, loaded: false, error: "" },
    };
    Object.values(controllers.current).forEach((controller) => controller?.abort());
    controllers.current = {};
    requestSequence.current = {};
    loadStateRef.current = fresh;
    setLoadStates(fresh);
    setResolvedBatchId(routeId);
    setDescriptionHtml("");
    setClasses([]);
    setSubjects([]);
    setTests([]);
    setInfinityItems([]);
    setAnnouncements([]);
    setAnnouncementPage(1);
    setAnnouncementNextPage(2);
    setAnnouncementHasMore(false);
    setAnnouncementLoadingMore(false);
    setAnnouncementLoadMoreError("");
    announcementMoreController.current?.abort();
    announcementMoreController.current = null;
    syllabusController.current?.abort();
    syllabusController.current = null;
    syllabusCache.current = {};
    setSyllabusModal({ open: false, testId: "", title: "", loading: false, html: "", error: "" });
    setActiveTab("description");
  }, [routeId]);

  useEffect(() => {
    if (!routeId || hydratedRoute !== routeId) return;
    void loadTab("description");

    return () => {
      controllers.current.description?.abort();
    };
  }, [hydratedRoute, routeId, loadTab]);

  useEffect(() => {
    return () => {
      Object.values(controllers.current).forEach((controller) => controller?.abort());
      announcementMoreController.current?.abort();
      syllabusController.current?.abort();
    };
  }, []);

  useEffect(() => {
    const modalOpen = Boolean(syllabusModal.open || announcementImage);
    if (!modalOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (announcementImage) setAnnouncementImage(null);
      if (syllabusModal.open) closeSyllabus();
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [announcementImage, syllabusModal.open]);

  const infinityUnavailable =
    loadStates.infinity.loaded &&
    !loadStates.infinity.loading &&
    !loadStates.infinity.error &&
    infinityItems.length === 0;

  function openTab(tab: TabKey) {
    if (tab === "infinity" && infinityUnavailable) {
      setToast("Infinity Learning is not available for this batch");
      window.setTimeout(() => setToast(""), 2200);
      return;
    }

    if (tab === "announcements") {
      if (activeTab !== "announcements") {
        previousContentTab.current = activeTab;
      }
    } else {
      previousContentTab.current = tab;
    }

    setActiveTab(tab);
    void loadTab(tab);
  }

  function retryActiveTab() {
    void loadTab(activeTab, true);
  }

  function toggleEnrollment() {
    const all = readEnrolledBatches();
    if (enrolled) {
      const next = all.filter((row) => !sameBatch(row, routeId));
      writeEnrolledBatches(next);
      clearSelectedBatch(routeId);
      setEnrolled(false);
      setToast("Batch removed from My Batches");
    } else {
      const normalized = normalizeBatch(batch, routeId);
      const next = [...all.filter((row) => !sameBatch(row, routeId)), normalized];
      writeEnrolledBatches(next);
      writeSelectedBatch(normalized, routeId);
      setEnrolled(true);
      setToast("Batch added to My Batches");
    }
    window.setTimeout(() => setToast(""), 2600);
  }

  async function shareBatch() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: batch.name, text: batch.name, url });
      } else {
        await navigator.clipboard.writeText(url);
        setToast("Batch link copied");
        window.setTimeout(() => setToast(""), 2200);
      }
    } catch {}
  }

  function openClass(item: ClassItem) {
    const childId = item.childId || item.id;
    if (!childId) return;
    const query = new URLSearchParams({
      batchId: apiBatchId,
      SubjectId: item.subjectId || "",
      subjectId: item.subjectId || "",
      ChildId: childId,
      childId,
      startTime: item.startTime || "",
      Type: "penpencilvdo",
      type: "penpencilvdo",
      isLocked: "false",
    });
    router.push(`/watch?${query.toString()}`, { scroll: false });
  }

  function openTest(item: TestItem) {
    const status = testBadgeStatus(item);
    if (status === "upcoming") {
      setToast("This test is upcoming and has not started yet.");
      window.setTimeout(() => setToast(""), 2600);
      return;
    }

    const query = new URLSearchParams({
      batchId: apiBatchId,
      testId: item.id,
    });
    router.push(
      `/study/tests/${encodeURIComponent(item.id)}?${query.toString()}`,
      { scroll: false }
    );
  }

  async function openSyllabus(item: TestItem) {
    syllabusController.current?.abort();

    const cached = syllabusCache.current[item.id];
    const localFallback = syllabusFallbackFromTest(item);

    if (cached !== undefined) {
      setSyllabusModal({
        open: true,
        testId: item.id,
        title: item.title,
        loading: false,
        html: cached || localFallback,
        error:
          cached || localFallback
            ? ""
            : "Syllabus is not available for this test.",
      });
      return;
    }

    const controller = new AbortController();
    syllabusController.current = controller;

    setSyllabusModal({
      open: true,
      testId: item.id,
      title: item.title,
      loading: true,
      html: localFallback,
      error: "",
    });

    try {
      const payload = await fetchJson(
        `/api/test-instructions?testId=${encodeURIComponent(
          item.id
        )}&batchId=${encodeURIComponent(apiBatchId)}`,
        controller.signal
      );

      const rawHtml = firstText(
        syllabusValue(payload?.syllabusHtml),
        syllabusValue(payload?.data?.syllabus),
        syllabusValue(payload?.data?.syllabusHtml),
        syllabusValue(payload?.data?.testSyllabus),
        syllabusValue(payload?.instructionsHtml),
        syllabusValue(payload?.data?.instructionsHtml),
        syllabusValue(payload?.data?.multiGeneralInstructions),
        syllabusValue(payload?.data?.multiTestInstructions)
      );

      const remoteHtml = rawHtml ? sanitizeDescription(rawHtml) : "";
      const html = remoteHtml || localFallback;

      syllabusCache.current[item.id] = html;

      setSyllabusModal({
        open: true,
        testId: item.id,
        title: item.title,
        loading: false,
        html,
        error: html
          ? ""
          : firstText(
              payload?.message,
              "Syllabus is not available for this test."
            ),
      });
    } catch (error: any) {
      if (error?.name === "AbortError") return;

      setSyllabusModal({
        open: true,
        testId: item.id,
        title: item.title,
        loading: false,
        html: localFallback,
        error: localFallback
          ? ""
          : firstText(
              error?.message,
              "Unable to load the test syllabus."
            ),
      });
    }
  }

  function closeSyllabus() {
    syllabusController.current?.abort();
    syllabusController.current = null;
    setSyllabusModal((current) => ({ ...current, open: false, loading: false }));
  }

  const activeState = loadStates[activeTab];

  function renderError() {
    if (!activeState.error) return null;
    return (
      <div className="error-box">
        <span>{activeState.error}</span>
        <button className="retry-btn" onClick={retryActiveTab}><Icon name="retry" size={15} /> Retry</button>
      </div>
    );
  }

  function renderClasses() {
    const state = loadStates.classes;
    return (
      <div className="content-grid">
        <section className="content-card">
          <h3 className="section-heading">Today&apos;s Class</h3>
          {state.loading ? (
            <div className="today-scroll">
              {Array.from({ length: 3 }).map((_, index) => <div key={index} className="skeleton" style={{ width: 248, minWidth: 248, height: 210 }} />)}
            </div>
          ) : classes.length === 0 ? (
            <div className="empty-box">Classes not Scheduled yet</div>
          ) : (
            <div className="today-scroll">
              {classes.map((item, index) => {
                const status = classStatus(item);
                return (
                  <button
                    className="class-card"
                    key={`${item.id}-${index}`}
                    onClick={() => openClass(item)}
                  >
                    <div className="class-image">
                      <span className="class-avatar">
                        {(item.teacherName || "PW")
                          .split(/\s+/)
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((part) => part[0]?.toUpperCase())
                          .join("") || "PW"}
                      </span>

                      <img
                        src={classTeacherImage(item, apiBatchId)}
                        alt={item.teacherName || "Teacher"}
                        loading={index < 4 ? "eager" : "lazy"}
                        decoding="async"
                        onError={(event) => {
                          const image = event.currentTarget;
                          const fallback = classTeacherFallback(
                            item,
                            apiBatchId
                          );

                          if (
                            fallback &&
                            image.dataset.teacherFallback !== "1"
                          ) {
                            image.dataset.teacherFallback = "1";
                            image.src = fallback;
                            return;
                          }

                          image.style.display = "none";
                        }}
                      />

                      <div className="class-teacher-strip">
                        {item.teacherName || "PW Faculty"}
                      </div>
                    </div>

                    <div className="class-body">
                      <div className="class-meta">
                        <span className={`status ${status}`}>
                          {status.toUpperCase()}
                        </span>
                        <span>◷ {formatTime(item.startTime)}</span>
                      </div>

                      <div className="class-title">
                        {item.title && item.title.toLowerCase() !== "null"
                          ? item.title
                          : "Scheduled Class"}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="content-card">
          <h2 className="big-heading">Subjects</h2>
          {state.loading ? (
            <LoadingCards count={8} />
          ) : subjects.length === 0 ? (
            <div className="empty-box">Subjects are not available yet.</div>
          ) : (
            <div className="subjects-grid">
              {subjects.map((subject) => (
                <article className="subject-card" key={subject.id}>
                  <span className="subject-icon"><Icon name="book" /></span>
                  <div>
                    <h4>{subject.name}</h4>
                    <p>{subject.teacherNames?.join(", ") || "Classes, notes and practice"}</p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  function renderDescription() {
    const state = loadStates.description;

    return (
      <div className="content-grid">
        <section className="content-card simple-description-card">
          <h2 className="simple-description-title">This Batch Includes</h2>

          {state.loading ? (
            <div className="description-preview-loading">
              <div className="description-loading-status">
                <span className="description-loading-dot" />
                Loading full description…
              </div>
              <div
                className="description-html description-preview-copy"
                dangerouslySetInnerHTML={{
                  __html:
                    descriptionPreview ||
                    "<p>Classes, notes, tests and complete batch resources are available here.</p>",
                }}
              />
            </div>
          ) : descriptionHtml ? (
            <div
              className="description-html"
              dangerouslySetInnerHTML={{ __html: descriptionHtml }}
            />
          ) : (
            <div className="empty-box">
              Batch description is not available yet.
            </div>
          )}
        </section>
      </div>
    );
  }

  function renderTests() {
    const state = loadStates.tests;
    return (
      <div className="content-grid">
        <section className="content-card">
          <div className="tests-head">
            <span style={{ fontSize: 25 }}>📝</span>
            <h2>Tests</h2>
          </div>

          {!state.loading && tests.length > 0 ? (
            <div className="test-filters">
              <span className="test-filter">{batch.name || "Selected Batch"}</span>
              <span className="test-filter">All Tests</span>
            </div>
          ) : null}

          {state.loading ? <LoadingCards count={6} /> : tests.length === 0 ? (
            <div className="empty-box">Tests are not available yet.</div>
          ) : (
            <div className="tests-grid">
              {tests.map((item) => {
                const badge = testBadgeStatus(item);
                return (
                  <article className="test-card" key={item.id}>
                    <div className="test-card-top">
                      <h3>{item.title}</h3>
                      <span className={`test-badge ${badge}`}>{testBadgeText(badge)}</span>
                    </div>

                    <div className="test-info">
                      <span>⌛ Duration: {item.durationMinutes || 0} mins</span>
                      <span>📄 Questions: {item.totalQuestions || 0}</span>
                      <span>🎯 Marks: {item.totalMarks || 0}</span>
                      {item.startTime ? <span>🗓 Starts: {formatDate(item.startTime)} {formatTime(item.startTime)}</span> : null}
                    </div>

                    <div className="test-actions">
                      <button
                        className="test-action primary"
                        type="button"
                        onClick={() => openTest(item)}
                      >
                        {badge === "upcoming" ? "Upcoming" : "Start Test"}
                      </button>
                      <button
                        className="test-action secondary"
                        type="button"
                        onClick={() => openSyllabus(item)}
                      >
                        View Syllabus
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  function renderInfinity() {
    const state = loadStates.infinity;
    return (
      <div className="content-grid">
        <section className="content-card">
          <h2 className="big-heading">Infinity Learning</h2>
          {state.loading ? <LoadingCards count={6} /> : infinityItems.length === 0 ? (
            <div className="infinity-unavailable" title="Infinity Learning is not available for this batch">
              <div>
                <div className="infinity-unavailable-icon">🚫</div>
                <h3>Infinity Learning Not Available</h3>
                <p>This feature is not available for this batch right now.<br />It will appear here automatically when content is added.</p>
                <span className="infinity-block-label">✋ Access blocked for this batch</span>
              </div>
            </div>
          ) : (
            <div className="infinity-grid">
              {infinityItems.map((item) => (
                <article className="infinity-card" key={item.id}>
                  {item.imageUrl ? <img src={item.imageUrl} alt={item.title} /> : null}
                  <h3>{item.title}</h3>
                  {item.subtitle ? <p>{item.subtitle}</p> : null}
                  {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer" className="small-btn" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Open</a> : null}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }


  async function loadMoreAnnouncements() {
    if (
      !routeId ||
      !apiBatchId ||
      announcementLoadingMore ||
      !announcementHasMore
    ) {
      return;
    }

    announcementMoreController.current?.abort();
    const controller = new AbortController();
    announcementMoreController.current = controller;

    const requestedPage = Math.max(
      announcementPage + 1,
      announcementNextPage
    );

    setAnnouncementLoadingMore(true);
    setAnnouncementLoadMoreError("");

    try {
      const payload = await fetchJson(
        `/api/batch-announcements?batchId=${encodeURIComponent(
          apiBatchId
        )}&page=${requestedPage}`,
        controller.signal
      );

      const rawRows = extractArray(payload, ["announcements"]);
      const rows = rawRows.map((row, index) =>
        normalizeAnnouncement(
          row,
          announcements.length + index
        )
      );
      const pagination = announcementPagination(
        payload,
        requestedPage,
        rawRows.length
      );

      let added = 0;
      setAnnouncements((current) => {
        const result = mergeAnnouncements(current, rows);
        added = result.added;
        return result.merged;
      });

      setAnnouncementPage(pagination.page);
      setAnnouncementNextPage(pagination.nextPage);

      // Stop when the upstream page is empty or repeats old announcements.
      setAnnouncementHasMore(
        pagination.hasMore &&
        rawRows.length > 0 &&
        added > 0
      );
    } catch (error: any) {
      if (error?.name !== "AbortError") {
        setAnnouncementLoadMoreError(
          firstText(
            error?.message,
            "More announcements could not be loaded."
          )
        );
      }
    } finally {
      if (
        announcementMoreController.current === controller
      ) {
        announcementMoreController.current = null;
        setAnnouncementLoadingMore(false);
      }
    }
  }

  function renderAnnouncements() {
    const state = loadStates.announcements;

    return (
      <section className="announcement-page">
        <header className="announcement-page-head">
          <button
            className="announcement-back"
            type="button"
            onClick={() => openTab(previousContentTab.current)}
          >
            ← Back to Batch
          </button>
          <h2>
            📢 Announcements
            {announcements.length ? (
              <span className="announcement-count">{announcements.length}</span>
            ) : null}
          </h2>
        </header>

        {state.loading ? (
          <div className="announcement-grid">
            {Array.from({ length: 6 }).map((_, index) => (
              <div className="announcement-card" key={index}>
                <div className="skeleton" style={{ height: 40, marginBottom: 14 }} />
                <div className="skeleton" style={{ height: 72, marginBottom: 12 }} />
                <div className="skeleton" style={{ height: 170 }} />
              </div>
            ))}
          </div>
        ) : state.error ? (
          <div className="error-box">
            <span>{state.error}</span>
            <button className="retry-btn" type="button" onClick={() => void loadTab("announcements", true)}>Retry</button>
          </div>
        ) : announcements.length === 0 ? (
          <div className="empty-box">No announcements yet.</div>
        ) : (
          <>
            <div className="announcement-grid">
              {announcements.map((item) => {
              const messageHtml = announcementMessageHtml(item.message);
              const images = item.imageUrls || [];

              return (
                <article className="announcement-card" key={item.id}>
                  <div className="announcement-author">
                    {item.authorImageUrl ? (
                      <img
                        className="announcement-avatar"
                        src={item.authorImageUrl}
                        alt={item.authorName || "PW Team"}
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <div className="announcement-avatar-fallback">PW</div>
                    )}
                    <div className="announcement-author-copy">
                      <strong>{item.authorName || "PW Team"}</strong>
                      {item.createdAt ? (
                        <span className="announcement-date">{formatAnnouncementDate(item.createdAt)}</span>
                      ) : null}
                    </div>
                  </div>

                  {item.title && item.title !== "Announcement" ? (
                    <h3 className="announcement-title">{item.title}</h3>
                  ) : null}

                  {messageHtml ? (
                    <div
                      className="announcement-message"
                      dangerouslySetInnerHTML={{ __html: messageHtml }}
                    />
                  ) : null}

                  {images.length ? (
                    <div className={images.length > 1 ? "announcement-media-grid multi" : "announcement-media-grid"}>
                      {images.slice(0, 4).map((src, index) => (
                        <button
                          className="announcement-media-button"
                          type="button"
                          key={`${item.id}-${src}-${index}`}
                          onClick={() => setAnnouncementImage({
                            src,
                            alt: item.title || `Announcement image ${index + 1}`,
                          })}
                          aria-label="Open announcement image"
                        >
                          <img
                            src={src}
                            alt={item.title || "Announcement"}
                            loading="lazy"
                            onError={(event) => {
                              event.currentTarget.parentElement?.remove();
                            }}
                          />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </article>
              );
              })}
            </div>

            {(announcementHasMore || announcementLoadingMore || announcementLoadMoreError) ? (
              <div className="announcement-load-more-wrap">
                {announcementLoadMoreError ? (
                  <div className="announcement-load-more-error">
                    {announcementLoadMoreError}
                  </div>
                ) : null}

                {announcementHasMore ? (
                  <button
                    className="announcement-load-more"
                    type="button"
                    disabled={announcementLoadingMore}
                    onClick={() => void loadMoreAnnouncements()}
                  >
                    {announcementLoadingMore
                      ? "Loading..."
                      : "Load More Announcements"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </section>
    );
  }

  if (!routeId) {
    return (
      <div className="pw-page" data-pw-version="batch-detail-all-items-rounded-token-rotation-final">
        <style>{CSS}</style>
        <Sidebar open={sideOpen} close={() => setSideOpen(false)} />
        <div className="pw-main">
          <Header openMenu={() => setSideOpen(true)} />
          <main className="pw-wrap">
            <div className="error-box">
              <span>Batch ID is missing from this URL.</span>
              <Link className="retry-btn" href="/study/batches">
                Open Batches
              </Link>
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="pw-page" data-pw-version="batch-detail-all-items-rounded-token-rotation-final">
      <style>{CSS}</style>
      <Sidebar open={sideOpen} close={() => setSideOpen(false)} />
      <div className="pw-main">
        <Header openMenu={() => setSideOpen(true)} />
        {toast ? <div className="toast">{toast}</div> : null}

        {syllabusModal.open ? (
          <div className="syllabus-overlay" onClick={closeSyllabus}>
            <section className="syllabus-modal" onClick={(event) => event.stopPropagation()}>
              <header className="syllabus-head">
                <div>
                  <strong>Test Syllabus</strong>
                  <h3>{syllabusModal.title}</h3>
                </div>
                <button className="syllabus-close" type="button" onClick={closeSyllabus}>×</button>
              </header>
              <div className="syllabus-body">
                {syllabusModal.html ? (
                  <>
                    {syllabusModal.loading ? (
                      <div className="syllabus-refresh-note">
                        <span className="description-loading-dot" />
                        Refreshing syllabus…
                      </div>
                    ) : null}
                    <div
                      className="description-html syllabus-content"
                      dangerouslySetInnerHTML={{
                        __html: syllabusModal.html,
                      }}
                    />
                  </>
                ) : syllabusModal.loading ? (
                  <div className="syllabus-loading">
                    {Array.from({ length: 7 }).map((_, index) => (
                      <div
                        key={index}
                        className="skeleton skeleton-line"
                        style={{ width: `${96 - index * 6}%` }}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="empty-box">
                    {syllabusModal.error ||
                      "Syllabus is not available for this test."}
                  </div>
                )}
              </div>
            </section>
          </div>
        ) : null}

        {announcementImage ? (
          <div className="announcement-image-overlay" onClick={() => setAnnouncementImage(null)}>
            <div className="announcement-image-modal" onClick={(event) => event.stopPropagation()}>
              <button
                className="announcement-image-close"
                type="button"
                aria-label="Close announcement image"
                onClick={() => setAnnouncementImage(null)}
              >
                ×
              </button>
              <img src={announcementImage.src} alt={announcementImage.alt} />
            </div>
          </div>
        ) : null}

        <main className="pw-wrap">
          {activeTab === "announcements" ? (
            renderAnnouncements()
          ) : (
            <>
              <section className="batch-shell">
                <div className="batch-hero">
                  <div className="batch-hero-copy">
                    <h1>
                      {batch.name && batch.name !== "Selected Batch"
                        ? batch.name
                        : "PW MAX Batch"}
                    </h1>
                    <p>
                      {heroSummary ||
                        batchMetaError ||
                        "Classes, notes, tests and complete learning resources."}
                    </p>
                  </div>
                </div>

                <div className="batch-tabs-row">
                  <div className="batch-tabs">
                    <button className={activeTab === "description" ? "batch-tab active" : "batch-tab"} onClick={() => openTab("description")}>📘 Description</button>
                    <button className={activeTab === "classes" ? "batch-tab active" : "batch-tab"} onClick={() => openTab("classes")}>🎁 All Classes</button>
                    <button className={activeTab === "tests" ? "batch-tab active" : "batch-tab"} onClick={() => openTab("tests")}>📝 Tests</button>
                    <button
                      className={`${activeTab === "infinity" ? "batch-tab active" : "batch-tab"}${infinityUnavailable ? " infinity-blocked" : ""}`}
                      onClick={() => openTab("infinity")}
                      disabled={infinityUnavailable}
                      title={infinityUnavailable ? "Infinity Learning is not available for this batch" : "Open Infinity Learning"}
                    >
                      {infinityUnavailable ? "🚫" : "♾️"} Infinity Learning
                      {infinityUnavailable ? <small style={{ marginLeft: 5 }}>(Not Available)</small> : null}
                    </button>
                  </div>

                  <div className="batch-actions">
                    <button className="outline-btn" onClick={shareBatch}><Icon name="share" size={15} /> Share Batch</button>
                    <button className="outline-btn" onClick={() => openTab("announcements")}><Icon name="bell" size={15} /> Announcement</button>
                  </div>
                </div>
              </section>

              {renderError()}
              {activeTab === "classes" ? renderClasses() : null}
              {activeTab === "description" ? renderDescription() : null}
              {activeTab === "tests" ? renderTests() : null}
              {activeTab === "infinity" ? renderInfinity() : null}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
