"use client";

import { buildStudyWatchQuery, lectureVideoDetailsId, lectureLockFlag } from "../../../../../../../lib/study-watch-url";

import Link from "next/link";
import StudySidebar from "../../../../../../../components/StudySidebar";
import { StudyEyeIcon, StudyDownloadIcon, downloadStudyFile, viewStudyFile } from "../../../../../../../components/StudyFileActions";
import { markAssessmentClick } from "../../../../../../../lib/assessment-launch-intent";
import { firstYoutubeSource } from "../../../../../../../lib/watch-youtube-source.mjs";
import { youtubeEmbedUrl } from "../../../../../../../lib/youtube-embed.mjs";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type TabKey = "LECTURES" | "NOTES" | "DPP_QUIZ" | "DPP_PDF" | "DPP_VIDEOS";
type ContentItem = Record<string, any>;
type TabState = {
  items: ContentItem[];
  loading: boolean;
  loaded: boolean;
  loadingMore: boolean;
  error: string;
  page: number;
  hasMore: boolean;
};

type Params = Record<string, string | string[]>;

const LOGO_URL = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev/logos/logo.png";
const THEME_KEY = "pwmax:theme";
const LEGACY_THEME_KEY = "pwmax_theme";
const TAB_CACHE_RETENTION_MS = 6 * 60 * 60 * 1000;
const TAB_CACHE_REVALIDATE_MS = 6 * 60 * 60 * 1000;
const CACHE_PREFIX = "pwmax_topic_tab_v8_vps_contract";
// VPS topic API: chapter IDs are tagId for contents and chapterId for quizzes.
const PUBLIC_API_BASE = "https://api-v2.pwmax.live";
const DPP_META_CACHE_PREFIX = "pwmax_dpp_meta_v1";
const DPP_META_CACHE_TTL = 90 * 24 * 60 * 60 * 1000;

const TABS: { key: TabKey; label: string }[] = [
  { key: "LECTURES", label: "Lectures" },
  { key: "NOTES", label: "Notes" },
  { key: "DPP_QUIZ", label: "DPP Quiz" },
  { key: "DPP_PDF", label: "DPP PDF" },
  { key: "DPP_VIDEOS", label: "DPP Video" },
];

function firstText(...values: any[]) {
  for (const value of values) {
    if (value === 0) return "0";
    if (value == null) continue;
    if (typeof value === "string" || typeof value === "number") {
      const text = String(value).trim();
      if (text) return text;
    } else if (typeof value === "object") {
      const text = String(value?.name ?? value?.title ?? value?.label ?? "").trim();
      if (text) return text;
    }
  }
  return "";
}

function param(params: Params, key: string) {
  const value = params?.[key];
  return Array.isArray(value) ? value[0] || "" : String(value || "");
}

function prettySlug(value: string) {
  try {
    return decodeURIComponent(value)
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (match) => match.toUpperCase());
  } catch {
    return value;
  }
}

function initialTabState(): TabState {
  return {
    items: [],
    loading: false,
    loaded: false,
    loadingMore: false,
    error: "",
    page: 0,
    hasMore: false,
  };
}

function initialStates(): Record<TabKey, TabState> {
  return {
    LECTURES: initialTabState(),
    NOTES: initialTabState(),
    DPP_QUIZ: initialTabState(),
    DPP_PDF: initialTabState(),
    DPP_VIDEOS: initialTabState(),
  };
}

function cacheKey(identity: string, tab: TabKey) {
  return `${CACHE_PREFIX}:${identity}:${tab}`;
}

type TabCacheRow = {
  at: number;
  checkedAt: number;
  data: TabState;
};

function readTabCache(_key: string): TabCacheRow | null {
  // API tab payloads are intentionally not stored in localStorage.
  return null;
}

function writeTabCache(
  _key: string,
  _data: TabState,
  _options?: { preserveAt?: number; checkedAt?: number }
) {
  // Native HTTP ETag/CDN cache is the single freshness source.
}

function tabCacheNeedsRevalidation(_row: TabCacheRow | null) {
  return true;
}

function contentIdentity(item: ContentItem, index = 0) {
  return firstText(
    item?.id,
    item?._id,
    item?.testId,
    item?.dppTestId,
    item?.exerciseId,
    item?.scheduleId,
    item?.batchScheduleId,
    item?.url,
    item?.pdfUrl,
    item?.fileUrl,
    `${item?.title || item?.topic || "item"}|${item?.date || item?.startTime || index}`
  );
}

function mergeLatestWithCached(
  incoming: ContentItem[],
  cached: ContentItem[]
) {
  const seen = new Set<string>();
  const merged: ContentItem[] = [];

  // Latest API rows first, then keep every old cached row behind them.
  for (const item of [...incoming, ...cached]) {
    const key = contentIdentity(item, merged.length);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    merged.push(item);
  }

  return merged;
}

type DppMeta = { questions: number; marks: number };

function dppMetaKey(testId: string) {
  return `${DPP_META_CACHE_PREFIX}:${testId}`;
}

function readDppMeta(testId: string): DppMeta | null {
  if (typeof window === "undefined" || !testId) return null;
  try {
    const raw = localStorage.getItem(dppMetaKey(testId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - Number(parsed.at || 0) > DPP_META_CACHE_TTL) return null;
    return {
      questions: Math.max(0, Number(parsed?.data?.questions || 0)),
      marks: Math.max(0, Number(parsed?.data?.marks || 0)),
    };
  } catch {
    return null;
  }
}

function writeDppMeta(testId: string, data: DppMeta) {
  if (typeof window === "undefined" || !testId) return;
  try {
    localStorage.setItem(dppMetaKey(testId), JSON.stringify({ at: Date.now(), data }));
  } catch {}
}

function numericValue(value: any) {
  if (Array.isArray(value)) return value.length;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

function directDppStats(value: any): DppMeta {
  if (!value || typeof value !== "object") return { questions: 0, marks: 0 };
  const questionCandidates = [
    value?.totalQuestions, value?.totalQuestion, value?.questionCount, value?.questionsCount,
    value?.numberOfQuestions, value?.noOfQuestions, value?.questions, value?.questionIds,
  ];
  const markCandidates = [
    value?.totalMarks, value?.totalMark, value?.maxMarks, value?.maximumMarks,
    value?.marks, value?.maximumScore, value?.totalScore,
  ];
  let questions = 0;
  let marks = 0;
  for (const candidate of questionCandidates) {
    const number = numericValue(candidate);
    if (number > 0) { questions = number; break; }
  }
  for (const candidate of markCandidates) {
    const number = numericValue(candidate);
    if (number > 0) { marks = number; break; }
  }
  return { questions, marks };
}

function extractDppStats(payload: any): DppMeta {
  const preferred = [
    payload?.data, payload?.data?.test, payload?.data?.testDetails, payload?.test, payload?.testDetails, payload,
  ].filter(Boolean);

  let questions = 0;
  let marks = 0;
  for (const value of preferred) {
    const stats = directDppStats(value);
    if (!questions && stats.questions) questions = stats.questions;
    if (!marks && stats.marks) marks = stats.marks;
    if (questions && marks) return { questions, marks };
  }

  const queue = preferred.map((value) => ({ value, depth: 0 }));
  const seen = new Set<any>();
  while (queue.length && (!questions || !marks)) {
    const current = queue.shift();
    const value = current?.value;
    const depth = Number(current?.depth || 0);
    if (!value || typeof value !== "object" || seen.has(value) || depth > 4) continue;
    seen.add(value);

    const stats = directDppStats(value);
    if (!questions && stats.questions) questions = stats.questions;
    if (!marks && stats.marks) marks = stats.marks;

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push({ value: child, depth: depth + 1 });
    }
  }

  return { questions, marks };
}

function readTopicNameFromSubjectCache(topicId: string, batchId: string) {
  if (typeof window === "undefined" || !topicId || !batchId) return "";

  const stores: Storage[] = [localStorage, sessionStorage];

  try {
    for (const store of stores) {
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index) || "";

        if (
          (!key.startsWith("pwmax_subject_") &&
            !key.startsWith("pwmax:study:")) ||
          !key.includes(batchId)
        ) {
          continue;
        }

        const raw = store.getItem(key);
        if (!raw) continue;

        const parsed = JSON.parse(raw);
        const data = parsed?.data;
        const pools = [
          data?.topics,
          data?.materials,
          data?.items,
          data,
        ];

        for (const pool of pools) {
          if (!Array.isArray(pool)) continue;

          const match = pool.find(
            (item: any) =>
              firstText(
                item?.id,
                item?._id,
                item?.tagId,
                item?.topicId
              ) === topicId
          );

          const title = firstText(
            match?.title,
            match?.name,
            match?.topic,
            match?.chapterName,
            match?.tagName
          );

          if (title) return title;
        }
      }
    }
  } catch {}

  return "";
}

function applyTheme(theme: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(THEME_KEY, theme);
  const resolved =
    theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;
  document.documentElement.setAttribute("data-pw-theme", resolved);
  document.documentElement.setAttribute("data-theme", resolved);
}

function getThemeIcon(theme: string) {
  if (theme === "light") return "☼";
  if (theme === "dark") return "☾";
  return "◐";
}

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (name === "study") return <svg {...common}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5A2.5 2.5 0 0 1 20 21.5z"/></svg>;
  if (name === "batches") return <svg {...common}><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>;
  if (name === "my") return <svg {...common}><path d="m3 8 9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/></svg>;
  if (name === "telegram") return <svg {...common}><path d="M22 2 9.5 14.5"/><path d="m22 2-7 20-5.5-7.5L2 9z"/></svg>;
  if (name === "heart") return <svg {...common}><path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z"/></svg>;
  if (name === "test") return <svg {...common}><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3.5h6M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9h2M14 15h2"/></svg>;
  if (name === "cap") return <svg {...common}><path d="m3 8 9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/><path d="M21 8v6"/></svg>;
  if (name === "download") return <svg {...common}><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>;
  if (name === "file") return <svg {...common}><path d="M6 2h8l4 4v16H6z"/><path d="M14 2v5h5M9 12h6M9 16h6"/></svg>;
  if (name === "play") return <svg {...common}><path d="m9 7 8 5-8 5z"/></svg>;
  if (name === "chart") return <svg {...common}><path d="M4 20V9M10 20V4M16 20v-7M3 20h18"/></svg>;
  if (name === "clock") return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>;
  return <svg {...common}><path d="M4 5h16v14H4z"/><circle cx="9" cy="11" r="2"/><path d="M6.5 16c.8-2 4.2-2 5 0M14 9h3M14 13h3"/></svg>;
}

function Sidebar({ open, close }: { open: boolean; close: () => void }) {
  return <StudySidebar open={open} onClose={close} />;
}

function Shell({ children, onBack }: { children: ReactNode; onBack: () => void }) {
  const [menu, setMenu] = useState(false);
  const [online, setOnline] = useState(true);
  const [theme, setTheme] = useState("system");
  const [themeMenu, setThemeMenu] = useState(false);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY) || "system";
    setTheme(saved);
    applyTheme(saved);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      const current = localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY) || "system";
      if (current === "system") applyTheme("system");
    };
    media.addEventListener?.("change", sync);
    return () => media.removeEventListener?.("change", sync);
  }, []);

  function chooseTheme(next: string) {
    setTheme(next);
    localStorage.setItem(THEME_KEY, next);
    localStorage.setItem(LEGACY_THEME_KEY, next);
    applyTheme(next);
    setThemeMenu(false);
  }

  return (
    <div className="app" onClick={() => setThemeMenu(false)}>
      <Sidebar open={menu} close={() => setMenu(false)} />
      <div className="main">
        <header className="top">
          <div className="top-left">
            <button className="hamb" onClick={(event) => { event.stopPropagation(); setMenu(true); }} aria-label="Open menu">☰</button>
            <button className="back" onClick={onBack}><span className="back-arrow">‹</span><span>Back</span></button>
          </div>
          <div className="right" onClick={(event) => event.stopPropagation()}>
            <div className="theme-wrap">
              <button className="theme" onClick={() => setThemeMenu((value) => !value)} aria-label="Theme">{getThemeIcon(theme)}</button>
              {themeMenu ? (
                <div className="theme-menu">
                  <button className={theme === "light" ? "selected" : ""} onClick={() => chooseTheme("light")}>☼ <span>Light</span></button>
                  <button className={theme === "dark" ? "selected" : ""} onClick={() => chooseTheme("dark")}>☾ <span>Dark</span></button>
                  <button className={theme === "system" ? "selected" : ""} onClick={() => chooseTheme("system")}>◐ <span>System</span></button>
                </div>
              ) : null}
            </div>
            <span className={`online ${online ? "" : "off"}`}><i /><span className="online-text">{online ? "Online" : "Offline"}</span></span>
            <span className="user-name">PW MAX</span>
            <span className="avatar">PM</span>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

function formatDate(value: any) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function formatDuration(value: any) {
  if (value == null || value === "") return "";
  if (typeof value === "string" && value.includes(":")) return value;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return String(value || "");
  const seconds = number > 100000 ? Math.round(number / 1000) : Math.round(number);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return hours > 0
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

// Accept both the legacy normalized items and the VPS nested schedule rows.
function topicRecords(item: any): any[] {
  const raw = item?.raw?.wrapper || item?.raw || item;
  const data = raw?.data || raw?.schedule || raw?.scheduleDetails || raw;
  const row = item?.raw?.row || data;
  return [item, data, raw, row].filter(value => value && typeof value === "object");
}

function topicIdValue(...values: any[]): string {
  for (const value of values) {
    const id = typeof value === "string" ? value : value?._id || value?.id;
    if (typeof id === "string" && /^[a-f0-9]{24}$/i.test(id.trim())) return id.trim();
  }
  return "";
}

function topicResourceUrl(value: any, inheritedBase = "", depth = 0): string {
  if (!value || depth > 5) return "";
  if (typeof value === "string") {
    const input = value.trim();
    if (!input) return "";
    try {
      const candidate = input.startsWith("//") ? "https:" + input
        : /^https?:\/\//i.test(input) ? input
        : /^static\.pw\.live\//i.test(input) ? "https://" + input
        : /^https?:\/\//i.test(inheritedBase) && !/^[a-z][a-z0-9+.-]*:/i.test(input)
          ? inheritedBase.replace(/\/+$/, "") + "/" + input.replace(/^\/+/, "") : "";
      if (!candidate) return "";
      const parsed = new URL(candidate);
      return /^https?:$/.test(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href : "";
    } catch { return ""; }
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const url = topicResourceUrl(entry, inheritedBase, depth + 1);
      if (url) return url;
    }
    return "";
  }
  if (typeof value !== "object") return "";
  const base = firstText(value.baseUrl, value.base_url, value.fileBaseUrl, value.file_base_url, inheritedBase);
  for (const field of ["pdfUrl", "pdf_url", "fileUrl", "file_url", "downloadUrl", "download_url", "url", "link", "src", "imageUrl", "key", "path", "fileKey", "filePath", "attachment", "file", "fileId", "attachmentIds", "attachments", "files"]) {
    const url = topicResourceUrl(value[field], base, depth + 1);
    if (url) return url;
  }
  return "";
}

function normalizeTopicItems(rows: ContentItem[], tab: TabKey, subjectFallback: string): ContentItem[] {
  return rows.flatMap<ContentItem>(item => {
    if (!item || typeof item !== "object") return [];
    const records = topicRecords(item);
    const video = records.flatMap(r => [r.videoDetails, r.lectureDetails, r.dppVideoDetails]).find(v => v && typeof v === "object") || {};
    const note = records.flatMap(r => [r.notesDetails, r.noteDetails, r.dppPdfDetails, r.dppPDFDetails]).find(v => v && typeof v === "object") || {};
    const quiz = records.flatMap(r => [r.dppQuizDetails, r.testDetails, r.test]).find(v => v && typeof v === "object") || {};
    const isDocument = tab === "NOTES" || tab === "DPP_PDF";
    const detail = tab === "DPP_QUIZ" ? quiz : isDocument ? note : video;
    const scopes = [detail, ...records];
    const pick = (...keys: string[]) => firstText(...scopes.flatMap(r => keys.map(k => r?.[k])));
    const subjectId = topicIdValue(...records.flatMap(r => [r.batchSubjectId, r.subjectId]), detail.batchSubjectId, detail.subjectId, subjectFallback);
    const title = firstText(item.title, detail.topic, detail.title, detail.name, detail.test?.name, detail.videoDetails?.name, pick("topic", "title", "name", "noteTitle", "testName"));
    const date = pick("date", "startTime", "scheduledAt", "createdAt");
    const base = { ...item, title, subjectId, date };
    if (isDocument) {
      const documents: { title: string; url: string; id: string }[] = [];
      const seen = new Set<string>();
      const add = (file: any, label: string, inheritedBase = "") => {
        const url = topicResourceUrl(file, inheritedBase);
        if (!url || seen.has(url) || /\.(?:png|jpe?g|gif|webp|svg|mp4|m3u8)(?:[?#]|$)/i.test(url)) return;
        seen.add(url);
        documents.push({ title: firstText(file?.title, label, file?.name, title), url, id: firstText(file?._id, file?.id, url) });
      };
      // Only declared document/attachment fields, never arbitrary links in the row.
      for (const r of scopes) {
        for (const hw of Array.isArray(r.homeworkIds) ? r.homeworkIds : []) {
          const label = firstText(hw?.topic, hw?.title, hw?.name, title);
          for (const att of Array.isArray(hw?.attachmentIds) ? hw.attachmentIds : []) {
            add(att, label, "https://static.pw.live/");
          }
        }
        for (const field of ["attachmentIds", "attachments", "files", "fileIds", "file", "attachment", "fileId", "pdf", "note", "document"]) {
          const values = Array.isArray(r[field]) ? r[field] : [r[field]];
          for (const file of values) add(file, title, firstText(r.baseUrl, r.base_url));
        }
        for (const field of ["pdfUrl", "pdf_url", "noteUrl", "fileUrl", "file_url", "downloadUrl", "download_url", "documentUrl", "attachmentUrl", "url"]) {
          add(r[field], title, firstText(r.baseUrl, r.base_url));
        }
        if (r.baseUrl && r.key) add({ baseUrl: r.baseUrl, key: r.key }, title);
      }
      return documents.length ? documents.map(doc => ({ ...base, id: doc.id, title: doc.title, url: doc.url, pdfUrl: doc.url })) : [base];
    }
    if (tab === "DPP_QUIZ") {
      const test = quiz.test || quiz.testDetails || {};
      const mapping = quiz.testStudentMapping || item.testStudentMapping || {};
      return [{
        ...base,
        title: firstText(item.title, test.name, test.title, title),
        testId: topicIdValue(item.testId, item.dppTestId, item.raw?.resolved?.testId, quiz.testId, test, item.test, quiz, item._id, item.id),
        exerciseId: topicIdValue(item.exerciseId, item.raw?.resolved?.exerciseId, quiz.exerciseId),
        // The DPP list supplies contentId (exercise), distinct from test._id and scheduleId.
        dppId: topicIdValue(item.dppId, item.raw?.resolved?.dppId, quiz.dppId, quiz.contentId, ...records.flatMap(r => [r.dppId, r.dppQuizDetails?.contentId]), item.exerciseId, quiz.exerciseId),
        batchSubjectId: topicIdValue(item.batchSubjectId, item.raw?.resolved?.batchSubjectId, quiz.batchSubjectId, ...records.map(r => r.batchSubjectId), subjectFallback),
        sourceSubjectId: topicIdValue(item.sourceSubjectId, item.raw?.resolved?.subjectId, quiz.subjectId, ...records.map(r => r.subjectId), subjectId),
        chapterId: topicIdValue(item.chapterId, quiz.chapterId, ...records.map(r => r.chapterId), ...records.map(r => r.tagId)),
        mappingId: topicIdValue(item.mappingId, item.testStudentMappingId, item.raw?.resolved?.mappingId, mapping),
        batchScheduleId: topicIdValue(item.batchScheduleId, item.scheduleId, item.raw?.resolved?.batchScheduleId, quiz.scheduleId, quiz.batchScheduleId),
        cohortId: topicIdValue(item.cohortId, item.raw?.resolved?.cohortId, quiz.cohortId),
        tag: firstText(item.tag, item.raw?.resolved?.tag, quiz.tag),
        testActivityStatus: firstText(item.testActivityStatus, item.raw?.resolved?.testActivityStatus, mapping.testActivityStatus, quiz.testActivityStatus),
      }];
    }
    let imageUrl = "";
    for (const r of [item, video, video.videoDetails, ...records].filter(Boolean)) {
      for (const field of ["scheduleImageUrl", "thumbnailUrl", "imageUrl", "thumbnail", "banner", "bannerUrl", "image", "thumbnailImage", "thumbnailImageId", "imageId", "poster"]) {
        imageUrl = topicResourceUrl(r[field], firstText(r.baseUrl, r.base_url));
        if (imageUrl) break;
      }
      if (imageUrl) break;
    }
    const scheduleId = topicIdValue(...records.flatMap(r => [r.scheduleId, r.batchScheduleId]), video.scheduleId, video.batchScheduleId, ...records.flatMap(r => [r.childId, r._id, r.id]));
    return [{
      ...base,
      scheduleId,
      videoId: lectureVideoDetailsId(...records, video),
      startTime: pick("startTime", "date", "scheduledAt"),
      imageUrl,
      duration: pick("duration", "videoDuration") || video.videoDetails?.duration,
      teacherName: firstText(pick("teacherName", "facultyName"), video.teacher, video.faculty, item.teacher, item.faculty),
      isLocked: lectureLockFlag(...records, video, video.videoDetails),
    }];
  });
}

function itemUrl(item: ContentItem) {
  return topicResourceUrl(item?.pdfUrl) || topicResourceUrl(item?.url) || topicResourceUrl(item?.fileUrl) || topicResourceUrl(item?.downloadUrl);
}

function rawLectureData(item: ContentItem) {
  const raw = item?.raw?.wrapper || item?.raw || {};
  const data = raw?.data || raw || {};
  return { raw, data };
}

function scheduleIdForLecture(item: ContentItem) {
  const { raw, data } = rawLectureData(item);
  return firstText(
    item?.scheduleId,
    item?.batchScheduleId,
    data?.scheduleId,
    data?.batchScheduleId,
    raw?.scheduleId,
    raw?.batchScheduleId,
    data?._id,
    raw?._id,
    item?.childId,
    item?.id,
    item?._id
  );
}

function subjectIdForItem(item: ContentItem, fallback = "") {
  const { raw, data } = rawLectureData(item);
  return firstText(item?.subjectId, data?.subjectId, data?.batchSubjectId, raw?.subjectId, fallback);
}

function deriveTopicTitle(items: ContentItem[]) {
  for (const item of items) {
    const { raw, data } = rawLectureData(item);
    const title = firstText(
      item?.chapterName,
      item?.tagName,
      data?.chapterName,
      data?.tagName,
      data?.chapter?.name,
      data?.batchTag?.name,
      raw?.chapterName,
      raw?.tagName,
      raw?.chapter?.name,
      raw?.batchTag?.name
    );
    if (title) return title;
  }
  return "";
}

function filenameFrom(title: string, url: string, fallback: string) {
  const safeTitle = String(title || fallback).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  let extension = "pdf";
  try {
    const path = new URL(url).pathname;
    const match = path.match(/\.([a-z0-9]{2,6})$/i);
    if (match) extension = match[1];
  } catch {}
  return `${safeTitle || fallback}.${extension}`;
}

export default function TopicPage() {
  const router = useRouter();
  const params = useParams<Params>();
  const searchParams = useSearchParams();

  const routeBatchId = param(params, "batchId");
  const subjectSlug = param(params, "subjectSlug");
  const topicId = param(params, "topicId");

  const queryBatchId = firstText(searchParams.get("batchId"));
  const queryRouteBatchId = firstText(searchParams.get("routeBatchId"));
  const apiBatchId = useMemo(() => {
    if (!routeBatchId) return "";
    // Query batch IDs are valid only when explicitly scoped to this route.
    // This prevents client navigation from reusing Batch 1 API/cache data in Batch 2.
    if (queryRouteBatchId === routeBatchId) {
      return firstText(queryBatchId, routeBatchId);
    }
    return routeBatchId;
  }, [queryBatchId, queryRouteBatchId, routeBatchId]);
  const querySubjectId = firstText(searchParams.get("subjectId"), searchParams.get("batchSubjectId"));
  const isStudyMaterial = searchParams.get("topicCategory")==="STUDY_MATERIAL";

  // Direct API mode: topic visits must not trigger lifetime R2 archive writes.
  const explicitTopicName = firstText(searchParams.get("topicName"), searchParams.get("chapterName"), searchParams.get("tagName"));
  const requestedInitialTab=firstText(searchParams.get("initialTab"));
  const initialTab:TabKey=TABS.some((item)=>item.key===requestedInitialTab)
    ? requestedInitialTab as TabKey
    : "LECTURES";

  const identity = useMemo(
    () => [routeBatchId, apiBatchId, querySubjectId || subjectSlug, topicId].filter(Boolean).join("|"),
    [routeBatchId, apiBatchId, querySubjectId, subjectSlug, topicId]
  );

  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);
  const [states, setStates] = useState<Record<TabKey, TabState>>(initialStates);
  const [topicName, setTopicName] = useState(explicitTopicName);
  const [toast, setToast] = useState("");
  const controllers = useRef<Partial<Record<TabKey, AbortController>>>({});

  const pageTitle = topicName || (topicId && !/^[a-f0-9]{18,32}$/i.test(topicId) ? prettySlug(topicId) : "Topic Content");

  const patchTab = useCallback((tab: TabKey, patch: Partial<TabState>) => {
    setStates((current) => ({ ...current, [tab]: { ...current[tab], ...patch } }));
  }, []);

  const enrichDppStats = useCallback(async (items: ContentItem[]) => {
    const missing = items.filter((item) => {
      const testId = firstText(item?.testId, item?.dppTestId, item?.id, item?._id, item?.exerciseId);
      return testId && (Number(item?.totalQuestions || 0) <= 0 || Number(item?.totalMarks || 0) <= 0);
    });
    if (!missing.length) return;

    const resolved = new Map<string, DppMeta>();
    const networkQueue: ContentItem[] = [];

    for (const item of missing) {
      const testId = firstText(item?.testId, item?.dppTestId, item?.id, item?._id, item?.exerciseId);
      const local = extractDppStats(item?.raw || item);
      if (local.questions > 0 || local.marks > 0) {
        resolved.set(testId, local);
        writeDppMeta(testId, local);
        continue;
      }
      const cached = readDppMeta(testId);
      if (cached && (cached.questions > 0 || cached.marks > 0)) resolved.set(testId, cached);
      else networkQueue.push(item);
    }

    const applyResolved = () => {
      if (!resolved.size) return;
      setStates((current) => {
        const previous = current.DPP_QUIZ;
        const nextItems = previous.items.map((item) => {
          const testId = firstText(item?.testId, item?.dppTestId, item?.id, item?._id, item?.exerciseId);
          const meta = resolved.get(testId);
          if (!meta) return item;
          return {
            ...item,
            totalQuestions: Number(item?.totalQuestions || 0) > 0 ? Number(item.totalQuestions) : meta.questions,
            totalMarks: Number(item?.totalMarks || 0) > 0 ? Number(item.totalMarks) : meta.marks,
            _statsSource: "test-instructions",
          };
        });
        const nextState = { ...previous, items: nextItems };
        writeTabCache(cacheKey(identity, "DPP_QUIZ"), nextState);
        return { ...current, DPP_QUIZ: nextState };
      });
    };

    applyResolved();

    for (let start = 0; start < networkQueue.length; start += 3) {
      const group = networkQueue.slice(start, start + 3);
      await Promise.all(group.map(async (item) => {
        const testId = firstText(item?.testId, item?.dppTestId, item?.id, item?._id, item?.exerciseId);
        if (!testId) return;
        const query = new URLSearchParams({ batchId: apiBatchId, testId, source: "dpp" });
        const subjectId = firstText(item?.subjectId, querySubjectId);
        if (subjectId) query.set("subjectId", subjectId);
        if (item?.exerciseId) query.set("exerciseId", String(item.exerciseId));
        if (item?.batchScheduleId || item?.scheduleId) query.set("batchScheduleId", firstText(item?.batchScheduleId, item?.scheduleId));

        try {
          const response = await fetch(`/api/test-instructions?${query.toString()}`, {
            credentials: "include",
            cache: "no-store",
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok || !payload) return;
          const meta = extractDppStats(payload);
          if (meta.questions > 0 || meta.marks > 0) {
            resolved.set(testId, meta);
            writeDppMeta(testId, meta);
          }
        } catch {}
      }));
      applyResolved();
    }
  }, [apiBatchId, identity, querySubjectId]);

  const loadTab = useCallback(async (
    tab: TabKey,
    page = 1,
    append = false,
    force = false
  ) => {
    if (!apiBatchId || !topicId) return;

    const key = cacheKey(identity, tab);
    const cachedRow = page === 1 ? readTabCache(key) : null;
    const cachedState = cachedRow?.data || null;

    if (page === 1 && !force && cachedState) {
      // Instant UI from the 90-day retained cache.
      patchTab(tab, {
        ...cachedState,
        loading: false,
        loadingMore: false,
        loaded: true,
        error: "",
      });

      if (tab === "DPP_QUIZ" && cachedState.items?.length) {
        void enrichDppStats(cachedState.items);
      }

      if (!topicName) {
        const derived = deriveTopicTitle(cachedState.items || []);
        if (derived) setTopicName(derived);
      }

      // Freshly checked in the last 10 minutes: zero API request.
      if (!tabCacheNeedsRevalidation(cachedRow)) {
        return;
      }

      // Cache is still valid for 6 hours, but a latest-page refresh is due.
      // Continue below without showing a loader; new rows will merge in.
    }

    controllers.current[tab]?.abort();
    const controller = new AbortController();
    controllers.current[tab] = controller;

    const silentLatestRefresh =
      page === 1 &&
      !force &&
      Boolean(cachedState);

    if (append) {
      patchTab(tab, { loadingMore: true, error: "" });
    } else if (!silentLatestRefresh) {
      patchTab(tab, {
        loading: true,
        loaded: false,
        error: "",
      });
    }

    const limit = tab === "DPP_PDF" ? 20 : 100;
    const subjectId = querySubjectId || (/^[a-f0-9]{24}$/i.test(subjectSlug) ? subjectSlug : "");

    try {
      if (![apiBatchId, subjectId, topicId].every(value => /^[a-f0-9]{24}$/i.test(value))) {
        throw new Error("Verified batch, subject or topic ID is missing. Reopen the topic from its subject page.");
      }
      const isQuiz = tab === "DPP_QUIZ";
      const query = isQuiz
        ? new URLSearchParams({
            batchId: apiBatchId,
            batchSubjectId: subjectId,
            chapterId: topicId,
            page: String(page),
            limit: String(limit),
          })
        : new URLSearchParams({
            batchId: apiBatchId,
            subjectId,
            tagId: topicId,
            contentType: tab,
            skip: String((page - 1) * limit),
            limit: String(limit),
          });
      const endpoint = isQuiz ? "/api/dpp-list" : "/api/topic-contents";
      const response = await fetch(
        `${PUBLIC_API_BASE}${endpoint}?${query.toString()}`,
        {
          credentials: "omit",
          cache: "no-cache",
          signal: controller.signal,
        }
      );

      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload || payload.success === false) {
        throw new Error(
          firstText(
            payload?.message,
            payload?.error,
            `Request failed (${response.status})`
          )
        );
      }

      const rows = Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload?.data?.items) ? payload.data.items : [];
      const incoming = normalizeTopicItems(rows, tab, subjectId);

      const now = Date.now();

      setStates((current) => {
        const currentItems = current[tab].items || [];

        let merged: ContentItem[];

        if (append) {
          const seen = new Set<string>();

          merged = [...currentItems, ...incoming].filter(
            (item: ContentItem, index: number) => {
              const itemKey = contentIdentity(item, index);
              if (itemKey && seen.has(itemKey)) return false;
              if (itemKey) seen.add(itemKey);
              return true;
            }
          );
        } else if (cachedState?.items?.length) {
          // New page-1 rows go first. Old cached rows remain behind them.
          merged = mergeLatestWithCached(
            incoming,
            cachedState.items
          );
        } else {
          merged = mergeLatestWithCached(incoming, []);
        }

        const previousPage = Math.max(
          Number(current[tab]?.page || 0),
          Number(cachedState?.page || 0)
        );

        const next: TabState = {
          items: merged,
          loading: false,
          loaded: true,
          loadingMore: false,
          error: "",
          page: append
            ? page
            : Math.max(1, previousPage),
          hasMore:
            Boolean(payload?.hasMore ?? payload?.paginate?.hasMore ?? rows.length >= limit),
        };

        writeTabCache(key, next, {
          // A successful latest refresh starts/updates the 6-hour retention
          // for the merged list because it now contains the current latest set.
          preserveAt: append
            ? cachedRow?.at
            : now,
          checkedAt: now,
        });

        return {
          ...current,
          [tab]: next,
        };
      });

      if (tab === "DPP_QUIZ" && incoming.length) {
        void enrichDppStats(incoming);
      }

      if (!topicName) {
        const derived = deriveTopicTitle(incoming);
        if (derived) setTopicName(derived);
      }
    } catch (error: any) {
      if (error?.name === "AbortError") return;

      const fallback = readTabCache(key);

      if (fallback?.data) {
        patchTab(tab, {
          ...fallback.data,
          loading: false,
          loadingMore: false,
          loaded: true,
          error: "",
        });
        return;
      }

      patchTab(tab, {
        loading: false,
        loaded: true,
        loadingMore: false,
        error: firstText(
          error?.message,
          "Could not load content"
        ),
      });
    }
  }, [
    apiBatchId,
    enrichDppStats,
    identity,
    patchTab,
    querySubjectId,
    subjectSlug,
    topicId,
    topicName,
  ]);

  useEffect(() => {
    (Object.values(controllers.current) as (AbortController | undefined)[]).forEach((controller) => controller?.abort());
    setActiveTab(initialTab);
    setStates(initialStates());
    setTopicName(explicitTopicName || readTopicNameFromSubjectCache(topicId, routeBatchId));
  }, [identity, explicitTopicName, initialTab, routeBatchId, topicId]);

  useEffect(() => {
    const state = states[activeTab];
    if (!state.loaded && !state.loading) void loadTab(activeTab, 1, false, false);
  }, [activeTab, loadTab, states]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;

      const cached = readTabCache(
        cacheKey(identity, activeTab)
      );

      if (tabCacheNeedsRevalidation(cached)) {
        void loadTab(activeTab, 1, false, false);
      }
    }, TAB_CACHE_REVALIDATE_MS);

    return () => window.clearInterval(interval);
  }, [activeTab, identity, loadTab]);


  useEffect(() => () => {
    (Object.values(controllers.current) as (AbortController | undefined)[]).forEach((controller) => controller?.abort());
  }, []);

  function openLecture(item: ContentItem) {
    const scheduleId = topicIdValue(item.scheduleId, scheduleIdForLecture(item));
    const subjectId = topicIdValue(item.subjectId, subjectIdForItem(item, querySubjectId), querySubjectId);
    const { raw, data } = rawLectureData(item);
    // A genuine YouTube source opens straight in the official Watch iframe.
    const youtubeUrl = firstYoutubeSource(
      item?.youtubeUrl, item?.videoUrl, item?.url,
      data?.youtubeUrl, data?.videoUrl, data?.url,
      data?.videoDetails?.videoUrl, data?.videoDetails?.url,
      raw?.youtubeUrl, raw?.videoUrl, raw?.url
    );
    const youtubeDeclared = [item?.videoType, item?.lectureType, item?.sourceType,
      data?.videoType, data?.lectureType, data?.sourceType, raw?.videoType]
      .some(value => /^(youtube|youtubevideo|yt)$/i.test(String(value || "").trim()));
    // Public YouTube links can play even without an upstream schedule ID.
    if (!scheduleId && !youtubeUrl) {
      setToast("Lecture ID is not available.");
      window.setTimeout(() => setToast(""), 2500);
      return;
    }
    const query = buildStudyWatchQuery({
      batchId: apiBatchId,
      subjectId,
      childId: scheduleId,
      videoId: lectureVideoDetailsId(item, data, raw),
      startTime: firstText(item?.startTime, data?.startTime, raw?.startTime, item?.date, data?.date),
      isLocked: lectureLockFlag(item, data, raw, data?.videoDetails),
    });
    if (youtubeUrl) {
      query.set("youtubeUrl", youtubeUrl);
      // The exact 2 Oct Watch file reads "sourceUrl", not "youtubeUrl".
      // The normalized embed parser accepts IDs/shorts/youtu.be safely;
      // the legacy Watch converter recognizes youtube.com/watch?v=.
      const safeEmbed = youtubeEmbedUrl(youtubeUrl);
      if (safeEmbed) {
        const id = new URL(safeEmbed).pathname.split("/").pop();
        if (id) {
          query.set("sourceUrl", "https://www.youtube.com/watch?v=" + encodeURIComponent(id));
          query.set("source", "youtube");
        }
      }
    }
    if (youtubeUrl || youtubeDeclared) query.set("lectureType", "youtube");
    router.push(`/watch?${query.toString()}`, { scroll: false });
  }

  function openDocument(item: ContentItem) {
    const url = itemUrl(item);
    if (!url || !viewStudyFile(url)) {
      setToast("File is not available yet.");
      window.setTimeout(() => setToast(""), 2500);
    }
  }

  async function downloadDocument(item: ContentItem) {
    const url = itemUrl(item);
    const name = filenameFrom(firstText(item?.title, item?.topic), url, "PW-MAX-Notes");
    if (!url || !(await downloadStudyFile(url, name))) {
      setToast("Download file is not available yet.");
      window.setTimeout(() => setToast(""), 2500);
    }
  }

    function openDpp(item: ContentItem) {
    const testId = firstText(
      item?.testId,
      item?.dppTestId,
      item?.raw?.resolved?.testId,
      item?.raw?.row?.dppQuizDetails?.test?._id,
      item?.id,
      item?._id,
      item?.exerciseId
    );

    if (!testId) {
      setToast("DPP test ID is not available.");
      window.setTimeout(() => setToast(""), 2500);
      return;
    }

    const resolvedBatchSubjectId = topicIdValue(item.batchSubjectId, item.raw?.resolved?.batchSubjectId, searchParams.get("batchSubjectId"), querySubjectId, item.subjectId);
    const resolvedSubjectId = topicIdValue(item.sourceSubjectId, item.raw?.resolved?.subjectId, item.subjectId, searchParams.get("subjectId"), resolvedBatchSubjectId);

    const query = new URLSearchParams({
      batchId: apiBatchId,
      testId,
      exerciseId: firstText(
        item?.exerciseId,
        item?.raw?.resolved?.exerciseId,
        testId
      ),
      subjectId: resolvedSubjectId,
      batchSubjectId: resolvedBatchSubjectId,
      topicId,
      chapterId: topicIdValue(item.chapterId, topicId),
      source: "dpp",
      testSource: "BATCH_QUIZ",
      mode: "dpp",
    });

    const mappingId = firstText(
      item?.mappingId,
      item?.testStudentMappingId,
      item?.raw?.resolved?.mappingId,
      item?.raw?.row?.dppQuizDetails?.testStudentMapping?._id
    );
    const batchScheduleId = topicIdValue(
      item?.batchScheduleId,
      item?.scheduleId,
      item?.raw?.resolved?.batchScheduleId,
      item?.raw?.row?.dppQuizDetails?.scheduleId
    );
    const cohortId = firstText(
      item?.cohortId,
      item?.raw?.resolved?.cohortId,
      apiBatchId
    );
    const status = firstText(
      item?.testActivityStatus,
      item?.status,
      item?.raw?.resolved?.testActivityStatus,
      item?.raw?.row?.dppQuizDetails?.testStudentMapping?.testActivityStatus
    );
    const actionTag = firstText(
      item?.tag,
      item?.raw?.resolved?.tag,
      item?.raw?.row?.dppQuizDetails?.tag
    );
    const title = firstText(
      item?.title,
      item?.topic,
      item?.raw?.row?.dppQuizDetails?.test?.name,
      "DPP Quiz"
    );

    const dppId = topicIdValue(item.dppId, item.raw?.resolved?.dppId, item.dppQuizDetails?.contentId, item.raw?.row?.dppQuizDetails?.contentId, item.exerciseId);
    // Match the shared player\'s six-field /api/dpp-resolve contract.
    if (![apiBatchId, dppId, resolvedBatchSubjectId, query.get("chapterId"), batchScheduleId, resolvedSubjectId].every(value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value))) {
      setToast("DPP resolver IDs are missing. Please refresh the DPP list.");
      window.setTimeout(() => setToast(""), 3000);
      return;
    }
    query.set("dppId", dppId);
    query.set("exerciseId", dppId);
    if (mappingId) query.set("mappingId", mappingId);
    if (batchScheduleId) query.set("batchScheduleId", batchScheduleId);
    if (cohortId) query.set("cohortId", cohortId);
    if (status) query.set("status", status);

    // PW new-dpp-list uses tag=Reattempt for an already finished DPP.
    // Do not turn that label into an immediate reattempt action: the existing
    // finished mapping should open its Preview/Result first.
    const finished = /FINISHED|COMPLETED|SUBMITTED|RESULT/i.test(status);
    if (actionTag && !(finished && /REATTEMPT/i.test(actionTag))) {
      query.set("action", actionTag);
    }

    if (title) query.set("title", title);

    // START opens the shared player using the exact resolver identifiers.
    // Local completion does not submit to the upstream service.
    try { markAssessmentClick(sessionStorage, apiBatchId, testId); } catch {}
    router.push(
      `/study/tests/${encodeURIComponent(testId)}?${query.toString()}`,
      { scroll: false }
    );
  }

  const state = states[activeTab];

  function renderLoading() {
    if (activeTab === "LECTURES" || activeTab === "DPP_VIDEOS") {
      return <div className="lecture-grid">{Array.from({ length: 6 }).map((_, index) => <div className="lecture-card skeleton-card" key={index}><div className="sk lecture-image-sk"/><div className="lecture-card-body"><div className="sk sk-line a"/><div className="sk sk-line b"/></div></div>)}</div>;
    }
    if (activeTab === "DPP_QUIZ") {
      return <div className="quiz-grid">{Array.from({ length: 4 }).map((_, index) => <div className="quiz-card skeleton-card" key={index}><div className="sk quiz-icon-sk"/><div className="sk sk-line a"/><div className="sk sk-line b"/><div className="sk quiz-button-sk"/></div>)}</div>;
    }
    return <div className="document-grid">{Array.from({ length: 6 }).map((_, index) => <div className="document-card skeleton-card" key={index}><div className="document-copy"><div className="sk sk-line a"/><div className="sk sk-line b"/></div><div className="document-actions"><div className="sk action-sk"/><div className="sk action-sk"/></div></div>)}</div>;
  }

  function renderLectures(items: ContentItem[]) {
    return (
      <div className="lecture-grid">
        {items.map((item, index) => {
          const image = firstText(item?.imageUrl, item?.thumbnailUrl, item?.thumbnail);
          const date = formatDate(firstText(item?.date, item?.startTime));
          const duration = formatDuration(item?.duration);
          const teacher = firstText(item?.teacherName, item?.facultyName);
          return (
            <article className="lecture-card" key={`${firstText(item?.id, item?._id)}-${index}`} onClick={() => openLecture(item)}>
              <div className="lecture-thumb">
                <div className="lecture-fallback">
                    <small>{pageTitle}</small>
                    <strong>{firstText(item?.title, item?.topic, "Lecture")}</strong>
                    {teacher ? <span>By {teacher}</span> : null}
                </div>
                {image ? <img src={image} alt="" loading="lazy" decoding="async" style={{ position: "absolute", inset: 0 }} onError={event => { event.currentTarget.style.display = "none"; }} /> : null}
                <span className="play-fab"><Icon name="play" size={21}/></span>
              </div>
              <div className="lecture-meta-row">
                <span>{date || "Lecture"}</span>
                {duration ? <span className="duration"><Icon name="clock" size={13}/>{duration}</span> : null}
              </div>
              <h3>{firstText(item?.title, item?.topic, `Lecture ${index + 1}`)}</h3>
            </article>
          );
        })}
      </div>
    );
  }

  function renderDocuments(items: ContentItem[]) {
    return (
      <div className="document-grid">
        {items.map((item, index) => (
          <article className="document-card" key={`${firstText(item?.id, item?._id, itemUrl(item))}-${index}`}>
            <button className="document-copy" type="button" onClick={() => openDocument(item)}>
              <h3>{firstText(item?.title, item?.topic, activeTab === "DPP_PDF" ? "DPP PDF" : "Class Notes")}</h3>
              <p>{formatDate(firstText(item?.date, item?.startTime)) ? `Uploaded on ${formatDate(firstText(item?.date, item?.startTime))}` : "Open document"}</p>
            </button>
            <div className="document-actions">
              <button className="view-file" type="button" onClick={() => openDocument(item)} aria-label="View PDF" title="View PDF"><StudyEyeIcon size={20}/></button>
              <button className="download-file" type="button" onClick={() => void downloadDocument(item)} aria-label="Download PDF" title="Download PDF"><StudyDownloadIcon size={20}/></button>
            </div>
          </article>
        ))}
      </div>
    );
  }

  function renderQuiz(items: ContentItem[]) {
    return (
      <div className="quiz-grid">
        {items.map((item, index) => {
          const actionLabel = firstText(
            item?.tag,
            item?.raw?.resolved?.tag,
            item?.raw?.row?.dppQuizDetails?.tag
          ).toUpperCase();
          const statusText = firstText(
            item?.testActivityStatus,
            item?.status,
            item?.raw?.resolved?.testActivityStatus
          );
          const attempted =
            Boolean(item?.isAttempted) ||
            /started|resume|reattempt|finished|complete|submitted|attempt/i.test(
              `${statusText} ${actionLabel}`
            );
          // UI-only: all DPP quiz buttons say START regardless of progress.
          // openDpp(item) still uses the real attempt status and backend workflow.
          const buttonLabel = "START";
          const localStats = extractDppStats(item?.raw || item);
          const questions = Number(item?.totalQuestions || localStats.questions || 0);
          const marks = Number(item?.totalMarks || localStats.marks || 0);
          return (
            <article className="quiz-card" key={`${firstText(item?.testId, item?.id, item?._id)}-${index}`}>
              <div className="quiz-top">
                <span className="quiz-icon"><Icon name="chart" size={21}/></span>
                <span className={`quiz-status ${attempted ? "attempted" : ""}`}>{attempted ? "ATTEMPTED" : firstText(item?.status, "READY")}</span>
              </div>
              <h3>{firstText(item?.title, item?.topic, `DPP ${index + 1}`)}</h3>
              <p>{formatDate(firstText(item?.date, item?.startTime)) ? `Uploaded: ${formatDate(firstText(item?.date, item?.startTime)).replace(/ \d{4}$/, "")}` : "DPP Quiz"}</p>
              <div className="quiz-stats">
                <div><small>QUESTIONS</small><strong>{questions > 0 ? questions : <span className="stat-pending">…</span>}</strong></div>
                <div><small>MARKS</small><strong className="green">{marks > 0 ? marks : <span className="stat-pending">…</span>}</strong></div>
              </div>
              <button className="start-dpp" type="button" onClick={() => openDpp(item)}><Icon name="play" size={17}/>{buttonLabel}</button>
            </article>
          );
        })}
      </div>
    );
  }

  function renderEmpty() {
    if (activeTab === "DPP_VIDEOS") {
      return <div className="coming-soon" aria-label="DPP videos coming soon"><span>COMING</span><strong>SOON</strong></div>;
    }
    const label = TABS.find((tab) => tab.key === activeTab)?.label || "content";
    return <div className="empty-state">No {label} available yet.</div>;
  }

  return (
    <Shell onBack={() => router.back()}>
      <section className="topic-page">
        <h1 className="topic-heading">{pageTitle}</h1>

        <div className="tabs-wrap">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={activeTab === tab.key ? "active" : ""}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <section className="tab-content">
          {state.loading || !state.loaded ? renderLoading() : state.error ? (
            <div className="error-state">
              <strong>Could not load {TABS.find((tab) => tab.key === activeTab)?.label}.</strong>
              <span>{state.error}</span>
              <button type="button" onClick={() => void loadTab(activeTab, 1, false, true)}>Retry</button>
            </div>
          ) : state.items.length === 0 ? renderEmpty() : activeTab === "LECTURES" || activeTab === "DPP_VIDEOS" ? (
            renderLectures(state.items)
          ) : activeTab === "DPP_QUIZ" ? (
            renderQuiz(state.items)
          ) : (
            renderDocuments(state.items)
          )}

          {state.loaded && !state.loading && !state.error && state.items.length > 0 && state.hasMore ? (
            <div className="load-more-wrap">
              <button
                className="load-more"
                type="button"
                disabled={state.loadingMore}
                onClick={() => void loadTab(activeTab, state.page + 1, true, true)}
              >
                {state.loadingMore ? "Loading..." : "Load More"}
              </button>
            </div>
          ) : null}
        </section>
      </section>

      {toast ? <div className="toast">{toast}</div> : null}

      <style jsx global>{`
        :root{--bg:#f5f8fc;--panel:#fff;--panel2:#f6f8fb;--text:#0b1220;--muted:#64748b;--border:#dbe5f1;--soft:#eef2f7;--active:#252a31;--activeText:#fff;--purple:#4f46ff;--purpleSoft:#eef0ff;--green:#16a34a}
        html[data-pw-theme="dark"]{--bg:#0b1118;--panel:#0d131b;--panel2:#111923;--text:#f8fafc;--muted:#93a4ba;--border:#334155;--soft:#17212d;--active:#e7ebef;--activeText:#111827;--purple:#655cff;--purpleSoft:#181c38;--green:#22c55e}
        *{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,Arial,system-ui,sans-serif}button{font:inherit;color:inherit}a{color:inherit;text-decoration:none}
        .app{display:flex;min-height:100vh;background:var(--bg);color:var(--text)}
        .side{width:256px;min-width:256px;height:100vh;position:fixed;left:0;top:0;z-index:40;background:var(--panel);border-right:1px solid var(--border)}
        .brand{height:74px;padding:0 24px;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--border);font-size:16px;font-weight:700}.brand img{width:40px;height:40px;flex:0 0 40px;border-radius:50%;object-fit:cover;background:var(--soft)}.brand-name{font-weight:750}.brand-cap{margin-left:auto;display:grid;place-items:center}.brand-cap svg{width:20px;height:20px}
        .side nav{padding:16px 7px;display:flex;flex-direction:column;gap:4px}.side nav a{min-height:46px;padding:13px 16px;display:flex;align-items:center;gap:12px;border-radius:7px;color:var(--text);font-size:14px;font-weight:500}.side nav a:hover{background:var(--soft)}.side nav a.active{background:var(--active);color:var(--activeText)}.nav-icon{width:20px;min-width:20px;height:20px;display:grid;place-items:center}
        .main{flex:1;min-width:0;min-height:100vh;margin-left:0;background:var(--bg)}
        .top{height:74px;padding:0 20px;position:sticky;top:0;z-index:35;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--panel) 96%,transparent);box-shadow:0 1px 3px rgba(15,23,42,.05);backdrop-filter:blur(10px)}.top-left{display:flex;align-items:center;gap:12px}.hamb,.back,.theme{border:0;background:transparent;cursor:pointer;color:var(--text)}.hamb{display:none;width:38px;height:38px;border-radius:9px;font-size:18px;line-height:1}.back{min-height:38px;padding:0 8px;display:flex;align-items:center;gap:8px;border-radius:8px;font-size:14px}.back:hover,.theme:hover,.hamb:hover{background:var(--soft)}.back-arrow{font-size:23px;line-height:1}.right{margin-left:auto;display:flex;align-items:center;gap:14px;position:relative;font-size:14px}.theme-wrap{position:relative}.theme{width:36px;height:36px;display:flex;align-items:center;justify-content:center;border-radius:9px;color:var(--text)!important;font-size:26px;line-height:1;opacity:1!important}.theme-menu{position:absolute;right:0;top:42px;z-index:180;width:170px;overflow:hidden;border:1px solid var(--border);border-radius:9px;background:var(--panel);box-shadow:0 10px 30px rgba(15,23,42,.18)}.theme-menu button{width:100%;height:43px;padding:0 14px;display:flex;align-items:center;gap:10px;border:0;background:var(--panel);color:var(--text);text-align:left;font-size:14px;cursor:pointer}.theme-menu button:hover,.theme-menu button.selected{background:var(--soft)}
        .online{min-height:27px;padding:0 9px;display:inline-flex;align-items:center;gap:5px;border:1px solid #bbf7d0;border-radius:999px;background:#f0fdf4;color:#166534;font-size:10px;font-weight:650}.online i{width:6px;height:6px;border-radius:50%;background:#22c55e}.online.off{border-color:#fecaca;background:#fff1f2;color:#b91c1c}.online.off i{background:#ef4444}.user-name{font-size:13px}.avatar{width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--soft);font-size:13px}
        html[data-pw-theme="dark"] .online{background:#052e16;border-color:#166534;color:#86efac}html[data-pw-theme="dark"] .online.off{background:#450a0a;border-color:#7f1d1d;color:#fecaca}
        .content{min-height:calc(100vh - 74px);padding:24px 16px 36px}.topic-page{min-height:480px;padding:25px 28px 28px;border:1px solid var(--border);border-radius:9px;background:var(--panel);box-shadow:0 2px 8px rgba(15,23,42,.04)}.topic-heading{margin:0 0 20px;font-size:26px;line-height:34px;font-weight:800;letter-spacing:-.02em}
        .tabs-wrap{width:max-content;max-width:100%;padding:7px 5px;display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;border-radius:6px;background:var(--soft)}.tabs-wrap::-webkit-scrollbar{display:none}.tabs-wrap button{height:42px;padding:0 20px;flex:0 0 auto;border:0;border-radius:6px;background:transparent;color:var(--muted);font-size:16px;font-weight:600;cursor:pointer}.tabs-wrap button:hover{background:color-mix(in srgb,var(--panel) 65%,transparent);color:var(--text)}.tabs-wrap button.active{background:var(--purple);color:#fff;box-shadow:0 2px 6px rgba(79,70,229,.18)}
        .tab-content{padding-top:28px}.lecture-grid{display:grid;grid-template-columns:repeat(auto-fill,240px);gap:20px;align-items:start}.lecture-card{width:240px;min-width:0;overflow:hidden;border:1px solid var(--border);border-radius:7px;background:var(--panel);box-shadow:0 2px 7px rgba(15,23,42,.08);cursor:pointer;transition:.16s}.lecture-card:hover{transform:translateY(-2px);box-shadow:0 7px 18px rgba(15,23,42,.12)}.lecture-thumb{height:134px;position:relative;overflow:hidden;background:linear-gradient(135deg,#f7f7fb,#e9edf4)}.lecture-thumb>img{width:100%;height:100%;object-fit:cover;display:block}.lecture-fallback{height:100%;padding:20px 12px 15px;display:flex;flex-direction:column;justify-content:center;background:linear-gradient(135deg,#faf7ff,#eef2ff);color:#25215c}.lecture-fallback small{margin-bottom:8px;color:#6d28d9;font-size:10px;font-weight:800}.lecture-fallback strong{font-size:11px;line-height:16px}.lecture-fallback span{margin-top:14px;color:#64748b;font-size:10px}.play-fab{width:34px;height:34px;position:absolute;right:10px;bottom:10px;display:grid;place-items:center;border-radius:50%;background:var(--purple);color:#fff;box-shadow:0 5px 13px rgba(79,70,229,.38)}.lecture-meta-row{height:31px;padding:0 9px;display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--border);color:var(--muted);font-size:12px}.duration{display:flex;align-items:center;gap:4px;white-space:nowrap}.lecture-card h3{min-height:52px;margin:0;padding:3px 9px 12px;color:var(--text);font-size:14px;line-height:20px;font-weight:750;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
        html[data-pw-theme="dark"] .lecture-fallback{background:linear-gradient(135deg,#171629,#111827);color:#f8fafc}.document-grid{display:grid;grid-template-columns:repeat(auto-fill,240px);gap:20px;align-items:start}.document-card{width:240px;min-height:150px;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--border);border-radius:7px;background:var(--panel);box-shadow:0 2px 7px rgba(15,23,42,.08)}.document-copy{min-height:92px;padding:16px;text-align:left;border:0;background:transparent;cursor:pointer}.document-copy h3{margin:0;color:var(--text);font-size:14px;line-height:20px;font-weight:750;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.document-copy p{margin:8px 0 0;color:var(--muted);font-size:12px;line-height:17px}.document-actions{min-height:56px;padding:9px 12px;display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--border)}.document-actions button{width:31px;height:31px;display:grid;place-items:center;border-radius:6px;cursor:pointer}.view-file{border:1px solid var(--purple);background:transparent;color:var(--purple)}.download-file{border:0;background:#111820;color:#fff}html[data-pw-theme="dark"] .download-file{background:#f8fafc;color:#0f172a}
        .quiz-grid{display:grid;grid-template-columns:repeat(auto-fill,240px);gap:20px;align-items:start}.quiz-card{width:240px;min-height:290px;padding:20px;display:flex;flex-direction:column;border:1px solid var(--border);border-radius:14px;background:var(--panel);box-shadow:0 2px 9px rgba(15,23,42,.07)}.quiz-top{display:flex;align-items:center;justify-content:space-between;gap:10px}.quiz-icon{width:38px;height:38px;display:grid;place-items:center;border-radius:8px;background:#dcfce7;color:#16a34a}.quiz-status{max-width:110px;padding:5px 9px;border-radius:5px;background:var(--soft);color:var(--muted);font-size:10px;font-weight:800;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.quiz-status.attempted{background:#dcfce7;color:#166534}.quiz-card h3{margin:14px 0 0;font-size:14px;line-height:20px;font-weight:800}.quiz-card>p{margin:5px 0 0;color:var(--muted);font-size:12px}.quiz-stats{margin-top:17px;padding-top:16px;display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--border)}.quiz-stats>div{display:flex;flex-direction:column;gap:4px}.quiz-stats small{color:var(--muted);font-size:10px;font-weight:800}.quiz-stats strong{font-size:13px}.quiz-stats .green{color:#22c55e}.stat-pending{display:inline-block;min-width:14px;color:var(--muted);animation:pulseStat 1s ease-in-out infinite}@keyframes pulseStat{0%,100%{opacity:.35}50%{opacity:1}}.start-dpp{height:42px;margin-top:auto;display:flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:11px;background:#18ad4e;color:#fff;font-size:12px;font-weight:800;cursor:pointer;box-shadow:0 7px 14px rgba(22,163,74,.18)}
        .coming-soon{width:240px;height:220px;display:flex;flex-direction:column;align-items:center;justify-content:center;border:3px solid #7e3ca6;color:#7e3ca6;font-weight:950;transform:rotate(-1deg);margin-top:32px}.coming-soon span,.coming-soon strong{font-size:48px;line-height:.98;letter-spacing:-.04em}.coming-soon strong{font-size:58px}.empty-state,.error-state{min-height:170px;padding:28px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;border:1px dashed var(--border);border-radius:10px;color:var(--muted);text-align:center}.error-state strong{color:var(--text)}.error-state button{height:35px;padding:0 16px;border:0;border-radius:7px;background:#111827;color:#fff;cursor:pointer}.load-more-wrap{padding-top:24px;display:flex;justify-content:center}.load-more{min-width:132px;height:43px;padding:0 19px;border:1px solid #1d4ed8;border-radius:7px;background:#2563eb;color:#fff;font-size:14px;font-weight:700;cursor:pointer}.load-more:hover:not(:disabled){background:#1d4ed8;color:#fff}.load-more:disabled{opacity:.6;cursor:wait}
        .sk{border-radius:5px;background:linear-gradient(90deg,var(--soft) 25%,color-mix(in srgb,var(--soft) 65%,var(--border)) 37%,var(--soft) 63%);background-size:400% 100%;animation:shimmer 1.2s ease infinite}.skeleton-card{pointer-events:none}.lecture-image-sk{width:100%;height:134px;border-radius:0}.sk-line{height:14px}.sk-line.a{width:82%}.sk-line.b{width:57%;margin-top:10px}.lecture-card-body{padding:12px}.document-copy .sk-line.a{width:92%;height:17px}.document-copy .sk-line.b{width:70%;margin-top:12px}.action-sk{width:31px;height:31px}.quiz-icon-sk{width:38px;height:38px}.quiz-card>.sk-line.a{width:94%;margin-top:17px}.quiz-card>.sk-line.b{width:61%;margin-top:10px}.quiz-button-sk{width:100%;height:42px;margin-top:auto;border-radius:11px}@keyframes shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}
        .toast{position:fixed;left:50%;bottom:28px;z-index:220;transform:translateX(-50%);max-width:min(90vw,520px);padding:10px 15px;border-radius:8px;background:#111827;color:#fff;font-size:12px;box-shadow:0 10px 30px rgba(0,0,0,.24)}.backdrop{display:none;position:fixed;inset:0;z-index:85;border:0;background:rgba(15,23,42,.5)}
        @media(max-width:900px){html,body{overflow-x:hidden}.side{transform:translateX(-105%);transition:transform .2s;z-index:90;width:min(280px,86vw);min-width:0;box-shadow:18px 0 42px rgba(15,23,42,.18)}.side.open{transform:translateX(0)}.backdrop.show{display:block}.brand{height:64px;padding:0 16px}.side nav{padding:10px 7px}.side nav a{min-height:43px;padding:10px 13px}.main{width:100%;margin-left:0;padding-top:58px}.hamb{width:38px;height:38px;display:grid;place-items:center;color:var(--text)!important;border:1px solid var(--border);border-radius:9px;background:var(--panel);font-size:0}.hamb:before{content:"☰";font-size:20px;line-height:1}.top{height:58px;padding:0 10px;gap:8px;position:fixed!important;top:0;left:0;right:0;width:100%;z-index:80}.top-left{gap:5px;min-width:0}.back{padding:0 5px;gap:5px}.right{gap:8px}.content{min-height:calc(100vh - 58px);padding:10px 8px 24px}.topic-page{width:100%;min-width:0;padding:18px 14px 24px;border-radius:10px}.topic-heading{font-size:23px;line-height:30px;overflow-wrap:anywhere}.tab-content{padding-top:20px}.tabs-wrap{width:100%;max-width:100%;padding:5px 4px;gap:3px;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x proximity;-webkit-overflow-scrolling:touch}.tabs-wrap button{scroll-snap-align:start;min-width:max-content;height:40px;padding:0 16px;font-size:14px}.lecture-grid,.document-grid,.quiz-grid{width:100%;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.lecture-card,.document-card,.quiz-card{width:100%;max-width:none}.lecture-thumb{height:auto;aspect-ratio:16/9}}
        @media(max-width:680px){.user-name{display:none}.topic-heading{margin-bottom:15px;font-size:22px}.lecture-grid,.document-grid,.quiz-grid{grid-template-columns:1fr;gap:13px}.lecture-card,.document-card,.quiz-card{width:100%;max-width:none}.lecture-thumb{height:auto;aspect-ratio:16/9}.lecture-card h3{min-height:auto;padding-bottom:13px}.document-card{min-height:145px}.quiz-card{min-height:250px;padding:17px}.coming-soon{width:min(260px,82vw);height:205px;margin:18px auto 0}.load-more-wrap{padding-top:18px}.load-more{width:100%;max-width:360px}}
        @media(max-width:520px){.theme{width:32px;height:32px;color:var(--text)!important}.theme-menu{right:-38px;width:154px}.online-text{display:none}.online{width:28px;min-width:28px;height:28px;min-height:28px;justify-content:center;padding:0}.avatar{width:32px;height:32px}.content{padding:8px 6px 22px}.topic-page{padding:16px 10px 22px;border-left:0;border-right:0;border-radius:8px}.topic-heading{font-size:20px;line-height:26px}.tabs-wrap button{height:39px;padding:0 14px;font-size:13.5px}.lecture-meta-row{height:auto;min-height:31px;flex-wrap:wrap;padding:6px 9px}.document-copy{min-height:88px;padding:14px}.document-actions{min-height:52px;padding:8px 11px}.quiz-top{align-items:flex-start}.quiz-status{max-width:48vw}.quiz-stats{margin-top:14px;padding-top:14px}.start-dpp{height:44px}.coming-soon span{font-size:40px}.coming-soon strong{font-size:50px}.tab-content{padding-top:18px}}
      `}</style>
    </Shell>
  );
}
