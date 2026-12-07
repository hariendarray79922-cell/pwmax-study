"use client";

import { buildStudyWatchQuery, lectureVideoDetailsId, lectureLockFlag } from "../../../../lib/study-watch-url";

import { useEmbeddedBatchId } from "../../../../lib/embedded-batch-context";
import { vpsBatchMetadata, readStudyVpsScheduleAttachments, studyTeacherImage } from "../../../../lib/study-vps-metadata";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import StudySidebar from "../../../../components/StudySidebar";
import { StudyEyeIcon, StudyDownloadIcon, downloadStudyFile, viewStudyFile } from "../../../../components/StudyFileActions";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import SafeHtml from "../../../../components/SafeHtml";
import { logoutAndClearPwmax, readXpSnapshot } from "../../../../lib/pwmax-xp";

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
  chapterCount?: number;
  raw?: unknown;
};

type ClassItem = {
  id: string;
  childId?: string;
  scheduleId?: string;
  videoId?: string;
  subjectId?: string;
  title: string;
  teacherName?: string;
  teacherImageUrl?: string;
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
  categoryLabel?: string;
  categoryKey?: string;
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
const TELEGRAM_URL = "https://t.me/pw_max";
const THEME_KEY = "pwmax:theme";
const LEGACY_THEME_KEY = "pwmax_theme";

const ANNOUNCEMENT_SEEN_PREFIX = "pwmax:announcement-latest:v1:";
const ANNOUNCEMENT_POLL_MS = 30 * 60 * 1000;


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

function apiUrl(path: string) { return new URL(path, "https://api-v2.pwmax.live").href; }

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
    description: firstText(
      raw?.description,
      raw?.subtitle,
      raw?.exam
    ),
    shortDescription: firstText(
      raw?.shortDescription,
      raw?.short_description
    ),
    subtitle: firstText(
      raw?.subtitle,
      raw?.description,
      raw?.exam
    ),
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


function compactSelectedBatch(
  batch: Batch,
  routeId: string
): Batch {
  const normalized = normalizeBatch(batch, routeId);

  // IMPORTANT:
  // Do not persist `...raw`, subjects, description HTML, schedules,
  // announcements, or any other large API payload in localStorage.
  // This object is only a small navigation/header summary.
  return {
    id: normalized.id || routeId,
    batchId:
      normalized.batchId ||
      normalized.scheduleBatchId ||
      normalized.externalId ||
      normalized.id ||
      routeId,
    scheduleBatchId:
      normalized.scheduleBatchId ||
      normalized.batchId ||
      normalized.externalId ||
      normalized.id ||
      routeId,
    externalId:
      normalized.externalId ||
      normalized.scheduleBatchId ||
      normalized.batchId ||
      normalized.id ||
      routeId,
    name: normalized.name,
    title: normalized.title || normalized.name,
    imageUrl: normalized.imageUrl,
    image_url: normalized.image_url,
    language: normalized.language,
    subtitle: normalized.subtitle,
    exam: normalized.exam,
    startDate: normalized.startDate,
    start_date: normalized.start_date,
    endDate: normalized.endDate,
    end_date: normalized.end_date,
    price: normalized.price,
    isFree: normalized.isFree,
  };
}

function safeStorageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error: any) {
    const quota =
      error?.name === "QuotaExceededError" ||
      error?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      Number(error?.code) === 22 ||
      Number(error?.code) === 1014;

    if (!quota) return false;

    // Old builds may have left a huge selected batch object behind.
    // Remove only our selected-summary keys, then retry the compact write.
    try {
      for (const oldKey of SELECTED_OBJECT_KEYS) {
        localStorage.removeItem(oldKey);
      }
      localStorage.setItem(key, value);
      return true;
    } catch {
      // Storage is optional. IDs/cookie/API still keep the page functional.
      return false;
    }
  }
}

function writeSelectedBatch(batch: Batch, routeId: string) {
  const normalized = normalizeBatch(batch, routeId);
  const compact = compactSelectedBatch(normalized, routeId);

  const selectedId =
    compact.scheduleBatchId ||
    compact.batchId ||
    compact.externalId ||
    compact.id ||
    routeId;

  for (const key of SELECTED_ID_KEYS) {
    safeStorageSet(key, selectedId);
  }

  const compactJson = JSON.stringify(compact);

  for (const key of SELECTED_OBJECT_KEYS) {
    safeStorageSet(key, compactJson);
  }

  document.cookie =
    `selected_batch=${encodeURIComponent(selectedId)}; ` +
    "path=/; max-age=7776000; SameSite=Lax";

  window.dispatchEvent(
    new Event("pwmax_selected_batch_update")
  );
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

const DETAIL_RUNTIME_CACHE = "pwmax-batch-detail-smart-v3-route-batch";
const LEGACY_DETAIL_RUNTIME_CACHE = "pwmax-batch-detail-smart-v1";
const PREVIOUS_DETAIL_RUNTIME_CACHE = "pwmax-batch-detail-smart-v2-strict-batch";
const DETAIL_CACHE_SAVED_AT_HEADER = "x-pwmax-detail-cache-saved-at";

const CACHE_30_MIN_MS = 30 * 60 * 1000;
const CACHE_2_HOURS_MS = 2 * 60 * 60 * 1000;
const CACHE_6_HOURS_MS = 6 * 60 * 60 * 1000;
const CACHE_24_HOURS_MS = 24 * 60 * 60 * 1000;
const CACHE_3_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const CACHE_90_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

const SHARED_STUDY_SCHEDULE_PREFIX = "pwmax:study:schedule:v1";

function sharedStudyScheduleKey(batchId: string, date: string) {
  return `${SHARED_STUDY_SCHEDULE_PREFIX}:${firstText(batchId)}:${firstText(date).slice(0, 10)}`;
}

function readSharedStudyScheduleRows(
  _batchIds: string[],
  _date: string
): any[] {
  // Schedule payloads are not read from localStorage. Native HTTP ETag/CDN cache owns freshness.
  return [];
}

const detailApiMemoryCache = new Map<string, { at: number; payload: any }>();
const batchDetailImageWarmCache = new Set<string>();

function detailCanonicalCacheKey(path: string) {
  try {
    const absolute = new URL(
      apiUrl(path),
      typeof window !== "undefined"
        ? window.location.origin
        : "https://pwmax.local"
    );

    absolute.searchParams.delete("_fresh");
    absolute.searchParams.delete("_ts");
    absolute.searchParams.delete("refresh");
    absolute.searchParams.sort();

    return absolute.toString();
  } catch {
    return path
      .replace(/([?&])(?:_fresh|_ts|refresh)=[^&]*/gi, "$1")
      .replace(/[?&]$/, "");
  }
}

function detailScheduleDate(path: string) {
  try {
    const absolute = new URL(
      apiUrl(path),
      typeof window !== "undefined"
        ? window.location.origin
        : "https://pwmax.local"
    );

    return firstText(
      absolute.searchParams.get("date"),
      absolute.searchParams.get("startDate"),
      absolute.searchParams.get("endDate")
    ).slice(0, 10);
  } catch {
    return "";
  }
}

function detailCacheTtl(path: string) {
  const lower = path.toLowerCase();

  if (lower.includes("/api/batch-announcements")) {
    return CACHE_30_MIN_MS;
  }

  if (lower.includes("/api/batch-details")) {
    return CACHE_3_DAYS_MS;
  }

  if (lower.includes("/api/batch-subjects")) {
    return CACHE_6_HOURS_MS;
  }

  if (lower.includes("/api/batch-tests")) {
    return CACHE_30_MIN_MS;
  }

  if (lower.includes("/api/schedule-details")) {
    // Attachment fallback is stable enough to avoid repeat Worker calls.
    return CACHE_2_HOURS_MS;
  }

  if (
    lower.includes("/api/study/fast-schedule") ||
    lower.includes("/api/weekly-schedules")
  ) {
    // No custom browser schedule cache. Cloudflare/Gcore + ETag handle it.
    return 0;
  }

  return CACHE_30_MIN_MS;
}

async function readDetailRuntimeCache(
  cacheKey: string,
  ttlMs: number
) {
  if (
    ttlMs <= 0 ||
    typeof window === "undefined" ||
    !("caches" in window)
  ) {
    return null;
  }

  try {
    const cache = await caches.open(DETAIL_RUNTIME_CACHE);
    const cached = await cache.match(cacheKey);
    if (!cached) return null;

    const savedAt = Number(
      cached.headers.get(DETAIL_CACHE_SAVED_AT_HEADER) || 0
    );

    if (
      !Number.isFinite(savedAt) ||
      savedAt <= 0 ||
      Date.now() - savedAt >= ttlMs
    ) {
      await cache.delete(cacheKey).catch(() => false);
      return null;
    }

    return await cached.clone().json().catch(() => null);
  } catch {
    return null;
  }
}

async function writeDetailRuntimeCache(
  cacheKey: string,
  payload: any,
  ttlMs: number
) {
  if (
    ttlMs <= 0 ||
    typeof window === "undefined" ||
    !("caches" in window)
  ) {
    return;
  }

  try {
    const headers = new Headers({
      "content-type": "application/json; charset=utf-8",
      [DETAIL_CACHE_SAVED_AT_HEADER]: String(Date.now()),
      "x-pwmax-detail-cache-ttl": String(ttlMs),
    });

    const cache = await caches.open(DETAIL_RUNTIME_CACHE);

    await cache.put(
      cacheKey,
      new Response(JSON.stringify(payload), {
        status: 200,
        headers,
      })
    );
  } catch {}
}

// VPS-first for public batch metadata. Each request still requires the
// reviewed public marker and matching batch identity; unavailable routes fall back.
const VPS_PUBLIC_ORIGIN = "https://api-v2.pwmax.live";
const VPS_PUBLIC_ROUTES = new Set([
  "/api/batch-details", "/api/batch-subjects", "/api/weekly-schedules",
  "/api/batch-announcements", "/api/batch-tests", "/api/test-instructions",
  "/v1/batches",
]);
// Batch details and Study share the same bounded metadata cache.

function vpsMetadataImage(value: unknown) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      ["static.pw.live", "d2bps9p1kiy4ka.cloudfront.net"].includes(url.hostname) &&
      !url.username && !url.password && !url.search && !url.hash &&
      /\.(png|jpe?g|webp)$/i.test(url.pathname) ? url.href : "";
  } catch { return ""; }
}

async function fetchJson(path: string, signal: AbortSignal, force = false) {
  const request = new URL(path, VPS_PUBLIC_ORIGIN);
  const route = request.pathname;
  if (request.origin !== VPS_PUBLIC_ORIGIN || !VPS_PUBLIC_ROUTES.has(route)) throw new Error("Unsupported CDN route");
  const batchId = request.searchParams.get("batchId") || "";
  if (!/^[0-9a-f]{24}$/.test(batchId)) throw new Error("Invalid batch ID");
  const isDetails = route === "/api/batch-details" || route === "/api/batch-subjects";
  const saved = vpsBatchMetadata.get(batchId);
  if (isDetails && !force && saved && Date.now() - saved.at < 60000) {
    return route === "/api/batch-subjects" ? { success: true, batchId, subjects: saved.payload.data.subjects } : saved.payload;
  }
  const target = new URL(isDetails ? "/api/batch-details" : route, VPS_PUBLIC_ORIGIN);
  for (const key of (isDetails ? ["batchId"] :
    route === "/api/weekly-schedules" ? ["batchId","batchSubjectId","startDate","endDate","date","page","limit","all"] :
    route === "/api/batch-announcements" || route === "/api/batch-tests" ? ["batchId","page","limit"] :
    route === "/api/lecture-step1-details" ? ["batchId","subjectId","scheduleId"] : ["batchId","testId"])) {
    const value = request.searchParams.get(key);
    if (value !== null) target.searchParams.set(key, value);
  }
  if (route === "/api/lecture-step1-details" && !["subjectId","scheduleId"].every(k => /^[0-9a-f]{24}$/.test(target.searchParams.get(k) || ""))) throw new Error("Lecture or subject ID unavailable from CDN");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 25000);
  try {
    const response = await fetch(target.href, {
      method: "GET", credentials: "omit", redirect: "error",
      cache: force ? "no-store" : "default", signal: controller.signal,
      headers: { accept: "application/json" },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(firstText(payload?.message, "CDN request failed (" + response.status + ")"));
    if (response.headers.get("X-PWMAX-Public-Metadata") !== "1" || payload?.success !== true) throw new Error("Invalid public CDN response");
    if (isDetails) {
      const data = payload.data;
      if (data?._id !== batchId || !Array.isArray(data.subjects)) throw new Error("Batch metadata mismatch");
      const banner = vpsMetadataImage(data.bannerUrl) || vpsMetadataImage(data.imageUrl);
      const subjects = data.subjects.map((subject: any) => ({ ...subject,
        imageUrl: [subject?.imageUrl, subject?.image?.url, subject?.image, subject?.subjectImage?.url, subject?.subjectImage].map(vpsMetadataImage).find(Boolean) || "",
      }));
      const normalized = { ...payload, data: { ...data, subjects, imageUrl: banner, image_url: banner, bannerUrl: banner } };
      if (vpsBatchMetadata.size >= 32) vpsBatchMetadata.delete(vpsBatchMetadata.keys().next().value!);
      vpsBatchMetadata.set(batchId, { at: Date.now(), payload: normalized });
      return route === "/api/batch-subjects" ? { success: true, batchId, subjects } : normalized;
    }
    if (route !== "/api/weekly-schedules" && payload.batchId !== batchId) throw new Error("Batch response mismatch");
    if (route === "/api/test-instructions") {
      if (payload.testId !== target.searchParams.get("testId") || !(payload.syllabusHtml || payload.data?.syllabus)) throw new Error("Syllabus unavailable or test mismatch");
      return payload;
    }
    if (route === "/api/lecture-step1-details") {
      if (payload.subjectId !== target.searchParams.get("subjectId") || payload.scheduleId !== target.searchParams.get("scheduleId") || !Array.isArray(payload.items)) throw new Error("Attachment metadata mismatch");
      return payload;
    }
    const field = route === "/api/weekly-schedules" ? "schedules" : route === "/api/batch-announcements" ? "announcements" : "tests";
    const rows = [payload[field], payload.items, payload.data, payload.data?.[field], payload.data?.items].find(Array.isArray);
    if (!rows) throw new Error("CDN list unavailable");
    const hasMore = payload.hasMore === true || payload.data?.hasMore === true || payload.pagination?.hasMore === true || payload.data?.pagination?.hasMore === true;
    const total = Number(payload.total ?? payload.data?.total ?? payload.pagination?.total ?? 0);
    if (route === "/api/weekly-schedules" && (hasMore || total > rows.length)) throw new Error("CDN schedule incomplete");
    return { ...payload, [field]: rows };
  } catch (error) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (controller.signal.aborted) throw new Error("CDN request timed out. Please retry.");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

function preloadBatchDetailImages(items: ClassItem[]) {
  if (typeof window === "undefined") return;

  const urls = Array.from(
    new Set(items.map((item) => item.teacherImageUrl).filter(Boolean))
  ).slice(0, 16) as string[];

  for (const url of urls) {
    if (batchDetailImageWarmCache.has(url)) continue;
    batchDetailImageWarmCache.add(url);

    const image = new Image();
    image.decoding = "async";
    image.loading = "eager";

    try {
      (image as any).fetchPriority = "high";
    } catch {}

    image.src = url;

    if (typeof image.decode === "function") {
      void image.decode().catch(() => undefined);
    }
  }
}

// Only accept known public image CDN URLs; never proxy images via the Worker.
function batchMetadataImageObject(value: any): string {
  if (!value || typeof value !== "object") return "";
  const direct = vpsMetadataImage(value.url);
  if (direct) return direct;
  const base = typeof value.baseUrl === "string" ? value.baseUrl : "";
  const key = typeof value.key === "string" ? value.key : "";
  if (!base || !key || key.startsWith("/") || key.includes("..") || /[?#\\]/.test(key)) return "";
  try {
    const root = new URL(base);
    if (root.protocol !== "https:" || !["static.pw.live", "d2bps9p1kiy4ka.cloudfront.net"].includes(root.hostname) ||
        root.username || root.password || root.search || root.hash) return "";
    return vpsMetadataImage(new URL(key, root.href.endsWith("/") ? root.href : root.href + "/").href);
  } catch { return ""; }
}

function batchTeacherImage(item: ClassItem, subjects: any[]): string {
  // Reuse Study's batch-scoped teacher ID/name matching. Normalize only images.
  const imageSubjects = subjects.map(subject => ({
    ...subject,
    teacherIds: Array.isArray(subject?.teacherIds) ? subject.teacherIds.map((teacher: any) =>
      teacher && typeof teacher === "object" ? {
        ...teacher,
        imageUrl: vpsMetadataImage(teacher.imageUrl) || batchMetadataImageObject(teacher.imageId),
      } : teacher) : [],
  }));
  return studyTeacherImage(item, imageSubjects) || vpsMetadataImage(item.teacherImageUrl);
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

  const teachers = extractArray(raw?.teachers || raw?.faculties || raw?.teacherIds).map((item: any) =>
    firstText(item?.name, item?.teacherName,
      [item?.firstName, item?.lastName].filter(Boolean).join(" "),
      typeof item === "string" ? item : "")
  ).filter(Boolean);

  const chapterCount = Math.max(
    0,
    Number(
      raw?.chapterCount ??
      raw?.chaptersCount ??
      raw?.totalChapters ??
      raw?.numberOfChapters ??
      raw?.chapters?.length ??
      raw?.chapterList?.length ??
      0
    ) || 0
  );

  return {
    id: firstText(raw?._id, raw?.id, raw?.subjectId, raw?.batchSubjectId, raw?.slug, String(index)),
    name,
    slug: firstText(raw?.slug, raw?.subjectSlug),
    imageUrl: firstText(
      vpsMetadataImage(raw?.imageUrl),
      batchMetadataImageObject(raw?.imageId),
      vpsMetadataImage(raw?.image?.url),
      typeof raw?.image === "string" ? raw.image : "",
      raw?.thumbnail?.url,
      typeof raw?.thumbnail === "string" ? raw.thumbnail : "",
      raw?.icon?.url,
      typeof raw?.icon === "string" ? raw.icon : "",
      raw?.subjectImage?.url,
      typeof raw?.subjectImage === "string" ? raw.subjectImage : "",
      raw?.subjectIcon?.url,
      typeof raw?.subjectIcon === "string" ? raw.subjectIcon : ""
    ),
    teacherNames: teachers,
    chapterCount,
    raw,
  };
}

function validAttachmentId(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && /^[0-9a-f]{24}$/.test(value)) return value;
  }
  return "";
}

function attachmentSubjectId(item: ClassItem, batchSubjects: any[]): string {
  const raw: any = item.raw || {};
  const detail = raw?.data || raw?.schedule || raw?.scheduleDetails || raw?.raw || raw;
  // A batch-subject mapping ID and the global subject ID are not interchangeable.
  const explicit = validAttachmentId(raw?.batchSubjectId, detail?.batchSubjectId);
  if (explicit) return explicit;
  const sourceId = validAttachmentId(raw?.subjectId, detail?.subjectId,
    raw?.subject?._id, detail?.subject?._id, item.subjectId);
  const normalizeName = (v: unknown) => typeof v === "string" ? v.trim().replace(/\s+/g, " ").toLowerCase() : "";
  const sourceName = normalizeName(firstText(raw?.subjectName, detail?.subjectName,
    raw?.subject?.name, detail?.subject?.name));
  const entries = (Array.isArray(batchSubjects) ? batchSubjects : []).map(row => ({
    id: validAttachmentId(row?.batchSubjectId, row?._id, row?.id, row?.subjectId),
    aliases: [row?.batchSubjectId, row?._id, row?.id, row?.subjectId, row?.subject?._id],
    name: normalizeName(firstText(row?.name, row?.subjectName, row?.subject?.name, row?.title)),
  })).filter(row => row.id);
  const matches = sourceId ? entries.filter(row => row.aliases.includes(sourceId)) :
    sourceName ? entries.filter(row => row.name === sourceName) : [];
  const ids = [...new Set(matches.map(row => row.id))];
  if (ids.length === 1) return ids[0];
  if (ids.length > 1) return "";
  // Explicit validated IDs from the same schedule remain usable; never guess a missing ID.
  return sourceId;
}

function normalizeClass(raw: any, index: number): ClassItem {
  const nestedCard =
    raw?.videoDetails ||
    raw?.notesDetails ||
    raw?.bulkScheduleDetails ||
    {};

  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    nestedCard ||
    raw ||
    {};

  const src =
    nestedCard && Object.keys(nestedCard).length
      ? nestedCard
      : detail;

  const teacher =
    raw?.teacher ||
    raw?.faculty ||
    raw?.teacherDetails ||
    src?.teacher ||
    src?.faculty ||
    src?.teacherDetails ||
    {};

  const subjectObj =
    typeof src?.subjectId === "object" && src?.subjectId
      ? src.subjectId
      : typeof raw?.subjectId === "object" && raw?.subjectId
      ? raw.subjectId
      : {};

  return {
    id: firstText(
      raw?.id,
      raw?._id,
      raw?.childId,
      raw?.scheduleId,
      src?.id,
      src?._id,
      src?.childId,
      src?.scheduleId,
      String(index)
    ),
    childId: firstText(
      raw?.childId,
      raw?.videoId,
      raw?.videoDetails?.videoDetails?._id,
      raw?.videoDetails?._id,
      src?.childId,
      src?.videoId,
      src?.videoDetails?._id
    ),
    scheduleId: firstText(
      raw?.scheduleId, raw?.batchScheduleId,
      detail?.scheduleId, detail?.batchScheduleId,
      src?.scheduleId, src?.batchScheduleId,
      raw?._id, detail !== nestedCard ? detail?._id : "", raw?.id
    ),
    videoId: lectureVideoDetailsId(raw, detail, src),
    subjectId: firstText(
      subjectObj?._id,
      subjectObj?.id,
      typeof src?.subjectId === "string" ? src.subjectId : "",
      src?.batchSubjectId,
      typeof raw?.subjectId === "string" ? raw.subjectId : "",
      raw?.batchSubjectId
    ),
    title: firstText(
      src?.topic,
      src?.title,
      src?.name,
      src?.videoDetails?.name,
      raw?.topic,
      raw?.title,
      raw?.name,
      src?.testName,
      src?.noteTitle,
      src?.description,
      "Schedule"
    ),
    teacherName: firstText(
      raw?.teacherName,
      raw?.facultyName,
      src?.teacherName,
      src?.facultyName,
      teacher?.name,
      subjectObj?.name,
      "PW Faculty"
    ),
    teacherImageUrl: firstText(
      src?.teacherImageUrl,
      src?.teacherImage,
      src?.teacher_image_url,
      src?.facultyImage,
      raw?.teacherImageUrl,
      raw?.teacherImage,
      raw?.teacher_image_url,
      raw?.facultyImage,
      teacher?.imageUrl,
      teacher?.image,
      teacher?.profilePic
    ),
    startTime: firstText(
      src?.startTime,
      src?.date,
      src?.scheduledAt,
      raw?.startTime,
      raw?.date,
      raw?.scheduledAt
    ),
    endTime: firstText(
      src?.endTime,
      src?.endsAt,
      src?.endDate,
      raw?.endTime,
      raw?.endsAt,
      raw?.endDate
    ),
    status: firstText(
      src?.status,
      src?.tag,
      raw?.status,
      raw?.tag
    ),
    raw,
  };
}



function classTeacherId(item: ClassItem) {
  const raw: any = item.raw || {};
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    raw ||
    {};
  const teacher =
    raw?.teacher ||
    raw?.faculty ||
    raw?.teacherDetails ||
    raw?.faculties?.[0] ||
    detail?.teacher ||
    detail?.faculty ||
    detail?.teacherDetails ||
    detail?.faculties?.[0] ||
    {};

  return firstText(
    raw?.teacherId,
    raw?.teacher_id,
    raw?.facultyId,
    raw?.faculty_id,
    raw?.teacherIds?.[0],
    raw?.facultyIds?.[0],
    detail?.teacherId,
    detail?.teacher_id,
    detail?.facultyId,
    detail?.faculty_id,
    detail?.teacherIds?.[0],
    detail?.facultyIds?.[0],
    teacher?._id,
    teacher?.id,
    teacher?.teacherId,
    teacher?.facultyId
  );
}

function classTeacherImageSrc(item: ClassItem, batchId: string) {
  if (vpsMetadataImage(item.teacherImageUrl)) return vpsMetadataImage(item.teacherImageUrl);
  const subjects = vpsBatchMetadata.get(batchId)?.payload?.data?.subjects || [];
  return batchTeacherImage(item, subjects);
}

type ScheduleVisualKind =
  | "class"
  | "notes"
  | "dpp"
  | "test"
  | "assignment"
  | "material";

function rawScheduleKey(raw: any, index: number) {
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    raw ||
    {};

  return firstText(
    raw?._id,
    raw?.id,
    raw?.scheduleId,
    raw?.childId,
    detail?._id,
    detail?.id,
    detail?.scheduleId,
    detail?.childId,
    [
      firstText(
        raw?.title,
        raw?.topic,
        raw?.name,
        detail?.title,
        detail?.topic,
        detail?.name
      ),
      firstText(
        raw?.startTime,
        raw?.date,
        raw?.scheduledAt,
        detail?.startTime,
        detail?.date,
        detail?.scheduledAt
      ),
      firstText(
        raw?.subjectId,
        raw?.batchSubjectId,
        detail?.subjectId,
        detail?.batchSubjectId
      ),
    ]
      .filter(Boolean)
      .join("|"),
    `schedule-${index}`
  );
}

function mergeScheduleRows(...groups: any[][]) {
  const seen = new Set<string>();
  const merged: any[] = [];

  for (const group of groups) {
    for (const row of Array.isArray(group) ? group : []) {
      const key = rawScheduleKey(row, merged.length);

      if (key && seen.has(key)) continue;
      if (key) seen.add(key);

      merged.push(row);
    }
  }

  return merged;
}

function scheduleContentType(item: ClassItem) {
  const raw: any = item.raw || {};
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    raw ||
    {};

  return firstText(
    raw?.contentType,
    raw?.content_type,
    raw?.type,
    raw?.scheduleType,
    raw?.resourceType,
    raw?.label,
    detail?.contentType,
    detail?.content_type,
    detail?.type,
    detail?.scheduleType,
    detail?.resourceType,
    detail?.label
  ).toUpperCase();
}

function scheduleVisual(item: ClassItem): {
  kind: ScheduleVisualKind;
  label: string;
  icon: string;
  isVideo: boolean;
} {
  const raw: any = item.raw || {};
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    raw ||
    {};

  const exactType = scheduleContentType(item);

  // Worker already exposes these canonical content types.
  if (exactType === "NOTES") {
    return {
      kind: "notes",
      label: "NOTES",
      icon: "book",
      isVideo: false,
    };
  }

  if (exactType === "DPP_PDF") {
    return {
      kind: "dpp",
      label: "DPP",
      icon: "test",
      isVideo: false,
    };
  }

  if (
    exactType === "DPP_QUIZ" ||
    exactType === "TEST" ||
    exactType === "QUIZ"
  ) {
    return {
      kind: exactType === "DPP_QUIZ" ? "dpp" : "test",
      label: exactType === "DPP_QUIZ" ? "DPP" : "TEST",
      icon: "test",
      isVideo: false,
    };
  }

  if (
    exactType === "DPP_VIDEOS" ||
    exactType === "LECTURES" ||
    exactType === "VIDEO" ||
    exactType === "VIDEOS"
  ) {
    return {
      kind: "class",
      label: exactType === "DPP_VIDEOS" ? "DPP VIDEO" : "CLASS",
      icon: "study",
      isVideo: true,
    };
  }

  const haystack = [
    exactType,
    raw?.category,
    raw?.tag,
    raw?.content?.type,
    detail?.category,
    detail?.tag,
    detail?.content?.type,
    raw?.noteTitle,
    detail?.noteTitle,
    raw?.testName,
    detail?.testName,
    item.title,
  ]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase())
    .join(" ");

  const hasVideoIdentity = Boolean(
    raw?.videoId ||
      raw?.videoDetails ||
      raw?.videoUrl ||
      raw?.video_url ||
      detail?.videoId ||
      detail?.videoDetails ||
      detail?.videoUrl ||
      detail?.video_url
  );

  if (
    /\bdpp\b|daily\s*practice|practice\s*problem/.test(haystack)
  ) {
    const dppVideo =
      /video/.test(haystack) && hasVideoIdentity;

    return {
      kind: "dpp",
      label: dppVideo ? "DPP VIDEO" : "DPP",
      icon: "test",
      isVideo: dppVideo,
    };
  }

  if (
    /\bnote\b|\bnotes\b|\bpdf\b|document|handout/.test(haystack)
  ) {
    return {
      kind: "notes",
      label: "NOTES",
      icon: "book",
      isVideo: false,
    };
  }

  if (/\btest\b|\bquiz\b|mock/.test(haystack)) {
    return {
      kind: "test",
      label: "TEST",
      icon: "test",
      isVideo: false,
    };
  }

  if (/assignment|homework|worksheet/.test(haystack)) {
    return {
      kind: "assignment",
      label: "ASSIGNMENT",
      icon: "test",
      isVideo: false,
    };
  }

  if (
    hasVideoIdentity ||
    /video|lecture|live\s*class|recorded\s*class|\bclass\b/.test(
      haystack
    )
  ) {
    return {
      kind: "class",
      label: "CLASS",
      icon: "study",
      isVideo: true,
    };
  }

  return {
    kind: "material",
    label: "MATERIAL",
    icon: "book",
    isVideo: false,
  };
}

function extractPwHomeworkPdfs(src: any): Array<{ title: string; url: string }> {
  const hws = Array.isArray(src?.homeworkIds) ? src.homeworkIds : [];
  const out: Array<{ title: string; url: string }> = [];
  for (const hw of hws) {
    const hwTitle = firstText(hw?.topic, hw?.name, "Notes");
    const atts = Array.isArray(hw?.attachmentIds) ? hw.attachmentIds : [];
    for (const att of atts) {
      const base = firstText(att?.baseUrl, "https://static.pw.live/").replace(/\/+$/, "");
      const key = firstText(att?.key, att?.url, att?.pdfUrl).replace(/^\/+/, "");
      const fullUrl = /^https?:\/\//i.test(key) ? key : key ? `${base}/${key}` : "";
      if (fullUrl) {
        out.push({ title: firstText(att?.name, hwTitle, "Notes"), url: fullUrl });
      }
    }
  }
  return out;
}

function scheduleDirectUrl(item: ClassItem) {
  const raw: any = item.raw || {};
  const nestedCard =
    raw?.videoDetails ||
    raw?.notesDetails ||
    raw?.bulkScheduleDetails ||
    {};
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    nestedCard ||
    raw ||
    {};

  const hwPdfs = [
    ...extractPwHomeworkPdfs(nestedCard),
    ...extractPwHomeworkPdfs(detail),
    ...extractPwHomeworkPdfs(raw),
  ];
  if (hwPdfs.length) return hwPdfs[0].url;

  return firstText(
    raw?.noteUrl,
    raw?.pdfUrl,
    raw?.pdf_url,
    raw?.fileUrl,
    raw?.file_url,
    raw?.downloadUrl,
    raw?.download_url,
    raw?.documentUrl,
    raw?.externalUrl,
    raw?.url,
    raw?.link,
    raw?.webUrl,
    raw?.attachmentUrl,
    raw?.attachment?.url,
    raw?.homework?.url,
    raw?.homework?.pdfUrl,
    detail?.noteUrl,
    detail?.pdfUrl,
    detail?.pdf_url,
    detail?.fileUrl,
    detail?.file_url,
    detail?.downloadUrl,
    detail?.download_url,
    detail?.documentUrl,
    detail?.externalUrl,
    detail?.url,
    detail?.link,
    detail?.webUrl,
    detail?.attachmentUrl,
    detail?.attachment?.url,
    detail?.homework?.url,
    detail?.homework?.pdfUrl
  );
}
function scheduleTestId(item: ClassItem) {
  const raw: any = item.raw || {};
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    raw ||
    {};

  const exercise =
    raw?.exercise ||
    raw?.raw?.exercise ||
    detail?.exercise ||
    raw?.exerciseIds?.[0] ||
    detail?.exerciseIds?.[0] ||
    {};

  return firstText(
    raw?.testId,
    raw?.dppTestId,
    raw?.dppId,
    raw?.exerciseId,
    detail?.testId,
    detail?.dppTestId,
    detail?.dppId,
    detail?.exerciseId,
    exercise?._id,
    exercise?.id,
    exercise?.dppId,
    scheduleContentType(item) === "DPP_QUIZ" ? item.id : ""
  );
}

function scheduleWatchType(item: ClassItem) {
  const type = scheduleContentType(item);
  if (type === "DPP_VIDEOS") return "penpencilvdo";
  return "penpencilvdo";
}


type VideoScheduleAttachment = {
  kind: "notes" | "dpp";
  title: string;
  url?: string;
  testId?: string;
};


type ScheduleDetailAttachment = {
  id: string;
  kind: "note" | "dpp_pdf" | "dpp_test" | "file";
  title: string;
  url?: string;
  testId?: string;
  dppId?: string;
  chapterId?: string;
  batchSubjectId?: string;
  sourceSubjectId?: string;
  totalQuestions?: number;
  totalMarks?: number;
  durationMinutes?: number;
};

type ScheduleAttachmentPanelState = {
  key: string;
  lectureTitle: string;
  batchId: string;
  scheduleId: string;
  subjectId: string;
  chapterId?: string;
  sourceSubjectId?: string;
  loading: boolean;
  items: ScheduleDetailAttachment[];
  error: string;
};

function normalizeComparableUrl(value: string) {
  const input = String(value || "").trim();
  if (!input) return "";

  try {
    const url = new URL(input, "https://pwmax.local");
    return `${url.origin}${url.pathname}${url.search}`;
  } catch {
    return input;
  }
}

function videoScheduleAttachments(item: ClassItem): VideoScheduleAttachment[] {
  const raw: any = item.raw || {};
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.raw ||
    raw ||
    {};

  const exercise =
    raw?.exercise ||
    raw?.raw?.exercise ||
    detail?.exercise ||
    raw?.exerciseIds?.[0] ||
    detail?.exerciseIds?.[0] ||
    {};

  const noteUrl = firstText(
    raw?.noteUrl,
    raw?.notesUrl,
    raw?.note?.url,
    raw?.note?.pdfUrl,
    raw?.homework?.url,
    raw?.homework?.pdfUrl,
    detail?.noteUrl,
    detail?.notesUrl,
    detail?.note?.url,
    detail?.note?.pdfUrl,
    detail?.homework?.url,
    detail?.homework?.pdfUrl
  );

  const noteTitle = firstText(
    raw?.noteTitle,
    raw?.notesTitle,
    raw?.note?.title,
    raw?.note?.name,
    raw?.homework?.title,
    raw?.homework?.topic,
    detail?.noteTitle,
    detail?.notesTitle,
    detail?.note?.title,
    detail?.note?.name,
    detail?.homework?.title,
    detail?.homework?.topic,
    noteUrl ? "Notes" : ""
  );

  const dppTestId = firstText(
    raw?.dppTestId,
    raw?.dppId,
    raw?.exerciseId,
    detail?.dppTestId,
    detail?.dppId,
    detail?.exerciseId,
    exercise?._id,
    exercise?.id,
    exercise?.dppId
  );

  const dppTitle = firstText(
    raw?.dppTitle,
    raw?.dppName,
    detail?.dppTitle,
    detail?.dppName,
    exercise?.title,
    exercise?.name,
    dppTestId ? "DPP" : ""
  );

  const attachments: VideoScheduleAttachment[] = [];

  if (noteUrl) {
    attachments.push({
      kind: "notes",
      title: noteTitle || "Notes",
      url: noteUrl,
    });
  }

  if (dppTestId) {
    attachments.push({
      kind: "dpp",
      title: dppTitle || "DPP",
      testId: dppTestId,
    });
  }

  return attachments;
}


function scheduleAttachmentDirectUrl(
  value: any,
  inheritedBase = "",
  seen = new Set<any>()
): string {
  if (!value) return "";

  const combine = (base: string, key: string) => {
    const b = firstText(base);
    const k = firstText(key);

    if (!k) return "";
    if (/^https?:\/\//i.test(k)) return k;
    if (k.startsWith("//")) return `https:${k}`;
    if (/^static\.pw\.live\//i.test(k)) return `https://${k}`;
    if (!/^https?:\/\//i.test(b)) return "";

    return `${b.replace(/\/+$/, "")}/${k.replace(/^\/+/, "")}`;
  };

  if (typeof value === "string") {
    return combine(inheritedBase, value);
  }

  if (typeof value !== "object" || seen.has(value)) return "";
  seen.add(value);

  const base = firstText(
    value?.baseUrl,
    value?.base_url,
    value?.fileBaseUrl,
    value?.file_base_url,
    value?.host,
    inheritedBase
  );

  const directCandidates = [
    value?.url,
    value?.pdfUrl,
    value?.pdf_url,
    value?.fileUrl,
    value?.file_url,
    value?.downloadUrl,
    value?.download_url,
    value?.documentUrl,
    value?.attachmentUrl,
    value?.link,
    value?.src,
  ];

  for (const candidate of directCandidates) {
    const found = scheduleAttachmentDirectUrl(
      candidate,
      base,
      seen
    );
    if (found) return found;
  }

  const keyCandidates = [
    value?.key,
    value?.path,
    value?.fileKey,
    value?.file_key,
    value?.filePath,
    value?.file_path,
  ];

  for (const candidate of keyCandidates) {
    const found = combine(base, firstText(candidate));
    if (found) return found;
  }

  const nestedCandidates = [
    value?.attachment,
    value?.file,
    value?.fileId,
    value?.attachmentIds,
    value?.attachments,
    value?.files,
    value?.fileIds,
    value?.pdfs,
    value?.pdfFiles,
    value?.pdfAttachments,
    value?.homework,
    value?.homeworks,
    value?.material,
    value?.materials,
    value?.notesDetails,
    value?.dppDetails,
    value?.testDetails,
    value?.quizDetails,
    value?.contentDetails,
    value?.scheduleDetails,
    value?.bulkScheduleDetails,
    value?.data,
  ];

  for (const candidate of nestedCandidates) {
    if (Array.isArray(candidate)) {
      for (const item of candidate) {
        const found = scheduleAttachmentDirectUrl(
          item,
          base,
          seen
        );
        if (found) return found;
      }
    } else {
      const found = scheduleAttachmentDirectUrl(
        candidate,
        base,
        seen
      );
      if (found) return found;
    }
  }

  return "";
}

function normalizeScheduleDetailAttachments(
  payload: any
): ScheduleDetailAttachment[] {
  const candidates = [
    payload?.items,
    payload?.data?.items,
    payload?.attachments,
    payload?.data?.attachments,
    payload?.resources,
    payload?.data?.resources,
  ];

  const rows = candidates.find(Array.isArray) || [];
  const seen = new Set<string>();

  return (rows as any[])
    .map((row, index) => {
      const raw =
        row && typeof row === "object"
          ? row
          : { url: row };

      const title = firstText(
        raw?.title,
        raw?.topic,
        raw?.name,
        raw?.note,
        raw?.label,
        `Attachment ${index + 1}`
      );

      const url =
        scheduleAttachmentDirectUrl(raw?.url) ||
        scheduleAttachmentDirectUrl(raw) ||
        scheduleAttachmentDirectUrl(raw?.file) ||
        scheduleAttachmentDirectUrl(raw?.attachment) ||
        scheduleAttachmentDirectUrl(raw?.attachmentIds);

      const testId = firstText(
        raw?.testId,
        raw?.test_id,
        raw?.dppTestId,
        raw?.dpp_test_id,
        raw?.test?._id,
        raw?.test?.id
      );

      const dppId = firstText(
        raw?.dppId,
        raw?.dpp_id,
        raw?.exerciseId,
        raw?.exercise_id,
        raw?._id,
        raw?.id
      );

      const rawKind = firstText(
        raw?.kind,
        raw?.type,
        raw?.contentType
      ).toLowerCase();

      const haystack = `${rawKind} ${title}`.toLowerCase();

      let kind: ScheduleDetailAttachment["kind"] = "file";

      if (
        rawKind === "note" ||
        rawKind === "notes" ||
        haystack.includes("notes")
      ) {
        kind = "note";
      }

      if (
        rawKind === "dpp_pdf" ||
        rawKind.includes("dpp_pdf") ||
        (haystack.includes("dpp") && Boolean(url))
      ) {
        kind = "dpp_pdf";
      }

      if (
        rawKind === "dpp_test" ||
        rawKind.includes("dpp_quiz") ||
        (!url &&
          Boolean(testId || dppId) &&
          /dpp|quiz|test/.test(haystack))
      ) {
        kind = "dpp_test";
      }

      // The validated compact VPS contract has an explicit attachment kind.
      if (rawKind === "note" || rawKind === "dpp_pdf" || rawKind === "dpp_test") kind = rawKind;

      // Real file URL wins over a stale test label.
      if (url && kind === "dpp_test") {
        kind = /dpp|practice|assignment/.test(haystack)
          ? "dpp_pdf"
          : "file";
      }

      const normalizedUrl = firstText(url)
        .replace(/^https?:\/\//i, "")
        .replace(/[?#].*$/, "")
        .replace(/\/+$/, "")
        .toLowerCase();

      const identity = normalizedUrl
        ? `file|${normalizedUrl}`
        : testId
        ? `test|${testId.toLowerCase()}`
        : kind === "dpp_test" && dppId
        ? `dpp-test|${dppId.toLowerCase()}`
        : `${kind}|${dppId.toLowerCase()}|${title.toLowerCase()}`;

      // This panel is for notes, practice PDFs and DPP quizzes only.
      if (!["note", "dpp_pdf", "dpp_test"].includes(kind)) return null;
      if (seen.has(identity)) return null;
      seen.add(identity);
      const positiveNumber = (...values: unknown[]) => {
        for (const v of values) {
          if ((typeof v === "number" || (typeof v === "string" && v.trim())) &&
              Number.isFinite(Number(v)) && Number(v) > 0) return Number(v);
        }
        return undefined;
      };
      const metadataOnly = payload?.metadataOnly !== false;
      return {
        id:
          firstText(raw?.id, raw?._id) ||
          `attachment-${index + 1}`,
        kind,
        title,
        url: metadataOnly ? undefined : url || undefined,
        testId: metadataOnly ? undefined : testId || undefined,
        dppId: metadataOnly ? undefined : dppId || undefined,
        chapterId: validAttachmentId(raw?.chapterId, raw?.tagId, raw?.batchTagId, raw?.chapter?._id, raw?.batchTag?._id),
        batchSubjectId: validAttachmentId(raw?.batchSubjectId),
        sourceSubjectId: validAttachmentId(raw?.sourceSubjectId),
        totalQuestions: kind === "dpp_test" ? positiveNumber(raw?.totalQuestions, raw?.test?.totalQuestions) : undefined,
        totalMarks: kind === "dpp_test" ? positiveNumber(raw?.totalMarks, raw?.test?.totalMarks) : undefined,
        durationMinutes: kind === "dpp_test" ? positiveNumber(raw?.durationMinutes, raw?.maxDuration, raw?.test?.maxDuration) : undefined,
      } satisfies ScheduleDetailAttachment;
    })
    .filter(Boolean) as ScheduleDetailAttachment[];
}

function scheduleAttachmentIdentity(
  item: ScheduleDetailAttachment
) {
  const normalizedUrl = firstText(item.url)
    .replace(/^https?:\/\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();

  if (normalizedUrl) return `file|${normalizedUrl}`;

  const testId = firstText(item.testId).toLowerCase();
  if (testId) return `test|${testId}`;

  const dppId = firstText(item.dppId).toLowerCase();
  if (item.kind === "dpp_test" && dppId) {
    return `dpp-test|${dppId}`;
  }

  return `${item.kind}|${firstText(item.title).toLowerCase()}|${dppId}`;
}

function mergeScheduleDetailAttachments(
  ...groups: ScheduleDetailAttachment[][]
) {
  const seen = new Set<string>();
  const out: ScheduleDetailAttachment[] = [];

  for (const group of groups) {
    for (const item of group || []) {
      const key = scheduleAttachmentIdentity(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }

  return out;
}

function classKnownAttachments(
  item: ClassItem
): ScheduleDetailAttachment[] {
  return videoScheduleAttachments(item).map(
    (attachment, index) => ({
      id:
        `known-${attachment.kind}-` +
        `${attachment.testId || attachment.url || index}`,
      kind:
        attachment.kind === "notes"
          ? "note"
          : "dpp_test",
      title:
        attachment.title ||
        (attachment.kind === "notes"
          ? "Notes"
          : "DPP"),
      url: attachment.url,
      testId: attachment.testId,
      dppId: attachment.testId,
    })
  );
}

function resolvedScheduleAttachmentKind(
  item: ScheduleDetailAttachment
): ScheduleDetailAttachment["kind"] {
  // The normalizer assigns the final attachment kind exactly once.
  return item.kind;
}

function scheduleAttachmentGroupTitle(
  kind: ScheduleDetailAttachment["kind"]
) {
  if (kind === "note") return "NOTES";
  if (kind === "dpp_test") return "DPP QUIZ";
  if (kind === "dpp_pdf") return "DPP PDF";
  return "FILES";
}

function scheduleAttachmentKindLabel(
  item: ScheduleDetailAttachment
) {
  const kind = resolvedScheduleAttachmentKind(item);

  if (kind === "note") return "Notes PDF";
  if (kind === "dpp_pdf") return "DPP PDF";
  if (kind === "dpp_test") return "DPP Quiz";

  return "PDF / Attachment";
}

function ScheduleAttachmentIcon({
  item,
}: {
  item: ScheduleDetailAttachment;
}) {
  const kind = resolvedScheduleAttachmentKind(item);

  if (kind === "dpp_test") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 11l2 2 4-4" />
        <path d="M9 17h6" />
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 3.5h6" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8" />
      <path d="M8 17h6" />
    </svg>
  );
}

function classSubjectPathCandidates(item: ClassItem) {
  const raw: any = item.raw || {};
  const detail =
    raw?.data ||
    raw?.schedule ||
    raw?.scheduleDetails ||
    raw?.bulkScheduleDetails ||
    raw?.videoDetails ||
    raw ||
    {};

  const subject =
    detail?.subject ||
    detail?.subjectId ||
    detail?.batchSubject ||
    raw?.subject ||
    raw?.subjectId ||
    {};

  const out: string[] = [];

  const add = (value: any) => {
    const valueText = firstText(value);
    if (!valueText || out.includes(valueText)) return;
    out.push(valueText);
  };

  [
    raw?.subjectPath,
    raw?.subjectSlug,
    raw?.topicSlug,
    raw?.scheduleSlug,
    raw?.contentSlug,
    raw?.slug,
    detail?.subjectPath,
    detail?.subjectSlug,
    detail?.topicSlug,
    detail?.scheduleSlug,
    detail?.contentSlug,
    detail?.slug,
    subject?.slug,
    subject?.subjectSlug,
  ].forEach(add);

  const seen = new Set<any>();

  const walk = (value: any, depth = 0) => {
    if (depth > 7 || value == null) return;

    if (Array.isArray(value)) {
      value.slice(0, 80).forEach((child) =>
        walk(child, depth + 1)
      );
      return;
    }

    if (
      typeof value !== "object" ||
      seen.has(value)
    ) {
      return;
    }

    seen.add(value);

    for (const [key, child] of Object.entries(value)) {
      const lower = key.toLowerCase();

      if (
        typeof child === "string" &&
        (lower.includes("slug") ||
          lower.includes("path") ||
          lower === "topic" ||
          lower === "title")
      ) {
        const childText = firstText(child);

        if (
          childText &&
          (childText.includes("-") ||
            lower.includes("slug") ||
            lower.includes("path"))
        ) {
          add(childText);
        }
      }

      if (child && typeof child === "object") {
        walk(child, depth + 1);
      }
    }
  };

  walk(raw);
  add(item.title);

  return out.slice(0, 20);
}

function removeScheduleAttachmentDuplicates(items: ClassItem[]) {
  const noteUrls = new Set<string>();
  const dppIds = new Set<string>();

  for (const item of items) {
    if (!scheduleVisual(item).isVideo) continue;

    for (const attachment of videoScheduleAttachments(item)) {
      if (attachment.kind === "notes" && attachment.url) {
        noteUrls.add(normalizeComparableUrl(attachment.url));
      }

      if (attachment.kind === "dpp" && attachment.testId) {
        dppIds.add(String(attachment.testId));
      }
    }
  }

  if (!noteUrls.size && !dppIds.size) return items;

  return items.filter((item) => {
    const visual = scheduleVisual(item);
    if (visual.isVideo) return true;

    const exactType = scheduleContentType(item);

    if (exactType === "NOTES" || exactType === "DPP_PDF") {
      const url = normalizeComparableUrl(scheduleDirectUrl(item));
      if (url && noteUrls.has(url)) return false;
    }

    if (
      exactType === "DPP_QUIZ" ||
      exactType === "TEST" ||
      exactType === "QUIZ"
    ) {
      const id = scheduleTestId(item);
      if (id && dppIds.has(String(id))) return false;
    }

    return true;
  });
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
    id: firstText(
      raw?.testId,
      raw?.test_id,
      nested?.testId,
      nested?.test_id,
      nested?._id,
      nested?.id,
      raw?._id,
      raw?.id,
      String(index)
    ),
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
    categoryLabel: firstText(
      raw?.categoryLabel,
      raw?.categoryName,
      raw?.testCategoryName,
      raw?.categorySectionName,
      raw?.categorySection?.name,
      raw?.category?.name,
      nested?.categoryLabel,
      nested?.categoryName
    ).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim(),
    categoryKey: firstText(raw?.categoryKey),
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

function announcementImages(raw: any) {
  const candidates = [
    raw?.publicImageUrl,
    raw?.publicImageUrls,
    raw?.imageUrls,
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

function announcementRawDateValue(value: any): string {
  if (value == null) return "";

  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim();
  }

  if (typeof value === "object") {
    return firstText(
      value?.$date,
      value?.date,
      value?.value,
      value?.timestamp,
      value?.time,
      value?.iso,
      value?.isoDate
    );
  }

  return "";
}

function announcementCreatedAt(raw: any, nested: any) {
  // Use true publish/create/send time first.
  // updatedAt is intentionally LAST because wrapper updatedAt can differ
  // from the actual announcement creation time.
  const primary = [
    raw?.createdAt,
    raw?.created_at,
    nested?.createdAt,
    nested?.created_at,

    raw?.publishedAt,
    raw?.published_at,
    nested?.publishedAt,
    nested?.published_at,

    raw?.sentAt,
    raw?.sent_at,
    nested?.sentAt,
    nested?.sent_at,

    raw?.announcementDate,
    raw?.announcement_date,
    nested?.announcementDate,
    nested?.announcement_date,

    raw?.notificationDate,
    raw?.notification_date,
    nested?.notificationDate,
    nested?.notification_date,

    raw?.scheduleTime,
    nested?.scheduleTime,
    raw?.date,
    nested?.date,

    // Last fallback only:
    raw?.updatedAt,
    raw?.updated_at,
    nested?.updatedAt,
    nested?.updated_at,
  ];

  for (const value of primary) {
    const resolved = announcementRawDateValue(value);
    if (resolved) return resolved;
  }

  return "";
}


function announcementObjectIdDate(id: any) {
  const value = firstText(id);

  // Mongo ObjectId stores Unix seconds in its first 8 hex characters.
  // Use it only as a last fallback when PW omits createdAt/publishedAt.
  if (!/^[0-9a-f]{24}$/i.test(value)) return "";

  const seconds = Number.parseInt(value.slice(0, 8), 16);
  if (!Number.isFinite(seconds) || seconds <= 0) return "";

  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime())
    ? date.toISOString()
    : "";
}

function normalizeAnnouncement(raw: any, index: number): Announcement {
  const nested =
    raw?.announcement ||
    raw?.notification ||
    raw?.data ||
    raw ||
    {};

  const merged = { ...nested, ...raw };
  const author = announcementAuthor(merged);

  const imageUrls = Array.from(
    new Set([
      ...announcementImages(merged),
      ...announcementImages(nested),
    ])
  );

  const id = firstText(
    raw?._id,
    raw?.id,
    raw?.announcementId,
    nested?._id,
    nested?.id,
    nested?.announcementId,
    String(index)
  );

  const createdAt =
    announcementCreatedAt(raw, nested) ||
    announcementObjectIdDate(id);

  return {
    id,
    title: firstText(
      raw?.title,
      raw?.heading,
      raw?.subject,
      raw?.name,
      nested?.title,
      nested?.heading,
      nested?.subject,
      nested?.name
    ),
    message: firstText(
      raw?.message,
      raw?.description,
      raw?.content,
      raw?.body,
      raw?.text,
      raw?.notice,
      raw?.topic,
      raw?.caption,
      nested?.message,
      nested?.description,
      nested?.content,
      nested?.body,
      nested?.text,
      nested?.notice,
      nested?.topic,
      nested?.caption,
      announcementTopicFromRaw(raw),
      announcementTopicFromRaw(nested)
    ),
    createdAt,
    authorName: author.name,
    authorImageUrl: author.imageUrl,
    imageUrls,
    raw,
  };
}


function announcementAvatarUrl(item: Announcement) {
  const name = firstText(
    item.authorName,
    "PW Team"
  ).toLowerCase();

  // PW / PW Team / Physics Wallah announcements use our own PW MAX brand logo.
  if (
    !name ||
    name.includes("pw") ||
    name.includes("physics wallah")
  ) {
    return LOGO_URL;
  }

  return item.authorImageUrl || LOGO_URL;
}

function announcementUniqueKey(item: Announcement) {
  if (/^[0-9a-f]{24}$/i.test(item.id)) return item.id.toLowerCase();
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

  // Keep paging through old announcements until an actual empty page.
  // Some PW announcement responses do not expose reliable hasMore metadata.
  const hasMore = rowCount > 0;

  return {
    page,
    nextPage,
    hasMore,
  };
}

function announcementDateValue(value?: string) {
  const input = String(value || "").trim();
  if (!input) return null;

  // Unix seconds / milliseconds / microseconds.
  if (/^\d+$/.test(input)) {
    let numeric = Number(input);
    if (!Number.isFinite(numeric)) return null;

    if (input.length <= 10) {
      numeric *= 1000;
    } else if (input.length >= 16) {
      numeric = Math.floor(numeric / 1000);
    }

    const date = new Date(numeric);
    return Number.isFinite(date.getTime()) ? date : null;
  }

  // Common DD/MM/YYYY or DD-MM-YYYY payloads.
  const dayFirst = input.match(
    /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );

  if (dayFirst) {
    const [, dd, mm, yyyy, hh = "0", min = "0", sec = "0"] = dayFirst;

    const date = new Date(
      Number(yyyy),
      Number(mm) - 1,
      Number(dd),
      Number(hh),
      Number(min),
      Number(sec)
    );

    return Number.isFinite(date.getTime()) ? date : null;
  }

  const date = new Date(input);
  return Number.isFinite(date.getTime()) ? date : null;
}

function formatAnnouncementDate(value?: string) {
  const date = announcementDateValue(value);
  if (!date) return "";

  // Force India timezone so the same API value renders consistently
  // on Chromebook/mobile/desktop regardless of device timezone.
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function announcementDateTitle(value?: string) {
  const date = announcementDateValue(value);
  if (!date) return "";

  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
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


function descriptionTextValue(value: any): string {
  if (value == null) return "";

  if (typeof value === "string") {
    return value.trim();
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = descriptionTextValue(item);
      if (found) return found;
    }
    return "";
  }

  if (typeof value === "object") {
    const candidates = [
      value?.html,
      value?.description,
      value?.longDescription,
      value?.long_description,
      value?.descriptionHtml,
      value?.description_html,
      value?.shortDescription,
      value?.short_description,
      value?.content,
      value?.text,
      value?.value,
      value?.body,
    ];

    for (const candidate of candidates) {
      const found = descriptionTextValue(candidate);
      if (found) return found;
    }
  }

  return "";
}

function descriptionVisibleLength(value: string) {
  if (!value) return 0;

  return value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim()
    .length;
}

function bestBatchDescription(payload: any, details: Batch) {
  const candidates = [
    payload?.data?.shortDescription,
    payload?.data?.short_description,
    payload?.data?.description,
    payload?.data?.longDescription,
    payload?.data?.long_description,
    payload?.data?.descriptionHtml,
    payload?.data?.description_html,

    payload?.batch?.shortDescription,
    payload?.batch?.description,
    payload?.batch?.longDescription,

    payload?.item?.shortDescription,
    payload?.item?.description,
    payload?.item?.longDescription,

    payload?.shortDescription,
    payload?.short_description,
    payload?.description,
    payload?.longDescription,
    payload?.long_description,

    details?.shortDescription,
    details?.description,
    details?.subtitle,
  ]
    .map(descriptionTextValue)
    .filter(Boolean);

  if (!candidates.length) return "";

  // The old API sometimes puts the full formatted description in
  // shortDescription and sometimes in description. Pick the richest
  // actual content instead of hardcoding one field name.
  return candidates
    .map((value, index) => ({
      value,
      index,
      score:
        descriptionVisibleLength(value) +
        (/<(?:p|ul|ol|li|br|strong|b|h[1-6])\b/i.test(value)
          ? 120
          : 0),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)[0]
    ?.value || "";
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
  localStorage.setItem(LEGACY_THEME_KEY, theme);

  const resolved =
    theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;

  document.documentElement.setAttribute("data-pw-theme", resolved);
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.style.colorScheme = resolved;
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
.today-scroll{display:flex;gap:14px;overflow-x:auto;padding:2px 2px 8px}.class-card{width:248px;min-width:248px;border:1px solid var(--border);border-radius:10px;background:var(--panel);overflow:hidden;text-align:left;color:var(--text);cursor:pointer}.class-image{height:116px;background:linear-gradient(135deg,#eef2ff,#e2e8f0);display:flex;align-items:flex-end;justify-content:center;overflow:hidden}.class-image img{width:100%;height:100%;object-fit:contain;object-position:center bottom}.class-avatar{width:58px;height:58px;border-radius:50%;display:grid;place-items:center;background:#1f2937;color:#fff;font-size:20px;font-weight:900;margin-bottom:16px}.class-body{padding:11px}.class-teacher{font-size:12px;color:var(--muted);margin-bottom:5px}.class-title{font-size:13px;font-weight:900;line-height:1.35;height:36px;overflow:hidden}.class-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:9px;font-size:10px;color:var(--muted)}.status{padding:4px 7px;border-radius:999px;background:#ede9fe;color:#6d28d9;font-weight:900}.status.live{background:#fee2e2;color:#dc2626}.status.ended{background:#dcfce7;color:#15803d}
.empty-box{min-height:102px;border-radius:9px;background:var(--soft);color:var(--muted);display:grid;place-items:center;text-align:center;padding:18px;font-weight:800}.subjects-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.subject-card{border:1px solid var(--border);background:var(--panel2);border-radius:10px;padding:15px;min-height:112px;display:flex;flex-direction:column;justify-content:space-between}.subject-icon{width:34px;height:34px;border-radius:9px;background:#ede9fe;color:#6d28d9;display:grid;place-items:center}.subject-card h4{font-size:14px;margin:11px 0 5px}.subject-card p{font-size:11px;color:var(--muted);margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.simple-description-card{padding:22px 24px}.simple-description-title{margin:0 0 18px;font-size:20px;font-weight:900}.description-html{font-size:14px;line-height:1.7;color:var(--text);overflow-wrap:anywhere}.description-html>:first-child{margin-top:0}.description-html>:last-child{margin-bottom:0}.description-html p{margin:0 0 12px}.description-html h1,.description-html h2,.description-html h3,.description-html h4{margin:18px 0 9px;line-height:1.35;color:var(--text)}.description-html h1{font-size:21px}.description-html h2{font-size:19px}.description-html h3{font-size:17px}.description-html h4{font-size:15px}.description-html ul,.description-html ol{margin:8px 0 14px;padding-left:22px}.description-html li{margin:6px 0}.description-html img{max-width:100%;height:auto;border-radius:8px}.description-html table{width:100%;border-collapse:collapse;margin:12px 0;display:block;overflow-x:auto}.description-html th,.description-html td{border:1px solid var(--border);padding:8px 10px;text-align:left;white-space:nowrap}.description-html a{color:#2563eb;text-decoration:none}.description-html .description-meta-container{display:grid!important;gap:0!important}.description-html .child-container{display:flex!important;align-items:flex-start!important;gap:12px!important;padding:12px 0!important;border-bottom:1px solid var(--border)!important}.description-html .child-container:last-child{border-bottom:0!important}.description-html .icon{width:30px!important;height:30px!important;object-fit:contain!important;flex:0 0 30px!important}.description-html .text-container{display:grid!important;gap:3px!important;min-width:0!important}.description-html .main-text{font-size:14px!important;font-weight:800!important;color:var(--text)!important}.description-html .sub-text,.description-html .text{font-size:13px!important;font-weight:500!important;color:var(--text)!important;line-height:1.6!important}
.tests-head{display:flex;align-items:center;gap:9px;margin-bottom:16px}.tests-head h2{margin:0;font-size:24px}.test-filters{display:flex;flex-wrap:wrap;gap:12px;margin:4px 0 18px}.test-filter{min-height:32px;border:0;border-radius:5px;background:#111827;color:#fff;padding:0 13px;font-size:11px;font-weight:900;display:inline-flex;align-items:center}.tests-grid,.infinity-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.test-card,.infinity-card{border:1px solid var(--border);border-radius:9px;background:var(--panel);padding:16px;box-shadow:0 1px 4px rgba(15,23,42,.04)}.test-card-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.test-card h3,.infinity-card h3{font-size:15px;line-height:1.35;margin:0 0 12px}.test-info{display:grid;gap:7px;font-size:12px;color:var(--muted);padding-bottom:13px;border-bottom:1px solid var(--border)}.test-info span{display:flex;align-items:center;gap:6px}.test-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}.test-action{height:33px;border-radius:5px;font-size:11px;font-weight:900;cursor:pointer}.test-action.primary{border:1px solid #111827;background:#111827;color:#fff}.test-action.secondary{border:1px solid var(--border);background:var(--panel);color:var(--text)}.test-action:disabled{opacity:.55;cursor:not-allowed}.test-badge{flex:0 0 auto;padding:5px 8px;border-radius:999px;font-size:10px;font-weight:900;text-transform:capitalize}.test-badge.missed{background:#f1f5f9;color:#64748b}.test-badge.live{background:#dcfce7;color:#15803d}.test-badge.upcoming{background:#ede9fe;color:#6d28d9}.test-badge.attempted{background:#dbeafe;color:#1d4ed8}.small-pill{padding:5px 8px;border-radius:999px;background:#e0e7ff;color:#4338ca;font-size:10px;font-weight:900}.small-btn{height:30px;border:0;border-radius:6px;background:#111827;color:#fff;padding:0 12px;font-size:10px;font-weight:900}.infinity-card img{width:100%;height:122px;object-fit:cover;border-radius:8px;background:var(--soft);margin-bottom:12px}.infinity-card p{font-size:11px;color:var(--muted);line-height:1.5}.infinity-unavailable{min-height:260px;border:1px dashed var(--border);border-radius:12px;background:linear-gradient(180deg,var(--panel2),var(--panel));display:grid;place-items:center;text-align:center;padding:30px}.infinity-unavailable-icon{width:62px;height:62px;border-radius:50%;background:#ede9fe;color:#6d28d9;display:grid;place-items:center;font-size:30px;margin:0 auto 14px}.infinity-unavailable h3{margin:0 0 8px;font-size:20px}.infinity-unavailable p{margin:0;color:var(--muted);font-size:13px;line-height:1.6}.not-available-pill{display:inline-flex;margin-top:14px;padding:6px 11px;border-radius:999px;background:#f1f5f9;color:#64748b;font-size:11px;font-weight:900}.syllabus-overlay{position:fixed;inset:0;z-index:999;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:18px}.syllabus-modal{width:min(720px,100%);max-height:min(82vh,760px);overflow:hidden;border-radius:14px;background:var(--panel);border:1px solid var(--border);box-shadow:0 28px 90px rgba(0,0,0,.32);display:flex;flex-direction:column}.syllabus-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px;border-bottom:1px solid var(--border)}.syllabus-head h3{margin:0;font-size:17px}.syllabus-close{width:34px;height:34px;border:0;border-radius:50%;background:var(--soft);color:var(--text);font-size:22px;cursor:pointer}.syllabus-body{padding:18px;overflow:auto;font-size:14px;line-height:1.7}.syllabus-body h1,.syllabus-body h2,.syllabus-body h3{font-size:16px}.syllabus-loading{display:grid;gap:10px}.announcement-page{border:1px solid var(--border);border-radius:10px;background:var(--panel);box-shadow:var(--shadow);padding:20px;min-height:360px}.announcement-page-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:25px}.announcement-back{height:30px;border:0;border-radius:5px;background:#111827;color:#fff;padding:0 9px;font-size:11px;font-weight:900;cursor:pointer}.announcement-page-head h2{margin:0;font-size:18px}.announcement-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.announcement-card{border:1px solid var(--border);border-radius:14px;background:var(--panel);padding:0;box-shadow:0 5px 18px rgba(15,23,42,.07);min-width:0;overflow:hidden}.announcement-author{display:flex;align-items:center;gap:11px;padding:12px 13px;margin:0}.announcement-avatar{width:36px;height:36px;border-radius:50%;object-fit:cover;background:var(--soft);border:1px solid var(--border);flex:0 0 auto}.announcement-avatar-fallback{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:#f1f5f9;color:#64748b;border:1px solid var(--border);font-size:11px;font-weight:900;flex:0 0 auto}.announcement-author-copy{min-width:0;display:grid;gap:2px}.announcement-author-copy strong{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.announcement-date{font-size:10px;color:#64748b}.announcement-title{font-size:13px!important;margin:0!important;padding:12px 13px 0;line-height:1.4}.announcement-message{font-size:12px;line-height:1.55;color:var(--text);overflow-wrap:anywhere;margin:0;padding:9px 13px 13px}.announcement-message a{color:#2563eb;text-decoration:none}.announcement-media-grid{display:grid;grid-template-columns:1fr;gap:2px;margin:0}.announcement-media-grid.multi{grid-template-columns:repeat(2,minmax(0,1fr))}.announcement-media-button{display:block;width:100%;border:0;padding:0;background:#111827;cursor:zoom-in;overflow:hidden}.announcement-media-button img{display:block;width:100%;height:220px;object-fit:cover;background:#111827}.announcement-media-grid:not(.multi) .announcement-media-button img{height:auto;max-height:520px;object-fit:contain}.announcement-media-grid.multi .announcement-media-button img{height:120px}.announcement-image-overlay{position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:18px}.announcement-image-modal{position:relative;width:min(620px,94vw);max-height:88vh;border:14px solid #111827;border-radius:5px;background:#111827;box-shadow:0 28px 90px rgba(0,0,0,.5)}.announcement-image-modal img{display:block;width:100%;max-height:calc(88vh - 28px);object-fit:contain;background:#111827}.announcement-image-close{position:absolute;right:-10px;top:-10px;width:32px;height:32px;border:0;border-radius:50%;background:#fff;color:#111827;font-size:22px;line-height:1;cursor:pointer;box-shadow:0 3px 12px rgba(0,0,0,.3)}.announcement-load-more-wrap{display:flex;flex-direction:column;align-items:center;gap:9px;margin-top:22px}.announcement-load-more{min-width:170px;height:38px;border:0;border-radius:7px;background:#111827;color:#fff;padding:0 18px;font-size:12px;font-weight:900;cursor:pointer;box-shadow:0 4px 12px rgba(15,23,42,.14)}.announcement-load-more:hover{background:#1f2937}.announcement-load-more:disabled{opacity:.6;cursor:wait}.announcement-load-more-error{font-size:11px;color:#dc2626;font-weight:800;text-align:center}.batch-tab.infinity-blocked{color:#dc2626!important;border-color:#ef4444!important;background:#fef2f2!important;cursor:not-allowed!important}.batch-tab.infinity-blocked:hover{color:#dc2626!important}.infinity-unavailable{cursor:not-allowed;border-color:#fecaca!important;background:linear-gradient(180deg,#fff7f7,var(--panel))!important}.infinity-unavailable-icon{background:#fee2e2!important;color:#dc2626!important}.infinity-block-label{display:inline-flex;align-items:center;gap:7px;margin-top:14px;padding:7px 11px;border-radius:999px;background:#fee2e2;color:#b91c1c;font-size:11px;font-weight:900}
.skeleton{position:relative;overflow:hidden;background:var(--soft);border-radius:7px}.skeleton:after{content:"";position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);animation:shine 1.25s infinite}@keyframes shine{to{transform:translateX(100%)}}.skeleton-line{height:14px;margin-bottom:10px}.skeleton-card{height:130px}.error-box{border:1px solid #fecaca;background:#fef2f2;color:#b91c1c;border-radius:9px;padding:16px;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px}.retry-btn{height:32px;border:0;background:#b91c1c;color:#fff;border-radius:6px;padding:0 12px;font-size:11px;font-weight:900;display:flex;align-items:center;gap:6px}.toast{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:999;background:#111827;color:#fff;border-radius:8px;padding:11px 15px;font-size:12px;box-shadow:0 12px 35px rgba(0,0,0,.26)}.mobile-overlay{display:none}
@media(max-width:1050px){.subjects-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.tests-grid,.infinity-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.announcement-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:900px){.pw-side{position:fixed;left:0;top:0;transform:translateX(-105%);transition:.2s;z-index:90}.pw-side.open{transform:translateX(0)}.mobile-overlay.show{display:block;position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:85}.pw-mobile-menu{display:flex}.pw-head{padding:0 10px}.pw-wrap{padding:12px 9px 28px}.batch-tabs-row{align-items:flex-start;flex-direction:column;padding:0 10px 10px}.batch-actions{width:100%;justify-content:flex-end}.batch-hero{padding:20px}.batch-hero h1{font-size:22px}.subjects-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.pw-user-name{max-width:105px}}
@media(max-width:560px){.pw-side{width:256px;min-width:256px}.batch-hero{min-height:94px}.batch-hero h1{font-size:19px}.batch-tabs{gap:13px;width:100%}.batch-actions{justify-content:stretch}.outline-btn{flex:1;justify-content:center}.content-card{padding:14px}.subjects-grid,.tests-grid,.infinity-grid,.announcement-grid{grid-template-columns:1fr}.announcement-page{padding:13px}.announcement-page-head{align-items:flex-start;margin-bottom:17px}.announcement-media-button img{height:auto;max-height:260px}.test-actions{grid-template-columns:1fr 1fr}.class-card{width:220px;min-width:220px}.pw-user-name{display:none}}

/* =========================================================
   PW MAX Batch Detail v1 — THOR / Study family + fast UX
   ========================================================= */
.pw-side{width:230px;min-width:230px;border-right-color:#e5eaf1}
.pw-brand{height:58px;padding:0 16px;font-size:15px;font-weight:750}
.pw-logo{width:34px;height:34px}
.pw-nav{padding:12px 7px;gap:4px}
.pw-nav a{min-height:40px;padding:0 13px;border-radius:8px;font-size:13px;font-weight:500}
.pw-head{height:58px;padding:0 16px}
.pw-back{font-size:13px;font-weight:500}

.pw-theme-wrap{position:relative;display:flex;align-items:center}
.pw-theme-btn{width:36px!important;height:36px!important}
.pw-theme-symbol{display:block;color:var(--text);font-size:25px;line-height:1;font-weight:800;transform:translateY(-1px)}
.pw-theme-menu{position:absolute;top:43px;right:0;z-index:180;width:164px;padding:6px;border:1px solid var(--border);border-radius:10px;background:var(--panel);box-shadow:0 16px 34px rgba(15,23,42,.16)}
.pw-theme-menu button{width:100%;height:38px;padding:0 10px;display:flex;align-items:center;gap:9px;border:0;border-radius:7px;background:transparent;color:var(--text);font-size:12px;font-weight:600;text-align:left}
.pw-theme-menu button:hover,.pw-theme-menu button.active{background:var(--soft)}
.pw-theme-menu button span{width:20px;text-align:center;font-size:18px}

.pw-network{height:27px;padding:0 9px;display:inline-flex;align-items:center;gap:5px;border:1px solid;border-radius:999px;font-size:9px;font-weight:700}
.pw-network.online{color:#15803d;background:#f0fdf4;border-color:#bbf7d0}
.pw-network.offline{color:#b91c1c;background:#fff1f2;border-color:#fecaca}
.pw-network-dot{width:6px;height:6px;border-radius:50%;background:currentColor}
.pw-user-name{font-size:12px;font-weight:600}
.pw-avatar{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;pointer-events:none;user-select:none;font-size:11px;font-weight:700}

.pw-wrap{max-width:1180px;padding:18px 16px 32px}
.batch-shell{border-radius:10px 10px 0 0;box-shadow:0 2px 9px rgba(15,23,42,.045)}
.batch-hero{min-height:96px;padding:19px 22px;background:radial-gradient(circle at 88% 12%,rgba(255,255,255,.20),transparent 20%),linear-gradient(110deg,#6557e8,#7668ef 60%,#8577f1)}
.batch-hero h1{font-size:23px;line-height:1.2;margin-bottom:6px;font-weight:750}
.batch-hero p{font-size:12px}
.batch-tabs-row{padding:0 12px;gap:10px}
.batch-tabs{gap:14px}
.batch-tab{padding:13px 3px 10px;border-bottom-width:3px;font-size:11.5px;font-weight:600}
.outline-btn{height:31px;font-size:10.5px;font-weight:600}

.content-grid{gap:14px;margin-top:14px}
.content-card,.announcement-page{padding:16px;border-radius:9px;box-shadow:0 2px 8px rgba(15,23,42,.04)}
.section-heading{font-size:15px;margin-bottom:12px;font-weight:650}
.big-heading,.simple-description-title{font-size:18px;font-weight:650}

.today-scroll{gap:12px;padding-bottom:7px;scrollbar-width:none}
.today-scroll::-webkit-scrollbar{display:none}
.class-card{width:190px;min-width:190px;border-radius:8px;content-visibility:auto;contain-intrinsic-size:190px 180px}
.class-image{height:96px;contain:layout paint}
.class-image img{backface-visibility:hidden;transform:translateZ(0)}
.class-body{padding:8px}
.class-teacher{margin-bottom:3px;color:var(--text);font-size:11.5px;line-height:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.class-title{height:22px;font-size:12.5px;line-height:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.class-meta{margin-top:6px;font-size:9.5px;font-weight:500}
.status{padding:4px 7px;font-size:9.5px;font-weight:650}

.subjects-grid{gap:11px}
.subject-card{min-height:98px;padding:12px;border-radius:8px;content-visibility:auto;contain-intrinsic-size:220px 98px}
.subject-card h4{margin:9px 0 4px;font-size:13px;font-weight:650}
.subject-card p{font-size:10.5px}
.description-html{font-size:13px;line-height:1.65}

.tests-grid,.infinity-grid{gap:12px}
.test-card,.infinity-card{padding:13px;border-radius:8px;content-visibility:auto}
.test-card h3,.infinity-card h3{font-size:13.5px;font-weight:650}
.test-action,.small-btn,.test-filter{font-weight:600}

html[data-pw-theme="dark"] .pw-network.online{background:#052e16;border-color:#166534;color:#86efac}
html[data-pw-theme="dark"] .pw-network.offline{background:#450a0a;border-color:#7f1d1d;color:#fecaca}

@media(max-width:900px){
  .pw-side{width:min(270px,84vw);min-width:min(270px,84vw)}
  .pw-wrap{padding:12px 9px 26px}
  .batch-hero{padding:17px}
  .batch-tabs-row{padding:0 9px 9px}
}

@media(max-width:560px){
  .pw-theme-btn{width:32px!important;height:32px!important}
  .pw-theme-symbol{font-size:23px}
  .pw-theme-menu{right:-42px;width:154px}
  .pw-network{width:25px;padding:0;justify-content:center;font-size:0}
  .pw-user-name{display:none}
  .batch-hero h1{font-size:19px}
  .class-card{width:176px;min-width:176px}
  .class-image{height:90px}
}


/* =========================================================
   Batch Detail v2 — THOR exact Today Schedule card polish
   ========================================================= */

.today-scroll{
  gap:13px!important;
  padding:2px 2px 8px!important;
}

.class-card{
  width:178px!important;
  min-width:178px!important;
  height:170px!important;
  min-height:170px!important;
  border-radius:7px!important;
  background:var(--panel)!important;
  overflow:hidden!important;
  box-shadow:0 1px 4px rgba(15,23,42,.06)!important;
}

.class-image{
  position:relative!important;
  height:100px!important;
  padding:0!important;
  background:
    radial-gradient(circle at 18% 30%,#d2d5d9 0 5px,transparent 5.5px),
    radial-gradient(circle at 50% 42%,#d2d5d9 0 22px,transparent 22.5px),
    radial-gradient(circle at 90% 72%,#d2d5d9 0 5px,transparent 5.5px),
    #e5e7e9!important;
  align-items:flex-end!important;
}

.class-image img{
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
}

.class-avatar{
  margin-bottom:26px!important;
}

.class-image .class-teacher{
  position:absolute!important;
  left:0!important;
  right:0!important;
  bottom:0!important;
  z-index:2!important;
  height:21px!important;
  padding:3px 5px!important;
  display:block!important;
  margin:0!important;
  background:#111820!important;
  color:#fff!important;
  font-size:10px!important;
  line-height:15px!important;
  font-weight:600!important;
  text-align:center!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.class-body{
  padding:7px 7px 6px!important;
}

.class-meta{
  margin:0!important;
  min-height:22px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:5px!important;
  color:#64748b!important;
  font-size:9px!important;
}

.status{
  min-height:20px!important;
  padding:4px 7px!important;
  display:inline-flex!important;
  align-items:center!important;
  border-radius:5px!important;
  font-size:9px!important;
  line-height:1!important;
  font-weight:650!important;
}

.class-time{
  display:inline-flex!important;
  align-items:center!important;
  gap:3px!important;
  white-space:nowrap!important;
  font-size:9px!important;
  font-weight:500!important;
}

.class-title{
  width:100%!important;
  height:29px!important;
  margin-top:4px!important;
  display:block!important;
  color:var(--text)!important;
  font-size:10.5px!important;
  line-height:15px!important;
  font-weight:600!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

/* Subject section closer to THOR screenshot */
.subjects-grid{
  grid-template-columns:repeat(5,minmax(0,1fr))!important;
  gap:12px 20px!important;
}

.subject-card{
  min-height:64px!important;
  padding:10px 12px!important;
  display:flex!important;
  flex-direction:row!important;
  align-items:center!important;
  justify-content:flex-start!important;
  gap:10px!important;
  background:var(--panel)!important;
  box-shadow:0 2px 7px rgba(15,23,42,.06)!important;
}

.subject-icon{
  width:34px!important;
  height:34px!important;
  flex:0 0 34px!important;
}

.subject-card h4{
  margin:0 0 3px!important;
  font-size:12px!important;
  line-height:15px!important;
  font-weight:650!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.subject-card p{
  font-size:9px!important;
  line-height:12px!important;
}

@media(max-width:1200px){
  .subjects-grid{
    grid-template-columns:repeat(4,minmax(0,1fr))!important;
  }
}

@media(max-width:900px){
  .subjects-grid{
    grid-template-columns:repeat(2,minmax(0,1fr))!important;
  }
}

@media(max-width:560px){
  .class-card{
    width:174px!important;
    min-width:174px!important;
  }

  .subjects-grid{
    grid-template-columns:1fr!important;
    gap:9px!important;
  }
}


/* =========================================================
   Batch Detail v3 — THOR Tests + Announcements data/UI fix
   ========================================================= */

.test-filter-block{
  display:grid!important;
  gap:10px!important;
  margin:4px 0 18px!important;
}

.test-filter-block>.batch-name-filter{
  width:max-content!important;
  margin:0!important;
}

.test-filters{
  margin:0!important;
  gap:7px!important;
}

.test-filter{
  min-height:32px!important;
  padding:0 13px!important;
  border:0!important;
  border-radius:5px!important;
  background:#f1f5f9!important;
  color:#334155!important;
  font-size:10.5px!important;
  font-weight:600!important;
  cursor:pointer!important;
}

.test-filter.active,
.batch-name-filter{
  background:#111827!important;
  color:#fff!important;
}

html[data-pw-theme="dark"] .test-filter{
  background:#172033!important;
  color:#e5e7eb!important;
}

html[data-pw-theme="dark"] .test-filter.active,
html[data-pw-theme="dark"] .batch-name-filter{
  background:#e5e7eb!important;
  color:#111827!important;
}

/* THOR announcement cards: clean 3-column content with larger media */
.announcement-grid{
  grid-template-columns:repeat(3,minmax(0,1fr))!important;
  gap:14px!important;
}

.announcement-card{
  padding:13px!important;
  border-radius:8px!important;
}

.announcement-author{
  margin-bottom:13px!important;
}

.announcement-message{
  min-height:42px!important;
  font-size:11px!important;
  line-height:1.5!important;
}

.announcement-media-button{
  border:0!important;
  background:var(--soft)!important;
}

.announcement-media-button img{
  height:168px!important;
  object-fit:contain!important;
  background:var(--panel2)!important;
}

@media(max-width:1050px){
  .announcement-grid{
    grid-template-columns:repeat(2,minmax(0,1fr))!important;
  }
}

@media(max-width:650px){
  .announcement-grid{
    grid-template-columns:1fr!important;
  }

  .announcement-media-button img{
    height:auto!important;
    max-height:300px!important;
  }
}


/* =========================================================
   Batch Detail v5 — Today's Class = Study page card size
   ========================================================= */

.today-scroll{
  gap:12px!important;
  padding:2px 2px 8px!important;
}

/* Same desktop card footprint as Study page */
.class-card{
  width:178px!important;
  min-width:178px!important;
  max-width:178px!important;
  flex:0 0 178px!important;
  height:178px!important;
  min-height:178px!important;
  padding:6px!important;
  border:1px solid #d9e0e8!important;
  border-radius:6px!important;
  background:var(--panel)!important;
  box-shadow:none!important;
  overflow:hidden!important;
}

/* Same teacher image height as Study page */
.class-image{
  width:100%!important;
  height:92px!important;
  min-height:92px!important;
  border:0!important;
  border-radius:3px 3px 0 0!important;
  overflow:hidden!important;
  position:relative!important;
  background:
    radial-gradient(circle at 12% 18%,rgba(148,163,184,.24) 0 5px,transparent 5.5px),
    radial-gradient(circle at 32% 28%,rgba(148,163,184,.17) 0 4px,transparent 4.5px),
    radial-gradient(circle at 79% 20%,rgba(148,163,184,.19) 0 6px,transparent 6.5px),
    linear-gradient(145deg,#ededed,#e5e7eb)!important;
}

.class-image img{
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
}

/* Same black teacher strip typography as current Study page */
.class-image .class-teacher{
  height:24px!important;
  min-height:24px!important;
  padding:4px 6px!important;
  background:#0f1720!important;
  color:#fff!important;
  font-size:13px!important;
  line-height:17.5px!important;
  font-weight:500!important;
  letter-spacing:0!important;
  text-align:center!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.class-body{
  padding:5px 0 0!important;
}

.class-meta{
  min-height:22px!important;
  margin:0!important;
  display:flex!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:4px!important;
}

.status{
  min-height:22px!important;
  padding:5px 7px!important;
  font-size:10.7px!important;
  line-height:1!important;
  font-weight:500!important;
}

.class-time{
  display:inline-flex!important;
  align-items:center!important;
  gap:3px!important;
  color:#475569!important;
  font-size:10.2px!important;
  line-height:1.1!important;
  font-weight:500!important;
  white-space:nowrap!important;
}

.class-title{
  width:100%!important;
  height:22px!important;
  min-height:22px!important;
  margin-top:5px!important;
  padding:0!important;
  color:var(--text)!important;
  font-size:14.5px!important;
  line-height:17.5px!important;
  font-weight:500!important;
  letter-spacing:-.01em!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

html[data-pw-theme="dark"] .class-time{
  color:#cbd5e1!important;
}

@media(max-width:900px){
  .class-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }

  .class-image{
    height:90px!important;
    min-height:90px!important;
  }

  .class-image .class-teacher{
    font-size:12.5px!important;
  }

  .status{
    font-size:10.3px!important;
  }

  .class-time{
    font-size:9.8px!important;
  }

  .class-title{
    font-size:13.5px!important;
  }
}

@media(max-width:480px){
  .class-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }

  .class-image .class-teacher{
    font-size:12.3px!important;
  }

  .status{
    font-size:10.1px!important;
  }

  .class-title{
    font-size:13px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v7 — FINAL THOR POLISH
   ========================================================= */

/* Description = THOR two-column layout */
.description-layout{
  display:grid;
  grid-template-columns:minmax(0,1fr) 364px;
  align-items:start;
  gap:20px;
  margin-top:18px;
}

.description-layout .simple-description-card{
  margin:0!important;
  min-height:410px;
}

.batch-side-card{
  overflow:hidden;
  border:1px solid var(--border);
  border-radius:8px;
  background:var(--panel);
  box-shadow:0 2px 7px rgba(15,23,42,.10);
}

.batch-side-image{
  width:100%;
  aspect-ratio:16/8.7;
  overflow:hidden;
  background:linear-gradient(135deg,#d1fae5,#ecfdf5);
}

.batch-side-image img{
  display:block;
  width:100%;
  height:100%;
  object-fit:cover;
}

.batch-side-image-fallback{
  width:100%;
  height:100%;
  padding:22px;
  display:flex;
  flex-direction:column;
  align-items:center;
  justify-content:center;
  gap:8px;
  text-align:center;
  color:#166534;
}

.batch-side-image-fallback strong{
  font-size:20px;
}

.batch-side-image-fallback span{
  font-size:11px;
}

.batch-side-body{
  padding:12px 13px 13px;
}

.batch-side-meta{
  min-height:31px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
}

.batch-side-subtitle{
  min-width:0;
  color:var(--muted);
  font-size:11px;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}

.batch-language{
  flex:0 0 auto;
  padding:3px 7px;
  border-radius:5px;
  background:#fff1f2;
  color:#be185d;
  font-size:9px;
  font-weight:600;
}

.batch-enroll-note{
  min-height:40px;
  margin-top:8px;
  padding:0 10px;
  display:flex;
  align-items:center;
  gap:7px;
  border-radius:7px;
  background:#eefbf3;
  color:#111827;
  font-size:10.5px;
  font-weight:600;
}

.batch-enroll-note.enrolled{
  background:#ecfdf5;
  color:#166534;
}

.batch-enroll-button{
  width:100%;
  height:34px;
  margin-top:11px;
  border:1px solid #111827;
  border-radius:5px;
  background:#111827;
  color:#fff;
  display:flex;
  align-items:center;
  justify-content:center;
  gap:8px;
  font-size:10.5px;
  font-weight:700;
  cursor:pointer;
}

.batch-enroll-button:hover{
  background:#1f2937;
}

.batch-enroll-button.unenroll{
  background:#fff;
  color:#b91c1c;
  border-color:#fecaca;
}

.batch-enroll-button.unenroll:hover{
  background:#fff1f2;
}

/* Today's Class — THOR exact compact look, same Study family */
.content-card:first-child .section-heading{
  margin-bottom:13px!important;
}

.today-scroll{
  gap:13px!important;
  padding:3px 2px 8px!important;
  scrollbar-width:none!important;
}

.today-scroll::-webkit-scrollbar{
  display:none!important;
}

.class-card{
  width:178px!important;
  min-width:178px!important;
  max-width:178px!important;
  flex:0 0 178px!important;
  height:168px!important;
  min-height:168px!important;
  padding:6px!important;
  border:1px solid #d8e0e9!important;
  border-radius:6px!important;
  background:var(--panel)!important;
  box-shadow:0 1px 3px rgba(15,23,42,.04)!important;
}

.class-image{
  height:92px!important;
  min-height:92px!important;
  border-radius:3px 3px 0 0!important;
  background:
    radial-gradient(circle at 14% 22%,#d1d5db 0 5px,transparent 5.5px),
    radial-gradient(circle at 50% 42%,#d1d5db 0 22px,transparent 22.5px),
    radial-gradient(circle at 92% 68%,#d1d5db 0 5px,transparent 5.5px),
    #e5e7eb!important;
}

.class-image img{
  object-fit:contain!important;
  object-position:center bottom!important;
}

.class-image .class-teacher{
  height:22px!important;
  min-height:22px!important;
  padding:3px 5px!important;
  background:#111820!important;
  color:#fff!important;
  font-size:10.5px!important;
  line-height:16px!important;
  font-weight:650!important;
}

.class-body{
  padding:5px 0 0!important;
}

.class-meta{
  min-height:21px!important;
  gap:4px!important;
}

.status{
  min-height:20px!important;
  padding:4px 7px!important;
  border-radius:5px!important;
  font-size:9.3px!important;
  line-height:1!important;
  font-weight:650!important;
}

.class-time{
  gap:3px!important;
  color:#64748b!important;
  font-size:9.1px!important;
  font-weight:500!important;
}

.class-title{
  height:20px!important;
  min-height:20px!important;
  margin-top:4px!important;
  font-size:10.7px!important;
  line-height:15px!important;
  font-weight:650!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

/* Subject cards = THOR-specific icons */
.subjects-grid{
  grid-template-columns:repeat(5,minmax(0,1fr))!important;
  gap:12px 20px!important;
}

.subject-card{
  min-height:63px!important;
  padding:9px 12px!important;
  display:flex!important;
  flex-direction:row!important;
  align-items:center!important;
  gap:10px!important;
  border-radius:7px!important;
  background:var(--panel)!important;
  box-shadow:0 2px 6px rgba(15,23,42,.06)!important;
}

.subject-icon{
  width:34px!important;
  height:34px!important;
  flex:0 0 34px!important;
  border-radius:8px!important;
  font-size:19px!important;
  line-height:1!important;
  background:#f5f3ff!important;
}

.subject-icon.notice{background:#eff6ff!important}
.subject-icon.physics{background:#eef2ff!important}
.subject-icon.botany{background:#f0fdf4!important}
.subject-icon.zoology{background:#fdf2f8!important}
.subject-icon.physical-chemistry{background:#faf5ff!important}
.subject-icon.organic{background:#fff1f2!important}
.subject-icon.inorganic{background:#f5f3ff!important}
.subject-icon.chemistry{background:#fefce8!important}
.subject-icon.math{background:#ecfeff!important}

.subject-copy{
  min-width:0;
}

.subject-card h4{
  margin:0 0 3px!important;
  font-size:11.6px!important;
  line-height:15px!important;
  font-weight:650!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.subject-card p{
  margin:0!important;
  color:#64748b!important;
  font-size:8.7px!important;
  line-height:11px!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

/* Tests = THOR grouping and API status */
.tests-head{
  margin-bottom:15px!important;
}

.tests-title-icon{
  font-size:24px;
}

.tests-head h2{
  font-size:22px!important;
}

.test-filter-block{
  display:grid!important;
  justify-items:start!important;
  gap:11px!important;
  margin:4px 0 18px!important;
}

.test-filters{
  display:flex!important;
  flex-wrap:wrap!important;
  gap:7px!important;
  margin:0!important;
}

.test-filter{
  width:auto!important;
  min-width:0!important;
  min-height:32px!important;
  padding:0 13px!important;
  border:0!important;
  border-radius:5px!important;
  background:#f1f5f9!important;
  color:#334155!important;
  font-size:10.4px!important;
  font-weight:650!important;
  cursor:pointer!important;
}

.test-filter.active,
.batch-name-filter{
  background:#111827!important;
  color:#fff!important;
}

.batch-name-filter{
  display:inline-flex!important;
  width:max-content!important;
}

.tests-grid{
  gap:18px!important;
}

.test-card{
  min-height:178px!important;
  padding:16px!important;
  border-radius:8px!important;
}

.test-card h3{
  font-size:15px!important;
  margin-bottom:10px!important;
}

.test-badge{
  padding:5px 8px!important;
  font-size:9.5px!important;
  font-weight:650!important;
  text-transform:none!important;
}

.test-badge.awaiting{
  background:#eef2f7!important;
  color:#64748b!important;
}

.test-badge.result{
  background:#e0f2fe!important;
  color:#0369a1!important;
}

.test-api-message{
  margin-top:1px;
  padding:1px 0 3px;
  color:#ea580c;
  font-size:10.5px;
  line-height:1.45;
}

.test-info{
  gap:6px!important;
  font-size:11px!important;
}

.test-action{
  font-weight:650!important;
}

/* Announcement = THOR card: author/date -> topic -> media */
.announcement-page{
  padding:19px!important;
}

.announcement-page-head{
  margin-bottom:22px!important;
}

.announcement-grid{
  grid-template-columns:repeat(3,minmax(0,1fr))!important;
  gap:14px!important;
}

.announcement-card{
  padding:13px!important;
  min-height:0!important;
  border-radius:8px!important;
}

.announcement-author{
  margin-bottom:12px!important;
}

.announcement-title{
  margin:0 0 7px!important;
  font-size:11.5px!important;
  line-height:1.45!important;
  font-weight:650!important;
}

.announcement-message{
  min-height:0!important;
  margin:0 0 11px!important;
  font-size:10.8px!important;
  line-height:1.48!important;
  color:var(--text)!important;
}

.announcement-media-grid{
  margin-top:9px!important;
}

.announcement-media-button img{
  height:168px!important;
  object-fit:contain!important;
  background:#f8fafc!important;
}

.announcement-load-more-wrap{
  margin-top:20px!important;
}

.announcement-loaded-count{
  color:var(--muted);
  font-size:10px;
  font-weight:600;
}

.announcement-load-more{
  min-width:144px!important;
  height:35px!important;
  font-size:10.5px!important;
  font-weight:650!important;
}

/* Dark theme */
html[data-pw-theme="dark"] .batch-enroll-button.unenroll{
  background:#0f172a;
  color:#fca5a5;
  border-color:#7f1d1d;
}

html[data-pw-theme="dark"] .batch-enroll-note{
  background:#052e16;
  color:#bbf7d0;
}

html[data-pw-theme="dark"] .announcement-media-button img{
  background:#111827!important;
}

/* Responsive */
@media(max-width:1120px){
  .description-layout{
    grid-template-columns:minmax(0,1fr) 320px;
  }

  .subjects-grid{
    grid-template-columns:repeat(4,minmax(0,1fr))!important;
  }
}

@media(max-width:900px){
  .description-layout{
    grid-template-columns:1fr;
    gap:13px;
  }

  .batch-side-card{
    width:min(430px,100%);
  }

  .subjects-grid{
    grid-template-columns:repeat(2,minmax(0,1fr))!important;
  }

  .announcement-grid{
    grid-template-columns:repeat(2,minmax(0,1fr))!important;
  }
}

@media(max-width:560px){
  .description-layout{
    margin-top:12px;
  }

  .batch-side-card{
    width:100%;
  }

  .class-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }

  .class-image{
    height:90px!important;
    min-height:90px!important;
  }

  .subjects-grid{
    grid-template-columns:1fr!important;
    gap:9px!important;
  }

  .subject-card{
    min-height:58px!important;
  }

  .tests-grid,
  .announcement-grid{
    grid-template-columns:1fr!important;
  }

  .announcement-media-button img{
    height:auto!important;
    max-height:300px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v8 — THOR WIDTH + DYNAMIC DATA FINAL
   ========================================================= */

/* THOR uses almost the full area after sidebar. */
.pw-wrap{
  width:100%!important;
  max-width:none!important;
  margin:0!important;
  padding:18px 18px 34px!important;
  box-sizing:border-box!important;
}

.batch-shell{
  width:100%!important;
}

.content-grid{
  width:100%!important;
  margin-top:18px!important;
}

.content-card,
.announcement-page{
  width:100%!important;
}

/* All Classes spacing closer to THOR screenshot */
.content-grid .content-card{
  padding:19px!important;
}

.today-scroll{
  width:100%!important;
  gap:13px!important;
  overflow-x:auto!important;
  overscroll-behavior-x:contain!important;
}

.class-card{
  width:178px!important;
  min-width:178px!important;
  max-width:178px!important;
  flex:0 0 178px!important;
  height:168px!important;
  min-height:168px!important;
}

.class-image{
  height:92px!important;
  min-height:92px!important;
}

.class-image .class-teacher{
  height:22px!important;
  min-height:22px!important;
  font-size:10.5px!important;
}

.status{
  font-size:9.3px!important;
}

.class-time{
  font-size:9.1px!important;
}

.class-title{
  font-size:10.7px!important;
}

/* Subject cards: real API icon/image where supplied */
.subject-icon{
  overflow:hidden!important;
}

.subject-icon img{
  width:25px!important;
  height:25px!important;
  object-fit:contain!important;
  display:block!important;
}

/* Dynamic Test groups — no special label receives hardcoded styling/order */
.test-filters{
  align-items:center!important;
}

.test-filter{
  max-width:230px!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

/* Announcement readable copy above image like THOR */
.announcement-card{
  display:flex!important;
  flex-direction:column!important;
}

.announcement-title{
  color:var(--text)!important;
}

.announcement-message{
  display:block!important;
  max-height:none!important;
  overflow:visible!important;
  word-break:break-word!important;
}

.announcement-message a{
  color:#2563eb!important;
  text-decoration:none!important;
}

.announcement-message a:hover{
  text-decoration:underline!important;
}

.announcement-media-grid{
  margin-top:auto!important;
  padding-top:8px!important;
}

@media(max-width:900px){
  .pw-wrap{
    padding:12px 9px 26px!important;
  }
}

@media(max-width:560px){
  .content-grid .content-card{
    padding:14px!important;
  }

  .class-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v9 — THOR final geometry/status
   ========================================================= */

/*
  THOR geometry on a 1440px desktop:
  sidebar ~206px, outer batch shell ~1200px,
  inner tab content ~1134px centered.
*/
.pw-wrap{
  width:100%!important;
  max-width:1200px!important;
  margin:0 auto!important;
  padding:18px 0 34px!important;
  box-sizing:border-box!important;
}

.batch-shell{
  width:100%!important;
  max-width:1200px!important;
  margin:0 auto!important;
}

.content-grid{
  width:100%!important;
  max-width:1134px!important;
  margin:18px auto 0!important;
}

.description-layout,
.announcement-page{
  width:100%!important;
  max-width:1134px!important;
  margin-left:auto!important;
  margin-right:auto!important;
}

/* 6 x 178px cards + 5 x 13px gaps = 1133px */
.today-scroll{
  width:100%!important;
  gap:13px!important;
}

.class-card{
  width:178px!important;
  min-width:178px!important;
  max-width:178px!important;
  flex:0 0 178px!important;
  height:168px!important;
  min-height:168px!important;
}

.class-image{
  height:92px!important;
  min-height:92px!important;
}

/* THOR-style strong solid status pills */
.status{
  min-height:20px!important;
  padding:4px 7px!important;
  border-radius:5px!important;
  color:#fff!important;
  font-size:9.3px!important;
  line-height:1!important;
  font-weight:700!important;
  box-shadow:none!important;
}

.status.upcoming{
  background:#9333ea!important;
  color:#fff!important;
}

.status.live{
  background:#dc2626!important;
  color:#fff!important;
}

.status.ended{
  background:#10b981!important;
  color:#fff!important;
}

/* Keep Subject icons exactly from v8: API image first, subject fallback icon. */
.subject-icon{
  overflow:hidden!important;
}

.subject-icon img{
  width:25px!important;
  height:25px!important;
  object-fit:contain!important;
}

/* Test group buttons */
.test-filters{
  gap:7px!important;
}

.test-filter{
  width:auto!important;
  max-width:220px!important;
  min-height:33px!important;
  padding:0 13px!important;
  border-radius:5px!important;
  font-size:10.5px!important;
  font-weight:650!important;
}

.test-filter.active{
  background:#111827!important;
  color:#fff!important;
}

/* Announcement paging can continue through all old pages. */
.announcement-end-note{
  color:var(--muted);
  font-size:10px;
  font-weight:600;
}

@media(max-width:1235px){
  .pw-wrap{
    max-width:calc(100% - 18px)!important;
    padding-left:0!important;
    padding-right:0!important;
  }

  .content-grid,
  .description-layout,
  .announcement-page{
    max-width:calc(100% - 34px)!important;
  }
}

@media(max-width:900px){
  .pw-wrap{
    max-width:100%!important;
    padding:12px 9px 26px!important;
  }

  .content-grid,
  .description-layout,
  .announcement-page{
    max-width:100%!important;
  }
}

@media(max-width:560px){
  .class-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }

  .class-image{
    height:90px!important;
    min-height:90px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v11 — WALK FINAL CLEANUP
   ========================================================= */

/* Cleaner, tighter desktop sidebar */
.pw-side{
  width:218px!important;
  min-width:218px!important;
}

.pw-brand{
  height:56px!important;
  min-height:56px!important;
  padding:0 14px!important;
  gap:9px!important;
  font-size:14.5px!important;
}

.pw-brand .pw-logo{
  width:32px!important;
  height:32px!important;
}

.pw-nav{
  padding:9px 6px!important;
  gap:2px!important;
}

.pw-nav a{
  min-height:38px!important;
  padding:0 12px!important;
  gap:10px!important;
  border-radius:7px!important;
  font-size:12.5px!important;
  font-weight:500!important;
}

.pw-nav a svg{
  width:18px!important;
  height:18px!important;
  flex:0 0 18px!important;
}

/* THOR-like subject fallback vector icons.
   API icon remains first priority and sits above this fallback. */
.subject-icon{
  position:relative!important;
  overflow:hidden!important;
  width:36px!important;
  height:36px!important;
  flex:0 0 36px!important;
  display:grid!important;
  place-items:center!important;
  border-radius:8px!important;
  background:#fff!important;
}

.subject-fallback-svg{
  width:28px!important;
  height:28px!important;
  display:block!important;
}

.subject-icon.notice{color:#2563eb!important}
.subject-icon.physics{color:#315f9d!important}
.subject-icon.botany{color:#d65bb0!important}
.subject-icon.zoology{color:#d96db8!important}
.subject-icon.physical-chemistry{color:#3565a8!important}
.subject-icon.organic{color:#cf62ae!important}
.subject-icon.inorganic{color:#ba68c8!important}
.subject-icon.chemistry{color:#9c5ec6!important}
.subject-icon.math{color:#3565a8!important}
.subject-icon.default{color:#6d5dfc!important}

.subject-api-icon{
  position:absolute!important;
  inset:4px!important;
  width:28px!important;
  height:28px!important;
  object-fit:contain!important;
  background:var(--panel)!important;
  z-index:2!important;
}

/* Screenshot-like upcoming countdown toast */
.toast{
  top:12px!important;
  min-height:46px!important;
  max-width:min(520px,calc(100vw - 28px))!important;
  padding:0 14px!important;
  display:flex!important;
  align-items:center!important;
  background:#242a31!important;
  color:#fff!important;
  border-radius:4px!important;
  font-size:12px!important;
  line-height:1.35!important;
  font-weight:500!important;
  box-shadow:0 8px 24px rgba(15,23,42,.24)!important;
}

.toast::before{
  content:"!"!important;
  width:16px!important;
  height:16px!important;
  min-width:16px!important;
  margin-right:8px!important;
  display:inline-grid!important;
  place-items:center!important;
  border-radius:50%!important;
  background:#fecaca!important;
  color:#b91c1c!important;
  font-size:10px!important;
  line-height:1!important;
  font-weight:800!important;
}

.announcement-load-more{
  min-width:150px!important;
}

/* Match compact sidebar on tablet drawer too */
@media(max-width:900px){
  .pw-side{
    width:min(250px,82vw)!important;
    min-width:min(250px,82vw)!important;
  }

  .pw-brand{
    height:56px!important;
  }

  .pw-nav{
    padding-top:8px!important;
  }
}

@media(max-width:560px){
  .pw-nav a{
    min-height:39px!important;
  }

  .toast{
    white-space:normal!important;
    text-align:left!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v12 — clickable THOR subjects
   ========================================================= */

.subject-card-link{
  appearance:none!important;
  -webkit-appearance:none!important;
  width:100%!important;
  border:1px solid #dbe3ec!important;
  color:var(--text)!important;
  font-family:inherit!important;
  text-align:left!important;
  cursor:pointer!important;
  position:relative!important;
  padding-right:34px!important;
  transition:
    transform .14s ease,
    border-color .14s ease,
    box-shadow .14s ease,
    background .14s ease!important;
}

.subject-card-link:hover{
  transform:translateY(-1px)!important;
  border-color:#c8d2df!important;
  box-shadow:0 5px 13px rgba(15,23,42,.075)!important;
  background:var(--panel)!important;
}

.subject-card-link:active{
  transform:translateY(0)!important;
  box-shadow:0 2px 6px rgba(15,23,42,.06)!important;
}

.subject-card-link:focus-visible{
  outline:2px solid #7c3aed!important;
  outline-offset:2px!important;
}

/* Slightly cleaner THOR-like icon tile */
.subject-icon{
  width:38px!important;
  height:38px!important;
  flex:0 0 38px!important;
  border:1px solid rgba(148,163,184,.16)!important;
  border-radius:9px!important;
  background:#fbfcfe!important;
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.55)!important;
}

.subject-fallback-svg{
  width:29px!important;
  height:29px!important;
  stroke-width:1.55!important;
}

.subject-api-icon{
  inset:4px!important;
  width:30px!important;
  height:30px!important;
  border-radius:5px!important;
  background:var(--panel)!important;
}

.subject-copy{
  min-width:0!important;
  flex:1 1 auto!important;
}

.subject-copy h4{
  max-width:100%!important;
  padding-right:2px!important;
}

.subject-open-arrow{
  position:absolute!important;
  right:12px!important;
  top:50%!important;
  transform:translateY(-50%)!important;
  color:#94a3b8!important;
  font-size:20px!important;
  line-height:1!important;
  font-weight:500!important;
  transition:transform .14s ease,color .14s ease!important;
}

.subject-card-link:hover .subject-open-arrow{
  transform:translate(2px,-50%)!important;
  color:#64748b!important;
}

html[data-pw-theme="dark"] .subject-icon{
  border-color:#293548!important;
  background:#111827!important;
}

html[data-pw-theme="dark"] .subject-card-link:hover{
  border-color:#3a465a!important;
}

@media(max-width:560px){
  .subject-card-link{
    min-height:60px!important;
    padding-right:32px!important;
  }

  .subject-icon{
    width:36px!important;
    height:36px!important;
    flex-basis:36px!important;
  }

  .subject-fallback-svg,
  .subject-api-icon{
    width:28px!important;
    height:28px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v13 — LOAD FIX
   Teacher/Today content always wins over subject decoration.
   ========================================================= */

.subject-api-icon{
  content-visibility:auto!important;
}

/* Avoid expensive paint work while subject cards are off-screen. */
.subject-card-link{
  content-visibility:auto!important;
  contain-intrinsic-size:220px 63px!important;
}

/* Today Class stays GPU-cheap and immediately visible. */
.today-scroll{
  content-visibility:visible!important;
}

.class-card{
  content-visibility:visible!important;
}


/* =========================================================
   PW MAX Batch Detail v14 — FINAL polish / navigation race fix
   ========================================================= */

/* Enroll stays black. Unenroll also stays black, but red is used as the
   destructive action cue instead of turning the whole button white. */
.batch-enroll-button.unenroll{
  background:#111827!important;
  border-color:#111827!important;
  color:#f87171!important;
}

.batch-enroll-button.unenroll:hover{
  background:#1f2937!important;
  border-color:#1f2937!important;
  color:#fca5a5!important;
}

html[data-pw-theme="dark"] .batch-enroll-button.unenroll{
  background:#020617!important;
  border-color:#334155!important;
  color:#f87171!important;
}

html[data-pw-theme="dark"] .batch-enroll-button.unenroll:hover{
  background:#0f172a!important;
  color:#fca5a5!important;
}

/* First-load skeletons have exactly the final layout footprint.
   No false "not scheduled yet" flash on client navigation. */
.class-card-skeleton{
  pointer-events:none!important;
}

.class-skeleton-image{
  width:100%!important;
  height:92px!important;
  border-radius:3px!important;
}

.class-skeleton-meta{
  width:84%!important;
  height:18px!important;
  margin-top:7px!important;
  border-radius:5px!important;
}

.class-skeleton-title{
  width:94%!important;
  height:13px!important;
  margin-top:7px!important;
  border-radius:4px!important;
}

.subject-loading-card{
  pointer-events:none!important;
}

.subject-loading-icon{
  width:39px!important;
  height:39px!important;
  min-width:39px!important;
  border-radius:8px!important;
}

.subject-loading-copy{
  flex:1!important;
  min-width:0!important;
}

.subject-loading-name{
  width:76%!important;
  height:13px!important;
  border-radius:4px!important;
}

.subject-loading-meta{
  width:45%!important;
  height:9px!important;
  margin-top:7px!important;
  border-radius:4px!important;
}

/* Stronger THOR-like subject hierarchy */
.subject-icon{
  width:39px!important;
  height:39px!important;
  flex:0 0 39px!important;
  border-color:rgba(100,116,139,.22)!important;
  box-shadow:
    inset 0 0 0 1px rgba(255,255,255,.65),
    0 1px 2px rgba(15,23,42,.04)!important;
}

.subject-fallback-svg{
  width:30px!important;
  height:30px!important;
  stroke-width:1.9!important;
}

.subject-api-icon{
  inset:4px!important;
  width:31px!important;
  height:31px!important;
}

.subject-copy h4,
.subject-card h4{
  font-size:13.2px!important;
  line-height:16px!important;
  font-weight:750!important;
  letter-spacing:-.012em!important;
}

.subject-card p{
  margin-top:2px!important;
  font-size:9.2px!important;
  font-weight:500!important;
}

/* Reattempted tests are visually Attempted, not Missed/ResultDeclared. */
.test-badge.attempted{
  background:#e0f2fe!important;
  color:#0369a1!important;
}

/* Syllabus loading acknowledgement */
.syllabus-button-loading{
  display:inline-flex!important;
  align-items:center!important;
  justify-content:center!important;
  gap:6px!important;
  background:#fff!important;
  color:#64748b!important;
  cursor:wait!important;
}

.button-mini-spinner,
.syllabus-spinner{
  display:inline-block!important;
  border-radius:50%!important;
  border-style:solid!important;
  animation:pwmax-spin .72s linear infinite!important;
}

.button-mini-spinner{
  width:11px!important;
  height:11px!important;
  border-width:2px!important;
  border-color:#cbd5e1!important;
  border-top-color:#334155!important;
}

.syllabus-loading-visible{
  min-height:220px!important;
  padding-top:4px!important;
}

.syllabus-loading-head{
  min-height:48px!important;
  margin-bottom:16px!important;
  display:flex!important;
  align-items:center!important;
  gap:11px!important;
  color:var(--text)!important;
}

.syllabus-loading-head>div{
  display:grid!important;
  gap:3px!important;
}

.syllabus-loading-head strong{
  font-size:12.5px!important;
  font-weight:700!important;
}

.syllabus-loading-head span:not(.syllabus-spinner){
  color:var(--muted)!important;
  font-size:10px!important;
}

.syllabus-spinner{
  width:25px!important;
  height:25px!important;
  border-width:3px!important;
  border-color:#e2e8f0!important;
  border-top-color:#111827!important;
}

@keyframes pwmax-spin{
  to{transform:rotate(360deg)}
}

html[data-pw-theme="dark"] .syllabus-button-loading{
  background:#111827!important;
  color:#cbd5e1!important;
}

html[data-pw-theme="dark"] .syllabus-spinner{
  border-color:#334155!important;
  border-top-color:#f8fafc!important;
}

@media(max-width:560px){
  .subject-icon{
    width:37px!important;
    height:37px!important;
    flex-basis:37px!important;
  }

  .subject-fallback-svg{
    width:29px!important;
    height:29px!important;
  }

  .subject-api-icon{
    width:29px!important;
    height:29px!important;
  }

  .subject-copy h4,
  .subject-card h4{
    font-size:12.7px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v15 — Study text + fast Tests + 30m cache
   ========================================================= */

/* Study v54 sizing */
.class-image .class-teacher{
  font-size:13px!important;
  line-height:17.5px!important;
  font-weight:650!important;
}

.status{
  font-size:10.7px!important;
  font-weight:600!important;
}

.class-time{
  font-size:10.2px!important;
  font-weight:550!important;
}

.class-title{
  height:22px!important;
  min-height:22px!important;
  font-size:14.5px!important;
  line-height:17.5px!important;
  font-weight:650!important;
}

/* Test skeletons mimic the final cards so a ~1s wait feels intentional. */
.tests-loading-wrap{
  display:grid!important;
  gap:14px!important;
}

.test-loading-filter-row{
  display:flex!important;
  flex-wrap:wrap!important;
  gap:8px!important;
}

.test-loading-chip{
  width:78px!important;
  height:33px!important;
  border-radius:5px!important;
}

.test-loading-chip.wide{
  width:130px!important;
}

.test-card-skeleton{
  min-height:178px!important;
  padding:16px!important;
  pointer-events:none!important;
}

.test-skeleton-top{
  display:flex!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:14px!important;
}

.test-skeleton-title{
  width:46%!important;
  height:15px!important;
  border-radius:4px!important;
}

.test-skeleton-badge{
  width:58px!important;
  height:20px!important;
  border-radius:999px!important;
}

.test-skeleton-info{
  display:grid!important;
  gap:7px!important;
  margin-top:14px!important;
}

.test-skeleton-line{
  height:10px!important;
  border-radius:4px!important;
}

.test-skeleton-line.line-1{width:42%!important}
.test-skeleton-line.line-2{width:38%!important}
.test-skeleton-line.line-3{width:34%!important}
.test-skeleton-line.line-4{width:54%!important}

.test-skeleton-actions{
  display:grid!important;
  grid-template-columns:1fr 1fr!important;
  gap:9px!important;
  margin-top:15px!important;
  padding-top:12px!important;
  border-top:1px solid var(--border)!important;
}

.test-skeleton-button{
  height:34px!important;
  border-radius:5px!important;
}

@media(max-width:900px){
  .class-image .class-teacher{
    font-size:12.5px!important;
    font-weight:650!important;
  }

  .status{
    font-size:10.3px!important;
  }

  .class-time{
    font-size:9.8px!important;
  }

  .class-title{
    font-size:13.5px!important;
    font-weight:650!important;
  }
}

@media(max-width:480px){
  .class-image .class-teacher{
    font-size:12.3px!important;
  }

  .status{
    font-size:10.1px!important;
  }

  .class-title{
    font-size:13px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v17 — Subject final polish
   ========================================================= */

.subject-copy h4,
.subject-card h4{
  font-size:14px!important;
  line-height:17px!important;
  font-weight:750!important;
  letter-spacing:-.012em!important;
}

.subject-icon{
  width:40px!important;
  height:40px!important;
  flex:0 0 40px!important;
}

.subject-fallback-svg{
  width:31px!important;
  height:31px!important;
  stroke-width:2!important;
}

.subject-api-icon{
  width:32px!important;
  height:32px!important;
  inset:4px!important;
}

@media(max-width:560px){
  .subject-copy h4,
  .subject-card h4{
    font-size:14px!important;
    line-height:17px!important;
  }

  .subject-icon{
    width:39px!important;
    height:39px!important;
    flex-basis:39px!important;
  }

  .subject-fallback-svg{
    width:30px!important;
    height:30px!important;
  }

  .subject-api-icon{
    width:31px!important;
    height:31px!important;
  }
}



/* =========================================================
   PW MAX Batch Detail v18
   ALL schedule items + larger Subjects + sidebar gap fix
   ========================================================= */

/* Sidebar -> page: no centered dead-space. */
.pw-wrap{
  width:100%!important;
  max-width:none!important;
  margin:0!important;
  padding:16px 16px 34px!important;
}

.batch-shell{
  width:100%!important;
  max-width:none!important;
  margin:0!important;
}

.content-grid,
.description-layout,
.announcement-page{
  width:100%!important;
  max-width:none!important;
  margin-left:0!important;
  margin-right:0!important;
}

/* Keep a clean consistent gap from the sidebar edge. */
@media(min-width:901px){
  .pw-main{
    padding-left:0!important;
  }

  .pw-wrap{
    padding-left:16px!important;
    padding-right:16px!important;
  }
}

/* Subjects: noticeably larger + bold, but still fits cards. */
.subject-card{
  min-height:72px!important;
}

.subject-copy h4,
.subject-card h4{
  margin:0 0 4px!important;
  font-size:18px!important;
  line-height:21px!important;
  font-weight:800!important;
  letter-spacing:-.018em!important;
}

.subject-card p{
  font-size:10px!important;
  line-height:13px!important;
}

.subject-icon{
  width:44px!important;
  height:44px!important;
  flex:0 0 44px!important;
}

.subject-fallback-svg{
  width:33px!important;
  height:33px!important;
  stroke-width:2.1!important;
}

.subject-api-icon{
  width:34px!important;
  height:34px!important;
  inset:5px!important;
}

/* Today's Class now represents the entire day's schedule. */
.class-image-resource{
  position:relative!important;
  display:grid!important;
  place-items:center!important;
  background:
    radial-gradient(
      circle at 82% 18%,
      rgba(255,255,255,.75),
      transparent 22%
    ),
    var(--panel2)!important;
}

.schedule-resource-visual{
  width:100%!important;
  height:100%!important;
  display:flex!important;
  flex-direction:column!important;
  align-items:center!important;
  justify-content:center!important;
  gap:8px!important;
  color:#475569!important;
}

.schedule-resource-icon{
  width:46px!important;
  height:46px!important;
  display:grid!important;
  place-items:center!important;
  border-radius:12px!important;
  background:#fff!important;
  border:1px solid rgba(148,163,184,.28)!important;
  box-shadow:0 2px 7px rgba(15,23,42,.06)!important;
}

.schedule-resource-visual strong{
  font-size:13px!important;
  line-height:16px!important;
  font-weight:800!important;
  letter-spacing:.035em!important;
}

.schedule-resource-visual.notes,
.resource-status.notes{
  color:#2563eb!important;
}

.schedule-resource-visual.dpp,
.resource-status.dpp{
  color:#7c3aed!important;
}

.schedule-resource-visual.test,
.resource-status.test{
  color:#dc2626!important;
}

.schedule-resource-visual.assignment,
.resource-status.assignment{
  color:#c2410c!important;
}

.schedule-resource-visual.material,
.resource-status.material{
  color:#0f766e!important;
}

.resource-status{
  color:#fff!important;
  font-weight:700!important;
}

.resource-status.notes{
  background:#2563eb!important;
  color:#fff!important;
}

.resource-status.dpp{
  background:#7c3aed!important;
  color:#fff!important;
}

.resource-status.test{
  background:#dc2626!important;
  color:#fff!important;
}

.resource-status.assignment{
  background:#c2410c!important;
  color:#fff!important;
}

.resource-status.material{
  background:#0f766e!important;
  color:#fff!important;
}

.resource-ready{
  color:#64748b!important;
  font-weight:600!important;
}

.schedule-notes .class-title,
.schedule-dpp .class-title,
.schedule-test .class-title,
.schedule-assignment .class-title,
.schedule-material .class-title{
  font-weight:650!important;
}

/* Dark mode resources */
html[data-pw-theme="dark"] .schedule-resource-icon{
  background:#111827!important;
  border-color:#334155!important;
}

html[data-pw-theme="dark"] .schedule-resource-visual{
  color:#cbd5e1!important;
}

@media(max-width:900px){
  .pw-wrap{
    padding:12px 9px 28px!important;
  }

  .subject-copy h4,
  .subject-card h4{
    font-size:16.5px!important;
    line-height:20px!important;
  }

  .subject-icon{
    width:42px!important;
    height:42px!important;
    flex-basis:42px!important;
  }
}

@media(max-width:560px){
  .subject-copy h4,
  .subject-card h4{
    font-size:16px!important;
    line-height:19px!important;
  }

  .schedule-resource-visual strong{
    font-size:12px!important;
  }
}


/* v19 direct content routing polish */
.schedule-mini-type{
  display:inline-flex!important;
  align-items:center!important;
  justify-content:center!important;
  min-height:20px!important;
  padding:0 6px!important;
  border-radius:999px!important;
  font-size:8.5px!important;
  line-height:1!important;
  font-weight:700!important;
}

.schedule-mini-type.dpp{
  background:#ede9fe!important;
  color:#6d28d9!important;
}

html[data-pw-theme="dark"] .schedule-mini-type.dpp{
  background:#4c1d95!important;
  color:#ede9fe!important;
}


/* =========================================================
   PW MAX Batch Detail v20
   Video attachments + final mobile sidebar
   ========================================================= */

/* Card remains fully clickable, but attachment buttons are independent. */
.class-card{
  display:block!important;
  position:relative!important;
  outline:none!important;
}

.class-card:focus-visible{
  box-shadow:
    0 0 0 2px var(--panel),
    0 0 0 4px #6366f1!important;
}

.class-card.has-attachments{
  height:198px!important;
  min-height:198px!important;
}

.class-card.has-attachments .class-body{
  padding-top:5px!important;
}

.class-attachments{
  width:100%!important;
  margin-top:5px!important;
  display:grid!important;
  grid-template-columns:repeat(2,minmax(0,1fr))!important;
  gap:5px!important;
}

.class-attachment-btn{
  min-width:0!important;
  height:26px!important;
  padding:0 6px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  gap:4px!important;
  border:1px solid var(--border)!important;
  border-radius:5px!important;
  background:var(--panel2)!important;
  color:var(--text)!important;
  font-size:9px!important;
  line-height:1!important;
  font-weight:650!important;
  cursor:pointer!important;
  overflow:hidden!important;
  white-space:nowrap!important;
}

.class-attachment-btn span{
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.class-attachment-btn.notes{
  border-color:#bfdbfe!important;
  background:#eff6ff!important;
  color:#1d4ed8!important;
}

.class-attachment-btn.dpp{
  border-color:#ddd6fe!important;
  background:#f5f3ff!important;
  color:#6d28d9!important;
}

.class-attachment-btn:hover{
  filter:brightness(.98)!important;
}

html[data-pw-theme="dark"] .class-attachment-btn.notes{
  border-color:#1e40af!important;
  background:#172554!important;
  color:#bfdbfe!important;
}

html[data-pw-theme="dark"] .class-attachment-btn.dpp{
  border-color:#5b21b6!important;
  background:#2e1065!important;
  color:#ddd6fe!important;
}

/* ===== Mobile sidebar final override ===== */
@media(max-width:900px){
  .pw-page{
    width:100%!important;
    min-width:0!important;
    overflow-x:hidden!important;
  }

  .pw-main{
    width:100%!important;
    min-width:0!important;
    margin-left:0!important;
    padding-left:0!important;
  }

  .pw-side{
    position:fixed!important;
    top:0!important;
    bottom:0!important;
    left:0!important;
    width:min(286px,86vw)!important;
    min-width:0!important;
    max-width:86vw!important;
    height:100dvh!important;
    max-height:100dvh!important;
    overflow-y:auto!important;
    overscroll-behavior:contain!important;
    -webkit-overflow-scrolling:touch!important;
    transform:translate3d(-102%,0,0)!important;
    transition:transform .20s ease!important;
    z-index:1200!important;
    box-shadow:12px 0 32px rgba(15,23,42,.18)!important;
    padding-bottom:env(safe-area-inset-bottom)!important;
  }

  .pw-side.open{
    transform:translate3d(0,0,0)!important;
  }

  .mobile-overlay{
    display:none!important;
  }

  .mobile-overlay.show{
    display:block!important;
    position:fixed!important;
    inset:0!important;
    z-index:1190!important;
    background:rgba(2,6,23,.48)!important;
    backdrop-filter:blur(1.5px)!important;
    touch-action:none!important;
  }

  .pw-brand{
    position:sticky!important;
    top:0!important;
    z-index:2!important;
    width:100%!important;
    height:58px!important;
    min-height:58px!important;
    padding:0 15px!important;
    background:var(--panel)!important;
    border-bottom:1px solid var(--border)!important;
  }

  .pw-nav{
    padding:10px 7px 16px!important;
    gap:3px!important;
  }

  .pw-nav a{
    width:100%!important;
    min-height:44px!important;
    padding:0 13px!important;
    gap:12px!important;
    border-radius:7px!important;
    font-size:14px!important;
    line-height:20px!important;
    font-weight:500!important;
  }

  .pw-nav a svg{
    width:20px!important;
    height:20px!important;
    flex:0 0 20px!important;
  }

  .pw-head{
    width:100%!important;
    min-width:0!important;
    padding-left:8px!important;
    padding-right:8px!important;
    gap:6px!important;
  }

  .pw-head-left,
  .pw-right{
    min-width:0!important;
    gap:6px!important;
  }

  .pw-mobile-menu{
    display:flex!important;
    flex:0 0 34px!important;
  }

  .pw-back{
    min-width:0!important;
    gap:4px!important;
    padding:0 4px!important;
    font-size:12.5px!important;
    white-space:nowrap!important;
  }

  .pw-theme-btn{
    flex:0 0 32px!important;
    width:32px!important;
    height:32px!important;
  }

  .pw-network{
    flex:0 0 26px!important;
    width:26px!important;
    min-width:26px!important;
    height:26px!important;
    min-height:26px!important;
    padding:0!important;
    justify-content:center!important;
    font-size:0!important;
  }

  .pw-avatar{
    width:31px!important;
    height:31px!important;
    min-width:31px!important;
    font-size:10px!important;
  }

  .pw-user-name{
    display:none!important;
  }

  .pw-wrap{
    width:100%!important;
    max-width:none!important;
    margin:0!important;
    padding:10px 8px 26px!important;
  }

  .content-grid,
  .description-layout,
  .announcement-page{
    width:100%!important;
    max-width:none!important;
    margin-left:0!important;
    margin-right:0!important;
  }
}

@media(max-width:560px){
  .pw-side{
    width:min(278px,88vw)!important;
    max-width:88vw!important;
  }

  .class-card.has-attachments{
    height:194px!important;
    min-height:194px!important;
  }

  .class-attachments{
    gap:4px!important;
  }

  .class-attachment-btn{
    height:25px!important;
    padding:0 5px!important;
    font-size:8.7px!important;
  }

  .content-grid .content-card{
    padding:12px!important;
  }

  .today-scroll{
    margin-right:-4px!important;
    padding-right:8px!important;
  }
}

@media(max-width:380px){
  .pw-back span{
    display:none!important;
  }

  .pw-head{
    padding-left:6px!important;
    padding-right:6px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v21
   Mobile Subjects + Announcement Date/Card polish
   ========================================================= */

/* Announcements: cleaner, richer feed while keeping it lightweight. */
.announcement-page{
  border-radius:12px!important;
  padding:18px!important;
}

.announcement-grid{
  gap:16px!important;
}

.announcement-card{
  position:relative!important;
  padding:15px!important;
  border:1px solid var(--border)!important;
  border-radius:11px!important;
  background:
    linear-gradient(
      180deg,
      color-mix(in srgb,var(--panel) 97%,#eef2ff),
      var(--panel)
    )!important;
  box-shadow:
    0 1px 2px rgba(15,23,42,.04),
    0 5px 16px rgba(15,23,42,.045)!important;
}

.announcement-card:before{
  content:""!important;
  position:absolute!important;
  left:0!important;
  top:15px!important;
  bottom:15px!important;
  width:3px!important;
  border-radius:0 4px 4px 0!important;
  background:linear-gradient(180deg,#6366f1,#8b5cf6)!important;
  opacity:.82!important;
}

.announcement-author{
  margin-bottom:12px!important;
  padding-left:4px!important;
}

.announcement-avatar,
.announcement-avatar-fallback{
  width:38px!important;
  height:38px!important;
  flex-basis:38px!important;
}

.announcement-author-copy{
  gap:4px!important;
}

.announcement-author-copy strong{
  font-size:12.5px!important;
  line-height:16px!important;
  font-weight:650!important;
}

.announcement-date{
  width:max-content!important;
  max-width:100%!important;
  min-height:20px!important;
  padding:2px 7px!important;
  display:inline-flex!important;
  align-items:center!important;
  gap:4px!important;
  border:1px solid var(--border)!important;
  border-radius:999px!important;
  background:var(--panel2)!important;
  color:#64748b!important;
  font-size:9.5px!important;
  line-height:14px!important;
  font-weight:550!important;
  white-space:nowrap!important;
}

.announcement-date svg{
  flex:0 0 auto!important;
}

.announcement-title{
  margin:0 0 8px 4px!important;
  font-size:14px!important;
  line-height:19px!important;
  font-weight:700!important;
}

.announcement-message{
  margin-left:4px!important;
  font-size:12.2px!important;
  line-height:1.62!important;
}

.announcement-media-grid{
  margin-left:4px!important;
}

.announcement-media-button{
  border:1px solid var(--border)!important;
  border-radius:7px!important;
  background:var(--panel2)!important;
}

.announcement-media-button img{
  border-radius:6px!important;
}

html[data-pw-theme="dark"] .announcement-card{
  background:
    linear-gradient(
      180deg,
      color-mix(in srgb,var(--panel) 96%,#312e81),
      var(--panel)
    )!important;
}

html[data-pw-theme="dark"] .announcement-date{
  color:#cbd5e1!important;
}

/* Mobile Subjects:
   icon left, full usable name area, arrow right, no ugly clipping. */
@media(max-width:560px){
  .subjects-grid{
    grid-template-columns:1fr!important;
    gap:9px!important;
  }

  .subject-card.subject-card-link{
    min-height:72px!important;
    height:auto!important;
    padding:10px 38px 10px 10px!important;
    display:grid!important;
    grid-template-columns:44px minmax(0,1fr)!important;
    align-items:center!important;
    column-gap:11px!important;
  }

  .subject-icon{
    width:44px!important;
    height:44px!important;
    min-width:44px!important;
    flex:0 0 44px!important;
    align-self:center!important;
  }

  .subject-fallback-svg{
    width:32px!important;
    height:32px!important;
  }

  .subject-api-icon{
    width:34px!important;
    height:34px!important;
    inset:5px!important;
  }

  .subject-copy{
    width:100%!important;
    min-width:0!important;
    display:grid!important;
    align-content:center!important;
    gap:3px!important;
  }

  .subject-copy h4,
  .subject-card h4{
    width:100%!important;
    max-width:none!important;
    margin:0!important;
    padding:0!important;
    display:-webkit-box!important;
    -webkit-box-orient:vertical!important;
    -webkit-line-clamp:2!important;
    overflow:hidden!important;
    white-space:normal!important;
    text-overflow:ellipsis!important;
    overflow-wrap:anywhere!important;
    font-size:17px!important;
    line-height:20px!important;
    font-weight:800!important;
    letter-spacing:-.018em!important;
  }

  .subject-card p{
    margin:0!important;
    font-size:10px!important;
    line-height:13px!important;
    white-space:nowrap!important;
    overflow:hidden!important;
    text-overflow:ellipsis!important;
  }

  .subject-open-arrow{
    right:12px!important;
    font-size:22px!important;
  }

  .announcement-page{
    padding:10px!important;
    border-radius:10px!important;
  }

  .announcement-grid{
    grid-template-columns:1fr!important;
    gap:11px!important;
  }

  .announcement-card{
    padding:13px!important;
    border-radius:9px!important;
  }

  .announcement-card:before{
    top:12px!important;
    bottom:12px!important;
  }

  .announcement-author{
    gap:9px!important;
    margin-bottom:10px!important;
  }

  .announcement-avatar,
  .announcement-avatar-fallback{
    width:36px!important;
    height:36px!important;
    flex-basis:36px!important;
  }

  .announcement-date{
    min-height:19px!important;
    padding:2px 6px!important;
    font-size:9px!important;
  }

  .announcement-title{
    font-size:13.5px!important;
    line-height:18px!important;
  }

  .announcement-message{
    font-size:12px!important;
    line-height:1.58!important;
  }

  .announcement-media-button img{
    height:auto!important;
    max-height:330px!important;
    object-fit:contain!important;
  }
}

@media(max-width:380px){
  .subject-copy h4,
  .subject-card h4{
    font-size:16px!important;
    line-height:19px!important;
  }

  .subject-card.subject-card-link{
    grid-template-columns:42px minmax(0,1fr)!important;
    padding-left:9px!important;
  }

  .subject-icon{
    width:42px!important;
    height:42px!important;
    min-width:42px!important;
    flex-basis:42px!important;
  }
}


/* =========================================================
   PW MAX Batch Detail v22 — Announcement date FIX
   ========================================================= */

.announcement-date{
  font-variant-numeric:tabular-nums!important;
}

@media(max-width:420px){
  .announcement-date{
    max-width:100%!important;
    white-space:normal!important;
    line-height:13px!important;
  }
}

/* =========================================================
   PW MAX Batch Detail v34
   Study-like schedule scroll + Description + live Announcements
   ========================================================= */

/* Today's Class behaves like Study page: horizontal overflow + mouse drag. */
.today-scroll{
  display:flex!important;
  flex-wrap:nowrap!important;
  width:100%!important;
  max-width:100%!important;
  overflow-x:auto!important;
  overflow-y:hidden!important;
  overscroll-behavior-x:contain!important;
  -webkit-overflow-scrolling:touch!important;
  scroll-behavior:smooth!important;
  cursor:grab!important;
  scrollbar-width:thin!important;
  touch-action:pan-x pan-y!important;
}

.today-scroll.is-dragging{
  cursor:grabbing!important;
  scroll-behavior:auto!important;
  user-select:none!important;
}

.today-scroll.is-dragging .class-card{
  cursor:grabbing!important;
  pointer-events:none!important;
}

/* Keep cards from shrinking so additional schedule items really scroll. */
.today-scroll .class-card{
  flex:0 0 178px!important;
  width:178px!important;
  min-width:178px!important;
  max-width:178px!important;
}

/* Announcement action notification badge. */
.announcement-action-btn{
  position:relative!important;
  overflow:visible!important;
}

.announcement-bell-wrap{
  position:relative!important;
  width:18px!important;
  height:18px!important;
  display:inline-flex!important;
  align-items:center!important;
  justify-content:center!important;
  flex:0 0 18px!important;
}

.announcement-unread-badge{
  position:absolute!important;
  top:-8px!important;
  right:-9px!important;
  min-width:16px!important;
  height:16px!important;
  padding:0 4px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  border:2px solid var(--panel)!important;
  border-radius:999px!important;
  background:#ef4444!important;
  color:#fff!important;
  font-size:8px!important;
  line-height:1!important;
  font-weight:900!important;
  box-sizing:border-box!important;
}

/* Date must remain visible under PW Team, as in THOR. */
.announcement-author-copy{
  display:grid!important;
  grid-template-columns:minmax(0,1fr)!important;
  gap:3px!important;
}

.announcement-date{
  display:inline-flex!important;
  align-items:center!important;
  gap:4px!important;
  width:max-content!important;
  max-width:100%!important;
  color:#64748b!important;
  font-size:10px!important;
  line-height:1.25!important;
  font-weight:500!important;
  white-space:nowrap!important;
}

html[data-pw-theme="dark"] .announcement-date{
  color:#94a3b8!important;
}

/* Description HTML keeps the old rich content layout instead of collapsing
   to a short one-line summary. */
.description-html{
  width:100%!important;
  max-width:100%!important;
  white-space:normal!important;
  overflow-wrap:anywhere!important;
  word-break:normal!important;
}

@media(max-width:560px){
  .today-scroll{
    gap:10px!important;
    scroll-snap-type:x proximity!important;
    scrollbar-width:none!important;
  }

  .today-scroll::-webkit-scrollbar{
    display:none!important;
  }

  .today-scroll .class-card{
    scroll-snap-align:start!important;
  }

  .announcement-unread-badge{
    top:-7px!important;
    right:-8px!important;
  }
}



/* =========================================================
   PW MAX Batch Detail v36 — matched to CURRENT Study page
   ========================================================= */

/* ---------- SHELL / SIDEBAR / PAGE GAP ---------- */
.pw-page{
  background:#f8fafc!important;
}

.pw-side{
  width:256px!important;
  min-width:256px!important;
  height:100vh!important;
  background:#fff!important;
  border-right:1px solid #e5e7eb!important;
  box-shadow:0 1px 3px rgba(0,0,0,.08)!important;
}

.pw-brand{
  height:72px!important;
  padding:16px!important;
  display:flex!important;
  align-items:center!important;
  gap:12px!important;
  border-bottom:1px solid #e5e7eb!important;
  background:#fff!important;
}

.pw-logo{
  width:40px!important;
  height:40px!important;
  border-radius:999px!important;
  object-fit:cover!important;
  box-shadow:none!important;
}

.pw-brand-name{
  font-size:15px!important;
  font-weight:650!important;
}

.pw-nav{
  padding:8px!important;
  gap:8px!important;
}

.pw-nav a{
  min-height:44px!important;
  padding:0 16px!important;
  border-radius:8px!important;
  font-size:13px!important;
  font-weight:500!important;
  gap:12px!important;
  box-shadow:none!important;
  transform:none!important;
}

.pw-nav a:hover{
  background:rgba(17,24,39,.08)!important;
  color:#111827!important;
}

.pw-nav a.active{
  background:rgba(17,24,39,.90)!important;
  color:#fff!important;
  box-shadow:none!important;
}

.pw-main{
  min-width:0!important;
  background:#f8fafc!important;
}

.pw-head{
  min-height:64px!important;
  height:64px!important;
  padding:8px 16px!important;
  background:rgba(255,255,255,.94)!important;
  border-bottom:1px solid #e5e7eb!important;
  box-shadow:0 1px 3px rgba(15,23,42,.05)!important;
}

.pw-wrap{
  width:100%!important;
  max-width:1400px!important;
  margin:0 auto!important;
  padding:22px 16px 30px!important;
}

/* Batch body uses the same clean page rhythm as Study. */
.batch-shell{
  border:1px solid #dfe5ec!important;
  border-radius:8px!important;
  box-shadow:0 2px 9px rgba(15,23,42,.05)!important;
}

.content-grid{
  gap:18px!important;
  margin-top:18px!important;
}

.content-card{
  border:1px solid #dfe5ec!important;
  border-radius:8px!important;
  box-shadow:0 2px 9px rgba(15,23,42,.045)!important;
}

/* ---------- TODAY'S CLASS = STUDY SCHEDULE RAIL ---------- */
.today-scroll{
  display:flex!important;
  flex-wrap:nowrap!important;
  gap:12px!important;
  width:100%!important;
  max-width:100%!important;
  padding:0 24px 10px 8px!important;
  overflow-x:auto!important;
  overflow-y:hidden!important;
  scroll-behavior:smooth!important;
  scrollbar-width:none!important;
  -ms-overflow-style:none!important;
  overscroll-behavior-x:contain!important;
  -webkit-overflow-scrolling:touch!important;
  cursor:grab!important;
}

.today-scroll::-webkit-scrollbar{
  display:none!important;
}

.today-scroll.is-dragging{
  cursor:grabbing!important;
  scroll-behavior:auto!important;
  user-select:none!important;
}

.today-scroll.is-dragging .class-card{
  cursor:grabbing!important;
  pointer-events:none!important;
}

/* Study lecture-card proportions */
.today-scroll .class-card{
  position:relative!important;
  width:188px!important;
  min-width:188px!important;
  max-width:188px!important;
  flex:0 0 188px!important;
  height:188px!important;
  min-height:188px!important;
  padding:7px!important;
  border:1px solid #dbe2ea!important;
  border-radius:6px!important;
  background:#fff!important;
  box-shadow:none!important;
  overflow:hidden!important;
}

.today-scroll .class-card:hover{
  transform:translateY(-1px)!important;
  border-color:#cbd5e1!important;
  box-shadow:0 4px 12px rgba(15,23,42,.06)!important;
}

/* Study teacher image box */
.class-image{
  position:relative!important;
  width:100%!important;
  height:100px!important;
  min-height:100px!important;
  overflow:hidden!important;
  border:0!important;
  border-radius:3px 3px 0 0!important;
  background:
    radial-gradient(circle at 12% 18%,rgba(148,163,184,.24) 0 6px,transparent 6.5px),
    radial-gradient(circle at 32% 28%,rgba(148,163,184,.17) 0 5px,transparent 5.5px),
    radial-gradient(circle at 79% 20%,rgba(148,163,184,.19) 0 7px,transparent 7.5px),
    radial-gradient(circle at 91% 39%,rgba(148,163,184,.14) 0 5px,transparent 5.5px),
    linear-gradient(145deg,#eeeeee,#e5e7eb)!important;
}

.class-image img{
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
  filter:none!important;
}

/* Resource cards also occupy the exact same Study image box. */
.class-image-resource{
  align-items:center!important;
  justify-content:center!important;
}

.schedule-resource-visual{
  width:100%!important;
  height:100%!important;
  min-height:0!important;
  display:flex!important;
  flex-direction:column!important;
  align-items:center!important;
  justify-content:center!important;
  gap:5px!important;
}

/* Black teacher strip exactly like Study */
.class-teacher{
  position:absolute!important;
  z-index:4!important;
  left:0!important;
  right:0!important;
  bottom:0!important;
  width:100%!important;
  min-height:25px!important;
  margin:0!important;
  padding:5px 6px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  border:0!important;
  border-radius:0!important;
  background:#111820!important;
  color:#fff!important;
  font-size:10px!important;
  line-height:15px!important;
  font-weight:900!important;
  text-align:center!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

/* Batch card's inner body becomes Study's meta/title section. */
.class-body{
  padding:0!important;
  height:auto!important;
}

.class-meta{
  min-height:34px!important;
  height:34px!important;
  margin:0!important;
  padding:7px 0 6px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:5px!important;
  border-bottom:1px solid #dfe5ec!important;
}

.status{
  min-height:20px!important;
  padding:4px 8px!important;
  border-radius:4px!important;
  font-size:8px!important;
  line-height:1!important;
  font-weight:900!important;
}

.status.ended{
  background:#10b981!important;
}

.status.live{
  background:#ef2b2b!important;
}

.status.upcoming{
  background:#9b2be8!important;
}

.class-time{
  color:#64748b!important;
  font-size:8.5px!important;
  line-height:1!important;
  font-weight:650!important;
  gap:3px!important;
  white-space:nowrap!important;
}

.class-title{
  min-height:29px!important;
  height:29px!important;
  margin:6px 0 0!important;
  padding:0!important;
  color:#111827!important;
  font-size:10px!important;
  line-height:13px!important;
  font-weight:900!important;
  display:-webkit-box!important;
  -webkit-box-orient:vertical!important;
  -webkit-line-clamp:2!important;
  overflow:hidden!important;
}

/* Attachments must not make the Study-sized schedule card grow. */
.class-attachments{
  position:absolute!important;
  top:8px!important;
  right:8px!important;
  z-index:12!important;
  margin:0!important;
  padding:0!important;
  display:flex!important;
  gap:4px!important;
}

.class-attachment-btn{
  width:27px!important;
  height:27px!important;
  min-width:27px!important;
  padding:0!important;
  display:grid!important;
  place-items:center!important;
  border-radius:7px!important;
  background:rgba(255,255,255,.94)!important;
  box-shadow:0 2px 8px rgba(15,23,42,.10)!important;
}

.class-attachment-btn span{
  display:none!important;
}

/* ---------- DESCRIPTION FIX ---------- */
.description-layout{
  width:100%!important;
  max-width:100%!important;
}

.simple-description-card{
  min-width:0!important;
}

.description-html{
  width:100%!important;
  max-width:100%!important;
  color:var(--text)!important;
  font-size:14px!important;
  line-height:1.7!important;
  white-space:normal!important;
  overflow-wrap:anywhere!important;
  word-break:normal!important;
}

.description-html p{
  margin:0 0 12px!important;
}

.description-html ul,
.description-html ol{
  padding-left:22px!important;
}

.description-html img{
  max-width:100%!important;
  height:auto!important;
}

/* ---------- ANNOUNCEMENT BRAND ---------- */
.announcement-avatar{
  width:38px!important;
  height:38px!important;
  border-radius:50%!important;
  object-fit:cover!important;
  background:#fff!important;
  border:1px solid #dfe5ec!important;
  padding:2px!important;
}

.announcement-date{
  display:inline-flex!important;
  align-items:center!important;
  gap:4px!important;
  color:#64748b!important;
  font-size:10px!important;
  font-weight:500!important;
}

/* ---------- DARK ---------- */
html[data-pw-theme="dark"] .pw-page,
html[data-pw-theme="dark"] .pw-main{
  background:#020617!important;
}

html[data-pw-theme="dark"] .pw-side,
html[data-pw-theme="dark"] .pw-brand,
html[data-pw-theme="dark"] .pw-head,
html[data-pw-theme="dark"] .today-scroll .class-card{
  background:#0b1220!important;
  border-color:#243244!important;
}

html[data-pw-theme="dark"] .class-title{
  color:#e5e7eb!important;
}

html[data-pw-theme="dark"] .class-teacher{
  background:#020617!important;
}

/* ---------- RESPONSIVE: same Study behavior ---------- */
@media(max-width:900px){
  .pw-side{
    position:fixed!important;
    left:0!important;
    top:0!important;
    width:256px!important;
    min-width:256px!important;
    height:100vh!important;
    transform:translateX(-105%)!important;
    transition:transform .2s ease-in-out!important;
    z-index:90!important;
  }

  .pw-side.open{
    transform:translateX(0)!important;
  }

  .pw-head{
    height:58px!important;
    min-height:58px!important;
    padding:8px 10px!important;
  }

  .pw-wrap{
    padding:16px 10px!important;
  }

  .today-scroll{
    gap:10px!important;
    padding-left:0!important;
    padding-right:16px!important;
    scroll-snap-type:x mandatory!important;
    cursor:auto!important;
    touch-action:pan-x pan-y!important;
  }

  .today-scroll .class-card{
    width:182px!important;
    min-width:182px!important;
    max-width:182px!important;
    flex-basis:182px!important;
    scroll-snap-align:start!important;
  }
}

@media(max-width:520px){
  .pw-wrap{
    padding:12px 8px!important;
  }

  .today-scroll .class-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }

  .content-card{
    padding:14px!important;
  }
}



/* =========================================================
   PW MAX Batch Detail v37
   V36 Study shell/schedule + OLD Description + OLD Attachments
   ========================================================= */

/* ---------- DESCRIPTION: old working presentation ---------- */
.description-layout{
  width:100%!important;
  max-width:100%!important;
}

.simple-description-card{
  margin:0!important;
  min-height:410px!important;
  padding:22px 24px!important;
}

.simple-description-title{
  margin:0 0 18px!important;
  font-size:20px!important;
  font-weight:900!important;
}

.description-html{
  width:100%!important;
  max-width:100%!important;
  color:var(--text)!important;
  font-size:14px!important;
  line-height:1.7!important;
  white-space:normal!important;
  overflow-wrap:anywhere!important;
  word-break:normal!important;
}

.description-html>:first-child{
  margin-top:0!important;
}

.description-html>:last-child{
  margin-bottom:0!important;
}

.description-html p{
  margin:0 0 12px!important;
}

.description-html h1,
.description-html h2,
.description-html h3,
.description-html h4{
  margin:18px 0 9px!important;
  line-height:1.35!important;
  color:var(--text)!important;
}

.description-html h1{font-size:21px!important}
.description-html h2{font-size:19px!important}
.description-html h3{font-size:17px!important}
.description-html h4{font-size:15px!important}

.description-html ul,
.description-html ol{
  margin:8px 0 14px!important;
  padding-left:22px!important;
}

.description-html li{
  margin:6px 0!important;
}

.description-html img{
  max-width:100%!important;
  height:auto!important;
  border-radius:8px!important;
}

.description-html table{
  width:100%!important;
  border-collapse:collapse!important;
  margin:12px 0!important;
  display:block!important;
  overflow-x:auto!important;
}

.description-html th,
.description-html td{
  border:1px solid var(--border)!important;
  padding:8px 10px!important;
  text-align:left!important;
}

/* ---------- ATTACHMENTS: old visible buttons under class card ---------- */
/* V36 had converted these into tiny top-right icon-only controls.
   Restore the earlier labeled Notes/DPP attachment buttons. */
.today-scroll .class-card.has-attachments{
  height:198px!important;
  min-height:198px!important;
  max-height:198px!important;
}

.class-card.has-attachments .class-body{
  padding-top:5px!important;
}

.class-attachments{
  position:static!important;
  top:auto!important;
  right:auto!important;
  z-index:auto!important;
  width:100%!important;
  margin-top:5px!important;
  padding:0!important;
  display:grid!important;
  grid-template-columns:repeat(2,minmax(0,1fr))!important;
  gap:5px!important;
}

.class-attachment-btn{
  width:auto!important;
  min-width:0!important;
  height:26px!important;
  min-height:26px!important;
  padding:0 6px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  gap:4px!important;
  border:1px solid var(--border)!important;
  border-radius:5px!important;
  background:var(--panel2)!important;
  color:var(--text)!important;
  box-shadow:none!important;
  font-size:9px!important;
  line-height:1!important;
  font-weight:650!important;
  cursor:pointer!important;
  overflow:hidden!important;
  white-space:nowrap!important;
}

.class-attachment-btn span{
  display:inline!important;
  min-width:0!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  white-space:nowrap!important;
}

.class-attachment-btn.notes{
  border-color:#bfdbfe!important;
  background:#eff6ff!important;
  color:#1d4ed8!important;
}

.class-attachment-btn.dpp{
  border-color:#ddd6fe!important;
  background:#f5f3ff!important;
  color:#6d28d9!important;
}

.class-attachment-btn:hover{
  filter:brightness(.98)!important;
}

html[data-pw-theme="dark"] .class-attachment-btn.notes{
  border-color:#1e40af!important;
  background:#172554!important;
  color:#bfdbfe!important;
}

html[data-pw-theme="dark"] .class-attachment-btn.dpp{
  border-color:#5b21b6!important;
  background:#2e1065!important;
  color:#ddd6fe!important;
}

@media(max-width:560px){
  .simple-description-card{
    min-height:0!important;
    padding:16px!important;
  }

  .simple-description-title{
    font-size:18px!important;
  }

  .description-html{
    font-size:13px!important;
    line-height:1.65!important;
  }

  .today-scroll .class-card.has-attachments{
    height:198px!important;
    min-height:198px!important;
  }
}



/* =========================================================
   PW MAX Batch Detail v39 — improved schedule attachments
   Attachment UI ONLY; schedule/sidebar/description stay unchanged
   ========================================================= */

.today-scroll .class-card.has-attachments{
  height:202px!important;
  min-height:202px!important;
  max-height:202px!important;
}

.class-card.has-attachments .class-body{
  padding-top:4px!important;
}

.class-attachments{
  position:static!important;
  width:100%!important;
  margin-top:5px!important;
  padding-top:5px!important;
  border-top:1px solid #edf1f5!important;
  display:grid!important;
  grid-template-columns:repeat(2,minmax(0,1fr))!important;
  gap:5px!important;
}

.class-attachment-btn{
  position:relative!important;
  width:100%!important;
  min-width:0!important;
  height:30px!important;
  min-height:30px!important;
  padding:0 7px!important;
  display:grid!important;
  grid-template-columns:18px minmax(0,1fr) 10px!important;
  align-items:center!important;
  justify-items:start!important;
  gap:5px!important;
  border:1px solid transparent!important;
  border-radius:7px!important;
  box-shadow:0 1px 2px rgba(15,23,42,.04)!important;
  cursor:pointer!important;
  overflow:hidden!important;
  transition:
    transform .15s ease,
    box-shadow .15s ease,
    border-color .15s ease,
    background .15s ease!important;
  -webkit-tap-highlight-color:transparent!important;
}

.class-attachment-btn > svg{
  width:16px!important;
  height:16px!important;
  padding:3px!important;
  box-sizing:border-box!important;
  border-radius:5px!important;
  background:rgba(255,255,255,.72)!important;
  justify-self:start!important;
}

.class-attachment-btn span{
  display:block!important;
  width:100%!important;
  min-width:0!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  white-space:nowrap!important;
  text-align:left!important;
  font-size:9px!important;
  line-height:1!important;
  font-weight:800!important;
  letter-spacing:.01em!important;
}

/* Small action cue on the right. */
.class-attachment-btn::after{
  justify-self:end!important;
  font-size:11px!important;
  line-height:1!important;
  font-weight:900!important;
  opacity:.72!important;
}

.class-attachment-btn.notes{
  color:#1d4ed8!important;
  background:linear-gradient(180deg,#f5f9ff,#edf5ff)!important;
  border-color:#cfe0ff!important;
}

.class-attachment-btn.notes::after{
  content:"↓"!important;
}

.class-attachment-btn.dpp{
  color:#6d28d9!important;
  background:linear-gradient(180deg,#faf7ff,#f4efff)!important;
  border-color:#dfd2ff!important;
}

.class-attachment-btn.dpp::after{
  content:"→"!important;
}

.class-attachment-btn:hover{
  transform:translateY(-1px)!important;
  box-shadow:0 4px 10px rgba(15,23,42,.08)!important;
}

.class-attachment-btn.notes:hover{
  border-color:#93c5fd!important;
  background:#eff6ff!important;
}

.class-attachment-btn.dpp:hover{
  border-color:#c4b5fd!important;
  background:#f5f3ff!important;
}

.class-attachment-btn:active{
  transform:translateY(0) scale(.985)!important;
  box-shadow:0 1px 3px rgba(15,23,42,.06)!important;
}

.class-attachment-btn:focus-visible{
  outline:2px solid #2563eb!important;
  outline-offset:2px!important;
}

html[data-pw-theme="dark"] .class-attachments{
  border-top-color:#243244!important;
}

html[data-pw-theme="dark"] .class-attachment-btn > svg{
  background:rgba(15,23,42,.50)!important;
}

html[data-pw-theme="dark"] .class-attachment-btn.notes{
  color:#bfdbfe!important;
  background:linear-gradient(180deg,#13294f,#102344)!important;
  border-color:#234c83!important;
}

html[data-pw-theme="dark"] .class-attachment-btn.dpp{
  color:#ddd6fe!important;
  background:linear-gradient(180deg,#2c1b4f,#24163f)!important;
  border-color:#5b3b8c!important;
}

@media(max-width:560px){
  .today-scroll .class-card.has-attachments{
    height:202px!important;
    min-height:202px!important;
    max-height:202px!important;
  }

  .class-attachments{
    gap:4px!important;
  }

  .class-attachment-btn{
    height:30px!important;
    min-height:30px!important;
    grid-template-columns:17px minmax(0,1fr) 9px!important;
    padding:0 6px!important;
    gap:4px!important;
  }

  .class-attachment-btn span{
    font-size:8.5px!important;
  }
}



/* =========================================================
   PW MAX Batch Detail v40 — REAL Study attachment system
   ========================================================= */

.attachment-trigger{
  position:absolute!important;
  top:8px!important;
  right:8px!important;
  z-index:18!important;
  width:32px!important;
  height:32px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  padding:0!important;
  border:1px solid #dbe3f3!important;
  border-radius:9px!important;
  background:rgba(255,255,255,.95)!important;
  color:#20242d!important;
  box-shadow:0 5px 14px rgba(37,99,235,.10)!important;
  cursor:pointer!important;
  transition:
    transform .16s ease,
    box-shadow .16s ease,
    border-color .16s ease!important;
  -webkit-tap-highlight-color:transparent!important;
}

.attachment-trigger:hover{
  transform:translateY(-1px)!important;
  border-color:#c8d4ed!important;
  box-shadow:0 7px 18px rgba(37,99,235,.16)!important;
}

.attachment-trigger:active{
  transform:scale(.96)!important;
}

.attachment-trigger svg{
  width:16px!important;
  height:16px!important;
}

html[data-pw-theme="dark"] .attachment-trigger{
  background:rgba(20,25,34,.94)!important;
  border-color:#354052!important;
  color:#eef3ff!important;
}

.attachment-overlay{
  position:fixed!important;
  inset:0!important;
  z-index:3000!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  padding:18px!important;
  background:rgba(15,23,42,.38)!important;
  backdrop-filter:blur(2px)!important;
}

.attachment-panel{
  width:min(388px,calc(100vw - 18px))!important;
  max-height:min(560px,calc(100dvh - 22px))!important;
  overflow:hidden!important;
  border:1px solid #d5d9e0!important;
  border-radius:7px!important;
  background:var(--panel)!important;
  color:var(--text)!important;
  box-shadow:0 18px 54px rgba(15,23,42,.28)!important;
}

.attachment-panel-head{
  min-height:52px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:10px!important;
  padding:7px 10px!important;
  border-bottom:1px solid #d9dde4!important;
}

.attachment-head-main{
  min-width:0!important;
  display:flex!important;
  align-items:center!important;
  gap:9px!important;
}

.attachment-head-icon{
  width:34px!important;
  height:34px!important;
  flex:0 0 34px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  border:1px solid var(--border)!important;
  border-radius:8px!important;
  background:var(--soft)!important;
  font-size:15px!important;
}

.attachment-head-copy{
  min-width:0!important;
  display:grid!important;
  gap:3px!important;
}

.attachment-head-copy b{
  font-size:14px!important;
  font-weight:900!important;
}

.attachment-head-copy small{
  max-width:275px!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  white-space:nowrap!important;
  color:var(--muted)!important;
  font-size:9.8px!important;
}

.attachment-close{
  width:28px!important;
  height:28px!important;
  flex:0 0 28px!important;
  border:0!important;
  border-radius:6px!important;
  background:transparent!important;
  color:var(--text)!important;
  font-size:22px!important;
  line-height:1!important;
  cursor:pointer!important;
}

.attachment-panel-body{
  max-height:500px!important;
  overflow:auto!important;
  padding:9px 13px 13px!important;
}

.attachment-loading,
.attachment-empty{
  min-height:86px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  gap:9px!important;
  padding:14px!important;
  text-align:center!important;
  color:var(--muted)!important;
  font-size:12px!important;
}

.attachment-spinner{
  width:16px!important;
  height:16px!important;
  border:2px solid #dce5f5!important;
  border-top-color:#5b6ee1!important;
  border-radius:50%!important;
  animation:pwBatchAttachmentSpin .7s linear infinite!important;
}

@keyframes pwBatchAttachmentSpin{
  to{transform:rotate(360deg)}
}

.attachment-groups{
  display:grid!important;
  gap:8px!important;
}

.attachment-group{
  display:grid!important;
  gap:5px!important;
}

.attachment-group-head{
  height:30px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:space-between!important;
  padding:0 8px!important;
  color:var(--text)!important;
}

.attachment-group-head b{
  font-size:11.5px!important;
  font-weight:900!important;
  letter-spacing:.01em!important;
}

.attachment-group-head span{
  font-size:14px!important;
  line-height:1!important;
  color:var(--text)!important;
}

.attachment-group-list{
  display:grid!important;
  gap:6px!important;
}

.attachment-item{
  width:100%!important;
  min-height:54px!important;
  display:grid!important;
  grid-template-columns:22px minmax(0,1fr) 38px!important;
  align-items:center!important;
  gap:9px!important;
  padding:7px 9px!important;
  border:1px solid #dde2e9!important;
  border-radius:6px!important;
  background:var(--panel)!important;
  color:var(--text)!important;
  text-align:left!important;
  box-shadow:none!important;
  transform:none!important;
  cursor:pointer!important;
}

.attachment-item:hover{
  background:var(--soft)!important;
  box-shadow:none!important;
  transform:none!important;
}

.attachment-item-icon{
  width:20px!important;
  height:20px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  border:0!important;
  border-radius:0!important;
  background:transparent!important;
  color:#4b5563!important;
}

.attachment-item-icon svg{
  width:16px!important;
  height:16px!important;
}

.attachment-item-copy{
  min-width:0!important;
  display:grid!important;
  gap:4px!important;
}

.attachment-item-copy>b{
  min-width:0!important;
  display:-webkit-box!important;
  -webkit-line-clamp:2!important;
  -webkit-box-orient:vertical!important;
  overflow:hidden!important;
  white-space:normal!important;
  text-overflow:ellipsis!important;
  color:var(--text)!important;
  font-size:10.8px!important;
  line-height:1.35!important;
  font-weight:600!important;
}

.attachment-item-copy>small{
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  white-space:nowrap!important;
  color:var(--muted)!important;
  font-size:9px!important;
  line-height:1!important;
}

.attachment-start{
  width:34px!important;
  display:grid!important;
  justify-items:center!important;
  gap:2px!important;
  color:#6978e8!important;
}

.attachment-start i{
  width:20px!important;
  height:20px!important;
  border-radius:50%!important;
  display:grid!important;
  place-items:center!important;
  background:#7786ee!important;
  color:#fff!important;
  font-style:normal!important;
  font-size:13px!important;
  line-height:1!important;
  font-weight:900!important;
}

.attachment-start small{
  font-size:8px!important;
  color:#6978e8!important;
  font-weight:700!important;
}

.attachment-download{
  width:32px!important;
  height:32px!important;
  display:grid!important;
  place-items:center!important;
  justify-self:end!important;
  color:#4b5563!important;
}

.attachment-download svg{
  width:18px!important;
  height:18px!important;
}

html[data-pw-theme="dark"] .attachment-panel{
  border-color:#364152!important;
}

html[data-pw-theme="dark"] .attachment-panel-head{
  border-bottom-color:#364152!important;
}

html[data-pw-theme="dark"] .attachment-item{
  border-color:#364152!important;
}

html[data-pw-theme="dark"] .attachment-item-icon,
html[data-pw-theme="dark"] .attachment-download{
  color:#cbd5e1!important;
}

@media(max-width:560px){
  .attachment-trigger{
    width:30px!important;
    height:30px!important;
    top:7px!important;
    right:7px!important;
    border-radius:8px!important;
  }

  .attachment-overlay{
    align-items:center!important;
    padding:8px!important;
  }

  .attachment-panel{
    width:100%!important;
    border-radius:7px!important;
  }

  .attachment-panel-body{
    max-height:calc(100dvh - 70px)!important;
  }

  .attachment-head-copy small{
    max-width:210px!important;
  }
}


/* =========================================================
   FINAL THOR VISUAL POLISH
   Layout/data/actions stay unchanged; only final geometry/colors.
   ========================================================= */

/* ---------- TODAY'S CLASS ---------- */
.content-grid .content-card:first-child{
  padding:24px 24px 26px!important;
}

.content-grid .content-card:first-child .section-heading{
  margin:0 0 20px!important;
  font-size:17px!important;
  line-height:22px!important;
  font-weight:750!important;
}

.today-scroll{
  gap:16px!important;
  padding:0 12px 12px!important;
}

.today-scroll .class-card{
  width:220px!important;
  min-width:220px!important;
  max-width:220px!important;
  flex:0 0 220px!important;
  height:207px!important;
  min-height:207px!important;
  max-height:207px!important;
  padding:8px!important;
  border:1px solid #d7dde5!important;
  border-radius:5px!important;
  background:#fff!important;
  box-shadow:none!important;
}

.class-image{
  height:120px!important;
  min-height:120px!important;
  border-radius:2px 2px 0 0!important;
  background:
    radial-gradient(circle at 18% 20%,rgba(148,163,184,.25) 0 7px,transparent 7.5px),
    radial-gradient(circle at 37% 32%,rgba(148,163,184,.17) 0 5px,transparent 5.5px),
    radial-gradient(circle at 86% 20%,rgba(148,163,184,.20) 0 8px,transparent 8.5px),
    radial-gradient(circle at 97% 47%,rgba(148,163,184,.15) 0 6px,transparent 6.5px),
    linear-gradient(145deg,#eeeeee,#e4e6e9)!important;
}

.class-image img{
  object-fit:contain!important;
  object-position:center bottom!important;
}

.class-teacher,
.class-image .class-teacher{
  min-height:28px!important;
  height:28px!important;
  padding:5px 7px!important;
  background:#111820!important;
  color:#fff!important;
  font-size:14px!important;
  line-height:18px!important;
  font-weight:650!important;
}

.class-body{
  padding:0!important;
}

.class-meta{
  height:40px!important;
  min-height:40px!important;
  padding:10px 0 8px!important;
  gap:8px!important;
  border-bottom:1px solid #d7dde5!important;
}

.status{
  min-height:24px!important;
  padding:5px 9px!important;
  border-radius:5px!important;
  font-size:10.5px!important;
  line-height:14px!important;
  font-weight:700!important;
}

.class-time{
  font-size:11.3px!important;
  line-height:14px!important;
  font-weight:500!important;
  color:#64748b!important;
}

.class-title{
  width:100%!important;
  height:27px!important;
  min-height:27px!important;
  margin:7px 0 0!important;
  color:#111827!important;
  font-size:14px!important;
  line-height:18px!important;
  font-weight:700!important;
  white-space:nowrap!important;
  display:block!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.attachment-trigger{
  top:9px!important;
  right:9px!important;
  width:34px!important;
  height:34px!important;
  border-radius:9px!important;
  box-shadow:0 3px 10px rgba(15,23,42,.10)!important;
}

html[data-pw-theme="dark"] .today-scroll .class-card{
  background:#0b1016!important;
  border-color:#3a4552!important;
}

html[data-pw-theme="dark"] .class-image{
  background:
    radial-gradient(circle at 18% 20%,rgba(107,114,128,.20) 0 7px,transparent 7.5px),
    radial-gradient(circle at 37% 32%,rgba(107,114,128,.16) 0 5px,transparent 5.5px),
    radial-gradient(circle at 86% 20%,rgba(107,114,128,.18) 0 8px,transparent 8.5px),
    linear-gradient(145deg,#e9e9e9,#dddddd)!important;
}

/* THOR dark card keeps the teacher-name strip white. */
html[data-pw-theme="dark"] .class-teacher,
html[data-pw-theme="dark"] .class-image .class-teacher{
  background:#f8fafc!important;
  color:#111827!important;
}

html[data-pw-theme="dark"] .class-meta{
  border-bottom-color:#3a4552!important;
}

html[data-pw-theme="dark"] .class-title{
  color:#f8fafc!important;
}

/* ---------- SUBJECTS ---------- */
.content-grid .content-card:nth-child(2){
  padding:24px!important;
}

.big-heading{
  margin:0 0 18px!important;
  font-size:22px!important;
  line-height:28px!important;
  font-weight:750!important;
}

.subjects-grid{
  display:grid!important;
  grid-template-columns:repeat(4,minmax(0,1fr))!important;
  gap:24px 24px!important;
}

.subject-card,
.subject-card-link{
  min-height:78px!important;
  height:78px!important;
  padding:12px!important;
  border:1px solid #d4dbe4!important;
  border-radius:7px!important;
  background:var(--panel)!important;
  box-shadow:none!important;
}

.subject-card:hover,
.subject-card-link:hover{
  transform:none!important;
  background:var(--panel2)!important;
  border-color:#aeb8c5!important;
  box-shadow:none!important;
}

.subject-icon{
  width:42px!important;
  height:42px!important;
  flex:0 0 42px!important;
  border-radius:6px!important;
}

.subject-fallback-svg{
  width:31px!important;
  height:31px!important;
}

.subject-api-icon{
  width:32px!important;
  height:32px!important;
  inset:5px!important;
  object-fit:contain!important;
}

.subject-copy{
  min-width:0!important;
  gap:3px!important;
}

.subject-copy h4,
.subject-card h4{
  margin:0 0 3px!important;
  font-size:18px!important;
  line-height:22px!important;
  font-weight:750!important;
  letter-spacing:-.01em!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.subject-card p,
.subject-copy p{
  margin:0!important;
  color:#94a3b8!important;
  font-size:12px!important;
  line-height:16px!important;
  font-weight:500!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.subject-open-arrow{
  margin-left:auto!important;
  color:#94a3b8!important;
  font-size:20px!important;
  line-height:1!important;
}

html[data-pw-theme="dark"] .subject-card,
html[data-pw-theme="dark"] .subject-card-link{
  background:#0b1016!important;
  border-color:#3a4552!important;
}

html[data-pw-theme="dark"] .subject-card:hover,
html[data-pw-theme="dark"] .subject-card-link:hover{
  background:#101720!important;
  border-color:#566273!important;
}

/* ---------- DESCRIPTION ---------- */
.description-layout{
  display:grid!important;
  grid-template-columns:minmax(0,1fr) 340px!important;
  gap:24px!important;
  align-items:start!important;
  margin-top:24px!important;
}

.simple-description-card{
  min-height:500px!important;
  padding:24px!important;
  border:1px solid #d4dbe4!important;
  border-radius:7px!important;
  box-shadow:none!important;
}

.simple-description-title{
  margin:0 0 20px!important;
  font-size:22px!important;
  line-height:28px!important;
  font-weight:750!important;
}

.description-html{
  font-size:15px!important;
  line-height:1.62!important;
}

.description-html .description-meta-container{
  gap:0!important;
}

.description-html .child-container{
  gap:12px!important;
  min-height:55px!important;
  padding:12px 0!important;
  border-bottom:1px solid #d7dde5!important;
}

.description-html .child-container:last-child{
  border-bottom:0!important;
}

.description-html .icon{
  width:32px!important;
  height:32px!important;
  flex:0 0 32px!important;
}

.description-html .main-text{
  font-size:15px!important;
  line-height:20px!important;
  font-weight:750!important;
}

.description-html .sub-text,
.description-html .text{
  font-size:14px!important;
  line-height:1.55!important;
  font-weight:500!important;
}

.batch-side-card{
  width:340px!important;
  max-width:340px!important;
  border:1px solid #d4dbe4!important;
  border-radius:7px!important;
  overflow:hidden!important;
  box-shadow:none!important;
}

.batch-side-image{
  width:100%!important;
  aspect-ratio:16/8.2!important;
  min-height:0!important;
  height:auto!important;
  border-radius:0!important;
}

.batch-side-image img{
  width:100%!important;
  height:100%!important;
  object-fit:cover!important;
}

.batch-side-body{
  padding:14px!important;
}

.batch-side-meta{
  min-height:38px!important;
  gap:10px!important;
}

.batch-enroll-note{
  min-height:40px!important;
  margin-top:12px!important;
  border-radius:7px!important;
}

.batch-enroll-button{
  height:36px!important;
  margin-top:12px!important;
  border-radius:5px!important;
}

html[data-pw-theme="dark"] .simple-description-card,
html[data-pw-theme="dark"] .batch-side-card{
  background:#0b1016!important;
  border-color:#3a4552!important;
}

html[data-pw-theme="dark"] .description-html .child-container{
  border-bottom-color:#2c3744!important;
}

/* ---------- TESTS ---------- */
.tests-head{
  margin-bottom:22px!important;
  gap:10px!important;
}

.tests-title-icon{
  font-size:26px!important;
}

.tests-head h2{
  margin:0!important;
  font-size:24px!important;
  line-height:30px!important;
  font-weight:750!important;
}

.test-filter-block{
  gap:16px!important;
  margin:0 0 22px!important;
}

.test-filters{
  gap:8px!important;
}

.test-filter{
  min-height:42px!important;
  padding:0 16px!important;
  border-radius:6px!important;
  font-size:13px!important;
  line-height:18px!important;
  font-weight:650!important;
}

.test-filter.batch-name-filter{
  min-height:42px!important;
}

.tests-grid{
  display:grid!important;
  grid-template-columns:repeat(3,minmax(0,324px))!important;
  gap:20px!important;
  justify-content:start!important;
  align-items:start!important;
}

.test-card{
  width:100%!important;
  min-height:219px!important;
  padding:20px!important;
  border:1px solid #d4dbe4!important;
  border-radius:7px!important;
  background:var(--panel)!important;
  box-shadow:none!important;
}

.test-card-top{
  gap:12px!important;
}

.test-card h3{
  margin:0 0 14px!important;
  font-size:18px!important;
  line-height:24px!important;
  font-weight:750!important;
}

.test-badge{
  padding:5px 10px!important;
  border-radius:999px!important;
  font-size:12px!important;
  line-height:16px!important;
  font-weight:650!important;
}

.test-info{
  gap:8px!important;
  padding-bottom:16px!important;
  border-bottom:1px solid #d4dbe4!important;
  color:#94a3b8!important;
  font-size:14px!important;
  line-height:18px!important;
}

.test-actions{
  grid-template-columns:1fr 1fr!important;
  gap:12px!important;
  margin-top:16px!important;
}

.test-action{
  height:42px!important;
  border-radius:6px!important;
  font-size:13px!important;
  font-weight:650!important;
}

.test-action.primary{
  border:1px solid #111827!important;
  background:#111827!important;
  color:#fff!important;
}

.test-action.secondary{
  border:1px solid #d4dbe4!important;
  background:transparent!important;
  color:var(--text)!important;
}

html[data-pw-theme="dark"] .test-filter{
  background:#4b5563!important;
  color:#fff!important;
}

html[data-pw-theme="dark"] .test-filter.active,
html[data-pw-theme="dark"] .test-filter.batch-name-filter{
  background:#f8fafc!important;
  color:#111827!important;
}

html[data-pw-theme="dark"] .test-card{
  background:#0b1016!important;
  border-color:#3a4552!important;
}

html[data-pw-theme="dark"] .test-info{
  border-bottom-color:#3a4552!important;
  color:#94a3b8!important;
}

html[data-pw-theme="dark"] .test-action.primary{
  border-color:#f8fafc!important;
  background:#f8fafc!important;
  color:#111827!important;
}

html[data-pw-theme="dark"] .test-action.secondary{
  border-color:#3a4552!important;
  background:#0b1016!important;
  color:#f8fafc!important;
}

/* ---------- RESPONSIVE ---------- */
@media(max-width:1180px){
  .subjects-grid{
    grid-template-columns:repeat(3,minmax(0,1fr))!important;
    gap:16px!important;
  }

  .description-layout{
    grid-template-columns:minmax(0,1fr) 320px!important;
  }

  .batch-side-card{
    width:320px!important;
    max-width:320px!important;
  }
}

@media(max-width:900px){
  .today-scroll .class-card{
    width:210px!important;
    min-width:210px!important;
    max-width:210px!important;
    flex-basis:210px!important;
  }

  .subjects-grid{
    grid-template-columns:repeat(2,minmax(0,1fr))!important;
  }

  .description-layout{
    grid-template-columns:1fr!important;
  }

  .batch-side-card{
    width:min(430px,100%)!important;
    max-width:100%!important;
  }

  .tests-grid{
    grid-template-columns:repeat(2,minmax(0,1fr))!important;
  }
}

@media(max-width:560px){
  .content-grid .content-card:first-child,
  .content-grid .content-card:nth-child(2),
  .simple-description-card{
    padding:14px!important;
  }

  .today-scroll{
    gap:10px!important;
    padding-left:0!important;
  }

  .today-scroll .class-card{
    width:196px!important;
    min-width:196px!important;
    max-width:196px!important;
    flex-basis:196px!important;
    height:196px!important;
    min-height:196px!important;
    max-height:196px!important;
    padding:7px!important;
  }

  .class-image{
    height:109px!important;
    min-height:109px!important;
  }

  .class-teacher,
  .class-image .class-teacher{
    height:26px!important;
    min-height:26px!important;
    font-size:12.3px!important;
  }

  .class-meta{
    height:37px!important;
    min-height:37px!important;
    padding:8px 0 7px!important;
  }

  .class-title{
    margin-top:6px!important;
    font-size:12.7px!important;
  }

  .subjects-grid{
    grid-template-columns:1fr!important;
    gap:10px!important;
  }

  .subject-card,
  .subject-card-link{
    height:72px!important;
    min-height:72px!important;
  }

  .subject-copy h4,
  .subject-card h4{
    font-size:16px!important;
    line-height:20px!important;
  }

  .tests-grid{
    grid-template-columns:1fr!important;
  }

  .test-card{
    min-height:0!important;
  }

  .test-filter{
    min-height:40px!important;
    font-size:12px!important;
  }
}


/* ================= FINAL STUDY SIDEBAR SIZE LOCK ================= */
.pw-side{
  width:256px!important;
  min-width:256px!important;
  max-width:256px!important;
}

.pw-brand{
  height:72px!important;
  min-height:72px!important;
  padding:16px!important;
  gap:12px!important;
}

.pw-logo{
  width:40px!important;
  height:40px!important;
}

.pw-nav{
  padding:8px!important;
  gap:8px!important;
}

.pw-nav a{
  min-height:44px!important;
  padding:0 16px!important;
  gap:12px!important;
  border-radius:8px!important;
  font-size:13px!important;
}

@media(max-width:900px){
  .pw-side{
    width:256px!important;
    min-width:min(256px,88vw)!important;
    max-width:88vw!important;
  }
}

.pw-profile-menu-wrap{position:relative;display:flex;align-items:center}.pw-profile-trigger{border:0;background:transparent;color:var(--text);padding:0;display:flex;align-items:center;gap:10px;cursor:pointer;font:inherit}.pw-profile-trigger .pw-avatar{pointer-events:auto!important}.pw-profile-dropdown{position:absolute;right:0;top:44px;z-index:190;width:180px;padding:6px;border:1px solid var(--border);border-radius:11px;background:var(--panel);box-shadow:0 18px 42px rgba(15,23,42,.18)}.pw-profile-dropdown a,.pw-profile-dropdown button{width:100%;min-height:40px;padding:0 11px;border:0;border-radius:8px;background:transparent;color:var(--text);display:flex;align-items:center;text-decoration:none;text-align:left;font-size:12px;font-weight:750;cursor:pointer}.pw-profile-dropdown a:hover,.pw-profile-dropdown button:hover{background:var(--soft)}.pw-profile-dropdown .logout{color:#dc2626}.pw-profile-dropdown button:disabled{opacity:.6;cursor:wait}.batch-focus-pill{display:inline-flex;align-items:center;min-height:42px;padding:0 4px;border-bottom:3px solid #6d5dfc;color:var(--text);font-size:12px;font-weight:800}


/* ANNOUNCEMENT CONTENT-HEIGHT MASONRY */
.announcement-grid{
  display:block!important;
  column-count:3;
  column-gap:16px;
}
.announcement-grid > .announcement-card{
  display:inline-block!important;
  vertical-align:top;
  width:100%!important;
  height:auto!important;
  min-height:0!important;
  max-height:none!important;
  margin:0 0 16px!important;
  break-inside:avoid;
  page-break-inside:avoid;
}
.announcement-card .announcement-media-grid{
  margin-top:0!important;
  padding-top:0!important;
  align-items:start;
}
.announcement-card .announcement-media-button img{
  display:block;
  width:100%!important;
  height:auto!important;
  min-height:0!important;
  max-height:520px!important;
  object-fit:contain!important;
}
.announcement-card .announcement-message{
  height:auto!important;
  min-height:0!important;
  max-height:none!important;
  overflow:visible!important;
}
@media(max-width:1050px){
  .announcement-grid{column-count:2}
}
@media(max-width:650px){
  .announcement-grid{column-count:1;column-gap:0}
  .announcement-grid > .announcement-card{margin-bottom:11px!important}
}

/* Match the main Study schedule attachment and cancellation controls. */
.attachment-panel .attachment-item-note,
.attachment-panel .attachment-item-dpp_pdf,
.attachment-panel .attachment-item-file {
  box-sizing:border-box!important;
  grid-template-columns:22px minmax(0,1fr) 70px!important;
}
.batch-schedule-action-group{display:grid;justify-items:center;gap:4px;min-width:0}
.batch-schedule-action-group a{max-width:100%;overflow-wrap:anywhere;font-size:10px}
.batch-schedule-action-group .attachment-start{border:0;background:transparent;padding:0;cursor:pointer}
.batch-schedule-pdf-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;width:70px;max-width:100%}
.batch-schedule-pdf-actions button{box-sizing:border-box;width:32px;height:32px;flex:0 0 32px;padding:0;border:1px solid var(--border);border-radius:8px;background:var(--soft);color:var(--text);display:grid;place-items:center;cursor:pointer}
.batch-schedule-action-group button:disabled,.class-card-cancelled .attachment-trigger:disabled{opacity:.5;cursor:not-allowed}
.class-card.class-card-cancelled{cursor:not-allowed!important}
.status.cancelled{background:#fee2e2!important;color:#991b1b!important}

/* Study Page card parity — scoped to Batch schedule. */
.batch-tab.batch-tab-disabled{opacity:.46!important;cursor:not-allowed!important;pointer-events:none}
.today-scroll{gap:16px!important;padding:10px 8px 12px!important}
.today-scroll .class-card{width:220px!important;min-width:220px!important;max-width:220px!important;flex:0 0 220px!important;height:207px!important;min-height:207px!important;max-height:207px!important;padding:8px!important;border:1px solid #d8dee8!important;border-radius:6px!important;background:#fff!important;box-shadow:none!important;overflow:hidden!important}
.today-scroll .class-card:hover{transform:translateY(-1px)!important;border-color:#c7d0dc!important;box-shadow:0 5px 14px rgba(15,23,42,.07)!important}
.today-scroll .class-image{position:relative!important;width:100%!important;height:112px!important;min-height:112px!important;overflow:hidden!important;border:0!important;border-radius:2px 2px 0 0!important;background:radial-gradient(circle at 12% 18%,rgba(148,163,184,.25) 0 6px,transparent 6.5px),radial-gradient(circle at 31% 28%,rgba(148,163,184,.17) 0 5px,transparent 5.5px),radial-gradient(circle at 78% 20%,rgba(148,163,184,.18) 0 7px,transparent 7.5px),radial-gradient(circle at 92% 38%,rgba(148,163,184,.14) 0 5px,transparent 5.5px),linear-gradient(145deg,#eeeeee,#e5e7eb)!important}
.today-scroll .class-image-video img{position:absolute!important;inset:0!important;z-index:1!important;width:100%!important;height:100%!important;display:block!important;object-fit:contain!important;object-position:center bottom!important;filter:none!important}
.today-scroll .class-image .class-teacher{position:absolute!important;left:0!important;right:0!important;bottom:0!important;z-index:5!important;width:100%!important;height:28px!important;min-height:28px!important;margin:0!important;padding:5px 8px!important;display:flex!important;align-items:center!important;justify-content:center!important;border:0!important;border-radius:0!important;background:#101820!important;color:#fff!important;font-size:13px!important;line-height:18px!important;font-weight:500!important;text-align:center!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;box-shadow:none!important}
.today-scroll .class-body{padding:0!important}
.today-scroll .class-meta{min-height:36px!important;height:36px!important;margin:0!important;padding:7px 0 6px!important;gap:8px!important;border-bottom:1px solid #dfe5ec!important}
.today-scroll .status{min-height:24px!important;padding:5px 9px!important;border-radius:5px!important;font-size:11px!important;line-height:1!important;font-weight:600!important}
.today-scroll .class-time{color:#64748b!important;font-size:10.5px!important;font-weight:500!important;white-space:nowrap!important}
.today-scroll .class-title{width:100%!important;height:31px!important;min-height:31px!important;margin:6px 0 0!important;padding:0!important;display:block!important;color:#111827!important;font-size:13.5px!important;line-height:19px!important;font-weight:600!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;-webkit-line-clamp:unset!important}
.today-scroll .attachment-trigger{top:8px!important;right:8px!important;width:32px!important;height:32px!important;border-radius:9px!important;background:rgba(255,255,255,.92)!important;color:#111827!important;box-shadow:0 3px 10px rgba(15,23,42,.09)!important}
html[data-pw-theme="dark"] .today-scroll .class-card{background:#0c121a!important;border-color:#34404d!important}
html[data-pw-theme="dark"] .today-scroll .class-image{background:radial-gradient(circle at 12% 18%,rgba(107,114,128,.24) 0 6px,transparent 6.5px),radial-gradient(circle at 31% 28%,rgba(107,114,128,.17) 0 5px,transparent 5.5px),radial-gradient(circle at 78% 20%,rgba(107,114,128,.18) 0 7px,transparent 7.5px),linear-gradient(145deg,#e8e8e8,#dfe3e7)!important}
html[data-pw-theme="dark"] .today-scroll .class-image .class-teacher{background:#f8fafc!important;color:#020617!important}
html[data-pw-theme="dark"] .today-scroll .class-meta{border-bottom-color:#34404d!important}
html[data-pw-theme="dark"] .today-scroll .class-time{color:#9db0c6!important}
html[data-pw-theme="dark"] .today-scroll .class-title{color:#f8fafc!important}
@media(max-width:900px){.today-scroll .class-card{width:200px!important;min-width:200px!important;max-width:200px!important;flex-basis:200px!important;height:198px!important;min-height:198px!important;max-height:198px!important}.today-scroll .class-image{height:106px!important;min-height:106px!important}.today-scroll .class-image .class-teacher{height:27px!important;min-height:27px!important;font-size:12.5px!important}}
@media(max-width:560px){.today-scroll .class-card{width:188px!important;min-width:188px!important;max-width:188px!important;flex-basis:188px!important;height:194px!important;min-height:194px!important;max-height:194px!important}.today-scroll .class-image{height:102px!important;min-height:102px!important}}

`;

function Sidebar({ open, close }: { open: boolean; close: () => void }) {
  return <StudySidebar open={open} onClose={close} />;
}

function Header({ openMenu }: { openMenu: () => void }) {
  const router = useRouter();
  const [theme, setTheme] = useState("system");
  const [themeOpen, setThemeOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [profileName, setProfileName] = useState("PW MAX");
  const [isOnline, setIsOnline] = useState(true);
  const themeRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const saved =
      localStorage.getItem(THEME_KEY) ||
      localStorage.getItem(LEGACY_THEME_KEY) ||
      "system";

    setTheme(saved);
    applyTheme(saved);

    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const syncSystem = () => {
      const current =
        localStorage.getItem(THEME_KEY) ||
        localStorage.getItem(LEGACY_THEME_KEY) ||
        "system";

      if (current === "system") applyTheme("system");
    };

    media.addEventListener?.("change", syncSystem);

    return () => {
      media.removeEventListener?.("change", syncSystem);
    };
  }, []);

  useEffect(() => {
    const syncNetwork = () => setIsOnline(navigator.onLine);
    syncNetwork();

    window.addEventListener("online", syncNetwork);
    window.addEventListener("offline", syncNetwork);

    return () => {
      window.removeEventListener("online", syncNetwork);
      window.removeEventListener("offline", syncNetwork);
    };
  }, []);

  useEffect(() => {
    const snapshot = readXpSnapshot();
    if (snapshot.name) setProfileName(snapshot.name);
  }, []);

  useEffect(() => {
    if (!themeOpen && !profileOpen) return;

    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (themeRef.current?.contains(target) || profileRef.current?.contains(target))) return;
      setThemeOpen(false);
      setProfileOpen(false);
    };

    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setThemeOpen(false);
        setProfileOpen(false);
      }
    };

    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("keydown", closeEscape);

    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [profileOpen, themeOpen]);

  function chooseTheme(next: string) {
    setTheme(next);
    applyTheme(next);
    setThemeOpen(false);
  }

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await logoutAndClearPwmax();
  }

  return (
    <header className="pw-head">
      <div className="pw-head-left">
        <button
          className="pw-mobile-menu pw-icon-btn"
          onClick={openMenu}
          aria-label="Open menu"
        >
          <Icon name="menu" size={22} />
        </button>

        <button
          className="pw-back"
          onPointerEnter={() => router.prefetch("/study/batches")}
          onFocus={() => router.prefetch("/study/batches")}
          onClick={() => {
            if (typeof window !== "undefined" && window.location.pathname === "/study") {
              window.dispatchEvent(new Event("pwmax_close_batch_detail"));
              return;
            }
            router.push("/study/batches", { scroll: false });
          }}
        >
          <Icon name="back" /> Back
        </button>
      </div>

      <div className="pw-right">
        <div className="pw-theme-wrap" ref={themeRef}>
          <button
            className="pw-icon-btn pw-theme-btn"
            type="button"
            onClick={() => { setProfileOpen(false); setThemeOpen((current) => !current); }}
            aria-label="Choose theme"
            title={`Theme: ${theme}`}
          >
            <span className="pw-theme-symbol">
              {theme === "light" ? "☼" : theme === "dark" ? "☾" : "▤"}
            </span>
          </button>

          {themeOpen ? (
            <div className="pw-theme-menu">
              <button
                type="button"
                className={theme === "light" ? "active" : ""}
                onClick={() => chooseTheme("light")}
              >
                <span>☼</span> Light
              </button>
              <button
                type="button"
                className={theme === "dark" ? "active" : ""}
                onClick={() => chooseTheme("dark")}
              >
                <span>☾</span> Dark
              </button>
              <button
                type="button"
                className={theme === "system" ? "active" : ""}
                onClick={() => chooseTheme("system")}
              >
                <span>▤</span> System
              </button>
            </div>
          ) : null}
        </div>

        <span className={`pw-network ${isOnline ? "online" : "offline"}`}>
          <span className="pw-network-dot" />
          {isOnline ? "Online" : "Offline"}
        </span>

        <div className="pw-profile-menu-wrap" ref={profileRef}>
          <button
            type="button"
            className="pw-profile-trigger"
            aria-label="Open PW MAX profile menu"
            aria-haspopup="menu"
            aria-expanded={profileOpen}
            onClick={() => { setThemeOpen(false); setProfileOpen((open) => !open); }}
          >
            <span className="pw-user-name">{profileName}</span>
            <span className="pw-avatar" aria-hidden="true">
              {profileName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "PM"}
            </span>
          </button>
          {profileOpen ? (
            <div className="pw-profile-dropdown" role="menu">
              <Link href="/profile" role="menuitem">View Profile</Link>
              <button type="button" className="logout" role="menuitem" disabled={loggingOut} onClick={() => void logout()}>
                {loggingOut ? "Logging out…" : "Logout"}
              </button>
            </div>
          ) : null}
        </div>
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

function isCancelledScheduleClass(item: ClassItem) {
  if (!scheduleVisual(item).isVideo) return false;
  const raw: any = item.raw || {};
  const rows = [item, raw, raw.data, raw.schedule, raw.scheduleDetails, raw.raw];
  return /^\s*class\s+cancel(?:l?ed|lation)\b/i.test(item.title || "") || rows.some(row => row && (
    row.isCancelled === true || row.isCanceled === true || row.cancelled === true || row.canceled === true ||
    [row.status, row.classStatus, row.scheduleStatus].some(value => /^(cancelled|canceled|cancel)$/i.test(String(value || "").trim()))
  ));
}

function classStatus(item: ClassItem) {
  if (isCancelledScheduleClass(item)) return "cancelled";
  const raw = text(item.status).toLowerCase();
  const now = Date.now();
  const start = item.startTime ? new Date(item.startTime).getTime() : NaN;
  const end = item.endTime ? new Date(item.endTime).getTime() : NaN;
  if (raw.includes("live") || (Number.isFinite(start) && now >= start && (!Number.isFinite(end) || now < end))) return "live";
  if (raw.includes("end") || raw.includes("complete") || (Number.isFinite(end) && now >= end)) return "ended";
  return "upcoming";
}

function upcomingClassCountdownMessage(startTime?: string) {
  const start = new Date(startTime || "").getTime();

  if (!Number.isFinite(start)) {
    return "Class Will be live soon";
  }

  const diff = start - Date.now();

  if (diff <= 0) {
    return "Class is starting now";
  }

  const totalMinutes = Math.max(1, Math.ceil(diff / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const parts: string[] = [];

  if (days > 0) {
    parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  }

  if (hours > 0) {
    parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  }

  if (minutes > 0 || parts.length === 0) {
    parts.push(`${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
  }

  return `Class Will be live after ${parts.join(" ")}`;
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


function subjectVisual(name: string) {
  const value = String(name || "").toLowerCase();

  if (/notice|announcement/.test(value)) {
    return { icon: "📣", tone: "notice" };
  }
  if (/zoology/.test(value)) {
    return { icon: "🦋", tone: "zoology" };
  }
  if (/botany|plant/.test(value)) {
    return { icon: "🌿", tone: "botany" };
  }
  if (/organic/.test(value)) {
    return { icon: "🧪", tone: "organic" };
  }
  if (/inorganic/.test(value)) {
    return { icon: "⚗️", tone: "inorganic" };
  }
  if (/physical chemistry/.test(value)) {
    return { icon: "⚛️", tone: "physical-chemistry" };
  }
  if (/chemistry/.test(value)) {
    return { icon: "🧬", tone: "chemistry" };
  }
  if (/physics/.test(value)) {
    return { icon: "📐", tone: "physics" };
  }
  if (/math/.test(value)) {
    return { icon: "∑", tone: "math" };
  }
  return { icon: "📘", tone: "default" };
}

function SubjectFallbackIcon({ tone }: { tone: string }) {
  const common = {
    width: 28,
    height: 28,
    viewBox: "0 0 32 32",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "subject-fallback-svg",
  };

  if (tone === "notice") {
    return (
      <svg {...common}>
        <path d="M5 14h5l10-5v14l-10-5H5z" />
        <path d="M10 18l2 7H8l-2-7" />
        <path d="M24 12l3-2M24 16h4M24 20l3 2" />
      </svg>
    );
  }

  if (tone === "physics") {
    return (
      <svg {...common}>
        <rect x="4" y="6" width="24" height="17" rx="2" />
        <path d="M8 26h16M11 23l-2 3M21 23l2 3" />
        <text
          x="16"
          y="17"
          textAnchor="middle"
          fill="currentColor"
          stroke="none"
          fontSize="7"
          fontWeight="700"
        >
          E=mc²
        </text>
      </svg>
    );
  }

  if (tone === "botany") {
    return (
      <svg {...common}>
        <path d="M16 27V13" />
        <path d="M16 18c-6 0-9-3-9-8 6 0 9 3 9 8Z" />
        <path d="M16 15c5 0 8-3 8-8-5 0-8 3-8 8Z" />
        <path d="M10 27h12" />
      </svg>
    );
  }

  if (tone === "zoology") {
    return (
      <svg {...common}>
        <path d="M16 16c-3-6-9-7-10-2-1 4 4 7 10 4" />
        <path d="M16 16c3-6 9-7 10-2 1 4-4 7-10 4" />
        <path d="M16 17c-3 2-7 6-4 9 3 2 5-2 4-9" />
        <path d="M16 17c3 2 7 6 4 9-3 2-5-2-4-9" />
        <path d="M16 10v13" />
        <path d="m14 9-2-3M18 9l2-3" />
      </svg>
    );
  }

  if (tone === "physical-chemistry") {
    return (
      <svg {...common}>
        <circle cx="16" cy="16" r="2.4" />
        <ellipse cx="16" cy="16" rx="12" ry="5" />
        <ellipse cx="16" cy="16" rx="12" ry="5" transform="rotate(60 16 16)" />
        <ellipse cx="16" cy="16" rx="12" ry="5" transform="rotate(120 16 16)" />
      </svg>
    );
  }

  if (tone === "organic" || tone === "chemistry") {
    return (
      <svg {...common}>
        <path d="M12 5h8M14 5v7l-7 12a2 2 0 0 0 2 3h14a2 2 0 0 0 2-3l-7-12V5" />
        <path d="M10 21h12" />
        <circle cx="14" cy="18" r="1" />
        <circle cx="19" cy="23" r="1" />
      </svg>
    );
  }

  if (tone === "inorganic") {
    return (
      <svg {...common}>
        <circle cx="8" cy="16" r="3" />
        <circle cx="16" cy="8" r="3" />
        <circle cx="24" cy="16" r="3" />
        <circle cx="16" cy="24" r="3" />
        <path d="m10 14 4-4M18 10l4 4M22 18l-4 4M14 22l-4-4" />
      </svg>
    );
  }

  if (tone === "math") {
    return (
      <svg {...common}>
        <path d="M23 6H10l7 10-7 10h13" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <path d="M5 7h9a4 4 0 0 1 4 4v15H9a4 4 0 0 0-4 4z" />
      <path d="M27 7h-5a4 4 0 0 0-4 4v15h5a4 4 0 0 1 4 4z" />
    </svg>
  );
}

function testGroupingText(item: TestItem) {
  const raw: any = item.raw || {};
  const nested =
    raw?.test ||
    raw?.testDetails ||
    raw?.testData ||
    raw?.data ||
    {};

  const values = [
    item.title,
    item.categoryLabel,
    raw?.name,
    raw?.title,
    raw?.categoryName,
    raw?.testCategoryName,
    raw?.categorySectionName,
    raw?.sectionName,
    raw?.seriesName,
    raw?.testSeriesName,
    raw?.testSeries,
    raw?.groupName,
    raw?.testGroupName,
    raw?.category?.name,
    raw?.categorySection?.name,
    raw?.series?.name,
    nested?.name,
    nested?.title,
    nested?.categoryName,
    nested?.testCategoryName,
    nested?.categorySectionName,
    nested?.sectionName,
    nested?.seriesName,
    nested?.testSeriesName,
    nested?.testSeries,
    nested?.groupName,
    nested?.testGroupName,
    nested?.category?.name,
    nested?.categorySection?.name,
    nested?.series?.name,
  ];

  return values
    .filter(Boolean)
    .map((value) => String(value))
    .join(" ")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function testGroupLabel(item: TestItem, batchName: string) {
  const haystack = testGroupingText(item);

  // Generic series buckets requested by the UI.
  // Matching is based on each test's API metadata/title, never a batch ID.
  if (/\baits\b|all\s+india\s+test\s+series/i.test(haystack)) {
    const year = String(batchName || "").match(/\b20\d{2}\b/)?.[0] || "";
    return year ? `AITS ${year}` : "AITS";
  }

  if (/\bmilestone\b/i.test(haystack)) {
    return "Milestone";
  }

  return "Other Tests";
}

function testPresentation(item: TestItem) {
  const raw: any = item.raw || {};
  const nested = raw?.test || raw?.testDetails || raw?.testData || {};

  const tag1 = firstText(raw?.tag1, nested?.tag1);
  const tag2 = firstText(raw?.tag2, nested?.tag2);
  const activity = firstText(
    raw?.testActivityStatus,
    raw?.status,
    item.status,
    nested?.testActivityStatus
  );
  const toastMessage = firstText(
    raw?.toastMessage,
    nested?.toastMessage,
    raw?.infoMessage,
    nested?.infoMessage
  );

  const normalizedTag = tag1.toLowerCase();
  const normalizedAction = tag2.toLowerCase();

  const attemptCount = Math.max(
    0,
    Number(
      raw?.attempts ??
      nested?.attempts ??
      raw?.attemptCount ??
      nested?.attemptCount ??
      0
    ) || 0
  );

  const attempted = Boolean(
    item.attempted ||
    attemptCount > 0 ||
    /reattempt/.test(normalizedAction) ||
    /finished|completed|attempted/.test(activity.toLowerCase())
  );

  const awaiting = Boolean(
    raw?.isResultAwaiting ||
    nested?.isResultAwaiting ||
    /resultawaiting|result awaiting/.test(normalizedTag)
  );

  if (awaiting) {
    return {
      badgeText: tag1 || "ResultAwaiting",
      badgeClass: "awaiting",
      actionText: /startdisabled/.test(normalizedAction)
        ? "Upcoming"
        : "Upcoming",
      disabled: true,
      message: toastMessage,
    };
  }

  if (attempted) {
    return {
      badgeText: "Missed",
      badgeClass: "missed",
      actionText: "Start Test",
      disabled: false,
      message: toastMessage,
    };
  }

  if (/missed/.test(normalizedTag)) {
    return {
      badgeText: tag1 || "Missed",
      badgeClass: "missed",
      actionText: "Start Test",
      disabled: false,
      message: toastMessage,
    };
  }

  if (/live|ongoing|active/.test(activity.toLowerCase())) {
    return {
      badgeText: "Live",
      badgeClass: "live",
      actionText: "Start Test",
      disabled: false,
      message: toastMessage,
    };
  }

  const fallback = testBadgeStatus(item);

  return {
    badgeText: testBadgeText(fallback),
    badgeClass: fallback,
    actionText:
      fallback === "upcoming"
        ? "Upcoming"
        : "Start Test",
    disabled: fallback === "upcoming",
    message: toastMessage,
  };
}

function announcementTopicFromRaw(raw: any): string {
  const seen = new Set<any>();
  const candidates: Array<{ score: number; value: string }> = [];

  const priorityKeys = new Map<string, number>([
    ["message", 100],
    ["description", 96],
    ["content", 94],
    ["body", 92],
    ["text", 90],
    ["notice", 88],
    ["topic", 86],
    ["caption", 84],
    ["announcementtext", 82],
    ["notificationtext", 80],
    ["messagehtml", 78],
    ["descriptionhtml", 76],
    ["subject", 70],
    ["title", 68],
  ]);

  function meaningful(value: string) {
    const output = value.trim();
    if (!output) return "";
    if (/^https?:\/\/\S+$/i.test(output)) return "";
    if (/^[a-f0-9]{18,40}$/i.test(output)) return "";
    if (/^\d{4}-\d{2}-\d{2}t/i.test(output)) return "";
    if (/\.(?:png|jpe?g|webp|gif|svg)(?:\?.*)?$/i.test(output)) return "";
    if (output.length < 4) return "";
    return output;
  }

  function add(value: unknown, score: number) {
    if (typeof value !== "string") return;
    const clean = meaningful(value);
    if (!clean) return;

    // Prefer actual readable announcement copy over tiny labels.
    const lengthBoost = Math.min(35, Math.floor(clean.length / 18));
    candidates.push({
      score: score + lengthBoost,
      value: clean,
    });
  }

  function walk(value: any, depth = 0, parentKey = "") {
    if (depth > 7 || value == null) return;

    if (typeof value === "string") {
      add(value, priorityKeys.get(parentKey.toLowerCase()) || 8);
      return;
    }

    if (typeof value !== "object" || seen.has(value)) return;
    seen.add(value);

    if (Array.isArray(value)) {
      value.forEach((item) => walk(item, depth + 1, parentKey));
      return;
    }

    for (const [key, child] of Object.entries(value)) {
      const lower = key.toLowerCase();

      if (typeof child === "string") {
        add(child, priorityKeys.get(lower) || 8);
      } else {
        walk(child, depth + 1, lower);
      }
    }
  }

  walk(raw);

  candidates.sort((a, b) => b.score - a.score);

  return candidates[0]?.value || "";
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

export default function BatchDetailPage() {
  const embeddedBatchId = useEmbeddedBatchId();
  const router = useRouter();
  const params = useParams<Record<string, string | string[]>>();
  const pathname = usePathname();
  const routeId = useMemo(() => {
    // When this full batch experience is embedded by /study, resolve the
    // already-selected batch instead of treating the literal path segment
    // "study" as a batch id. Existing nested route behavior stays unchanged.
    if (pathname === "/study" && embeddedBatchId) {
      return String(embeddedBatchId).trim();
    }
    if (pathname === "/study" && typeof window !== "undefined") {
      const selected = [
        "pwmax:selected-batch-id",
        "selected_batch",
        "pwmax_selected_batch",
        "pwmax_selected_schedule_batch",
      ]
        .map((key) => String(localStorage.getItem(key) || "").trim())
        .find(Boolean);
      if (selected) return selected;
    }
    return routeIdFromNavigation(params, pathname);
  }, [embeddedBatchId, params, pathname]);

  const embeddedFocus = useMemo<"" | "subjects" | "tests">(() => {
    if (pathname !== "/study" || typeof window === "undefined") return "";
    try {
      const focus = sessionStorage.getItem("pwmax:batch-detail-focus");
      return focus === "tests" ? "tests" : focus === "subjects" ? "subjects" : "";
    } catch {
      return "";
    }
  }, [pathname]);
  const focusedTab: TabKey = embeddedFocus === "tests" ? "tests" : embeddedFocus === "subjects" ? "classes" : "description";

  const [sideOpen, setSideOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>(focusedTab);

  useEffect(() => {
    if (!sideOpen) return;

    const previousOverflow = document.body.style.overflow;
    const previousTouchAction = document.body.style.touchAction;

    document.body.style.overflow = "hidden";
    document.body.style.touchAction = "none";

    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.touchAction = previousTouchAction;
    };
  }, [sideOpen]);
  const [batch, setBatch] = useState<Batch>(() => normalizeBatch({}, ""));
  const [resolvedBatchId, setResolvedBatchId] = useState("");
  const [hydratedRoute, setHydratedRoute] = useState("");
  const [enrolled, setEnrolled] = useState(false);
  const [loadStates, setLoadStates] = useState<Record<TabKey, LoadState>>(INITIAL_LOAD_STATE);
  const [descriptionHtml, setDescriptionHtml] = useState("");
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectsError, setSubjectsError] = useState("");
  const [scheduleError, setScheduleError] = useState("");
  const [tests, setTests] = useState<TestItem[]>([]);
  const [testGroup, setTestGroup] = useState("");
  const [infinityItems, setInfinityItems] = useState<InfinityItem[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [announcementPage, setAnnouncementPage] = useState(1);
  const [announcementNextPage, setAnnouncementNextPage] = useState(2);
  const [announcementHasMore, setAnnouncementHasMore] = useState(false);
  const [announcementLoadingMore, setAnnouncementLoadingMore] = useState(false);
  const [announcementLoadMoreError, setAnnouncementLoadMoreError] = useState("");
  const [announcementImage, setAnnouncementImage] = useState<{ src: string; alt: string } | null>(null);
  const [announcementUnread, setAnnouncementUnread] = useState(0);
  const [attachmentPanel, setAttachmentPanel] =
    useState<ScheduleAttachmentPanelState | null>(null);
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
  const announcementPollController = useRef<AbortController | null>(null);
  const syllabusCache = useRef<Record<string, string>>({});
  const syllabusDialogRef = useRef<HTMLElement | null>(null);
  const syllabusCloseRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!syllabusModal.open) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => {
      syllabusCloseRef.current?.focus();
    });

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        syllabusController.current?.abort();
        syllabusController.current = null;
        setSyllabusModal((current) => ({
          ...current,
          open: false,
          loading: false,
        }));
        return;
      }

      if (event.key !== "Tab") return;

      const dialog = syllabusDialogRef.current;
      if (!dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getAttribute("aria-hidden") !== "true");

      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleDialogKeyDown);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleDialogKeyDown);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [syllabusModal.open]);

  const todayScrollRef = useRef<HTMLDivElement | null>(null);
  const todayScrollDragState = useRef({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    moved: false,
  });
  const loadStateRef = useRef<Record<TabKey, LoadState>>({
    description: { loading: false, loaded: false, error: "" },
    classes: { loading: false, loaded: false, error: "" },
    tests: { loading: false, loaded: false, error: "" },
    infinity: { loading: false, loaded: false, error: "" },
    announcements: { loading: false, loaded: false, error: "" },
  });
  const controllers = useRef<Partial<Record<TabKey, AbortController>>>({});
  const requestSequence = useRef<Partial<Record<TabKey, number>>>({});


  const beginTodayScrollDrag = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (event.pointerType === "touch") return;

    const row = todayScrollRef.current;
    if (!row) return;

    todayScrollDragState.current = {
      active: true,
      startX: event.clientX,
      startScrollLeft: row.scrollLeft,
      moved: false,
    };
  };

  const moveTodayScrollDrag = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (event.pointerType === "touch") return;
    if (!todayScrollDragState.current.active) return;

    const row = todayScrollRef.current;
    if (!row) return;

    const delta =
      event.clientX - todayScrollDragState.current.startX;

    // Normal click remains a card click. Drag starts only after 6px.
    if (
      !todayScrollDragState.current.moved &&
      Math.abs(delta) > 6
    ) {
      todayScrollDragState.current.moved = true;
      row.classList.add("is-dragging");

      try {
        row.setPointerCapture?.(event.pointerId);
      } catch {}
    }

    if (!todayScrollDragState.current.moved) return;

    row.scrollLeft =
      todayScrollDragState.current.startScrollLeft - delta;

    event.preventDefault();
  };

  const endTodayScrollDrag = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (event.pointerType === "touch") return;

    const row = todayScrollRef.current;
    const wasDragging =
      todayScrollDragState.current.moved;

    todayScrollDragState.current.active = false;

    if (row) {
      row.classList.remove("is-dragging");

      if (wasDragging) {
        try {
          row.releasePointerCapture?.(event.pointerId);
        } catch {}
      }
    }

    if (wasDragging) {
      window.setTimeout(() => {
        todayScrollDragState.current.moved = false;
      }, 0);
    }
  };

  const blockClassClickAfterDrag = (
    event: React.MouseEvent<HTMLDivElement>
  ) => {
    if (!todayScrollDragState.current.moved) return;

    event.preventDefault();
    event.stopPropagation();
    todayScrollDragState.current.moved = false;
  };

  const apiBatchId = useMemo(() => {
    if (!routeId) return "";

    // Before metadata for THIS route has hydrated, always use the URL route ID.
    // This prevents a resolved ID from the previous batch/page being reused
    // during client-side navigation.
    if (hydratedRoute !== routeId) return routeId;

    return resolvedBatchId || routeId;
  }, [hydratedRoute, resolvedBatchId, routeId]);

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

  const updateLocalState = useCallback(() => {
    if (!routeId) return;
    const local = findLocalBatch(routeId);
    setBatch((current) => normalizeBatch({ ...current, ...local }, routeId));
    setEnrolled(readEnrolledBatches().some((row) => sameBatch(row, routeId)));
  }, [routeId]);

  useEffect(() => {
    if (typeof window !== "undefined" && "caches" in window) {
      void caches.delete(LEGACY_DETAIL_RUNTIME_CACHE).catch(() => false);
      void caches.delete(PREVIOUS_DETAIL_RUNTIME_CACHE).catch(() => false);
    }
  }, []);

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
          `/api/batch-details?batchId=${encodeURIComponent(routeId)}`,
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

  const loadTab = useCallback(async (tab: TabKey, force = false, bypassCache = force) => {
    if (tab === "infinity" || !routeId || !apiBatchId) return;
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
        const payload = await fetchJson(
          `/api/batch-details?batchId=${encoded}`,
          controller.signal,
          bypassCache
        );
        const details = normalizeBatch(
          payload?.data || payload?.batch || payload,
          routeId
        );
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
        setSubjectsError("");
        setScheduleError("");
        const date = localToday();

        // ONE-SCHEDULE-API mode: weekly-schedules?all=1 already carries the
        // lecture rows plus note/DPP/PDF/test attachment metadata and image URLs.
        // Batch subjects are a separate stable 3-day object and are fetched in
        // parallel; repeat visits should be served from browser/CDN cache.
        const [scheduleResult, subjectsResult] = await Promise.allSettled([
          fetchJson(
            `/api/weekly-schedules?batchId=${encoded}` +
              `&batchSubjectId=&startDate=${date}&endDate=${date}` +
              `&date=${date}&page=1&limit=200&all=1`,
            controller.signal,
            bypassCache
          ),
          fetchJson(
            `/api/batch-subjects?batchId=${encoded}&rev=subjects-direct-recovery-v1`,
            controller.signal,
            bypassCache
          ),
        ]);

        if (requestSequence.current[tab] !== sequence) return;

        const classRows =
          scheduleResult.status === "fulfilled"
            ? extractArray(scheduleResult.value, [
                "classes",
                "schedules",
                "lectures",
                "items",
                "content",
              ])
            : [];

        const imageSubjects = vpsBatchMetadata.get(apiBatchId)?.payload?.data?.subjects || [];
        const normalizedClasses = classRows.map(normalizeClass).map(item => ({
          ...item,
          teacherImageUrl: batchTeacherImage(item, imageSubjects),
        }));
        const displayClasses = removeScheduleAttachmentDuplicates(normalizedClasses);

        setClasses(displayClasses);
        preloadBatchDetailImages(
          displayClasses.filter((item) => scheduleVisual(item).isVideo)
        );

        // Subjects can fail independently of the daily schedule. Do not
        // leave an otherwise valid class rail stuck showing skeleton cards.
        if (subjectsResult.status === "fulfilled") {
          const subjectPayload: any = subjectsResult.value;
          const returnedBatchId = firstText(
            subjectPayload?.requestedId,
            subjectPayload?.batchId
          );
          const allowedIds = new Set(
            [apiBatchId, routeId, ...candidateBatchIds]
              .map((value) => firstText(value))
              .filter(Boolean)
          );

          if (returnedBatchId && !allowedIds.has(returnedBatchId)) {
            setSubjects([]);
            setSubjectsError("Subject response belonged to a different batch. Please retry.");
          } else {
            const rows = extractArray(subjectPayload, ["subjects"]);
            const upstreamStatus = Number(subjectPayload?.upstreamStatus || 0);
            if (!rows.length && upstreamStatus >= 400) {
              setSubjects([]);
              setSubjectsError(
                `Subjects temporarily unavailable (upstream ${upstreamStatus}). Please retry after the API token recovers.`
              );
            } else {
              setSubjects(rows.map(normalizeSubject));
              setSubjectsError("");
            }
          }
        } else {
          setSubjects([]);
          setSubjectsError(
            subjectsResult.reason instanceof Error
              ? subjectsResult.reason.message
              : "Subjects could not be loaded. Please retry."
          );
        }

        // One failed endpoint must not make the other successful endpoint
        // disappear under endless skeletons.
        if (scheduleResult.status === "rejected") {
          setScheduleError(
            scheduleResult.reason instanceof Error
              ? scheduleResult.reason.message
              : "Today's schedule could not be loaded. Please retry."
          );
        } else {
          setScheduleError("");
        }
      }

      if (tab === "tests") {
        const payload = await fetchJson(`/api/batch-tests?batchId=${encoded}&rev=tests-direct-recovery-v1`, controller.signal, bypassCache);
        if (requestSequence.current[tab] !== sequence) return;
        setTests(extractArray(payload, ["tests"]).map(normalizeTest));
      }

      // Infinity Learning is temporarily disabled; no catalogue requests.

      if (tab === "announcements") {
        const requestedPage = 1;
        const payload = await fetchJson(
          `/api/batch-announcements?batchId=${encoded}&page=${requestedPage}&limit=80`,
          controller.signal,
          bypassCache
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
        // Keep old-history pagination alive after every non-empty page.
        // The button stops only when upstream returns an empty page.
        setAnnouncementHasMore(rawRows.length > 0);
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
    setSubjectsError("");
    setScheduleError("");
    setTests([]);
    setTestGroup("");
    setInfinityItems([]);
    setAnnouncements([]);
    setAnnouncementPage(1);
    setAnnouncementNextPage(2);
    setAnnouncementHasMore(false);
    setAnnouncementLoadingMore(false);
    setAnnouncementLoadMoreError("");
    setAnnouncementUnread(0);
    announcementMoreController.current?.abort();
    announcementPollController.current?.abort();
    announcementMoreController.current = null;
    syllabusController.current?.abort();
    syllabusController.current = null;
    syllabusCache.current = {};
    setSyllabusModal({ open: false, testId: "", title: "", loading: false, html: "", error: "" });
    setActiveTab(focusedTab);
  }, [focusedTab, routeId]);

  useEffect(() => {
    if (!routeId || !apiBatchId) return;

    // Embedded shortcuts may focus classes/tests. Normal batch navigation
    // starts on Description, with All Classes, Tests and Infinity tabs available.
    // The effective batch changed: never reuse a previous batch's subjects/classes
    // from browser memory/CacheStorage on this first load.
    void loadTab(focusedTab, true, true);
    // loadTab intentionally excluded from dependencies: it changes when batch
    // metadata/candidate IDs change, while this fetch should key only by route
    // and the effective API batch ID.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId, apiBatchId, focusedTab]);

  // Description is long-lived and loaded only when opened.
  // Announcements keep their separate fresh poll and load on demand.

  useEffect(() => {
    return () => {
      Object.values(controllers.current).forEach((controller) => controller?.abort());
      announcementMoreController.current?.abort();
      syllabusController.current?.abort();
    };
  }, []);

  // Tests load on demand. Fresh 30-minute cache prevents repeat API hits.


  const announcementSeenKey = useCallback(
    (batchId: string) =>
      `${ANNOUNCEMENT_SEEN_PREFIX}${batchId}`,
    []
  );

  const markAnnouncementsSeen = useCallback(
    (rows: Announcement[]) => {
      if (
        typeof window === "undefined" ||
        !apiBatchId ||
        !rows.length
      ) {
        setAnnouncementUnread(0);
        return;
      }

      localStorage.setItem(
        announcementSeenKey(apiBatchId),
        announcementUniqueKey(rows[0])
      );

      setAnnouncementUnread(0);
    },
    [announcementSeenKey, apiBatchId]
  );

  const requestAnnouncementPermission = useCallback(() => {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "default"
    ) {
      return;
    }

    // Permission requests are allowed here because this function is called
    // from the user's Announcement button click.
    void Notification.requestPermission().catch(
      () => undefined
    );
  }, []);

  const notifyNewAnnouncement = useCallback(
    (item: Announcement, count: number) => {
      const title =
        item.title ||
        "New PW MAX announcement";

      const body =
        firstText(item.message, "A new announcement was posted")
          .replace(/\s+/g, " ")
          .slice(0, 180);

      setAnnouncementUnread((current) =>
        Math.max(current, count)
      );

      setToast(
        count > 1
          ? `${count} new announcements`
          : `New announcement: ${title}`
      );

      window.setTimeout(() => {
        setToast("");
      }, 4200);

      if (
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        try {
          new Notification(title, {
            body,
            tag: `pwmax-announcement-${apiBatchId}`,
          });
        } catch {}
      }
    },
    [apiBatchId]
  );

  useEffect(() => {
    if (
      !apiBatchId ||
      activeTab !== "announcements" ||
      typeof window === "undefined"
    ) {
      return;
    }

    let disposed = false;

    const poll = async (initial = false) => {
      announcementPollController.current?.abort();

      const controller = new AbortController();
      announcementPollController.current = controller;

      try {
        const encoded = encodeURIComponent(apiBatchId);

        const payload = await fetchJson(
          `/api/batch-announcements?batchId=${encoded}` +
            `&page=1&limit=80`,
          controller.signal,
          false
        );

        if (disposed || controller.signal.aborted) return;

        const rawRows = extractArray(
          payload,
          ["announcements"]
        );

        const rows = rawRows.map(
          (row, index) =>
            normalizeAnnouncement(row, index)
        );

        if (!rows.length) return;

        const newestKey =
          announcementUniqueKey(rows[0]);

        const storageKey =
          announcementSeenKey(apiBatchId);

        const previouslySeen =
          localStorage.getItem(storageKey) || "";

        // First visit creates a baseline. Do not notify old history.
        if (!previouslySeen) {
          localStorage.setItem(storageKey, newestKey);
          return;
        }

        if (newestKey === previouslySeen) return;

        const newRows: Announcement[] = [];

        for (const row of rows) {
          if (
            announcementUniqueKey(row) === previouslySeen
          ) {
            break;
          }
          newRows.push(row);
        }

        if (!newRows.length) {
          // Previous item may have moved outside the first page.
          // Treat only the newest row as new rather than notifying all 10.
          newRows.push(rows[0]);
        }

        setAnnouncements((current) =>
          mergeAnnouncements(rows, current).merged
        );

        if (!initial) {
          notifyNewAnnouncement(
            newRows[0],
            newRows.length
          );
        }

        // Keep the newest value as the notification baseline so the same
        // announcement does not notify repeatedly on the next poll.
        localStorage.setItem(storageKey, newestKey);
      } catch (error: any) {
        if (error?.name !== "AbortError") {
          // Polling failure must never break the batch page.
        }
      }
    };

    // Opening Announcements already performs one immediate fresh request.
    // After that: only every 10 minutes, only while this tab is open
    // and the browser page is visible.
    const interval = window.setInterval(() => {
      if (
        activeTab === "announcements" &&
        document.visibilityState === "visible"
      ) {
        void poll(false);
      }
    }, ANNOUNCEMENT_POLL_MS);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      announcementPollController.current?.abort();
    };
  }, [
    activeTab,
    apiBatchId,
    announcementSeenKey,
    notifyNewAnnouncement,
  ]);

  useEffect(() => {
    if (
      activeTab !== "announcements" ||
      !announcements.length
    ) {
      return;
    }

    markAnnouncementsSeen(announcements);
  }, [
    activeTab,
    announcements,
    markAnnouncementsSeen,
  ]);

  function openAnnouncementsTab() {
    requestAnnouncementPermission();
    markAnnouncementsSeen(announcements);
    openTab("announcements");
  }

  function openTab(tab: TabKey) {
    if (tab === "infinity") return;
    setActiveTab(tab);

    if (tab === "classes" || tab === "tests") {
      void loadTab(tab, true, false);
      return;
    }

    if (tab === "announcements") {
      void loadTab(tab, true, true);
      return;
    }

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

  function subjectHref(subject: Subject) {
    const raw: any = subject.raw || {};

    const subjectSlug = firstText(
      subject.slug,
      raw?.slug,
      raw?.subjectSlug,
      raw?.subject_slug,
      raw?.displaySlug,
      subject.id
    );

    const query = new URLSearchParams();

    const realSubjectId = firstText(
      subject.id,
      raw?._id,
      raw?.id,
      raw?.subjectId,
      raw?.batchSubjectId
    );

    const batchSubjectId = firstText(
      raw?.batchSubjectId,
      raw?._id,
      raw?.id,
      subject.id
    );

    if (apiBatchId) query.set("batchId", apiBatchId);
    query.set("routeBatchId", routeId);
    if (realSubjectId) query.set("subjectId", realSubjectId);
    if (batchSubjectId) query.set("batchSubjectId", batchSubjectId);
    if (subject.name) query.set("subjectName", subject.name);

    const qs = query.toString();

    return (
      `/study/batches/${encodeURIComponent(routeId)}` +
      `/subjects/${encodeURIComponent(subjectSlug || subject.id)}` +
      (qs ? `?${qs}` : "")
    );
  }

  function openSubject(subject: Subject) {
    const href = subjectHref(subject);
    if (!href) return;
    router.push(href, { scroll: false });
  }

  function openVideoScheduleAttachment(
    event: React.MouseEvent<HTMLButtonElement>,
    attachment: VideoScheduleAttachment
  ) {
    event.preventDefault();
    event.stopPropagation();

    if (attachment.kind === "notes" && attachment.url) {
      if (/^https?:\/\//i.test(attachment.url)) {
        window.open(
          attachment.url,
          "_blank",
          "noopener,noreferrer"
        );
      } else {
        window.location.href = attachment.url;
      }
      return;
    }

    if (attachment.kind === "dpp" && attachment.testId) {
      const query = new URLSearchParams({
        batchId: apiBatchId,
        testId: attachment.testId,
      });

      router.push(
        `/study/tests/${encodeURIComponent(
          attachment.testId
        )}?${query.toString()}`,
        { scroll: false }
      );
    }
  }


  function openScheduleAttachmentUrl(url: string) {
    const href = firstText(url);
    if (!href || !viewStudyFile(href)) {
      setToast("File link not available yet.");
      window.setTimeout(() => setToast(""), 2600);
    }
  }

  function openScheduleAttachmentItem(
    item: ScheduleDetailAttachment,
    panel: ScheduleAttachmentPanelState
  ) {
    const kind = resolvedScheduleAttachmentKind(item);
    if (!item.url && !item.testId && !item.dppId) {
      setToast("Open this lecture in the authorized PW account to access the attachment.");
      window.setTimeout(() => setToast(""), 3000);
      return;
    }

    if (
      kind === "note" ||
      kind === "dpp_pdf" ||
      kind === "file"
    ) {
      if (!item.url) {
        setToast(
          kind === "note"
            ? "Notes PDF link not available."
            : kind === "dpp_pdf"
            ? "DPP PDF link not available."
            : "Attachment link not available."
        );
        window.setTimeout(() => setToast(""), 2600);
        return;
      }

      openScheduleAttachmentUrl(item.url);
      return;
    }

    if (kind === "dpp_test") {
      const testId = firstText(
        item.testId,
        item.dppId
      );

      if (!testId) {
        setToast("DPP/Test ID not available.");
        window.setTimeout(() => setToast(""), 2600);
        return;
      }

      const query = new URLSearchParams({
        batchId: panel.batchId,
        testId,
        exerciseId: firstText(
          item.dppId,
          testId
        ),
        batchScheduleId: panel.scheduleId,
      });

      query.set("source", "dpp");
      query.set("testSource", "BATCH_QUIZ");
      if (item.dppId) query.set("dppId", item.dppId);
      if (item.batchSubjectId || panel.subjectId) {
        query.set("batchSubjectId", item.batchSubjectId || panel.subjectId);
        query.set("subjectId", item.sourceSubjectId || panel.sourceSubjectId || panel.subjectId);
      }
      const chapterId = validAttachmentId(item.chapterId, panel.chapterId);
      if (chapterId) query.set("chapterId", chapterId);
      try { sessionStorage.setItem(`pwmax:clicked-assessment:v1:${encodeURIComponent(panel.batchId)}:${encodeURIComponent(testId)}`, String(Date.now())); } catch {}

      setAttachmentPanel(null);

      router.push(
        `/study/tests/${encodeURIComponent(
          testId
        )}?${query.toString()}`,
        { scroll: false }
      );
      return;
    }

    if (item.url) {
      openScheduleAttachmentUrl(item.url);
      return;
    }

    setToast("Attachment link not available yet.");
    window.setTimeout(() => setToast(""), 2600);
  }

  async function openClassAttachments(
    event: React.MouseEvent<HTMLButtonElement>,
    item: ClassItem
  ) {
    event.preventDefault();
    event.stopPropagation();
    if (isCancelledScheduleClass(item)) return;

    const raw: any = item.raw || {};
    const detail = raw?.data || raw?.schedule || raw?.scheduleDetails || raw?.raw || raw;
    const scheduleRowId = validAttachmentId(
      item.scheduleId, raw?.scheduleId, raw?.batchScheduleId,
      detail?.scheduleId, detail?.batchScheduleId, raw?._id, detail?._id
    );
    const batchId = validAttachmentId(apiBatchId);

    if (!batchId || !scheduleRowId) {
      setToast("Lecture ID is missing from the CDN schedule. Please retry the class list.");
      window.setTimeout(() => setToast(""), 2600);
      return;
    }

    const key = `${batchId}|${scheduleRowId}`;
    if (attachmentPanel?.key === key) {
      setAttachmentPanel(null);
      return;
    }

    setAttachmentPanel({
      key, lectureTitle: item.title, batchId, scheduleId: scheduleRowId,
      subjectId: "", chapterId: validAttachmentId(raw?.chapterId, raw?.tagId, raw?.batchTagId, raw?.chapter?._id, raw?.batchTag?._id, detail?.chapterId, detail?.tagId, detail?.batchTagId),
      sourceSubjectId: validAttachmentId(raw?.subjectId, raw?.subject?._id, detail?.subjectId, detail?.subject?._id),
      loading: true, items: [], error: "",
    });

    const controller = new AbortController();
    try {
      // Use only verified batch-details metadata from the same CDN and same batch.
      let subjectRows = vpsBatchMetadata.get(batchId)?.payload?.data?.subjects;
      let subjectId = attachmentSubjectId(item, subjectRows || []);
      if (!subjectId || (!subjectRows && !validAttachmentId(raw?.batchSubjectId, detail?.batchSubjectId))) {
        const details = await fetchJson(`/api/batch-details?batchId=${batchId}`, controller.signal);
        subjectRows = details?.data?.subjects;
        subjectId = attachmentSubjectId(item, subjectRows || []);
      }
      if (!subjectId) throw new Error("Subject ID is missing or ambiguous in CDN metadata. Please retry the class list.");

      // Use the same VPS schedule-details contract as the Study Page.
      // The helper validates resource scope and explicit publication grants;
      // metadata-only rows must not acquire PDF URLs or test IDs here.
      const payload = await readStudyVpsScheduleAttachments(batchId, subjectId, scheduleRowId, controller.signal);
      const seen = new Set<string>();
      const positive = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
      const items: ScheduleDetailAttachment[] = payload.items.flatMap((row: any, index: number) => {
        if (!["note", "dpp_pdf", "dpp_test"].includes(row.kind)) return [];
        const kind = row.kind as ScheduleDetailAttachment["kind"];
        const title = firstText(row.title, kind === "note" ? "Class Notes" : kind === "dpp_pdf" ? "DPP PDF" : "DPP Quiz");
        const url = row.url;
        const testId = row.testId;
        const dppId = row.dppId;
        const identity = kind + "|" + (url || testId || dppId || title.toLowerCase());
        if (seen.has(identity)) return [];
        seen.add(identity);
        return [{
          id: "attachment-" + index, kind, title, url, testId, dppId,
          chapterId: row.chapterId, batchSubjectId: row.batchSubjectId, sourceSubjectId: row.sourceSubjectId,
          totalQuestions: positive(row.totalQuestions), totalMarks: positive(row.totalMarks),
          durationMinutes: positive(row.durationMinutes),
        }];
      });

      setAttachmentPanel(current => current?.key === key ? {
        ...current, subjectId, loading: false, items,
        error: items.length ? "" : "No Notes PDF, DPP PDF or DPP Quiz is available for this class yet.",
      } : current);
    } catch (error: any) {
      setAttachmentPanel(current => current?.key === key ? {
        ...current, loading: false,
        error: firstText(error?.message, "Attachment metadata could not be loaded."),
      } : current);
    }
  }

  function openClass(item: ClassItem) {
    if (isCancelledScheduleClass(item)) return;
    const visual = scheduleVisual(item);
    const exactType = scheduleContentType(item);
    const status = classStatus(item);

    // Actual video / lecture / DPP video.
    if (visual.isVideo) {
      if (status === "upcoming") {
        setToast(
          upcomingClassCountdownMessage(item.startTime)
        );
        window.setTimeout(() => setToast(""), 4300);
        return;
      }

      const childId = item.scheduleId || item.id;
      if (![apiBatchId, childId, firstText(item.subjectId)].every(v => /^[0-9a-f]{24}$/.test(v))) {
        setToast("Lecture playback IDs are missing from CDN schedule.");
        window.setTimeout(() => setToast(""), 3000);
        return;
      }

      const raw: any = item.raw || {};
      const query = buildStudyWatchQuery({
        batchId: apiBatchId,
        subjectId: item.subjectId || "",
        childId,
        videoId: item.videoId || lectureVideoDetailsId(raw, raw?.data, raw?.raw),
        startTime: item.startTime,
        isLocked: lectureLockFlag(raw, raw?.data, raw?.raw, raw?.videoDetails),
      });

      router.push(
        `/watch?${query.toString()}`,
        { scroll: false }
      );
      return;
    }

    // Notes and DPP PDFs: Worker returns direct url/pdfUrl/fileUrl.
    if (
      exactType === "NOTES" ||
      exactType === "DPP_PDF" ||
      visual.kind === "notes"
    ) {
      const noteUrl = scheduleDirectUrl(item);

      if (noteUrl) {
        if (/^https?:\/\//i.test(noteUrl)) {
          window.open(
            noteUrl,
            "_blank",
            "noopener,noreferrer"
          );
        } else {
          window.location.href = noteUrl;
        }
        return;
      }
    }

    // DPP quiz / schedule test goes to the same test page used by Tests tab.
    if (
      exactType === "DPP_QUIZ" ||
      exactType === "TEST" ||
      exactType === "QUIZ" ||
      visual.kind === "test" ||
      visual.kind === "dpp"
    ) {
      const testId = scheduleTestId(item);

      if (testId) {
        const query = new URLSearchParams({
          batchId: apiBatchId,
          testId,
        });
        if (exactType === "DPP_QUIZ" || visual.kind === "dpp") {
          const raw: any = item.raw || {};
          const detail = raw?.data || raw?.schedule || raw?.scheduleDetails || raw?.raw || raw;
          const quiz = detail?.dppQuizDetails || raw?.dppQuizDetails || {};
          const dppId = validAttachmentId(raw?.dppId, detail?.dppId, quiz?.dppId, raw?.exerciseId, detail?.exerciseId, quiz?.exerciseId);
          const batchSubjectId = attachmentSubjectId(item, vpsBatchMetadata.get(apiBatchId)?.payload?.data?.subjects || []);
          const subjectId = validAttachmentId(raw?.subjectId, detail?.subjectId, raw?.subject?._id, detail?.subject?._id, item.subjectId, batchSubjectId);
          const chapterId = validAttachmentId(quiz?.chapterId, raw?.chapterId, raw?.tagId, raw?.batchTagId, detail?.chapterId, detail?.tagId, detail?.batchTagId, raw?.chapter?._id);
          const scheduleId = validAttachmentId(item.scheduleId, raw?.batchScheduleId, raw?.scheduleId, detail?.scheduleId);
          query.set("source", "dpp");
          query.set("testSource", "BATCH_QUIZ");
          if (dppId) { query.set("dppId", dppId); query.set("exerciseId", dppId); }
          if (batchSubjectId) query.set("batchSubjectId", batchSubjectId);
          if (subjectId) query.set("subjectId", subjectId);
          if (chapterId) query.set("chapterId", chapterId);
          if (scheduleId) query.set("batchScheduleId", scheduleId);
        }
        try { sessionStorage.setItem(`pwmax:clicked-assessment:v1:${encodeURIComponent(apiBatchId)}:${encodeURIComponent(testId)}`, String(Date.now())); } catch {}

        router.push(
          `/study/tests/${encodeURIComponent(testId)}?${query.toString()}`,
          { scroll: false }
        );
        return;
      }
    }

    // Any other API-provided direct resource link.
    const directUrl = scheduleDirectUrl(item);

    if (directUrl) {
      if (/^https?:\/\//i.test(directUrl)) {
        window.open(
          directUrl,
          "_blank",
          "noopener,noreferrer"
        );
      } else {
        window.location.href = directUrl;
      }
      return;
    }

    setToast(
      `${visual.label}: ${
        item.title || "Content"
      }`
    );
    window.setTimeout(() => setToast(""), 2200);
  }

  function openTest(item: TestItem) {
    const presentation = testPresentation(item);

    if (presentation.disabled) {
      setToast(
        presentation.message ||
        "This test is not available to start yet."
      );
      window.setTimeout(() => setToast(""), 3000);
      return;
    }

    const query = new URLSearchParams({
      batchId: apiBatchId,
      testId: item.id,
    });

    // This test button is an explicit user gesture; avoid a second START page
    // when the read-only GET needs the authenticated Start/Resume POST.
    try { sessionStorage.setItem(
      `pwmax:clicked-assessment:v1:${encodeURIComponent(apiBatchId)}:${encodeURIComponent(item.id)}`,
      String(Date.now())
    ); } catch {}
    router.push(
      `/study/tests/${encodeURIComponent(item.id)}?${query.toString()}`,
      { scroll: false }
    );
  }

  async function openSyllabus(item: TestItem) {
    syllabusController.current?.abort();
    const cached = syllabusCache.current[item.id];

    if (cached) {
      setSyllabusModal({
        open: true,
        testId: item.id,
        title: item.title,
        loading: false,
        html: cached,
        error: "",
      });
      return;
    }

    // Fast path: many PW test-list payloads already carry syllabus metadata.
    // Use it before making another API request.
    const raw: any = item.raw || {};
    const nested = raw?.test || raw?.testDetails || raw?.testData || raw?.data || {};
    const embeddedRaw = firstText(
      syllabusValue(raw?.syllabusHtml),
      syllabusValue(raw?.syllabus),
      syllabusValue(raw?.testSyllabus),
      syllabusValue(raw?.syllabusData),
      syllabusValue(nested?.syllabusHtml),
      syllabusValue(nested?.syllabus),
      syllabusValue(nested?.testSyllabus),
      syllabusValue(nested?.syllabusData)
    );
    const embeddedHtml = sanitizeDescription(embeddedRaw);
    if (embeddedHtml) {
      syllabusCache.current[item.id] = embeddedHtml;
      setSyllabusModal({
        open: true,
        testId: item.id,
        title: item.title,
        loading: false,
        html: embeddedHtml,
        error: "",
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
      html: "",
      error: "",
    });

    try {
      const startedAt = Date.now();

      const payload = await fetchJson(
        `/api/test-instructions?testId=${encodeURIComponent(item.id)}&batchId=${encodeURIComponent(apiBatchId)}`,
        controller.signal
      );

      const rawHtml = firstText(
        syllabusValue(payload?.syllabusHtml),
        syllabusValue(payload?.data?.syllabus),
        syllabusValue(payload?.data?.syllabusHtml),
        syllabusValue(payload?.instructionsHtml),
        syllabusValue(payload?.instructions),
        syllabusValue(payload?.instruction),
        syllabusValue(payload?.generalInstructions),
        syllabusValue(payload?.data?.instructions),
        syllabusValue(payload?.data?.instruction),
        syllabusValue(payload?.data?.generalInstructions),
        syllabusValue(payload?.data?.multiGeneralInstructions),
        syllabusValue(payload?.data?.multiTestInstructions),
        syllabusValue(typeof payload?.data === "string" ? payload.data : "")
      );
      const html = sanitizeDescription(rawHtml);

      // Empty/error responses are retryable. Cache only usable syllabus content
      // so reopening the modal can recover after a transient upstream failure.
      if (html) syllabusCache.current[item.id] = html;

      // Keep the visible loading acknowledgement long enough to be understood.
      const remaining = 420 - (Date.now() - startedAt);
      if (remaining > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, remaining));
      }

      if (controller.signal.aborted) return;

      setSyllabusModal({
        open: true,
        testId: item.id,
        title: item.title,
        loading: false,
        html,
        error: html ? "" : firstText(payload?.message, "Syllabus is not available for this test."),
      });
    } catch (error: any) {
      if (error?.name === "AbortError") return;
      setSyllabusModal({
        open: true,
        testId: item.id,
        title: item.title,
        loading: false,
        html: "",
        error: firstText(error?.message, "Unable to load the test syllabus."),
      });
    }
  }

  function closeSyllabus() {
    syllabusController.current?.abort();
    syllabusController.current = null;
    setSyllabusModal((current) => ({ ...current, open: false, loading: false }));
  }

  const testGroups = useMemo(() => {
    const labels: string[] = [];
    const seen = new Set<string>();

    for (const item of tests) {
      const label = testGroupLabel(item, batch.name);
      const key = label.toLowerCase();

      if (seen.has(key)) continue;
      seen.add(key);
      labels.push(label);
    }

    const rank = (label: string) => {
      if (/^aits(?:\s|$)/i.test(label)) return 0;
      if (/^milestone$/i.test(label)) return 1;
      if (/^other tests$/i.test(label)) return 2;
      return 3;
    };

    return labels.sort((a, b) => rank(a) - rank(b));
  }, [batch.name, tests]);

  const visibleTests = useMemo(() => {
    const selected =
      testGroup && testGroups.includes(testGroup)
        ? testGroup
        : testGroups[0] || "";

    if (!selected) return tests;

    return tests.filter(
      (item) => testGroupLabel(item, batch.name) === selected
    );
  }, [batch.name, testGroup, testGroups, tests]);

  useEffect(() => {
    if (!testGroups.length) {
      if (testGroup) setTestGroup("");
      return;
    }

    if (!testGroup || !testGroups.includes(testGroup)) {
      setTestGroup(testGroups[0]);
    }
  }, [testGroup, testGroups]);

  const activeState = loadStates[activeTab];

  function renderError() {
    if (!activeState.error || activeTab === "classes" || activeTab === "tests") return null;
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
        {embeddedFocus !== "subjects" ? (
        <section className="content-card">
          <h3 className="section-heading">Weekly Schedule</h3>
          {state.error || scheduleError ? (
            <div className="error-box" role="alert">
              <span>{state.error || scheduleError}</span>
              <button type="button" className="retry-btn" onClick={() => void loadTab("classes", true)}>
                <Icon name="retry" size={15} /> Retry
              </button>
            </div>
          ) : state.loading || !state.loaded ? (
            <div className="today-scroll">
              {Array.from({ length: 5 }).map((_, index) => (
                <div key={index} className="class-card class-card-skeleton">
                  <div className="skeleton class-skeleton-image" />
                  <div className="skeleton class-skeleton-meta" />
                  <div className="skeleton class-skeleton-title" />
                </div>
              ))}
            </div>
          ) : classes.length === 0 ? (
            <div className="empty-box">Classes not Scheduled yet</div>
          ) : (
            <div
              className="today-scroll"
              ref={todayScrollRef}
              role="region"
              aria-label="Weekly schedule. Drag or scroll horizontally to view more."
              tabIndex={0}
              onPointerDown={beginTodayScrollDrag}
              onPointerMove={moveTodayScrollDrag}
              onPointerUp={endTodayScrollDrag}
              onPointerCancel={endTodayScrollDrag}
              onPointerLeave={(event) => {
                if (todayScrollDragState.current.active) {
                  endTodayScrollDrag(event);
                }
              }}
              onClickCapture={blockClassClickAfterDrag}
            >
              {classes.map((item, index) => {
                const status = classStatus(item);
                const cancelled = status === "cancelled";
                const visual = scheduleVisual(item);
                const showAttachmentTrigger =
                  visual.isVideo;

                return (
                  <article
                    role="button"
                    tabIndex={cancelled ? -1 : 0}
                    aria-disabled={cancelled || undefined}
                    className={`class-card schedule-${visual.kind}${cancelled ? " class-card-cancelled" : ""}`}
                    key={`${item.id}-${index}`}
                    onClick={() => openClass(item)}
                    onKeyDown={(event) => {
                      const target = event.target as HTMLElement;

                      if (
                        target.closest(".class-attachment-btn, .attachment-trigger")
                      ) {
                        return;
                      }

                      if (
                        event.key === "Enter" ||
                        event.key === " "
                      ) {
                        event.preventDefault();
                        openClass(item);
                      }
                    }}
                  >
                    {showAttachmentTrigger ? (
                      <button
                        type="button"
                        className="attachment-trigger"
                        disabled={cancelled}
                        aria-label={`Attachments for ${item.title}`}
                        title={cancelled ? "Class cancelled" : "Attachments"}
                        onClick={(event) =>
                          void openClassAttachments(
                            event,
                            item
                          )
                        }
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m20.5 11.5-8.1 8.1a5 5 0 0 1-7.1-7.1l9-9a3.5 3.5 0 0 1 5 5l-9.1 9.1a2 2 0 0 1-2.8-2.8l8.4-8.4" />
                        </svg>
                      </button>
                    ) : null}

                    <div
                      className={`class-image ${
                        visual.isVideo
                          ? "class-image-video"
                          : "class-image-resource"
                      }`}
                    >
                      {visual.isVideo ? (
                        <>
                          {classTeacherImageSrc(item, apiBatchId) ? (
                            <img
                              src={classTeacherImageSrc(item, apiBatchId)}
                              alt={item.teacherName || "Teacher"}
                              loading={
                                index < 6 ? "eager" : "lazy"
                              }
                              decoding="async"
                              fetchPriority={
                                index < 6 ? "high" : "auto"
                              }
                              onError={(event) => {
                                const image = event.currentTarget;
                                const fallback = vpsMetadataImage(item.teacherImageUrl);
                                if (fallback && fallback !== image.src && image.dataset.fallbackUsed !== "1") {
                                  image.dataset.fallbackUsed = "1";
                                  image.src = fallback;
                                  return;
                                }
                                image.style.display = "none";
                              }}
                            />
                          ) : (
                            <span className="class-avatar">
                              {(item.teacherName || "PW")
                                .slice(0, 1)
                                .toUpperCase()}
                            </span>
                          )}

                          <span className="class-teacher">
                            {item.teacherName || "PW Faculty"}
                          </span>
                        </>
                      ) : (
                        <div
                          className={`schedule-resource-visual ${visual.kind}`}
                        >
                          <span className="schedule-resource-icon">
                            <Icon
                              name={visual.icon}
                              size={31}
                            />
                          </span>

                          <strong>{visual.label}</strong>
                        </div>
                      )}
                    </div>

                    <div className="class-body">
                      <div className="class-meta">
                        {visual.isVideo ? (
                          <>
                            <span className={`status ${status}`}>
                              {status.toUpperCase()}
                            </span>

                            {visual.label === "DPP VIDEO" ? (
                              <span className="schedule-mini-type dpp">
                                DPP
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <span
                            className={`status resource-status ${visual.kind}`}
                          >
                            {visual.label}
                          </span>
                        )}

                        {item.startTime ? (
                          <span className="class-time">
                            <Icon name="clock" size={12} />
                            {formatTime(item.startTime)}
                          </span>
                        ) : (
                          <span className="class-time resource-ready">
                            Available
                          </span>
                        )}
                      </div>

                      <div
                        className="class-title"
                        title={item.title}
                      >
                        {item.title}
                      </div>


                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
        ) : null}

        <section className="content-card">
          <h2 className="big-heading">Subjects</h2>
          {state.error ? (
            <div className="error-box" role="alert">
              <span>{state.error}</span>
              <button type="button" className="retry-btn" onClick={() => void loadTab("classes", true)}>
                <Icon name="retry" size={15} /> Retry
              </button>
            </div>
          ) : state.loading || !state.loaded ? (
            <div className="subjects-grid">
              {Array.from({ length: 10 }).map((_, index) => (
                <div className="subject-card subject-loading-card" key={index}>
                  <div className="skeleton subject-loading-icon" />
                  <div className="subject-loading-copy">
                    <div className="skeleton subject-loading-name" />
                    <div className="skeleton subject-loading-meta" />
                  </div>
                </div>
              ))}
            </div>
          ) : subjectsError ? (
            <div className="error-box" role="alert">
              <span>{subjectsError}</span>
              <button type="button" className="retry-btn" onClick={() => void loadTab("classes", true)}>
                <Icon name="retry" size={15} /> Retry
              </button>
            </div>
          ) : subjects.length === 0 ? (
            <div className="empty-box">Subjects are not available yet.</div>
          ) : (
            <div className="subjects-grid">
              {subjects.map((subject) => {
                const visual = subjectVisual(subject.name);

                return (
                  <button
                    type="button"
                    className="subject-card subject-card-link"
                    key={subject.id}
                    onClick={() => openSubject(subject)}
                    aria-label={`Open ${subject.name}`}
                  >
                    <span className={`subject-icon ${visual.tone}`}>
                      <SubjectFallbackIcon tone={visual.tone} />

                      {subject.imageUrl ? (
                        <img
                          className="subject-api-icon"
                          src={subject.imageUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          fetchPriority="low"
                          onError={(event) => {
                            event.currentTarget.remove();
                          }}
                        />
                      ) : null}
                    </span>

                    <div className="subject-copy">
                      <h4 title={subject.name}>{subject.name}</h4>
                      <p>
                        {subject.chapterCount
                          ? `${subject.chapterCount} Chapters`
                          : subject.teacherNames?.length
                            ? `${subject.teacherNames.length} Faculty`
                            : "Classes, notes and practice"}
                      </p>
                    </div>

                    <span className="subject-open-arrow" aria-hidden="true">
                      ›
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  function renderDescription() {
    const state = loadStates.description;
    const batchImage = firstText(batch.imageUrl, batch.image_url);
    const batchSubtitle = firstText(
      batch.exam,
      batch.subtitle,
      batch.shortDescription,
      "PW MAX Learning Batch"
    );

    return (
      <div className="description-layout">
        <section className="content-card simple-description-card">
          <h2 className="simple-description-title">This Batch Includes</h2>

          {state.loading ? (
            <div>
              {Array.from({ length: 8 }).map((_, index) => (
                <div
                  key={index}
                  className="skeleton skeleton-line"
                  style={{ width: `${96 - index * 5}%` }}
                />
              ))}
            </div>
          ) : descriptionHtml ? (
            <SafeHtml
              className="description-html"
              html={descriptionHtml}
            />
          ) : (
            <div className="empty-box">
              Batch description is not available yet.
            </div>
          )}
        </section>

        <aside className="batch-side-card">
          <div className="batch-side-image">
            {batchImage ? (
              <img
                src={batchImage}
                alt={batch.name || "Batch"}
                loading="eager"
                decoding="async"
                fetchPriority="high"
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            ) : (
              <div className="batch-side-image-fallback">
                <strong>{batch.name || "PW MAX"}</strong>
                <span>{batchSubtitle}</span>
              </div>
            )}
          </div>

          <div className="batch-side-body">
            <div className="batch-side-meta">
              <span className="batch-side-subtitle">{batchSubtitle}</span>
              <span className="batch-language">
                {batch.language || "Hinglish"}
              </span>
            </div>

            <div className={`batch-enroll-note ${enrolled ? "enrolled" : ""}`}>
              <span>{enrolled ? "✓" : "🎯"}</span>
              {enrolled
                ? "Added to My Batches"
                : "Enroll Now, To Ease Access"}
            </div>

            <button
              type="button"
              className={`batch-enroll-button ${enrolled ? "unenroll" : ""}`}
              onClick={toggleEnrollment}
            >
              {enrolled ? "UNENROLL" : "ENROLL NOW"}
              <span aria-hidden="true">▣</span>
            </button>
          </div>
        </aside>
      </div>
    );
  }

  function renderTests() {
    const state = loadStates.tests;
    const selectedGroup =
      testGroup && testGroups.includes(testGroup)
        ? testGroup
        : testGroups[0] || "";

    return (
      <div className="content-grid">
        <section className="content-card">
          <div className="tests-head">
            <span className="tests-title-icon">📝</span>
            <h2>Tests</h2>
          </div>

          {!state.loading && tests.length > 0 ? (
            <div className="test-filter-block">
              <span className="test-filter batch-name-filter">
                {batch.name || "Selected Batch"}
              </span>

              <div className="test-filters">
                {testGroups.map((label) => (
                  <button
                    type="button"
                    key={label}
                    className={`test-filter ${
                      selectedGroup === label ? "active" : ""
                    }`}
                    onClick={() => setTestGroup(label)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {state.error ? (
            <div className="error-box" role="alert">
              <span>{state.error}</span>
              <button type="button" className="retry-btn" onClick={() => void loadTab("tests", true)}>
                <Icon name="retry" size={15} /> Retry
              </button>
            </div>
          ) : state.loading || !state.loaded ? (
            <div className="tests-loading-wrap">
              <div className="test-loading-filter-row">
                <div className="skeleton test-loading-chip wide" />
                <div className="skeleton test-loading-chip" />
                <div className="skeleton test-loading-chip" />
              </div>

              <div className="tests-grid test-skeleton-grid">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div className="test-card test-card-skeleton" key={index}>
                    <div className="test-skeleton-top">
                      <div className="skeleton test-skeleton-title" />
                      <div className="skeleton test-skeleton-badge" />
                    </div>

                    <div className="test-skeleton-info">
                      <div className="skeleton test-skeleton-line line-1" />
                      <div className="skeleton test-skeleton-line line-2" />
                      <div className="skeleton test-skeleton-line line-3" />
                      <div className="skeleton test-skeleton-line line-4" />
                    </div>

                    <div className="test-skeleton-actions">
                      <div className="skeleton test-skeleton-button" />
                      <div className="skeleton test-skeleton-button" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : tests.length === 0 ? (
            <div className="empty-box">Tests are not available yet.</div>
          ) : visibleTests.length === 0 ? (
            <div className="empty-box">No tests in this section.</div>
          ) : (
            <div className="tests-grid">
              {visibleTests.map((item) => {
                const presentation = testPresentation(item);

                return (
                  <article className="test-card" key={item.id}>
                    <div className="test-card-top">
                      <h3>{item.title}</h3>
                      <span
                        className={`test-badge ${presentation.badgeClass}`}
                      >
                        {presentation.badgeText}
                      </span>
                    </div>

                    <div className="test-info">
                      <span>⌛ Duration: {item.durationMinutes || 0} mins</span>
                      <span>📄 Questions: {item.totalQuestions || 0}</span>
                      <span>🎯 Marks: {item.totalMarks || 0}</span>

                      {presentation.message ? (
                        <div className="test-api-message">
                          {presentation.message}
                        </div>
                      ) : null}

                      {item.startTime ? (
                        <span>
                          🗓 Starts: {formatDate(item.startTime)}{" "}
                          {formatTime(item.startTime)}
                        </span>
                      ) : null}
                    </div>

                    <div className="test-actions">
                      <button
                        className="test-action primary"
                        type="button"
                        disabled={presentation.disabled}
                        onClick={() => openTest(item)}
                      >
                        {presentation.actionText}
                      </button>

                      <button
                        className={`test-action secondary ${
                          syllabusModal.loading && syllabusModal.testId === item.id
                            ? "syllabus-button-loading"
                            : ""
                        }`}
                        type="button"
                        disabled={
                          syllabusModal.loading &&
                          syllabusModal.testId === item.id
                        }
                        onClick={() => openSyllabus(item)}
                      >
                        {syllabusModal.loading &&
                        syllabusModal.testId === item.id ? (
                          <>
                            <span className="button-mini-spinner" />
                            Loading...
                          </>
                        ) : (
                          "View Syllabus"
                        )}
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

    setAnnouncementLoadingMore(true);
    setAnnouncementLoadMoreError("");

    try {
      let requestedPage = Math.max(
        announcementPage + 1,
        announcementNextPage
      );

      let finalPage = requestedPage;
      let finalNextPage = requestedPage + 1;
      let hitEmptyPage = false;
      let newRows: Announcement[] = [];
      let repeatedOnly = false;

      // Each explicit click loads one older page; never fetch more on scroll.
      for (let attempt = 0; attempt < 1; attempt += 1) {
        const payload = await fetchJson(
          `/api/batch-announcements?batchId=${encodeURIComponent(
            apiBatchId
          )}&page=${requestedPage}&limit=80`,
          controller.signal,
          false
        );

        const rawRows = extractArray(payload, ["announcements"]);
        finalPage = requestedPage;
        finalNextPage = requestedPage + 1;

        if (rawRows.length === 0) {
          hitEmptyPage = true;
          repeatedOnly = false;
          break;
        }

        const rows = rawRows.map((row, index) =>
          normalizeAnnouncement(
            row,
            announcements.length + index
          )
        );

        const preview = mergeAnnouncements(announcements, rows);

        if (preview.added > 0) {
          newRows = rows;
          repeatedOnly = false;
          break;
        }

        // This page only repeated already-loaded announcements.
        // Keep walking back automatically.
        repeatedOnly = true;
        requestedPage += 1;
      }

      if (newRows.length > 0) {
        setAnnouncements((current) =>
          mergeAnnouncements(current, newRows).merged
        );
      }

      setAnnouncementPage(finalPage);
      setAnnouncementNextPage(finalNextPage);

      // No artificial 2-page limit. Only a real empty page ends history.
      setAnnouncementHasMore(!hitEmptyPage);

      if (!hitEmptyPage && repeatedOnly && newRows.length === 0) {
        setAnnouncementLoadMoreError(
          "Older pages repeated cached announcements. Click Load More to continue further back."
        );
      }
    } catch (error: any) {
      if (error?.name !== "AbortError") {
        setAnnouncementLoadMoreError(
          firstText(
            error?.message,
            "More announcements could not be loaded."
          )
        );

        // A temporary error must not permanently kill Load More.
        setAnnouncementHasMore(true);
      }
    } finally {
      if (
        announcementMoreController.current === controller
      ) {
        announcementMoreController.current = null;
      }

      setAnnouncementLoadingMore(false);
    }
  }


  function renderAnnouncements() {
    const state = loadStates.announcements;

    return (
      <section className="announcement-page">
        <header className="announcement-page-head">
          <button className="announcement-back" type="button" onClick={() => openTab("classes")}>
            ← Back to Batch
          </button>
          <h2>📢 Announcements</h2>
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
              const liveCopy =
                item.message ||
                announcementTopicFromRaw(item.raw) ||
                "";
              const messageHtml = announcementMessageHtml(liveCopy);
              const images = item.imageUrls || [];

              return (
                <article className="announcement-card" key={item.id}>
                  <div className="announcement-author">
                    <img
                      className="announcement-avatar"
                      src={announcementAvatarUrl(item)}
                      alt={item.authorName || "PW Team"}
                      onError={(event) => {
                        if (event.currentTarget.src !== LOGO_URL) {
                          event.currentTarget.src = LOGO_URL;
                        }
                      }}
                    />
                    <div className="announcement-author-copy">
                      <strong>{item.authorName || "PW Team"}</strong>
                      {announcementDateValue(item.createdAt) ? (
                        <span
                          className="announcement-date"
                          title={announcementDateTitle(item.createdAt)}
                        >
                          <Icon name="clock" size={10} />
                          <span>{formatAnnouncementDate(item.createdAt)}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>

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
                            loading={index < 6 ? "eager" : "lazy"}
                            decoding="async"
                            fetchPriority={index < 6 ? "high" : "auto"}
                            onError={(event) => {
                              event.currentTarget.parentElement?.remove();
                            }}
                          />
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {item.title &&
                  (!liveCopy ||
                    item.title.trim().toLowerCase() !==
                      liveCopy.trim().toLowerCase()) ? (
                    <h3 className="announcement-title">{item.title}</h3>
                  ) : null}

                  {messageHtml ? (
                    <SafeHtml
                      className="announcement-message"
                      html={messageHtml}
                    />
                  ) : null}
                </article>
              );
              })}
            </div>

            {(announcements.length > 0 || announcementLoadingMore || announcementLoadMoreError) ? (
              <div className="announcement-load-more-wrap">
                <span className="announcement-loaded-count">
                  {announcements.length} announcements loaded
                </span>
                {announcementLoadMoreError ? (
                  <div className="announcement-load-more-error">
                    {announcementLoadMoreError}
                  </div>
                ) : null}

                {announcementHasMore ? (
                  <button className="announcement-load-more" type="button"
                    disabled={announcementLoadingMore}
                    onClick={() => void loadMoreAnnouncements()}>
                    {announcementLoadingMore ? "Loading older announcements…" : "Load More"}
                  </button>
                ) : (
                  <span className="announcement-end-note">
                    No older announcements are available.
                  </span>
                )}
              </div>
            ) : null}
          </>
        )}
      </section>
    );
  }

  if (!routeId) {
    return (
      <div className="pw-page" data-pw-version="batch-detail-v40-real-study-attachments">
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
    <div className="pw-page" data-pw-version="batch-detail-v40-real-study-attachments">
      <style>{CSS}</style>
      <Sidebar open={sideOpen} close={() => setSideOpen(false)} />
      <div className="pw-main">
        <Header openMenu={() => setSideOpen(true)} />
        {toast ? <div className="toast">{toast}</div> : null}

        {attachmentPanel ? (
          <div
            className="attachment-overlay"
            onClick={() => setAttachmentPanel(null)}
          >
            <div
              className="attachment-panel"
              role="dialog"
              aria-modal="true"
              aria-label={`Attachments for ${attachmentPanel.lectureTitle}`}
              onClick={(event) =>
                event.stopPropagation()
              }
            >
              <div className="attachment-panel-head">
                <div className="attachment-head-main">
                  <span
                    className="attachment-head-icon"
                    aria-hidden="true"
                  >
                    📎
                  </span>
                  <div className="attachment-head-copy">
                    <b>Attachments</b>
                    <small
                      title={attachmentPanel.lectureTitle}
                    >
                      {attachmentPanel.lectureTitle}
                    </small>
                  </div>
                </div>

                <button
                  type="button"
                  className="attachment-close"
                  onClick={() =>
                    setAttachmentPanel(null)
                  }
                  aria-label="Close attachments"
                >
                  ×
                </button>
              </div>

              <div className="attachment-panel-body">
                {attachmentPanel.loading ? (
                  <div className="attachment-loading">
                    <span className="attachment-spinner" />
                    <span>Loading attachments…</span>
                  </div>
                ) : attachmentPanel.error ? (
                  <div className="attachment-empty">
                    {attachmentPanel.error}
                  </div>
                ) : attachmentPanel.items.length ? (
                  <div className="attachment-groups">
                    {(
                      [
                        "note",
                        "dpp_test",
                        "dpp_pdf",
                      ] as const
                    ).map((groupKind) => {
                      const groupItems =
                        attachmentPanel.items.filter(
                          (attachment) =>
                            resolvedScheduleAttachmentKind(
                              attachment
                            ) === groupKind
                        );

                      if (!groupItems.length) return null;

                      return (
                        <section
                          className={
                            `attachment-group ` +
                            `attachment-group-${groupKind}`
                          }
                          key={groupKind}
                        >
                          <div className="attachment-group-head">
                            <b>
                              {scheduleAttachmentGroupTitle(
                                groupKind
                              )}
                            </b>
                            <span aria-hidden="true">⌃</span>
                          </div>

                          <div className="attachment-group-list">
                            {groupItems.map(
                              (attachment) => {
                                const resolvedKind =
                                  resolvedScheduleAttachmentKind(
                                    attachment
                                  );

                                const isTest =
                                  resolvedKind ===
                                  "dpp_test";

                                return (
                                  <div
                                    className={`attachment-item attachment-item-${resolvedKind}`}
                                    key={attachment.id}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => openScheduleAttachmentItem(attachment, attachmentPanel)}
                                    onKeyDown={(event) => {
                                      if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                                        event.preventDefault();
                                        openScheduleAttachmentItem(attachment, attachmentPanel);
                                      }
                                    }}
                                  >
                                    <span className="attachment-item-icon">
                                      <ScheduleAttachmentIcon item={attachment} />
                                    </span>
                                    <span className="attachment-item-copy">
                                      <b title={attachment.title}>{attachment.title}</b>
                                      <small>{scheduleAttachmentKindLabel(attachment)}</small>
                                      {isTest && [attachment.totalQuestions, attachment.totalMarks, attachment.durationMinutes].some(Boolean) ? (
                                        <small>{[
                                          attachment.totalQuestions ? `${attachment.totalQuestions} questions` : "",
                                          attachment.totalMarks ? `${attachment.totalMarks} marks` : "",
                                          attachment.durationMinutes ? `${attachment.durationMinutes} min` : "",
                                        ].filter(Boolean).join(" · ")}</small>
                                      ) : null}
                                    </span>
                                    {isTest ? (
                                      <span className="batch-schedule-action-group" onClick={event => event.stopPropagation()}>
                                        <button type="button" className="attachment-start" aria-label={`Start ${attachment.title}`} title={attachment.testId || attachment.dppId ? "Start DPP Quiz" : "Quiz ID unavailable"} disabled={!attachment.testId && !attachment.dppId} onClick={() => openScheduleAttachmentItem(attachment, attachmentPanel)}>
                                          <i aria-hidden="true">→</i><small>Start</small>
                                        </button>
                                        {!attachment.testId && !attachment.dppId ? <a href="https://www.pw.live/" target="_blank" rel="noopener noreferrer">Open in PW</a> : null}
                                      </span>
                                    ) : (
                                      <span className="batch-schedule-action-group" onClick={event => event.stopPropagation()}>
                                        <span className="batch-schedule-pdf-actions">
                                          <button type="button" title="View PDF" aria-label={`View ${attachment.title}`} disabled={!attachment.url} onClick={() => openScheduleAttachmentItem(attachment, attachmentPanel)}>
                                            <StudyEyeIcon size={17} />
                                          </button>
                                          <button type="button" title="Download PDF" aria-label={`Download ${attachment.title}`} disabled={!attachment.url} onClick={() => {
                                            if (!attachment.url) return;
                                            const name = attachment.title.trim() || "PW-MAX-Notes";
                                            void downloadStudyFile(attachment.url, /\.pdf$/i.test(name) ? name : `${name}.pdf`, true).then(ok => {
                                              if (!ok) {
                                                setToast("PDF download failed. The file server may not allow browser downloads.");
                                                window.setTimeout(() => setToast(""), 3000);
                                              }
                                            });
                                          }}>
                                            <StudyDownloadIcon size={17} />
                                          </button>
                                        </span>
                                        {!attachment.url ? <a href="https://www.pw.live/" target="_blank" rel="noopener noreferrer">Open in PW</a> : null}
                                      </span>
                                    )}
                                  </div>
                                );
                              }
                            )}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                ) : (
                  <div className="attachment-empty">
                    Class Notes / attachment link was not returned by the API for this lecture.
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {syllabusModal.open ? (
          <div className="syllabus-overlay" onClick={closeSyllabus}>
            <section
              ref={syllabusDialogRef}
              className="syllabus-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="test-syllabus-title"
              tabIndex={-1}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="syllabus-head">
                <div>
                  <strong>Test Syllabus</strong>
                  <h3 id="test-syllabus-title">{syllabusModal.title}</h3>
                </div>
                <button
                  ref={syllabusCloseRef}
                  className="syllabus-close"
                  type="button"
                  aria-label="Close test syllabus"
                  onClick={closeSyllabus}
                >
                  ×
                </button>
              </header>
              <div className="syllabus-body">
                {syllabusModal.loading ? (
                  <div className="syllabus-loading syllabus-loading-visible">
                    <div className="syllabus-loading-head">
                      <span className="syllabus-spinner" />
                      <div>
                        <strong>Loading syllabus...</strong>
                        <span>Please wait a moment</span>
                      </div>
                    </div>

                    {Array.from({ length: 7 }).map((_, index) => (
                      <div
                        key={index}
                        className="skeleton skeleton-line"
                        style={{ width: `${96 - index * 6}%` }}
                      />
                    ))}
                  </div>
                ) : syllabusModal.html ? (
                  <SafeHtml className="description-html" html={syllabusModal.html} />
                ) : (
                  <div className="empty-box" role="alert">
                    <span>{syllabusModal.error || "Syllabus is not available for this test."}</span>
                    <button
                      className="retry-btn"
                      type="button"
                      onClick={() => {
                        const test = tests.find((item) => item.id === syllabusModal.testId);
                        if (test) void openSyllabus(test);
                      }}
                    >
                      Retry syllabus
                    </button>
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
                      {batchMetaLoading && !batch.name
                        ? "Loading batch..."
                        : batch.name || "Selected Batch"}
                    </h1>
                    <p>
                      {batch.exam ||
                        batch.subtitle ||
                        batch.language ||
                        (batchMetaError
                          ? batchMetaError
                          : "PW MAX Learning Batch")}
                    </p>
                  </div>
                </div>

                <div className="batch-tabs-row">
                  <div className="batch-tabs">
                    {embeddedFocus ? (
                      <span className="batch-focus-pill">{embeddedFocus === "tests" ? "📝 All Tests" : "📚 Subjects"}</span>
                    ) : (
                      <>
                        <button className={activeTab === "description" ? "batch-tab active" : "batch-tab"} onClick={() => openTab("description")}>📘 Description</button>
                        <button className={activeTab === "classes" ? "batch-tab active" : "batch-tab"} onClick={() => openTab("classes")}>🎁 All Classes</button>
                        <button className={activeTab === "tests" ? "batch-tab active" : "batch-tab"} onClick={() => openTab("tests")}>📝 Tests</button>
                        <button
                          type="button"
                          className="batch-tab batch-tab-disabled"
                          disabled
                          aria-disabled="true"
                          title="Infinity Learning is temporarily unavailable"
                        >
                          ♾️ Infinity Learning
                        </button>
                      </>
                    )}
                  </div>

                  <div className="batch-actions">
                    <button className="outline-btn" onClick={shareBatch}><Icon name="share" size={15} /> Share Batch</button>
                    <button
                      className="outline-btn announcement-action-btn"
                      onClick={openAnnouncementsTab}
                    >
                      <span className="announcement-bell-wrap">
                        <Icon name="bell" size={15} />
                        {announcementUnread > 0 ? (
                          <span
                            className="announcement-unread-badge"
                            aria-label={`${announcementUnread} new announcement${announcementUnread === 1 ? "" : "s"}`}
                          >
                            {announcementUnread > 9
                              ? "9+"
                              : announcementUnread}
                          </span>
                        ) : null}
                      </span>
                      Announcement
                    </button>
                  </div>
                </div>
              </section>

              {renderError()}
              {activeTab === "classes" ? renderClasses() : null}
              {activeTab === "description" ? renderDescription() : null}
              {activeTab === "tests" ? renderTests() : null}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
