"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { flushXpQueue, logoutAndClearPwmax, pendingWatchXp, readXpSnapshot, syncXpSnapshot, subscribeXp } from "../../lib/pwmax-xp";
import { EmbeddedBatchProvider } from "../../lib/embedded-batch-context";

const BATCH_FOCUS_KEY = "pwmax:batch-detail-focus";
const BatchDetailPage = dynamic(() => import("./batches/[batchId]/page"), {
  ssr: false,
  loading: () => (
    <div role="status" aria-live="polite" style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "var(--bg, #f8fafc)", color: "var(--text, #0f172a)", fontWeight: 800 }}>
      Loading your batch…
    </div>
  ),
});


type Batch = {
  id: string;
  batchId?: string;
  scheduleBatchId?: string;
  externalId?: string;
  pwBatchId?: string;
  pw_batch_id?: string;
  name?: string;
  title?: string;
  language?: string;
  image_url?: string;
  imageUrl?: string;
  start_date?: string;
  startDate?: string;
  end_date?: string;
  endDate?: string;
  description?: string;
  subtitle?: string;
  exam?: string;
};

type Lecture = {
  id: string;
  batchId: string;
  subjectId?: string;
  childId?: string;
  scheduleId?: string;
  subjectPath?: string;
  subjectSlug?: string;
  slug?: string;
  topicSlug?: string;
  title: string;
  teacherName?: string;
  teacherImageUrl?: string;
  scheduleImageUrl?: string;
  imageUrl?: string;
  image?: string;
  thumbnailUrl?: string;
  subjectName?: string;
  teacherId?: string;
  teacherIds?: string[];
  contentType?: string;
  type?: string;
  startTime?: string;
  endTime?: string;
  status?: "upcoming" | "live" | "ended";
  isLocked?: boolean;
  url?: string;
  testId?: string;
  dppId?: string;
  raw?: any;
};


type LectureAttachment = {
  id: string;
  kind: "note" | "dpp_pdf" | "dpp_test" | "file";
  title: string;
  url?: string;
  testId?: string;
  dppId?: string;
};

type AttachmentPanelState = {
  key: string;
  lectureTitle: string;
  batchId: string;
  scheduleId: string;
  subjectId: string;
  loading: boolean;
  items: LectureAttachment[];
  error: string;
};

type StudyAnnouncementResource = { url: string; label: string };
type StudyAnnouncement = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  authorName: string;
  authorImageUrl: string;
  imageUrls: string[];
  resources: StudyAnnouncementResource[];
};
type StudyAnnouncementPanel = {
  open: boolean;
  loading: boolean;
  loadingMore: boolean;
  items: StudyAnnouncement[];
  visibleCount: number;
  error: string;
  page: number;
  hasMore: boolean;
};

function safeString(value: any) {
  return String(value ?? "").trim();
}

function studyAnnouncementMediaUrl(value: any): string {
  if (!value) return "";

  if (typeof value === "string") {
    const clean = value.trim();
    if (!clean) return "";
    if (clean.startsWith("//")) return `https:${clean}`;
    if (/^https?:\/\//i.test(clean) || clean.startsWith("/")) return clean;
    if (/^static\.pw\.live\//i.test(clean)) return `https://${clean}`;

    // PW announcements often return only an ADMIN/static asset key instead
    // of a complete URL. This is the same resolution used by batch detail.
    if (/\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(clean)) {
      const key = clean.replace(/^\/+/, "");
      if (key.startsWith("ADMIN/")) {
        return `https://static.pw.live/5eb393ee95fab7468a79d189/${key}`;
      }
      return `https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/${key}`;
    }
    return "";
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = studyAnnouncementMediaUrl(item);
      if (found) return found;
    }
    return "";
  }

  if (typeof value !== "object") return "";

  const direct = safeString(
    value.url ||
    value.imageUrl ||
    value.image_url ||
    value.secureUrl ||
    value.fileUrl ||
    value.file_url ||
    value.downloadUrl ||
    value.download_url ||
    value.src
  );
  const directUrl = studyAnnouncementMediaUrl(direct);
  if (directUrl) return directUrl;

  const base = safeString(
    value.baseUrl ||
    value.base_url ||
    value.fileBaseUrl ||
    value.file_base_url ||
    value.host
  );
  const key = safeString(
    value.key ||
    value.path ||
    value.fileKey ||
    value.file_key ||
    value.filePath ||
    value.file_path ||
    value.name
  );
  if (base && key && /^https?:\/\//i.test(base)) {
    return `${base.replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`;
  }

  return studyAnnouncementMediaUrl(
    value.image ||
    value.file ||
    value.media ||
    value.attachment
  ) || directResourceUrl(value);
}

function normalizeStudyAnnouncements(payload: any): StudyAnnouncement[] {
  const rows = Array.isArray(payload?.items) ? payload.items
    : Array.isArray(payload?.data?.items) ? payload.data.items
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.announcements) ? payload.announcements : [];

  return rows.slice(0, 80).map((row: any, index: number) => {
    const nested =
      (row?.announcement && typeof row.announcement === "object" ? row.announcement : null) ||
      row?.notification ||
      row?.data ||
      row ||
      {};
    const merged = { ...(nested && typeof nested === "object" ? nested : {}), ...row };
    const author = merged?.createdBy || merged?.author || merged?.user || merged?.sender || merged?.created_by || {};
    const authorName = safeString(
      author?.name ||
      author?.displayName ||
      [author?.firstName, author?.lastName].filter(Boolean).join(" ") ||
      merged?.authorName ||
      "PW Team"
    );
    const authorImageUrl = studyAnnouncementMediaUrl(
      author?.imageUrl ||
      author?.image ||
      author?.profilePic ||
      author?.profileImage ||
      merged?.authorImageUrl
    );

    const imageUrls: string[] = [];
    const addImage = (value: any) => {
      if (Array.isArray(value)) {
        value.forEach(addImage);
        return;
      }
      const url = studyAnnouncementMediaUrl(value);
      if (url && !imageUrls.includes(url)) imageUrls.push(url);
    };
    [
      merged?.imageUrl,
      merged?.image_url,
      merged?.image,
      merged?.images,
      merged?.banner,
      merged?.bannerUrl,
      merged?.thumbnail,
      merged?.thumbnailUrl,
      merged?.noticeImage,
      merged?.notificationImage,
      merged?.attachment,
      merged?.attachments,
      merged?.attachmentIds,
      merged?.files,
      merged?.fileIds,
      merged?.media,
      merged?.data?.images,
      merged?.data?.attachments,
      nested?.imageUrl,
      nested?.image_url,
      nested?.image,
      nested?.images,
      nested?.attachment,
      nested?.attachments,
      nested?.attachmentIds,
      nested?.files,
      nested?.fileIds,
      nested?.media,
    ].forEach(addImage);

    const resources: StudyAnnouncementResource[] = [];
    const addResource = (value: any, label = "Attachment") => {
      if (Array.isArray(value)) {
        value.forEach((item, itemIndex) => addResource(item, `${label} ${itemIndex + 1}`));
        return;
      }
      const url = directResourceUrl(value) || studyAnnouncementMediaUrl(value);
      if (!url || imageUrls.includes(url) || resources.some((item) => item.url === url)) return;
      resources.push({
        url,
        label: safeString(value?.title || value?.name || value?.label || label),
      });
    };
    [
      merged?.attachment,
      merged?.attachments,
      merged?.files,
      merged?.fileIds,
      merged?.pdfs,
      merged?.documents,
      nested?.attachment,
      nested?.attachments,
      nested?.files,
    ].forEach((value) => addResource(value));

    return {
      id: safeString(row?._id || row?.id || row?.announcementId || nested?._id || nested?.id || index),
      title: safeString(row?.title || row?.name || row?.heading || nested?.title || nested?.name || "Announcement"),
      message: safeString(
        (typeof row?.announcement === "string" ? row.announcement : "") ||
        row?.message ||
        row?.description ||
        row?.content ||
        row?.body ||
        row?.text ||
        nested?.message ||
        nested?.description ||
        nested?.content ||
        nested?.body ||
        nested?.text ||
        ""
      ),
      createdAt: safeString(
        row?.scheduleTime ||
        row?.createdAt ||
        row?.created_at ||
        row?.publishedAt ||
        row?.sentAt ||
        row?.date ||
        nested?.createdAt ||
        nested?.publishedAt ||
        row?.updatedAt ||
        ""
      ),
      authorName,
      authorImageUrl,
      imageUrls,
      resources,
    };
  });
}

function directResourceUrl(value: any, inheritedBase = "", seen = new Set<any>()): string {
  if (!value) return "";

  const combine = (base: string, key: string) => {
    const b = safeString(base);
    const k = safeString(key);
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

  const base = safeString(
    value.baseUrl ||
      value.base_url ||
      value.fileBaseUrl ||
      value.file_base_url ||
      value.host ||
      inheritedBase
  );

  const directCandidates = [
    value.url,
    value.pdfUrl,
    value.pdf_url,
    value.fileUrl,
    value.file_url,
    value.downloadUrl,
    value.download_url,
    value.link,
    value.src,
  ];

  for (const candidate of directCandidates) {
    const found = directResourceUrl(candidate, base, seen);
    if (found) return found;
  }

  const keyCandidates = [
    value.key,
    value.path,
    value.fileKey,
    value.file_key,
    value.filePath,
    value.file_path,
  ];

  for (const candidate of keyCandidates) {
    const found = combine(base, safeString(candidate));
    if (found) return found;
  }

  const nestedCandidates = [
    value.attachment,
    value.file,
    value.fileId,
    value.attachmentIds,
    value.attachments,
    value.files,
    value.fileIds,
    value.pdfs,
    value.pdfFiles,
    value.pdfAttachments,
    value.homework,
    value.homeworks,
    value.material,
    value.materials,
    value.notesDetails,
    value.dppDetails,
    value.testDetails,
    value.quizDetails,
    value.contentDetails,
    value.scheduleDetails,
    value.bulkScheduleDetails,
    value.data,
  ];

  for (const candidate of nestedCandidates) {
    if (Array.isArray(candidate)) {
      for (const item of candidate) {
        const found = directResourceUrl(item, base, seen);
        if (found) return found;
      }
    } else {
      const found = directResourceUrl(candidate, base, seen);
      if (found) return found;
    }
  }

  return "";
}

function normalizeAttachmentRows(payload: any): LectureAttachment[] {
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
      const raw = row && typeof row === "object" ? row : { url: row };
      const title = safeString(
        raw.title ||
          raw.topic ||
          raw.name ||
          raw.note ||
          raw.label ||
          `Attachment ${index + 1}`
      );
      const url =
        directResourceUrl(raw.url) ||
        directResourceUrl(raw) ||
        directResourceUrl(raw.file) ||
        directResourceUrl(raw.attachment) ||
        directResourceUrl(raw.attachmentIds);
      const testId = safeString(
        raw.testId ||
          raw.test_id ||
          raw.dppTestId ||
          raw.dpp_test_id ||
          raw.test?._id ||
          raw.test?.id
      );
      const dppId = safeString(
        raw.dppId || raw.dpp_id || raw.exerciseId || raw.exercise_id || raw._id || raw.id
      );
      const rawKind = safeString(raw.kind || raw.type || raw.contentType).toLowerCase();
      const text = `${rawKind} ${title}`.toLowerCase();

      let kind: LectureAttachment["kind"] = "file";
      if (rawKind === "note" || text.includes("notes")) kind = "note";
      if (rawKind === "dpp_pdf" || (text.includes("dpp") && Boolean(url))) kind = "dpp_pdf";
      if (rawKind === "dpp_test" || (!url && Boolean(testId || dppId) && /dpp|quiz|test/.test(text))) {
        kind = "dpp_test";
      }

      // A real file URL always wins over a stale dpp_test label.
      if (url && kind === "dpp_test") {
        kind = /dpp|practice|assignment/.test(text) ? "dpp_pdf" : "file";
      }

      // Defensive client-side dedupe too: upstream can expose the same PDF
      // through multiple attachment branches with different titles/ids.
      const normalizedUrl = safeString(url)
        .replace(/^https?:\/\//i, "")
        .replace(/[?#].*$/, "")
        .replace(/\/+$/, "")
        .toLowerCase();
      const key = normalizedUrl
        ? `file|${normalizedUrl}`
        : testId
        ? `test|${testId.toLowerCase()}`
        : kind === "dpp_test" && dppId
        ? `dpp-test|${dppId.toLowerCase()}`
        : `${kind}|${dppId.toLowerCase()}|${title.toLowerCase()}`;

      if (seen.has(key)) return null;
      seen.add(key);

      return {
        id: safeString(raw.id || raw._id) || `attachment-${index + 1}`,
        kind,
        title,
        url: url || undefined,
        testId: testId || undefined,
        dppId: dppId || undefined,
      } satisfies LectureAttachment;
    })
    .filter(Boolean) as LectureAttachment[];
}


function attachmentIdentity(item: LectureAttachment) {
  const normalizedUrl = safeString(item.url)
    .replace(/^https?:\/\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  if (normalizedUrl) return `file|${normalizedUrl}`;
  const testId = safeString(item.testId).toLowerCase();
  if (testId) return `test|${testId}`;
  const dppId = safeString(item.dppId).toLowerCase();
  if (item.kind === "dpp_test" && dppId) return `dpp-test|${dppId}`;
  return `${item.kind}|${safeString(item.title).toLowerCase()}|${dppId}`;
}

function mergeAttachmentItems(...groups: LectureAttachment[][]) {
  const seen = new Set<string>();
  const out: LectureAttachment[] = [];
  for (const group of groups) {
    for (const item of group || []) {
      const key = attachmentIdentity(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function scheduleRowAsAttachment(item: Lecture): LectureAttachment | null {
  const kind = lectureResourceKind(item);
  if (kind === "video") return null;

  const url = lectureDirectUrl(item);
  const testId = lectureTestId(item);
  const raw: any = (item as any).raw || {};
  const dppId = safeString(
    (item as any).dppId ||
      raw?.dppId ||
      raw?.dpp_id ||
      raw?.exerciseId ||
      raw?.exercise_id ||
      raw?._id ||
      raw?.id ||
      item.id
  );

  if (kind === "dpp_test" && !testId && !dppId) return null;
  if (kind !== "dpp_test" && !url) return null;

  return {
    id: `schedule-${safeString(item.id || item.childId)}`,
    kind,
    title: safeString(item.title) || attachmentKindLabel({ id: "", kind, title: "", url }),
    url: url || undefined,
    testId: testId || undefined,
    dppId: dppId || undefined,
  };
}

function scheduleRelationIds(item: Lecture) {
  const raw: any = (item as any).raw || {};
  const ids = new Set<string>();
  const add = (value: any) => {
    const s = safeString(value);
    if (s) ids.add(s);
  };

  add(item.id);
  add(item.childId);
  add(item.scheduleId);
  add(raw?._id);
  add(raw?.id);
  add(raw?.childId);
  add(raw?.scheduleId);
  add(raw?.batchScheduleId);
  add(raw?.parentId);
  add(raw?.lectureId);
  add(raw?.videoId);
  add(raw?.bulkScheduleDetails?._id);
  add(raw?.bulkScheduleDetails?.id);
  add(raw?.scheduleDetails?._id);
  add(raw?.scheduleDetails?.id);
  add(raw?.notesDetails?.scheduleId);
  add(raw?.dppDetails?.scheduleId);
  add(raw?.testDetails?.scheduleId);
  return ids;
}

function normalizedTopicText(value: any) {
  return safeString(value)
    .toLowerCase()
    .replace(/\b(class\s*notes?|notes?|dpp|pdf|quiz|test|practice\s*sheet|assignment)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sameLocalDay(a?: string, b?: string) {
  if (!a || !b) return false;
  return safeString(a).slice(0, 10) === safeString(b).slice(0, 10);
}

function scheduleAttachmentsForLecture(lecture: Lecture, allRows: Lecture[]) {
  const lectureIds = scheduleRelationIds(lecture);
  const lectureTopic = normalizedTopicText(lecture.title);
  const sameSubjectVideos = (allRows || []).filter(
    (row) =>
      lectureResourceKind(row) === "video" &&
      safeString(row.subjectId) === safeString(lecture.subjectId) &&
      sameLocalDay(row.startTime, lecture.startTime)
  );

  const matched: LectureAttachment[] = [];

  for (const row of allRows || []) {
    if (row === lecture || lectureResourceKind(row) === "video") continue;
    if (safeString(row.batchId) && safeString(lecture.batchId) && safeString(row.batchId) !== safeString(lecture.batchId)) continue;

    const rowIds = scheduleRelationIds(row);
    const relationMatch = [...rowIds].some((id) => lectureIds.has(id));

    const subjectMatch =
      safeString(row.subjectId) &&
      safeString(lecture.subjectId) &&
      safeString(row.subjectId) === safeString(lecture.subjectId);
    const dayMatch = sameLocalDay(row.startTime, lecture.startTime);
    const rowTopic = normalizedTopicText(row.title);
    const titleMatch = Boolean(
      lectureTopic &&
        rowTopic &&
        (lectureTopic.includes(rowTopic) || rowTopic.includes(lectureTopic))
    );

    // If a subject has only one lecture on the selected day, its schedule-level
    // Notes/DPP/PDF/Test rows can safely be treated as that lecture's resources.
    const singleLectureSubjectFallback =
      subjectMatch && dayMatch && sameSubjectVideos.length === 1;

    if (!relationMatch && !(subjectMatch && dayMatch && titleMatch) && !singleLectureSubjectFallback) {
      continue;
    }

    const attachment = scheduleRowAsAttachment(row);
    if (attachment) matched.push(attachment);
  }

  return mergeAttachmentItems(matched);
}

function attachmentLooksPdf(item: LectureAttachment) {
  const url = safeString(item.url).toLowerCase();
  const title = safeString(item.title).toLowerCase();

  return (
    /\.pdf(?:$|[?#])/i.test(url) ||
    /\.pdf(?:$|[\s([])/i.test(title) ||
    title.includes(" pdf") ||
    title.startsWith("pdf ")
  );
}

function attachmentResolvedKind(
  item: LectureAttachment
): LectureAttachment["kind"] {
  const url = safeString(item.url);
  const title = safeString(item.title).toLowerCase();
  const rawKind = item.kind;

  const dppLike =
    rawKind === "dpp_pdf" ||
    rawKind === "dpp_test" ||
    title.includes("dpp") ||
    title.includes("practice sheet") ||
    title.includes("assignment");

  const noteLike =
    rawKind === "note" ||
    title.includes("note") ||
    title.includes("notes");

  // Direct PDF/file URL always wins over a mistaken quiz/test label.
  if (url) {
    if (dppLike) return "dpp_pdf";
    if (noteLike) return "note";
    if (attachmentLooksPdf(item)) return "file";
  }

  if (rawKind === "dpp_pdf") return "dpp_pdf";
  if (noteLike) return "note";

  // Test route only when there is no file to open directly.
  if (
    rawKind === "dpp_test" ||
    (!url && Boolean(safeString(item.testId || item.dppId)) && dppLike)
  ) {
    return "dpp_test";
  }

  return rawKind || "file";
}

function attachmentKindLabel(item: LectureAttachment) {
  const kind = attachmentResolvedKind(item);
  if (kind === "note") return "Notes PDF";
  if (kind === "dpp_pdf") return "DPP PDF";
  if (kind === "dpp_test") return "DPP Quiz / Test";
  return attachmentLooksPdf(item) ? "PDF File" : "Attachment";
}

function attachmentActionLabel(item: LectureAttachment) {
  const kind = attachmentResolvedKind(item);
  return kind === "dpp_test" ? "Open Test" : item.url ? "Open PDF" : "Open";
}

function attachmentGroupTitle(kind: LectureAttachment["kind"]) {
  if (kind === "note") return "NOTES";
  if (kind === "dpp_test") return "DPP";
  if (kind === "dpp_pdf") return "DPP PDF";
  return "FILES";
}

function resourceCardLabel(kind: LectureAttachment["kind"]) {
  if (kind === "note") return "Notes";
  if (kind === "dpp_test") return "DPP Quiz";
  if (kind === "dpp_pdf") return "DPP PDF";
  return "Study Material";
}

function AttachmentKindIcon({ item }: { item: LectureAttachment }) {
  const kind = attachmentResolvedKind(item);

  if (kind === "dpp_test") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 11l2 2 4-4" />
        <path d="M9 17h6" />
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 3.5h6" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8" />
      <path d="M8 17h6" />
    </svg>
  );
}


function lectureContentKey(lecture: Lecture) {
  const raw: any = lecture as any;
  return safeString(
    lecture.contentType ||
      lecture.type ||
      raw?.raw?.contentType ||
      raw?.raw?.type ||
      raw?.raw?.scheduleType ||
      ""
  ).toLowerCase();
}

function lectureDirectUrl(lecture: Lecture) {
  const raw: any = lecture as any;
  return (
    directResourceUrl(raw) ||
    directResourceUrl(raw?.raw) ||
    directResourceUrl(raw?.raw?.data) ||
    ""
  );
}

function lectureTestId(lecture: Lecture) {
  const raw: any = lecture as any;
  return safeString(
    raw?.testId ||
      raw?.dppTestId ||
      raw?.dppId ||
      raw?.raw?.testId ||
      raw?.raw?.dppTestId ||
      raw?.raw?.dppId ||
      raw?.raw?.test?._id ||
      raw?.raw?.test?.id ||
      raw?.raw?.testDetails?._id ||
      raw?.raw?.testDetails?.id ||
      raw?.raw?.quiz?._id ||
      raw?.raw?.quiz?.id ||
      raw?.raw?.quizDetails?._id ||
      raw?.raw?.quizDetails?.id ||
      raw?.raw?.dppDetails?.testId ||
      raw?.raw?.dppDetails?.dppTestId ||
      ""
  );
}

function lectureResourceKind(lecture: Lecture) {
  const type = lectureContentKey(lecture);
  const title = safeString(lecture.title).toLowerCase();

  const explicitVideo =
    type.includes("video") ||
    type.includes("lecture") ||
    type.includes("bulk_schedule") ||
    type.includes("live");

  if (explicitVideo) return "video";

  // PDF classification before quiz/test classification.
  if (type.includes("dpp") && type.includes("pdf")) return "dpp_pdf";

  if (type.includes("notes") || type === "note" || title.includes("notes")) {
    return "note";
  }

  if (type.includes("pdf")) return type.includes("dpp") ? "dpp_pdf" : "file";

  if (
    type.includes("dpp") &&
    (type.includes("quiz") || type.includes("test"))
  ) {
    return "dpp_test";
  }

  if (type.includes("test") || type.includes("quiz")) return "dpp_test";
  return "video";
}

function subjectPathCandidatesForLecture(lecture: Lecture) {
  const raw: any = (lecture as any)?.raw || {};
  const d =
    raw?.bulkScheduleDetails ||
    raw?.scheduleDetails ||
    raw?.videoDetails ||
    raw?.lectureDetails ||
    raw?.data?.bulkScheduleDetails ||
    raw?.data?.scheduleDetails ||
    raw?.data ||
    raw ||
    {};

  const subject =
    d?.subject ||
    d?.subjectId ||
    d?.batchSubject ||
    raw?.subject ||
    raw?.subjectId ||
    {};

  const out: string[] = [];
  const add = (value: any) => {
    const s = safeString(value);
    if (!s || out.includes(s)) return;
    out.push(s);
  };

  const directValues = [
    (lecture as any).subjectPath,
    (lecture as any).subjectSlug,
    (lecture as any).slug,
    (lecture as any).topicSlug,
    d?.subjectPath,
    d?.subjectSlug,
    d?.topicSlug,
    d?.topic_slug,
    d?.scheduleSlug,
    d?.schedule_slug,
    d?.contentSlug,
    d?.content_slug,
    d?.slug,
    raw?.subjectPath,
    raw?.subjectSlug,
    raw?.topicSlug,
    raw?.topic_slug,
    raw?.scheduleSlug,
    raw?.schedule_slug,
    raw?.contentSlug,
    raw?.content_slug,
    raw?.slug,
    subject?.slug,
    subject?.subjectSlug,
  ];

  directValues.forEach(add);

  // PW schedule payloads move slug/path fields between versions.
  // Scan raw schedule JSON for any key that looks like a slug/path.
  const seen = new Set<any>();
  const walk = (value: any, depth = 0) => {
    if (depth > 7 || value == null) return;
    if (Array.isArray(value)) {
      value.slice(0, 80).forEach((x) => walk(x, depth + 1));
      return;
    }
    if (typeof value !== "object" || seen.has(value)) return;
    seen.add(value);

    for (const [key, child] of Object.entries(value)) {
      const lower = key.toLowerCase();
      if (
        typeof child === "string" &&
        (
          lower.includes("slug") ||
          lower.includes("path") ||
          lower === "topic" ||
          lower === "title"
        )
      ) {
        const s = safeString(child);
        if (
          s &&
          (
            s.includes("-") ||
            lower.includes("slug") ||
            lower.includes("path")
          )
        ) {
          add(s);
        }
      }

      if (child && typeof child === "object") {
        walk(child, depth + 1);
      }
    }
  };

  walk(raw);

  // Title is last fallback because the exact PW path often contains
  // a longer slug than the visible lecture title.
  add(lecture.title);

  return out.slice(0, 20);
}



const ASSET_BASE = "https://pub-581429fd98da4c1491032a29e4ac9c0e.r2.dev";
const ENROLLED_BATCHES_KEY = "pwmax:enrolled-batches";
const ENROLLED_BATCH_IDS_KEY = "pwmax:enrolled-batch-ids";
const LEGACY_ENROLLED_BATCHES_KEY = "enrolled_batches";
const LEGACY_UNDERSCORE_ENROLLED_KEY = "pwmax_enrolled_batches";
const SELECTED_BATCH_ID_KEY = "pwmax_selected_batch_id_v1";
const SELECTED_KEY = "selected_batch";
const SELECTED_OBJECT_KEY = "pwmax:selected-batch-summary";
const LEGACY_SELECTED_KEY = "pwmax_selected_batch";
const LEGACY_SELECTED_OBJECT_KEY = "pwmax_selected_batch_object";
const THEME_KEY = "pwmax:theme";
const LEGACY_THEME_KEY = "pwmax_theme";
const TELEGRAM_LINK = "https://t.me/pw_max";
const TG_POPUP_SESSION_KEY = "pwmax_tg_popup_shown";
const PROFILE_NAME_CACHE_KEY = "pwmax:study:profile-name:v1";
const PROFILE_NAME_CACHE_AT_KEY = "pwmax:study:profile-name-saved-at:v1";

const STUDY_ANNOUNCEMENT_CACHE_TTL_MS = 30 * 60 * 1000;
function studyAnnouncementCacheKey(batchId: string) { return `pwmax:study:announcements:v4:${batchId}`; }
function readStudyAnnouncementCache(batchId: string): any[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(studyAnnouncementCacheKey(batchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items) || Date.now() - Number(parsed.at || 0) >= STUDY_ANNOUNCEMENT_CACHE_TTL_MS) {
      localStorage.removeItem(studyAnnouncementCacheKey(batchId)); return null;
    }
    return parsed.items;
  } catch { return null; }
}
function writeStudyAnnouncementCache(batchId: string, items: any[]) {
  try { localStorage.setItem(studyAnnouncementCacheKey(batchId), JSON.stringify({ at: Date.now(), items })); } catch {}
}
const STUDY_ANNOUNCEMENT_READ_PREFIX = "pwmax:study:announcement-read:v1:";
const STUDY_ANNOUNCEMENT_SEEN_PREFIX = "pwmax:study:announcement-seen-head:v1:";
function studyAnnouncementReadKey(batchId: string) { return `${STUDY_ANNOUNCEMENT_READ_PREFIX}${batchId}`; }
function studyAnnouncementSeenKey(batchId: string) { return `${STUDY_ANNOUNCEMENT_SEEN_PREFIX}${batchId}`; }
function readStudyAnnouncementReadIds(batchId: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(studyAnnouncementReadKey(batchId)) || "[]");
    return Array.isArray(parsed) ? parsed.map(String).slice(-500) : [];
  } catch { return []; }
}
function writeStudyAnnouncementReadIds(batchId: string, ids: string[]) {
  try { localStorage.setItem(studyAnnouncementReadKey(batchId), JSON.stringify([...new Set(ids)].slice(-500))); } catch {}
}
function readStudyAnnouncementSeenHead(batchId: string) {
  try { return safeString(localStorage.getItem(studyAnnouncementSeenKey(batchId))); } catch { return ""; }
}
function writeStudyAnnouncementSeenHead(batchId: string, id: string) {
  try {
    if (id) localStorage.setItem(studyAnnouncementSeenKey(batchId), id);
    else localStorage.removeItem(studyAnnouncementSeenKey(batchId));
  } catch {}
}
function studyAnnouncementHasMore(payload: any, rowCount: number) {
  if (typeof payload?.hasMore === "boolean") return payload.hasMore;
  if (typeof payload?.pagination?.hasMore === "boolean") return payload.pagination.hasMore;
  const next = payload?.nextPage ?? payload?.pagination?.nextPage ?? payload?.data?.nextPage;
  if (next === null || next === false || next === "") return false;
  if (next != null) return true;
  return rowCount > 0;
}
const STUDY_RESOURCE_NOTE_ICON = "data:image/png;base64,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";
const AI_GURU_AVATAR = "data:image/png;base64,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nKGTEAEiQASIABEgAkSACBABIkAECgMBBDgIcwrDSHJlDPd2IzQFUADX16DTFjOknQWwWK1R8YmI8GMTjUYzcjY5MqvVhiyMKIIDCqSdUiJABIgAESACRIAIEAEiQASIQIETQGiDAKfAh5FbA7jn26EpgIK5xD4GF7MAGAoi/LhEY2Rswq3ouPC7sRAoyMKIIjiQEAEiQASIABEgAkSACBABIkAECgkBxP8IbQrJYHI+jPuhBZoCKLCrjJeKf7q/CCiw0VDHRIAIEAEiQASIABEgAkSACBCBrBBAOIOgJis1CrXvfTI4mgIoyAtt0GmD/bx1mlT/U2BBDoj6JgJEgAgQASJABIgAESACRIAIZEZAp9EgkEE4k5ljkSm/fwZKUwAFfK3VKlVAMUOAjwGvogIeCnVPBIgAESACRIAIEAEiQASIABFwSwBhC4IXhDAIZNw6FqXC+2qsNAVQKC63TqvBq6iEv4+/t94LGbyeOC8UI6NBEAEiQASIABEgAkSACBABInAfE1BxrlGrEKQgVEHAgrAF8cq9xON+OxeaAihEVxyvLoNO6+etD/L1xqurVPFiJESACBABIkAEiAARIAJEgAgQgQIkgMAE4QmCFIQqCFgKUfiUG0O5D9ugKYD78KLTKRMBIkAEiAARIAJEgAgQASJABO53Avfn+dMUwP153emsiQARIAJEgAgQASJABIgAESAC9y+B+/bMaQrgvr30dOJEgAgQASJABIgAESACRIAIEIH7kcD9fM40BXA/X306dyJABIgAESACRIAIEAEiQASIwP1F4D4/W5oCuM9vADp9IkAEiAARIAJEgAgQASJABIjA/UKAzpOmAOgeIAJEgAgQASJABIgAESACRIAIEIF7nwCdIQjQFAAgkBABIkAEiAARIAJEgAgQASJABIjAvUyAzk0SoCkAyYFSIkAEiAARIAJEgAgQASJABIgAEbg3CdBZOQjQFIADBSlEgAgQASJABIgAESACRIAIEAEicK8RoPNxJkBTAM40SCcCRITgeNkAABAASURBVIAIEAEiQASIABEgAkSACBCBe4cAnUkaAjQFkAYIZYkAESACRIAIEAEiQASIABEgAkTgXiBA55CeQAFPAZy9yyHph+XGouJMr+FeWnei03C4uWmEiogAESACRIAIEAEiQASIABEgAkQgrwkg3IPkdS8u2yejSwIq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AkSACBABIkAEiAARIAJEIC2BQYMGIcz8OYPN2Qw3OKetT/mMCWRtCkCyBmXnBpF1aXf2yS3dZLHZPAvs4WbO8RyA89RLbp1CUWhHV/uFeSuXzxvzYAX77FZRGDSNkQgQASJABIgAESACRIAIEIF7g8DAgQOxBu9S0hvhfG+cdf6chadTAOlBy/FlZJelmabeGgbJ1M3hYLUxo8WWaWgv3ZA6KpJCBIgAESACRIAIEAEiQASIABEgAvlMAOEeJLc6pXZyTsDTKYCc9+SyherFbRCXRRkZEdgbzbYEkztJMtvgllELZCcCRIAIEAEiQASIABEgAkSACBCBfCCAcA+SKx1RI7lCoICnAHLlHKgRIkAEiAARIAJEgAgQASJABIgAEbiHCdCp5RYBmgLILZLUDhEgAkSACBABIkAEiAARIAJEgAjkPgFqMRcJ0BRALsKkpogAESACRIAIEAEiQASIABEgAkQgNwlQW7lLgKYAcpcntUYEiAARIAL9EF6wAAAQAElEQVREgAgQASJABIgAESACuUOAWsl1AjQFkOtIqUEiQASIABEgAkSACBABIkAEiAARyCkBqp8XBGgKIC+oUptEgAgQASJABIgAESACRIAIEAEikH0CVDOPCNAUQB6BpWaJABEgAkSACBABIkAEiAARIAJEIDsEqE7eEaApgLxjSy0TASJABIgAESACRIAIEAEiQASIQNYIkHeeEqApgDzFS40TASJABIgAESACRIAIEAEiQASIgKcEyC+vCdAUQF4TpvaJABEgAkSACBABIkAEiAARIAJEIHMC5JEPBGgKIB8gUxdEgAgQASJABIgAESACRIAIEAEi4I4AleUPAdWtiMjr4REkRIAIEAEiQASIABEgAkSACBABIkAECoQAdZo/BBD+qyqUDqxavgQJEbgPCViZplKZQEjlskFVygVLyTmHKuVLCClXokq5EpXRLL2+iAARIAJEgAgQASJABIgAEciYQM6fwO+NFhBEiPChnIgjoENy/bwQ/tMfAuTPty2ol0JKwGazD8zm0OyGbB6S25PVbczGuFQpJQJEgAgQASJABIgAESACRCAdATI4CIjAwYac2HGApGjI5JLQFEAugaRmiiYBRP6I/ZE6hu+sO4xZVvLixZrlQVAFIkAEiAARIAJEgAgQASJQqAnQ4DIkkGcBBU0BZMicCu4HAlimV2J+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";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "";

// Public schedule GETs use the dedicated CDN hostname so they pass through
// Cloudflare -> Gcore before reaching the PWMax Worker. Other/private API
// calls stay on the existing ACTIVE_SITE_URL / same-origin API path.
const PUBLIC_SCHEDULE_API_BASE = "https://api.pwmax.live";

function apiUrl(path: string) {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (!API_BASE) return cleanPath;
  return `${API_BASE.replace(/\/+$/, "")}${cleanPath}`;
}

function isPublicSchedulePath(path: string) {
  const cleanPath = (path.startsWith("/") ? path : `/${path}`).split("?", 1)[0];
  return (
    cleanPath === "/api/weekly-schedules" ||
    cleanPath === "/api/schedule" ||
    cleanPath === "/api/study/fast-schedule"
  );
}

function isPublicAuxApiPath(path: string) {
  const cleanPath = (path.startsWith("/") ? path : `/${path}`).split("?", 1)[0];
  return cleanPath === "/api/schedule-details";
}

function fastApiUrl(path: string) {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (isPublicSchedulePath(cleanPath) || isPublicAuxApiPath(cleanPath)) {
    return `${PUBLIC_SCHEDULE_API_BASE}${cleanPath}`;
  }
  return apiUrl(cleanPath);
}

const PAGE_RUNTIME_CACHE = "pwmax-study-one-file-runtime-v4-cdn";
const LEGACY_PAGE_RUNTIME_CACHE = "pwmax-study-one-file-runtime-v3-smart-30m-90d";
const LEGACY_OFFLINE_SCHEDULE_CACHE_PREFIX = "pwmax:study:schedule:v1";
const PRESENT_CACHE_TTL_MS = 30 * 60 * 1000;
const ATTACHMENT_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const PAST_ENDED_CACHE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const CLIENT_CACHE_SAVED_AT_HEADER = "x-pwmax-client-cache-saved-at";
const CLIENT_CACHE_TTL_HEADER = "x-pwmax-client-cache-ttl";

function cacheTtlForDate(dateValue?: string) {
  const target = safeString(dateValue).slice(0, 10);
  if (target && /^\d{4}-\d{2}-\d{2}$/.test(target) && target < localToday()) {
    return PAST_ENDED_CACHE_TTL_MS;
  }
  return PRESENT_CACHE_TTL_MS;
}

function cacheTtlForUrl(url: string) {
  try {
    const absolute =
      typeof window !== "undefined"
        ? new URL(url, window.location.origin)
        : new URL(url, "https://pwmax.local");

    const path = absolute.pathname;

    if (path.endsWith("/api/schedule-details")) {
      return ATTACHMENT_CACHE_TTL_MS;
    }

    if (path.endsWith("/api/weekly-schedules")) {
      const requestDate =
        absolute.searchParams.get("date") ||
        absolute.searchParams.get("endDate") ||
        absolute.searchParams.get("startDate") ||
        "";

      return cacheTtlForDate(requestDate);
    }
  } catch {}

  // Profile/current metadata stays fresh enough without hammering the API.
  return PRESENT_CACHE_TTL_MS;
}

function clientCacheKey(url: string) {
  try {
    const absolute =
      typeof window !== "undefined"
        ? new URL(url, window.location.origin)
        : new URL(url, "https://pwmax.local");

    // These existed only to force a fresh Worker/upstream request. They must NOT
    // create a new browser cache key every render.
    absolute.searchParams.delete("_ts");
    absolute.searchParams.delete("refresh");
    absolute.searchParams.sort();

    return absolute.toString();
  } catch {
    return url
      .replace(/([?&])_ts=[^&]*/gi, "$1")
      .replace(/([?&])refresh=[^&]*/gi, "$1")
      .replace(/[?&]$/, "");
  }
}

async function readFreshRuntimeCache(cacheKey: string, ttlMs: number) {
  if (typeof window === "undefined" || !("caches" in window)) return null;

  try {
    const cache = await caches.open(PAGE_RUNTIME_CACHE);
    const cached = await cache.match(cacheKey);
    if (!cached) return null;

    const savedAt = Number(cached.headers.get(CLIENT_CACHE_SAVED_AT_HEADER) || 0);
    const fresh =
      Number.isFinite(savedAt) &&
      savedAt > 0 &&
      Date.now() - savedAt < ttlMs;

    if (!fresh) {
      await cache.delete(cacheKey).catch(() => false);
      return null;
    }

    const data = await cached.clone().json().catch(() => null);
    return { res: cached, data, fromClientCache: true };
  } catch {
    return null;
  }
}

async function writeRuntimeCache(cacheKey: string, res: Response, ttlMs: number) {
  if (
    !res.ok ||
    typeof window === "undefined" ||
    !("caches" in window)
  ) {
    return;
  }

  try {
    const body = await res.clone().arrayBuffer();
    const headers = new Headers(res.headers);
    headers.set(CLIENT_CACHE_SAVED_AT_HEADER, String(Date.now()));
    headers.set(CLIENT_CACHE_TTL_HEADER, String(ttlMs));

    const stored = new Response(body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });

    const cache = await caches.open(PAGE_RUNTIME_CACHE);
    await cache.put(cacheKey, stored);
  } catch {}
}

async function fastJson(path: string, signal?: AbortSignal) {
  const publicScheduleRequest = isPublicSchedulePath(path);
  const publicApiRequest = publicScheduleRequest || isPublicAuxApiPath(path);
  const url = fastApiUrl(path);

  // Public schedule data is intentionally NOT stored in localStorage or the
  // JS Cache API anymore. The native HTTP cache may use ETag automatically,
  // while Cloudflare + Gcore remain the shared quota-saving cache layers.
  if (publicScheduleRequest) {
    const res = await fetch(
      new Request(url, {
        method: "GET",
        credentials: "omit",
        cache: "default",
        signal,
        headers: { accept: "application/json, text/plain, */*" },
      })
    );
    const data = await res.clone().json().catch(() => null);
    return { res, data, fromClientCache: false };
  }

  // Non-public calls (currently schedule-details) keep the existing client
  // runtime cache until their CDN policy is migrated separately.
  const cacheKey = clientCacheKey(url);
  const ttlMs = cacheTtlForUrl(url);
  const cached = await readFreshRuntimeCache(cacheKey, ttlMs);
  if (cached) return cached;

  const request = new Request(url, {
    method: "GET",
    credentials: publicApiRequest ? "omit" : "include",
    cache: publicApiRequest ? "default" : "no-store",
    signal,
    headers: publicApiRequest
      ? { accept: "application/json, text/plain, */*" }
      : {
          accept: "application/json, text/plain, */*",
          "x-pwmax-client": "study-one-file-cache-smart-30m-90d",
        },
  });

  try {
    const res = await fetch(request);
    const data = await res.clone().json().catch(() => null);
    if (res.ok) await writeRuntimeCache(cacheKey, res, ttlMs);
    return { res, data, fromClientCache: false };
  } catch (error) {
    if (typeof window !== "undefined" && "caches" in window) {
      try {
        const cache = await caches.open(PAGE_RUNTIME_CACHE);
        const stale = await cache.match(cacheKey);
        if (stale) {
          const data = await stale.clone().json().catch(() => null);
          return { res: stale, data, fromClientCache: true };
        }
      } catch {}
    }
    throw error;
  }
}

function r2(path: string) {
  return encodeURI(`${ASSET_BASE}/${path.replace(/^\/+/, "")}`);
}

function localToday() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}


function mediaValue(...values: any[]): string {
  const queue = [...values];

  while (queue.length) {
    const value = queue.shift();

    if (!value) continue;

    if (typeof value === "string") {
      const result = value.trim();
      if (result) return result;
      continue;
    }

    if (Array.isArray(value)) {
      queue.unshift(...value);
      continue;
    }

    if (typeof value === "object") {
      queue.unshift(
        value.url,
        value.imageUrl,
        value.image_url,
        value.image,
        value.profilePic,
        value.profileImage,
        value.profileImageUrl,
        value.thumbnailUrl,
        value.thumbnail,
        value.src
      );
    }
  }

  return "";
}

function normalizeLectureForCard(item: any): Lecture {
  const teacher =
    item?.teacher ||
    item?.teacherDetails ||
    item?.faculty ||
    item?.facultyDetails ||
    item?.teacherData ||
    item?.facultyData ||
    item?.teachers?.[0] ||
    item?.faculties?.[0] ||
    item?.videoDetails?.teacher ||
    item?.videoDetails?.faculty ||
    {};

  let teacherImageUrl = mediaValue(
    item?.teacherImageUrl,
    item?.teacher_image_url,
    item?.teacherImage,
    item?.teacher_image,
    item?.facultyImageUrl,
    item?.faculty_image_url,
    item?.facultyImage,
    item?.faculty_image,
    teacher?.imageUrl,
    teacher?.image_url,
    teacher?.image,
    teacher?.profilePic,
    teacher?.profileImage,
    teacher?.profileImageUrl,
    item?.videoDetails?.teacherImageUrl,
    item?.videoDetails?.facultyImageUrl
  );

  if (teacherImageUrl.startsWith("//")) {
    teacherImageUrl = `https:${teacherImageUrl}`;
  }

  let scheduleImageUrl = mediaValue(
    item?.scheduleImageUrl,
    item?.schedule_image_url,
    item?.thumbnailUrl,
    item?.thumbnail_url,
    item?.videoDetails?.thumbnailUrl,
    item?.videoDetails?.imageUrl,
    item?.imageUrl,
    item?.image
  );

  if (scheduleImageUrl.startsWith("//")) {
    scheduleImageUrl = `https:${scheduleImageUrl}`;
  }

  const teacherId = String(
    item?.teacherId ||
      item?.teacher_id ||
      item?.facultyId ||
      item?.faculty_id ||
      teacher?._id ||
      teacher?.id ||
      ""
  ).trim();

  const title = String(
    item?.title ||
      item?.topic ||
      item?.name ||
      item?.videoDetails?.name ||
      "Class"
  ).trim();

  const teacherName = String(
    item?.teacherName ||
      item?.teacher_name ||
      item?.facultyName ||
      item?.faculty_name ||
      teacher?.name ||
      teacher?.fullName ||
      teacher?.displayName ||
      item?.subjectName ||
      "PW Faculty"
  ).trim();

  return {
    ...item,
    id: String(
      item?.id ||
        item?._id ||
        item?.childId ||
        item?.scheduleId ||
        `${title}-${item?.startTime || ""}`
    ),
    batchId: String(item?.batchId || item?.batch_id || ""),
    subjectId: String(
      item?.subjectId ||
        item?.batchSubjectId ||
        item?.subject_id ||
        ""
    ),
    childId: String(
      item?.childId ||
        item?.videoId ||
        item?.videoDetails?._id ||
        item?.id ||
        item?._id ||
        ""
    ),
    scheduleId: String(
      item?.scheduleId ||
        item?.schedule_id ||
        item?._id ||
        item?.id ||
        ""
    ),
    subjectPath: String(
      item?.subjectPath ||
        item?.subject_path ||
        item?.topicSlug ||
        item?.topic_slug ||
        item?.slug ||
        ""
    ),
    subjectSlug: String(
      item?.subjectSlug ||
        item?.subject_slug ||
        item?.subject?.slug ||
        ""
    ),
    slug: String(item?.slug || ""),
    topicSlug: String(item?.topicSlug || item?.topic_slug || ""),
    title,
    teacherName,
    teacherImageUrl,
    scheduleImageUrl,
    imageUrl: scheduleImageUrl,
    image: scheduleImageUrl,
    thumbnailUrl: scheduleImageUrl,
    subjectName: String(item?.subjectName || item?.subject?.name || ""),
    contentType: String(
      item?.contentType ||
        item?.content_type ||
        item?.materialType ||
        item?.material_type ||
        ""
    ),
    type: String(item?.type || item?.classType || item?.videoType || ""),
    startTime: String(
      item?.startTime ||
        item?.start_time ||
        item?.date ||
        item?.scheduledAt ||
        ""
    ),
    endTime: String(
      item?.endTime ||
        item?.end_time ||
        item?.endsAt ||
        item?.endDate ||
        ""
    ),
    status: item?.status,
    isLocked: Boolean(item?.isLocked),
    teacherId,
  };
}

function itemsFromSchedulePayload(data: any): Lecture[] {
  const arr = Array.isArray(data?.items)
    ? data.items
    : Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data?.results)
    ? data.results
    : Array.isArray(data?.data?.items)
    ? data.data.items
    : Array.isArray(data?.data?.data)
    ? data.data.data
    : [];
  return arr.map(normalizeLectureForCard);
}

const teacherImageWarmSet = new Set<string>();

function preloadTeacherImages(items: Lecture[]) {
  try {
    const urls = Array.from(
      new Set(items.map(lectureCardImageSrc).filter(Boolean))
    ).slice(0, 48);

    for (const url of urls) {
      if (teacherImageWarmSet.has(url)) continue;
      teacherImageWarmSet.add(url);

      const img = new Image();
      img.decoding = "async";
      img.loading = "eager";
      try {
        (img as any).fetchPriority = "high";
      } catch {}
      img.src = url;

      if (typeof img.decode === "function") {
        void img.decode().catch(() => undefined);
      }
    }
  } catch {}
}

function batchName(batch?: Batch) {
  return batch?.name || batch?.title || "Select Batch";
}

function batchImage(batch?: Batch) {
  return batch?.image_url || batch?.imageUrl || "";
}

function batchDesc(batch?: Batch) {
  return batch?.description || batch?.subtitle || batch?.exam || "For Students";
}

function batchKey(batch?: Batch) {
  return String(batchName(batch)).toLowerCase().replace(/\s+/g, " ").trim();
}

function scheduleId(batch?: Batch) {
  return String(
    batch?.scheduleBatchId ||
    batch?.externalId ||
    batch?.pwBatchId ||
    batch?.pw_batch_id ||
    batch?.batchId ||
    batch?.id ||
    ""
  ).trim();
}

function normalizeBatch(raw: any): Batch {
  const name =
    raw?.name ||
    raw?.title ||
    raw?.batchName ||
    raw?.batch_name ||
    raw?.displayName ||
    "Untitled Batch";

  const id =
    raw?.id ||
    raw?._id ||
    raw?.slug ||
    raw?.batchId ||
    raw?.batch_id ||
    String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-");

  let upstream =
    raw?.scheduleBatchId ||
    raw?.schedule_batch_id ||
    raw?.externalId ||
    raw?.external_id ||
    raw?.pwBatchId ||
    raw?.pw_batch_id ||
    raw?.penpencilBatchId ||
    raw?.penpencil_batch_id ||
    raw?.batchId ||
    raw?.batch_id ||
    id;

  const image =
    raw?.image_url ||
    raw?.imageUrl ||
    raw?.image ||
    raw?.banner ||
    raw?.bannerUrl ||
    raw?.thumbnail ||
    raw?.thumbnailUrl ||
    "";

  return {
    id: String(id),
    batchId: String(upstream),
    scheduleBatchId: String(upstream),
    externalId: String(upstream),
    name: String(name),
    title: String(name),
    language: raw?.language || raw?.lang || "Hinglish",
    image_url: image ? String(image) : "",
    imageUrl: image ? String(image) : "",
    start_date: raw?.start_date || raw?.startDate || raw?.startsAt || "",
    startDate: raw?.start_date || raw?.startDate || raw?.startsAt || "",
    end_date: raw?.end_date || raw?.endDate || raw?.endsAt || "",
    endDate: raw?.end_date || raw?.endDate || raw?.endsAt || "",
    description: raw?.description || raw?.subtitle || raw?.exam || "For Students",
    subtitle: raw?.subtitle || raw?.description || raw?.exam || "For Students",
    exam: raw?.exam || "",
  };
}

function parseStoredBatches(raw: string | null): Batch[] {
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    return parsed
      .map((item) => {
        if (typeof item === "string") {
          const id = item.trim();
          return id ? normalizeBatch({ id, batchId: id, name: `Batch ${id.slice(-6)}` }) : null;
        }

        return item && typeof item === "object" ? normalizeBatch(item) : null;
      })
      .filter((item): item is Batch => Boolean(item?.id));
  } catch {
    return [];
  }
}

function uniqueLocalBatches(items: Batch[]) {
  const seen = new Set<string>();
  const output: Batch[] = [];

  for (const raw of items) {
    const batch = normalizeBatch(raw);
    const key = String(batch.id || scheduleId(batch) || batchName(batch)).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    output.push(batch);
  }

  return output;
}

function readEnrolled(): Batch[] {
  try {
    const primary = parseStoredBatches(localStorage.getItem(ENROLLED_BATCHES_KEY));
    if (primary.length) return uniqueLocalBatches(primary);

    const legacy = parseStoredBatches(localStorage.getItem(LEGACY_ENROLLED_BATCHES_KEY));
    if (legacy.length) return uniqueLocalBatches(legacy);

    const underscore = parseStoredBatches(localStorage.getItem(LEGACY_UNDERSCORE_ENROLLED_KEY));
    if (underscore.length) return uniqueLocalBatches(underscore);

    const rawIds = localStorage.getItem(ENROLLED_BATCH_IDS_KEY);
    const ids = rawIds ? JSON.parse(rawIds) : [];
    if (Array.isArray(ids)) {
      return uniqueLocalBatches(
        ids
          .map((id) => String(id || "").trim())
          .filter(Boolean)
          .map((id) => normalizeBatch({ id, batchId: id, name: `Batch ${id.slice(-6)}` }))
      );
    }
  } catch {}

  return [];
}

function readSelectedValue() {
  return (
    localStorage.getItem(SELECTED_BATCH_ID_KEY) ||
    localStorage.getItem(SELECTED_KEY) ||
    localStorage.getItem("pwmax_selected_schedule_batch") ||
    localStorage.getItem(LEGACY_SELECTED_KEY) ||
    ""
  ).trim();
}

function batchMatchesSelected(batch: Batch, value: string) {
  if (!value) return false;
  const wanted = String(value).trim();
  return [
    batch.id,
    batch.batchId,
    batch.scheduleBatchId,
    batch.externalId,
    batch.pwBatchId,
    batch.pw_batch_id,
    scheduleId(batch),
  ].some((candidate) => String(candidate || "").trim() === wanted);
}

function clearSelectedLocal() {
  localStorage.removeItem(SELECTED_BATCH_ID_KEY);
  localStorage.removeItem(SELECTED_KEY);
  localStorage.removeItem(SELECTED_OBJECT_KEY);
  localStorage.removeItem(LEGACY_SELECTED_KEY);
  localStorage.removeItem(LEGACY_SELECTED_OBJECT_KEY);
  localStorage.removeItem("pwmax_selected_schedule_batch");
  document.cookie = "selected_batch=; path=/; max-age=0; SameSite=Lax";
}

function writeSelected(batch: Batch) {
  const normalized = normalizeBatch(batch);
  const sid = scheduleId(normalized);

  // Canonical schedule id: this is enough for the Study schedule API.
  // No /api/db-batch lookup is needed before fetching the schedule.
  localStorage.setItem(SELECTED_BATCH_ID_KEY, sid);
  localStorage.setItem(SELECTED_KEY, sid);
  localStorage.setItem(SELECTED_OBJECT_KEY, JSON.stringify(normalized));

  // Legacy keys are kept so existing PW MAX pages continue to read the same selection.
  localStorage.setItem(LEGACY_SELECTED_KEY, String(normalized.id));
  localStorage.setItem(LEGACY_SELECTED_OBJECT_KEY, JSON.stringify(normalized));
  localStorage.setItem("pwmax_selected_schedule_batch", sid);

  document.cookie = `selected_batch=${encodeURIComponent(sid)}; path=/; max-age=7776000; SameSite=Lax`;
}

function formatDate(date: string) {
  return new Date(date + "T00:00:00").toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function timeText(value?: string) {
  if (!value) return "";
  return new Date(value).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function timeRangeText(lecture: Lecture) {
  const start = timeText(lecture.startTime);
  const end = timeText(lecture.endTime);

  if (start && end && start !== end) return `${start} - ${end}`;
  return start || end || "";
}

function startsIn(value?: string) {
  if (!value) return "";
  const ms = new Date(value).getTime() - Date.now();
  if (ms <= 0) return "Starting soon";

  const totalMinutes = Math.ceil(ms / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;

  if (h <= 0) return `Starts in ${m} min`;
  return m ? `Starts in ${h} hrs ${m} min` : `Starts in ${h} hrs`;
}

function liveAfterText(startTime?: string) {
  if (!startTime) return "some time";

  const diff = new Date(startTime).getTime() - Date.now();
  if (diff <= 0) return "a few moments";

  const totalMinutes = Math.ceil(diff / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours <= 0) {
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }

  if (hours < 24) {
    return minutes
      ? `${hours} hour${hours === 1 ? "" : "s"} ${minutes} minute${minutes === 1 ? "" : "s"}`
      : `${hours} hour${hours === 1 ? "" : "s"}`;
  }

  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

function scheduleTimeText(lecture: Lecture) {
  const status = String(lecture.status || "").toLowerCase();

  if (status === "live") {
    return timeRangeText(lecture) || "Live now";
  }

  return timeText(lecture.startTime) || timeRangeText(lecture);
}

function normalizeLectureText(value?: string) {
  return String(value || "")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/[’']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function minuteKey(value?: string) {
  if (!value) return "";
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return "";
  return String(Math.floor(time / 60000));
}

function lectureVisibleKey(item: Lecture) {
  // Duplicate card means: same teacher + same title + same start/end time.
  // Different class title/time/teacher will NEVER be removed.
  return [
    normalizeLectureText(item.title),
    normalizeLectureText(item.teacherName),
    minuteKey(item.startTime),
    minuteKey(item.endTime),
  ].join("|");
}

function cleanScheduleItems(items: Lecture[]) {
  const seen = new Set<string>();
  const output: Lecture[] = [];

  for (const item of items) {
    const key = lectureVisibleKey(item);

    if (key && seen.has(key)) continue;

    if (key) seen.add(key);
    output.push(item);
  }

  return output.sort((a, b) => {
    const ta = new Date(a.startTime || "").getTime();
    const tb = new Date(b.startTime || "").getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });
}

function lectureReactKey(lecture: Lecture, index: number) {
  return [
    lecture.childId || lecture.id || "lecture",
    lecture.subjectId || "",
    minuteKey(lecture.startTime),
    normalizeLectureText(lecture.title),
    normalizeLectureText(lecture.teacherName),
    index,
  ].join("-");
}



function getImageUrl(url?: string) {
  const src = String(url || "").trim();
  if (!src || src === "undefined" || src === "null") return "";

  // Zero-Worker image path: never proxy lecture images through /api/image.
  // Let the browser fetch PW/static image bytes directly so image loads do not
  // consume Cloudflare Worker invocations.
  if (src.startsWith("//")) return `https:${src}`;

  if (src.startsWith("http://") || src.startsWith("https://")) {
    return src;
  }

  return src.startsWith("/")
    ? `https://static.pw.live${src}`
    : `https://static.pw.live/${src}`;
}

function teacherPlaceholderDataUrl(name?: string) {
  const words = String(name || "PW Faculty").trim().split(/\s+/).filter(Boolean);
  const initials = `${words[0]?.[0] || "P"}${words[1]?.[0] || "W"}`.toUpperCase();
  const safeInitials = initials.replace(/[^A-Z0-9]/g, "").slice(0, 2) || "PW";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="220" viewBox="0 0 360 220">` +
    `<rect width="360" height="220" fill="#e5e7eb"/>` +
    `<circle cx="180" cy="100" r="58" fill="#111827"/>` +
    `<text x="180" y="116" text-anchor="middle" font-family="Arial" font-size="46" font-weight="900" fill="#fff">${safeInitials}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}


function teacherImageSrc(lecture: Lecture) {
  // Best path: weekly-schedules?all=1 already carries the real teacher image.
  const rawSrc = String((lecture as any)?.teacherImageUrl || "").trim();
  const normalized = rawSrc ? getImageUrl(rawSrc) : "";
  if (normalized) return normalized;

  // Separate request only when the combined schedule has no image.
  const teacherId = safeString(
    (lecture as any)?.teacherId ||
      (lecture as any)?.teacherIds?.[0] ||
      (lecture as any)?.raw?.teacherId ||
      (lecture as any)?.raw?.facultyId
  );
  if (teacherId) {
    const params = new URLSearchParams({
      id: teacherId,
      name: safeString((lecture as any)?.teacherName || "PW Faculty"),
      batchId: safeString((lecture as any)?.batchId),
    });
    return `${PUBLIC_SCHEDULE_API_BASE}/api/teacher-avatar?${params.toString()}`;
  }

  const schedule = scheduleImageSrc(lecture);
  if (schedule) return schedule;
  return teacherPlaceholderDataUrl(String((lecture as any)?.teacherName || "PW Faculty"));
}


function scheduleImageSrc(lecture: Lecture) {
  const src = String(
    lecture.thumbnailUrl ||
      lecture.imageUrl ||
      lecture.image ||
      ""
  ).trim();

  return src ? getImageUrl(src) : "";
}

function lectureCardImageSrc(lecture: Lecture) {
  // Teacher photo stays primary for Upcoming, Live and Ended.
  return teacherImageSrc(lecture) || scheduleImageSrc(lecture);
}

function lectureCardFallbackSrc(lecture: Lecture) {
  const primary = lectureCardImageSrc(lecture);
  const schedule = scheduleImageSrc(lecture);

  if (schedule && primary !== schedule) return schedule;

  // Final fallback is embedded in the page: zero HTTP/API request.
  return teacherPlaceholderDataUrl(
    String((lecture as any)?.teacherName || "PW Faculty")
  );
}

function lectureStatus(lecture: Lecture) {
  const rawStatus = String((lecture as any)?.status || "").toLowerCase();
  const rawTag = String((lecture as any)?.tag || "").toLowerCase();
  const start = lecture.startTime ? new Date(lecture.startTime).getTime() : NaN;
  const end = lecture.endTime ? new Date(lecture.endTime).getTime() : NaN;
  const now = Date.now();

  if (
    rawStatus.includes("completed") ||
    rawStatus.includes("ended") ||
    rawStatus.includes("expired") ||
    rawTag.includes("ended")
  ) {
    return "ended";
  }

  if (Number.isFinite(end) && now >= end) return "ended";
  if (Number.isFinite(start) && now >= start && (!Number.isFinite(end) || now < end)) return "live";
  return "upcoming";
}

function statusText(lecture: Lecture) {
  const status = lectureStatus(lecture);
  if (status === "live") return "LIVE";
  if (status === "upcoming") return "UPCOMING";
  return "ENDED";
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
  document.documentElement.setAttribute("data-theme", resolved);
}

function getThemeIcon(theme: string) {
  if (theme === "light") return "☼";
  if (theme === "dark") return "☾";
  return "▤";
}

function logoutUser() {
  try {
    localStorage.removeItem(ENROLLED_BATCHES_KEY);
    localStorage.removeItem(ENROLLED_BATCH_IDS_KEY);
    localStorage.removeItem(LEGACY_ENROLLED_BATCHES_KEY);
    localStorage.removeItem(LEGACY_UNDERSCORE_ENROLLED_KEY);
    clearSelectedLocal();
    localStorage.removeItem(PROFILE_NAME_CACHE_KEY);
    localStorage.removeItem(PROFILE_NAME_CACHE_AT_KEY);
    sessionStorage.clear();

    if ("caches" in window) {
      void caches.delete(PAGE_RUNTIME_CACHE).catch(() => false);
    }

    fetch(apiUrl("/api/auth/logout"), { method: "GET", credentials: "include" }).catch(() => {});
  } catch {}
  window.location.href = "/auth?next=/study";
}

const CSS = `
*{box-sizing:border-box}
body{margin:0}
:root{
  --bg:#f6f8fc;--panel:#fff;--panel2:#f8fbff;--text:#0f172a;--muted:#64748b;--border:#d9e5f4;
  --soft:#f1f5f9;--active:linear-gradient(100deg,#2563eb,#1d4ed8);--activeText:#fff;--accent:#2563eb;--shadow:0 1px 3px rgba(15,23,42,.06);
}
html[data-pw-theme="dark"]{
  --bg:#0b1220;--panel:#111827;--panel2:#172033;--text:#f8fafc;--muted:#94a3b8;--border:#2b3a52;
  --soft:#1e293b;--active:linear-gradient(100deg,#3b82f6,#2563eb);--activeText:#fff;--shadow:0 2px 12px rgba(0,0,0,.30);
}
.pw-page{display:flex;min-height:100vh;background:radial-gradient(circle at 88% 4%,rgba(37,99,235,.09),transparent 25%),linear-gradient(180deg,var(--panel2) 0%,var(--bg) 100%);color:var(--text);font-family:Inter,Arial,system-ui,sans-serif}
.pw-side{width:256px;min-width:256px;height:100vh;position:sticky;top:0;background:var(--panel);border-right:1px solid var(--border);box-shadow:none;z-index:40}
.pw-brand{height:74px;display:flex;align-items:center;gap:10px;padding:0 24px;border-bottom:1px solid var(--border);font-size:16px;font-weight:800;letter-spacing:.02em}
.pw-logo{width:40px!important;height:40px!important;border-radius:50%;object-fit:cover;background:var(--soft);box-shadow:0 5px 18px rgba(37,99,235,.14)}
.pw-nav{padding:16px 7px;display:flex;flex-direction:column;gap:4px}
.pw-nav a{min-height:46px;display:flex;align-items:center;gap:12px;padding:13px 16px;border-radius:6px;color:var(--text);text-decoration:none;font-size:14px;font-weight:500;transition:.15s}
.pw-nav a:hover{background:var(--soft)}
.pw-nav a.active{background:var(--active);color:var(--activeText);box-shadow:0 9px 22px rgba(37,99,235,.18)}
.pw-main{flex:1;min-width:0}
.pw-head{height:58px;border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--panel) 96%,transparent);display:flex;align-items:center;justify-content:space-between;padding:0 20px;position:sticky;top:0;z-index:35;box-shadow:0 1px 3px rgba(15,23,42,.06);backdrop-filter:blur(10px)}
.pw-head-left{display:flex;align-items:center;gap:12px}
.pw-mobile-menu{display:none;border:0;background:transparent;color:var(--text);font-size:18px;cursor:pointer}
.pw-back{border:0;background:transparent;color:var(--text);display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer}
.pw-right{display:flex;align-items:center;gap:14px;font-size:14px;position:relative}
.pw-theme{border:0;background:transparent;color:var(--text);font-size:19px;cursor:pointer;width:28px;height:28px;display:flex;align-items:center;justify-content:center}
.pw-avatar{width:34px;height:34px;border-radius:50%;border:0;background:var(--soft);color:var(--text);display:flex;align-items:center;justify-content:center;font-size:13px;cursor:pointer}
.pw-menu{position:absolute;right:0;top:42px;width:220px;background:var(--panel);border:1px solid var(--border);border-radius:9px;box-shadow:0 10px 30px rgba(15,23,42,.18);z-index:80;overflow:hidden}
.pw-menu.theme{right:50px;width:170px}
.pw-menu button{width:100%;height:43px;border:0;background:var(--panel);color:var(--text);text-align:left;padding:0 14px;font-size:14px;cursor:pointer}
.pw-menu button:hover{background:var(--soft)}
.pw-menu button.logout{background:#ef4444;color:white;font-weight:900}
.pw-wrap{max-width:1078px;margin:0 auto;padding:20px 16px}
.pw-card{border:1px solid var(--border);border-radius:12px;background:var(--panel);box-shadow:var(--shadow)}
.study-card{padding:26px 26px 24px}
.study-top{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;margin-bottom:28px}
.select-box{display:grid;gap:8px}
.select-box label{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);font-weight:900;line-height:1.1}
.select-box select{width:200px!important;min-width:200px!important;max-width:200px;height:42px;border:1px solid var(--border);background:var(--panel);color:var(--text);border-radius:8px;padding:0 14px;font-weight:800}
.date-card{width:100%;height:64px;border:1px solid var(--border);border-radius:14px;padding:0 14px;background:linear-gradient(90deg,var(--panel),var(--panel2),var(--panel));display:flex;align-items:center;justify-content:space-between;gap:12px;box-shadow:0 2px 10px rgba(15,23,42,.05);cursor:pointer}
.date-card input{display:none}
.date-card input::-webkit-calendar-picker-indicator{display:none}
.date-card:hover{border-color:#cbd5e1;box-shadow:0 3px 12px rgba(15,23,42,.07);transform:none}
.date-card b{font-size:14px;line-height:1.1;color:var(--text);font-weight:900}
.date-top{display:contents}
.date-icon-btn{display:none}
.date-icon-btn svg{width:16px;height:16px;stroke:var(--text)}
.today-btn{display:none}
.batch-preview{display:none}
.batch-preview img{width:110px;height:58px;object-fit:cover;border-radius:8px;background:var(--soft)}
.batch-preview h2{margin:0 0 5px;font-size:18px}
.batch-preview p{margin:0;color:var(--muted);font-size:13px;font-weight:700}
.debug-line{display:none}
.section-title{font-size:15px;font-weight:900;margin:0 0 14px}
.empty-schedule{height:86px;border-radius:8px;background:#e7e7e7;color:#111827;display:grid;place-items:center;font-weight:900;text-align:center;padding:12px}
html[data-pw-theme="dark"] .empty-schedule{background:#1f2937;color:#e5e7eb}
.lecture-row{display:flex;flex-wrap:nowrap;gap:12px;overflow-x:auto;overflow-y:hidden;padding:0 0 10px;scroll-behavior:smooth;scrollbar-width:thin}
.lecture-card{width:176px;min-width:176px;height:168px;border:1px solid var(--border);background:var(--panel);border-radius:8px;padding:8px 8px 10px;text-align:left;color:var(--text);cursor:pointer;overflow:hidden}
.teacher-img{height:88px;border-radius:6px;background:#eef1f5;display:flex;align-items:flex-end;justify-content:center;overflow:hidden;position:relative}
.teacher-img img{width:100%;height:100%;object-fit:cover;object-position:center}
.teacher-img span{width:42px;height:42px;border-radius:50%;background:#1f2937;color:#fff;display:grid;place-items:center;font-weight:900;font-size:18px}
.teacher-name{display:block;margin-top:-23px;padding:7px;background:#111827;color:#fff;font-size:14px;text-align:center;position:relative;border-radius:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta-row{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:8px;border-bottom:1px solid var(--border);padding-bottom:9px}
.status-tag{display:inline-flex;padding:6px 10px;border-radius:6px;font-size:11px;font-weight:900;color:#fff}
.status-tag.ended{background:#10b981}.status-tag.live{background:#ef4444}.status-tag.upcoming{background:#a855f7}
.lecture-card p{height:30px;margin:7px 0 0;font-size:11px;font-weight:900;overflow:hidden;line-height:1.25}
.lecture-card small{font-size:12px;color:var(--muted)}
.center{display:flex;justify-content:center;margin-top:20px}
.dark-btn{display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:0 20px;border-radius:7px;border:0;background:#101827;color:#fff;font-size:12px;font-weight:900;text-decoration:none}
.community{margin-top:20px;padding:22px}
.community h2{margin:0 0 7px;font-size:20px}
.community p{margin:0 0 17px;color:var(--muted);font-weight:700}
.empty-enroll{min-height:180px;display:grid;place-items:center;text-align:center;padding:28px}
.empty-enroll b{font-size:18px}
.empty-enroll p{color:var(--muted)}
.pw-toast{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:9999;background:#20272f;color:#fff;min-width:360px;max-width:92vw;border-radius:4px;box-shadow:0 8px 28px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:space-between;gap:14px;padding:13px 14px;font-size:14px}
.pw-toast span:first-child{display:flex;align-items:center;gap:8px}
.pw-toast span:first-child:before{content:"!";width:18px;height:18px;border-radius:50%;background:#fee2e2;color:#ef4444;display:grid;place-items:center;font-weight:900;font-size:12px}
.pw-toast button{border:0;background:transparent;color:#fff;font-size:24px;line-height:1;cursor:pointer;padding:0 2px}

.tg-pop-overlay{position:fixed;inset:0;z-index:9998;background:rgba(15,23,42,.28);display:flex;align-items:center;justify-content:center;padding:18px;animation:tgFade .18s ease}
.tg-pop{width:360px;max-width:calc(100vw - 24px);border:1px solid var(--border);border-radius:18px;background:var(--panel);box-shadow:0 24px 70px rgba(15,23,42,.28);position:relative;overflow:hidden;animation:tgPop .22s ease}
.tg-pop-x{position:absolute;right:12px;top:10px;width:30px;height:30px;border:0;border-radius:50%;background:rgba(255,255,255,.9);color:#0f172a;font-size:22px;line-height:1;cursor:pointer;z-index:3;box-shadow:0 2px 8px rgba(15,23,42,.15)}
.tg-pop-img{width:100%;display:block;background:#faf5ff}
.tg-pop-body{padding:18px;text-align:center;background:linear-gradient(180deg,var(--panel),var(--panel2))}
.tg-pop-body h2{margin:0 0 8px;font-size:22px;color:#7c3aed;font-weight:950}
.tg-pop-body p{margin:0 0 14px;color:var(--text);font-size:13px;font-weight:800;line-height:1.45}
.tg-pop-btn{height:42px;border-radius:999px;background:linear-gradient(90deg,#7c3aed,#9333ea);color:#fff;text-decoration:none;font-weight:950;display:flex;align-items:center;justify-content:center;gap:10px;box-shadow:0 10px 24px rgba(124,58,237,.32)}
.tg-pop-btn span{font-size:18px}
.tg-pop-body small{display:block;margin-top:10px;color:var(--muted);font-weight:800;font-size:11px}
@keyframes tgFade{from{opacity:0}to{opacity:1}}
@keyframes tgPop{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}


@media(max-width:700px){.ai-guru-float{right:12px;bottom:12px;width:52px;height:52px}}
.pw-mobile-overlay{display:none}
.date-field{position:relative;width:224px;min-width:224px;height:64px}
.date-left{display:flex;align-items:center;gap:12px;min-width:0}
.date-icon{width:34px;height:34px;border-radius:9px;background:#e5e7eb;color:#0f172a;display:grid;place-items:center;flex:0 0 auto}
.date-icon svg{width:16px;height:16px}
.date-text{display:grid;gap:3px;min-width:0}
.date-label{font-size:11px!important;text-transform:uppercase!important;letter-spacing:.04em!important;color:var(--muted)!important;font-weight:900!important;line-height:1!important;white-space:nowrap}
.date-value{font-size:14px!important;color:var(--text)!important;font-weight:900!important;line-height:1.1!important;white-space:nowrap;text-transform:none!important;letter-spacing:0!important}
.date-chevron{font-size:16px;color:var(--muted);line-height:1;flex:0 0 auto}
.date-picker{position:absolute;inset:0;width:100%!important;height:100%!important;opacity:0!important;cursor:pointer!important;z-index:8;border:0!important;padding:0!important;margin:0!important;color-scheme:light}
.date-picker::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.date-head{display:contents}
.date-small{display:none}
.today-btn{display:none}
.date-ico{display:none}
.date-arrow{display:none}
.date-copy{display:contents}
.lecture-card{width:176px;min-width:176px;height:168px;border:1px solid var(--border);background:var(--panel);border-radius:8px;padding:8px 8px 10px;text-align:left;color:var(--text);cursor:pointer;overflow:hidden}
.lecture-row{display:flex;flex-wrap:nowrap;gap:12px;overflow-x:auto;overflow-y:hidden;padding:0 0 10px;scroll-behavior:smooth;scrollbar-width:thin}

@media(max-width:560px){
  .pw-wrap{padding:12px 8px}
  .study-card{padding:13px;border-radius:10px}
  .study-top{gap:12px;margin-bottom:18px}
  .select-box{width:100%}
  .select-box select{width:100%!important;min-width:0!important;max-width:100%!important}
  .date-field{width:100%;min-width:0;height:58px}
  .date-card{height:58px;border-radius:12px}
  .lecture-row{display:flex;flex-wrap:nowrap;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory}
  .lecture-card{width:168px;min-width:168px;height:166px;padding:7px;scroll-snap-align:start}
  .teacher-img{height:84px}
  .teacher-name{font-size:12px;margin-top:-25px;padding:6px}
  .status-tag{font-size:10px;padding:5px 7px}
  .lecture-card p{font-size:12px;height:34px;margin-top:8px}
  .lecture-card small{font-size:10px}
}

@media(max-width:900px){
  .pw-side{position:fixed;left:0;top:0;transform:translateX(-105%);transition:.2s;z-index:90;width:256px;min-width:256px}
  .pw-side.open{transform:translateX(0)}
  .pw-mobile-overlay.show{display:block;position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:85}
  .pw-mobile-menu{display:block}
  .pw-wrap{padding:14px 10px}
  .pw-head{padding:0 10px}
  .study-card{padding:16px}
  .study-top{flex-direction:column}
  .select-box select,.date-card{width:100%;min-width:0}
  .batch-preview{align-items:flex-start}
  .batch-preview img{width:92px;height:52px}
  .pw-right>span{max-width:125px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .pw-menu.theme{right:45px}
  .lecture-card{width:176px;min-width:176px}
}

/* PW MAX Study final design — aligned with Batches */
.pw-wrap{width:100%;max-width:1128px;margin:0 auto;padding:20px 16px 34px}
.pw-card{border:1px solid var(--border)!important;border-radius:14px!important;background:var(--panel)!important;box-shadow:0 14px 38px rgba(37,99,235,.07)!important}
.study-card{padding:22px!important;background:radial-gradient(circle at 100% 0%,rgba(96,165,250,.10),transparent 28%),var(--panel)!important}
.study-top{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(250px,.55fr)!important;gap:16px!important;align-items:end!important}
.select-box label,.date-label{color:var(--muted)!important;font-size:11px!important;font-weight:800!important;text-transform:uppercase!important;letter-spacing:.05em!important}
.select-box select{height:48px!important;border:1px solid var(--border)!important;border-radius:12px!important;background:var(--panel2)!important;color:var(--text)!important;padding:0 14px!important;box-shadow:0 8px 22px rgba(37,99,235,.06)!important}
.date-card{min-height:48px!important;border:1px solid var(--border)!important;border-radius:12px!important;background:var(--panel2)!important;box-shadow:0 8px 22px rgba(37,99,235,.06)!important}
.date-icon{color:#2563eb!important;background:#eaf2ff!important;border-radius:10px!important}
.section-title{margin:24px 0 14px!important;font-size:20px!important;font-weight:850!important;color:var(--text)!important}
.empty-schedule{min-height:190px!important;border:1px dashed #bfd0e8!important;border-radius:14px!important;background:var(--panel2)!important;color:var(--muted)!important}
.lecture-row{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:14px!important}
.lecture-card{min-width:0!important;padding:15px!important;border:1px solid var(--border)!important;border-radius:16px!important;background:var(--panel)!important;color:var(--text)!important;box-shadow:0 8px 24px rgba(37,99,235,.06)!important;transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease!important}
.lecture-card:hover{transform:translateY(-3px)!important;border-color:#b8cdf0!important;box-shadow:0 16px 34px rgba(37,99,235,.13)!important}
.teacher-img{width:58px!important;height:58px!important;border:3px solid #dbeafe!important;box-shadow:0 8px 20px rgba(37,99,235,.13)!important}
.teacher-name{font-size:14px!important;color:var(--text)!important}
.meta-row{gap:8px!important}
.status-tag{border-radius:999px!important;padding:4px 8px!important}
.lecture-card p{color:var(--text)!important;font-weight:700!important;line-height:1.45!important}
.community{margin-top:18px!important;padding:26px!important;text-align:center!important;background:linear-gradient(135deg,#eff6ff,#f8fbff)!important}
.community h2{color:#0f172a!important;font-weight:900!important}
.community p{color:#64748b!important}
.dark-btn{border-radius:12px!important;background:linear-gradient(100deg,#2563eb,#1d4ed8)!important;box-shadow:0 10px 24px rgba(37,99,235,.22)!important}
.empty-enroll{min-height:220px!important;display:grid!important;place-items:center!important;text-align:center!important;background:var(--panel)!important}
.pw-theme,.pw-avatar{border-radius:9px!important}
.pw-greeting{max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600}
.pw-profile-menu{width:230px!important;padding:14px!important}
.pw-profile-menu b{display:block;color:var(--text);font-size:14px}
.pw-profile-menu small{display:block;margin:5px 0 10px;color:var(--muted);font-size:12px}
.ai-guru-float{box-shadow:0 14px 34px rgba(37,99,235,.25)!important}

html[data-pw-theme="dark"] .community{
  background:linear-gradient(135deg,#132238,#111827)!important;
}
html[data-pw-theme="dark"] .community h2{color:var(--text)!important}
html[data-pw-theme="dark"] .date-icon{background:#172554!important;color:#93c5fd!important}

@media(max-width:980px){
  .lecture-row{grid-template-columns:repeat(2,minmax(0,1fr))!important}
}
@media(max-width:700px){
  .pw-wrap{padding:14px 12px 28px}
  .study-card{padding:16px 12px!important;border-radius:16px!important}
  .study-top{grid-template-columns:1fr!important;gap:12px!important}
  .lecture-row{grid-template-columns:1fr!important}
  .pw-greeting{display:none}
}

/* Exact Study sidebar alignment with Batches */
.pw-side{
  width:256px;
  min-width:256px;
  background:var(--panel);
  border-right:1px solid var(--border);
}
.pw-brand{
  height:76px;
  padding:0 22px;
  gap:12px;
  font-size:16px;
  font-weight:900;
}
.pw-brand > span:last-child{
  margin-left:auto;
  color:#2563eb;
  font-size:17px;
}
.pw-nav{
  padding:16px 8px;
  gap:4px;
}
.pw-nav a{
  min-height:46px;
  padding:0 16px;
  gap:12px;
  border-radius:9px;
  font-size:14px;
  font-weight:650;
}
.pw-nav a:hover{
  background:color-mix(in srgb,#2563eb 8%,transparent);
}
.pw-nav a.active{
  background:linear-gradient(100deg,#2563eb,#1d4ed8);
  color:#fff;
  box-shadow:0 10px 24px rgba(37,99,235,.20);
}
.pw-nav-icon{
  width:20px;
  min-width:20px;
  display:grid;
  place-items:center;
}
.pw-nav-icon svg{
  display:block;
}
.pw-head{
  height:64px;
}
.pw-wrap{
  max-width:1160px;
}
.study-card{
  border-radius:20px!important;
  box-shadow:0 18px 50px rgba(37,99,235,.08)!important;
}
.empty-schedule{
  min-height:160px!important;
  background:var(--panel2)!important;
  border:1px solid var(--border)!important;
  color:var(--muted)!important;
}
.community{
  border-radius:20px!important;
}

/* THOR-like Study content, original PW MAX sidebar preserved */
.pw-page{
  background:#f8fafc!important;
}
.pw-head{
  height:58px!important;
  background:rgba(255,255,255,.96)!important;
  border-bottom:1px solid #e2e8f0!important;
  box-shadow:0 1px 4px rgba(15,23,42,.05)!important;
}
.pw-wrap{
  max-width:1400px!important;
  padding:24px 16px!important;
}
.study-card{
  padding:24px!important;
  border:1px solid #dbe3ee!important;
  border-radius:10px!important;
  background:#fff!important;
  box-shadow:0 2px 8px rgba(15,23,42,.08)!important;
}
.study-top{
  display:flex!important;
  flex-wrap:wrap!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:16px!important;
  margin-bottom:18px!important;
}
.select-box{
  width:auto!important;
  min-width:150px!important;
}
.select-box label{
  display:none!important;
}
.select-box select{
  min-width:150px!important;
  height:42px!important;
  padding:0 14px!important;
  border:1px solid #dbe3ee!important;
  border-radius:7px!important;
  background:#fff!important;
  color:#0f172a!important;
  box-shadow:none!important;
  font-size:14px!important;
  font-weight:600!important;
}
.date-card{
  width:auto!important;
  min-width:224px!important;
  min-height:64px!important;
  padding:10px 14px!important;
  border:1px solid #dbe3ee!important;
  border-radius:12px!important;
  background:linear-gradient(90deg,#fff,#f8fafc,#fff)!important;
  box-shadow:0 4px 12px rgba(15,23,42,.06)!important;
}
.date-icon{
  width:36px!important;
  height:36px!important;
  border-radius:9px!important;
  background:#f1f5f9!important;
  color:#0f172a!important;
}
.date-label{
  color:#64748b!important;
  font-size:11px!important;
  font-weight:700!important;
  text-transform:uppercase!important;
  letter-spacing:.04em!important;
}
.section-title{
  margin:0 0 12px!important;
  color:#0f172a!important;
  font-size:16px!important;
  font-weight:600!important;
}
.empty-schedule{
  min-height:88px!important;
  display:grid!important;
  place-items:center!important;
  border:0!important;
  border-radius:8px!important;
  background:#7e7e7e29!important;
  color:#0f172a!important;
  font-size:16px!important;
}
.lecture-row{
  display:flex!important;
  gap:16px!important;
  overflow-x:auto!important;
  scroll-behavior:smooth!important;
}
.lecture-card{
  min-width:310px!important;
  border:1px solid #dbe3ee!important;
  border-radius:10px!important;
  background:#fff!important;
  box-shadow:0 2px 8px rgba(15,23,42,.06)!important;
}
.dark-btn{
  height:40px!important;
  padding:0 16px!important;
  border-radius:7px!important;
  background:#0f172a!important;
  box-shadow:none!important;
}
.community{
  margin-top:22px!important;
  padding:24px!important;
  border:1px solid #dbe3ee!important;
  border-radius:10px!important;
  background:#fff!important;
  box-shadow:0 2px 8px rgba(15,23,42,.08)!important;
  text-align:left!important;
}
.community h2{
  margin:0!important;
  color:#0f172a!important;
  font-size:20px!important;
  font-weight:700!important;
}
.community p{
  margin:5px 0 0!important;
  color:#64748b!important;
}
.community .dark-btn{
  display:flex!important;
  margin:18px auto 0!important;
}
html[data-pw-theme="dark"] .pw-page{
  background:#020617!important;
}
html[data-pw-theme="dark"] .pw-head,
html[data-pw-theme="dark"] .study-card,
html[data-pw-theme="dark"] .community,
html[data-pw-theme="dark"] .select-box select,
html[data-pw-theme="dark"] .date-card,
html[data-pw-theme="dark"] .lecture-card{
  background:#0b1220!important;
  border-color:#243244!important;
  color:#e5e7eb!important;
}
html[data-pw-theme="dark"] .section-title,
html[data-pw-theme="dark"] .empty-schedule,
html[data-pw-theme="dark"] .community h2{
  color:#e5e7eb!important;
}
html[data-pw-theme="dark"] .empty-schedule{
  background:#ffffff14!important;
}
html[data-pw-theme="dark"] .date-icon{
  background:#111827!important;
  color:#e5e7eb!important;
}

@media(max-width:700px){
  .pw-wrap{padding:14px 12px!important}
  .study-card{padding:16px 12px!important}
  .study-top{display:grid!important;grid-template-columns:1fr!important}
  .select-box,.select-box select,.date-card{width:100%!important;min-width:0!important}
}

/* FINAL: square schedule cards + status-aware images */
.lecture-row{
  gap:14px!important;
  padding:0 0 12px!important;
  scroll-snap-type:x proximity;
}
.lecture-card{
  width:220px!important;
  min-width:220px!important;
  height:220px!important;
  min-height:220px!important;
  padding:9px!important;
  display:flex!important;
  flex-direction:column!important;
  border-radius:10px!important;
  overflow:hidden!important;
  scroll-snap-align:start;
}
.teacher-img{
  width:100%!important;
  height:112px!important;
  min-height:112px!important;
  position:relative!important;
  overflow:hidden!important;
  display:grid!important;
  place-items:center!important;
  border:1px solid var(--border)!important;
  border-radius:7px!important;
  background:linear-gradient(135deg,#eef2f7,#e2e8f0)!important;
  box-shadow:none!important;
}
.teacher-img img{
  position:absolute!important;
  inset:0!important;
  z-index:2!important;
  width:100%!important;
  height:100%!important;
  object-fit:cover!important;
  object-position:center top!important;
}
.teacher-fallback{
  width:48px!important;
  height:48px!important;
  display:grid!important;
  place-items:center!important;
  border-radius:999px!important;
  background:#111827!important;
  color:#fff!important;
  font-size:18px!important;
  font-weight:900!important;
}
.teacher-name{
  min-height:30px!important;
  margin:-30px 0 0!important;
  padding:7px 8px!important;
  position:relative!important;
  z-index:3!important;
  display:block!important;
  border-radius:0 0 5px 5px!important;
  background:rgba(10,18,32,.96)!important;
  color:#fff!important;
  font-size:13px!important;
  line-height:16px!important;
  text-align:center!important;
}
.meta-row{
  min-height:34px!important;
  margin-top:8px!important;
  padding-bottom:7px!important;
}
.status-tag{
  padding:4px 8px!important;
  border-radius:6px!important;
  font-size:10px!important;
}
.lecture-card small{
  font-size:10px!important;
  white-space:nowrap!important;
}
.lecture-card p{
  height:auto!important;
  min-height:32px!important;
  margin:7px 0 0!important;
  display:-webkit-box!important;
  -webkit-box-orient:vertical!important;
  -webkit-line-clamp:2!important;
  overflow:hidden!important;
  color:var(--text)!important;
  font-size:11px!important;
  line-height:15px!important;
  font-weight:800!important;
}
.view-all-classes-button,
.empty-batches-button{
  gap:9px!important;
  min-height:40px!important;
  padding:0 18px!important;
  cursor:pointer!important;
}
.view-all-classes-button span,
.empty-batches-button span{
  font-size:15px!important;
}
.empty-batches-button{
  margin-top:16px!important;
}
html[data-pw-theme="dark"] .teacher-img{
  background:linear-gradient(135deg,#172033,#111827)!important;
}

@media(max-width:700px){
  .lecture-card{
    width:204px!important;
    min-width:204px!important;
    height:204px!important;
    min-height:204px!important;
  }
  .teacher-img{
    height:100px!important;
    min-height:100px!important;
  }
}

/* No-enrollment state keeps the full Study layout */
.select-box select:disabled{
  cursor:not-allowed!important;
  opacity:1!important;
  color:var(--text)!important;
  -webkit-text-fill-color:var(--text)!important;
}

/* FINAL THOR MATCH — full Study shell remains visible with zero enrollments */
.pw-main{
  background:#f8fafc!important;
}
.pw-wrap{
  width:100%!important;
  max-width:none!important;
  margin:0!important;
  padding:24px 16px!important;
}
.study-card{
  width:100%!important;
  min-height:330px!important;
  margin:0!important;
  padding:24px!important;
  border:1px solid #dbe3ee!important;
  border-radius:9px!important;
  background:#fff!important;
  box-shadow:0 2px 8px rgba(15,23,42,.08)!important;
}
.study-top{
  width:100%!important;
  min-height:66px!important;
  margin:0 0 20px!important;
  display:flex!important;
  align-items:flex-start!important;
  justify-content:space-between!important;
  gap:20px!important;
}
.select-box{
  width:auto!important;
  min-width:150px!important;
}
.select-box label{
  display:none!important;
}
.select-box select{
  width:150px!important;
  min-width:150px!important;
  max-width:220px!important;
  height:42px!important;
  padding:0 38px 0 16px!important;
  border:1px solid #dbe3ee!important;
  border-radius:7px!important;
  background:#fff!important;
  color:#111827!important;
  font-size:14px!important;
  line-height:42px!important;
  font-weight:650!important;
  box-shadow:none!important;
}
.select-box select:disabled{
  opacity:1!important;
  cursor:default!important;
  color:#111827!important;
  -webkit-text-fill-color:#111827!important;
}
.date-field{
  width:224px!important;
  min-width:224px!important;
}
.date-card{
  width:224px!important;
  min-width:224px!important;
  height:64px!important;
  min-height:64px!important;
  padding:10px 14px!important;
  border:1px solid #dbe3ee!important;
  border-radius:12px!important;
  background:linear-gradient(90deg,#fff,#f8fafc,#fff)!important;
  box-shadow:0 3px 10px rgba(15,23,42,.06)!important;
}
.date-icon{
  width:36px!important;
  height:36px!important;
  border-radius:9px!important;
  background:#ececec!important;
  color:#111827!important;
}
.date-label{
  color:#64748b!important;
  font-size:11px!important;
  line-height:14px!important;
  font-weight:700!important;
  letter-spacing:.04em!important;
}
.date-value{
  color:#111827!important;
  font-size:14px!important;
  line-height:18px!important;
  font-weight:800!important;
}
.section-title{
  margin:0 0 18px!important;
  color:#111827!important;
  font-size:17px!important;
  line-height:22px!important;
  font-weight:650!important;
}
.empty-schedule{
  width:calc(100% - 24px)!important;
  min-height:88px!important;
  height:88px!important;
  margin:0 12px!important;
  padding:12px!important;
  display:grid!important;
  place-items:center!important;
  border:0!important;
  border-radius:8px!important;
  background:#7e7e7e29!important;
  color:#111827!important;
  font-size:16px!important;
  line-height:22px!important;
  font-weight:500!important;
  text-align:center!important;
}
.empty-schedule small{
  display:none!important;
}
.study-card > .center{
  margin-top:28px!important;
}
.view-all-classes-button{
  height:40px!important;
  min-height:40px!important;
  padding:0 16px!important;
  border-radius:7px!important;
  background:#0f172a!important;
  color:#fff!important;
  font-size:14px!important;
  font-weight:650!important;
  box-shadow:none!important;
}
.community{
  width:100%!important;
  margin:24px 0 0!important;
  padding:24px!important;
  border:1px solid #dbe3ee!important;
  border-radius:9px!important;
  background:#fff!important;
  box-shadow:0 2px 8px rgba(15,23,42,.08)!important;
  text-align:left!important;
}
.community h2{
  margin:0!important;
  color:#111827!important;
  font-size:20px!important;
  line-height:26px!important;
  font-weight:700!important;
}
.community p{
  margin:3px 0 0!important;
  color:#64748b!important;
  font-size:16px!important;
  line-height:22px!important;
  font-weight:500!important;
}
.community .dark-btn{
  width:auto!important;
  min-width:210px!important;
  height:40px!important;
  margin:24px auto 0!important;
  padding:0 16px!important;
  border-radius:7px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  background:#0f172a!important;
  color:#fff!important;
  font-size:14px!important;
  font-weight:650!important;
}
.lecture-row{
  width:100%!important;
  padding:0 12px 12px!important;
}
.lecture-card{
  width:220px!important;
  min-width:220px!important;
  height:220px!important;
  min-height:220px!important;
}
html[data-pw-theme="dark"] .pw-main{
  background:#020617!important;
}
html[data-pw-theme="dark"] .study-card,
html[data-pw-theme="dark"] .community,
html[data-pw-theme="dark"] .select-box select,
html[data-pw-theme="dark"] .date-card{
  background:#0b1220!important;
  border-color:#243244!important;
}
html[data-pw-theme="dark"] .section-title,
html[data-pw-theme="dark"] .date-value,
html[data-pw-theme="dark"] .community h2,
html[data-pw-theme="dark"] .select-box select{
  color:#e5e7eb!important;
  -webkit-text-fill-color:#e5e7eb!important;
}
html[data-pw-theme="dark"] .empty-schedule{
  background:#ffffff14!important;
  color:#e5e7eb!important;
}
html[data-pw-theme="dark"] .date-icon{
  background:#1f2937!important;
  color:#e5e7eb!important;
}
@media(max-width:700px){
  .pw-wrap{
    padding:14px 10px!important;
  }
  .study-card,
  .community{
    padding:16px 12px!important;
  }
  .study-top{
    display:grid!important;
    grid-template-columns:1fr!important;
    gap:14px!important;
  }
  .select-box,
  .select-box select,
  .date-field,
  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
  }
  .empty-schedule{
    width:100%!important;
    margin:0!important;
  }
}

/* FINAL: THOR-style compact Telegram button */
.pw-card.community > a.dark-btn,
.community > a.dark-btn,
.community .dark-btn {
  width: 210px !important;
  min-width: 210px !important;
  max-width: 210px !important;
  height: 40px !important;
  min-height: 40px !important;
  margin: 24px auto 0 !important;
  padding: 0 16px !important;
  display: flex !important;
  flex: 0 0 auto !important;
  align-items: center !important;
  justify-content: center !important;
  align-self: center !important;
  border-radius: 7px !important;
  white-space: nowrap !important;
}

@media (max-width: 460px) {
  .pw-card.community > a.dark-btn,
  .community > a.dark-btn,
  .community .dark-btn {
    width: 210px !important;
    min-width: 210px !important;
    max-width: calc(100% - 24px) !important;
  }
}

/* FINAL: lecture-only THOR teacher cards */
.lecture-row{
  gap:14px!important;
  padding:2px 0 12px!important;
  scroll-snap-type:x proximity!important;
}
.lecture-card{
  width:198px!important;
  min-width:198px!important;
  height:198px!important;
  min-height:198px!important;
  padding:8px!important;
  overflow:hidden!important;
  border-radius:14px!important;
  border:1px solid var(--border)!important;
  box-shadow:0 4px 14px rgba(15,23,42,.06)!important;
  scroll-snap-align:start!important;
}
.teacher-img{
  width:100%!important;
  height:104px!important;
  min-height:104px!important;
  position:relative!important;
  overflow:hidden!important;
  display:grid!important;
  place-items:center!important;
  border:1px solid var(--border)!important;
  border-radius:10px!important;
  background:
    radial-gradient(circle at 18% 20%,#d1d5db 0 6px,transparent 7px),
    radial-gradient(circle at 82% 27%,#d1d5db 0 8px,transparent 9px),
    radial-gradient(circle at 67% 68%,#d1d5db 0 5px,transparent 6px),
    linear-gradient(135deg,#ececec,#e3e5e8)!important;
  box-shadow:none!important;
}
.teacher-img img{
  position:absolute!important;
  inset:0!important;
  z-index:2!important;
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
}
.teacher-fallback{
  width:58px!important;
  height:58px!important;
  position:relative!important;
  z-index:1!important;
  display:grid!important;
  place-items:center!important;
  border-radius:999px!important;
  background:#111827!important;
  color:#fff!important;
  font-size:19px!important;
  font-weight:900!important;
}
.teacher-name{
  min-height:27px!important;
  margin:-27px 0 0!important;
  padding:6px 7px!important;
  position:relative!important;
  z-index:3!important;
  display:block!important;
  overflow:hidden!important;
  border-radius:0 0 8px 8px!important;
  background:rgba(8,15,28,.97)!important;
  color:#fff!important;
  text-overflow:ellipsis!important;
  white-space:nowrap!important;
  text-align:center!important;
  font-size:11px!important;
  line-height:15px!important;
  font-weight:850!important;
}
.meta-row{
  min-height:31px!important;
  margin-top:8px!important;
  padding-bottom:7px!important;
}
.lecture-card p{
  min-height:30px!important;
  margin:7px 0 0!important;
  font-size:11px!important;
  line-height:15px!important;
  -webkit-line-clamp:2!important;
}
@media(max-width:700px){
  .lecture-card{
    width:188px!important;
    min-width:188px!important;
    height:194px!important;
    min-height:194px!important;
  }
  .teacher-img{
    height:100px!important;
    min-height:100px!important;
  }
}

/* =========================================================
   PW MAX Study v31 — final premium responsive polish
   ========================================================= */

.pw-page{
  background:
    radial-gradient(circle at 86% 2%,rgba(37,99,235,.06),transparent 28%),
    #f7f9fc!important;
}

.pw-side{
  width:248px!important;
  min-width:248px!important;
  border-right:1px solid #e4eaf3!important;
  box-shadow:4px 0 22px rgba(15,23,42,.025)!important;
}

.pw-brand{
  height:70px!important;
  padding:0 20px!important;
  border-bottom:1px solid #edf1f6!important;
}

.pw-logo{
  width:38px!important;
  height:38px!important;
  border-radius:12px!important;
  object-fit:contain!important;
  background:#fff!important;
}

.pw-nav{
  padding:14px 10px!important;
  gap:5px!important;
}

.pw-nav a{
  min-height:45px!important;
  padding:0 14px!important;
  border-radius:12px!important;
  color:var(--text)!important;
  font-size:13.5px!important;
  font-weight:650!important;
  transition:
    background .16s ease,
    color .16s ease,
    transform .16s ease,
    box-shadow .16s ease!important;
}

.pw-nav a:hover{
  background:#eff6ff!important;
  color:#1d4ed8!important;
  transform:translateX(2px)!important;
}

.pw-nav a.active{
  background:linear-gradient(105deg,#2563eb,#1d4ed8)!important;
  color:#fff!important;
  box-shadow:0 9px 22px rgba(37,99,235,.18)!important;
}

.pw-head{
  height:64px!important;
  padding:0 22px!important;
  border-bottom:1px solid #e5eaf2!important;
  background:rgba(255,255,255,.94)!important;
  box-shadow:0 3px 14px rgba(15,23,42,.035)!important;
  backdrop-filter:blur(14px)!important;
}

.pw-back,
.pw-theme{
  border-radius:10px!important;
  transition:background .15s ease!important;
}

.pw-back:hover,
.pw-theme:hover{
  background:#f1f5f9!important;
}

.pw-profile-static{
  min-height:40px;
  display:flex;
  align-items:center;
  gap:10px;
  user-select:none;
  cursor:default;
}

.pw-greeting{
  max-width:180px!important;
  color:var(--text)!important;
  font-size:13px!important;
  font-weight:700!important;
}

.pw-avatar-static{
  width:36px;
  height:36px;
  display:grid;
  place-items:center;
  flex:0 0 36px;
  border:1px solid #dfe7f3;
  border-radius:12px;
  background:linear-gradient(145deg,#f8fbff,#edf3fb);
  color:#1e293b;
  font-size:12px;
  font-weight:900;
  box-shadow:0 4px 12px rgba(15,23,42,.05);
  cursor:default;
}

.pw-wrap{
  width:100%!important;
  max-width:1440px!important;
  margin:0 auto!important;
  padding:24px clamp(14px,2vw,28px) 38px!important;
}

.study-card,
.community{
  border:1px solid #e0e7f1!important;
  border-radius:20px!important;
  background:#fff!important;
  box-shadow:0 10px 34px rgba(15,23,42,.055)!important;
}

.study-card{
  padding:24px!important;
}

.study-top{
  display:grid!important;
  grid-template-columns:minmax(200px,1fr) 224px!important;
  align-items:end!important;
  gap:18px!important;
  margin-bottom:24px!important;
}

.select-box select{
  width:100%!important;
  max-width:280px!important;
  min-width:180px!important;
  height:46px!important;
  border:1px solid #dbe4f0!important;
  border-radius:12px!important;
  background:#fff!important;
  box-shadow:0 5px 16px rgba(15,23,42,.035)!important;
}

.date-field,
.date-card{
  width:224px!important;
  min-width:224px!important;
}

.date-card{
  height:64px!important;
  border:1px solid #dbe4f0!important;
  border-radius:14px!important;
  background:#fff!important;
  box-shadow:0 5px 16px rgba(15,23,42,.035)!important;
}

.section-title{
  margin:0 0 14px!important;
  color:#0f172a!important;
  font-size:17px!important;
  line-height:1.3!important;
  font-weight:800!important;
}

.empty-schedule{
  min-height:112px!important;
  border:1px solid #edf1f6!important;
  border-radius:14px!important;
  background:linear-gradient(135deg,#f8fafc,#f4f7fb)!important;
  color:#64748b!important;
  font-size:14px!important;
  font-weight:700!important;
}

.schedule-loading{
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  gap:9px!important;
}

.loading-dot{
  width:9px;
  height:9px;
  border-radius:999px;
  background:#2563eb;
  box-shadow:0 0 0 5px rgba(37,99,235,.10);
  animation:pwPulse 1.1s ease-in-out infinite;
}

@keyframes pwPulse{
  0%,100%{transform:scale(.82);opacity:.55}
  50%{transform:scale(1);opacity:1}
}

/* Desktop: clean four-column video schedule. */
.lecture-row{
  width:100%!important;
  display:grid!important;
  grid-template-columns:repeat(4,minmax(0,1fr))!important;
  gap:14px!important;
  overflow:visible!important;
  padding:2px 0 6px!important;
}

.lecture-card{
  width:100%!important;
  min-width:0!important;
  height:auto!important;
  min-height:246px!important;
  padding:9px!important;
  display:flex!important;
  flex-direction:column!important;
  border:1px solid #e0e7f1!important;
  border-radius:16px!important;
  background:#fff!important;
  color:#0f172a!important;
  box-shadow:0 5px 18px rgba(15,23,42,.05)!important;
  transform:translateZ(0);
  transition:
    transform .17s ease,
    border-color .17s ease,
    box-shadow .17s ease!important;
}

.lecture-card:hover{
  transform:translateY(-3px)!important;
  border-color:#bfdbfe!important;
  box-shadow:0 14px 30px rgba(37,99,235,.10)!important;
}

.teacher-img{
  width:100%!important;
  height:132px!important;
  min-height:132px!important;
  border:0!important;
  border-radius:12px!important;
  background:
    radial-gradient(circle at 18% 22%,#d6dbe3 0 6px,transparent 7px),
    radial-gradient(circle at 83% 27%,#d6dbe3 0 8px,transparent 9px),
    linear-gradient(145deg,#edf1f6,#e5e9ef)!important;
  box-shadow:none!important;
}

.teacher-img img{
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
}

.teacher-name{
  min-height:29px!important;
  margin:-29px 0 0!important;
  padding:7px 8px!important;
  border-radius:0 0 10px 10px!important;
  background:rgba(8,15,28,.96)!important;
  color:#fff!important;
  font-size:11.5px!important;
  line-height:15px!important;
  font-weight:850!important;
}

.meta-row{
  min-height:35px!important;
  margin-top:9px!important;
  padding:0 1px 8px!important;
  border-bottom:1px solid #edf1f6!important;
}

.status-tag{
  padding:5px 8px!important;
  border-radius:999px!important;
  font-size:9.5px!important;
  line-height:1!important;
  letter-spacing:.02em!important;
}

.status-tag.live{
  background:#ef4444!important;
  box-shadow:0 0 0 3px rgba(239,68,68,.08)!important;
}

.status-tag.upcoming{background:#7c3aed!important}
.status-tag.ended{background:#64748b!important}

.lecture-card small{
  color:#64748b!important;
  font-size:10px!important;
  font-weight:650!important;
}

.lecture-card p{
  min-height:34px!important;
  margin:8px 2px 1px!important;
  color:#172033!important;
  font-size:11.5px!important;
  line-height:16px!important;
  font-weight:800!important;
  -webkit-line-clamp:2!important;
}

.community{
  padding:24px!important;
}

/* Dark mode */
html[data-pw-theme="dark"] .pw-head,
html[data-pw-theme="dark"] .study-card,
html[data-pw-theme="dark"] .community,
html[data-pw-theme="dark"] .lecture-card,
html[data-pw-theme="dark"] .select-box select,
html[data-pw-theme="dark"] .date-card{
  background:#0b1220!important;
  border-color:#243044!important;
  color:#e5e7eb!important;
}

html[data-pw-theme="dark"] .pw-page{
  background:#020617!important;
}

html[data-pw-theme="dark"] .pw-avatar-static{
  border-color:#263449;
  background:#111827;
  color:#f8fafc;
}

html[data-pw-theme="dark"] .pw-nav a:hover{
  background:#172554!important;
  color:#bfdbfe!important;
}

html[data-pw-theme="dark"] .lecture-card p,
html[data-pw-theme="dark"] .section-title{
  color:#e5e7eb!important;
}

/* Tablet */
@media(max-width:1100px){
  .lecture-row{
    grid-template-columns:repeat(2,minmax(0,1fr))!important;
  }
}

/* Mobile/tablet drawer + mobile video carousel */
@media(max-width:900px){
  .pw-side{
    width:min(286px,84vw)!important;
    min-width:min(286px,84vw)!important;
    border-radius:0 18px 18px 0;
    box-shadow:18px 0 50px rgba(15,23,42,.18)!important;
  }

  .pw-mobile-overlay.show{
    display:block!important;
    background:rgba(15,23,42,.48)!important;
    backdrop-filter:blur(2px);
  }

  .pw-head{
    height:60px!important;
    padding:0 12px!important;
  }

  .pw-mobile-menu{
    width:38px;
    height:38px;
    display:grid!important;
    place-items:center;
    border-radius:10px;
    background:#f8fafc!important;
  }

  .pw-wrap{
    padding:14px 10px 28px!important;
  }

  .study-card{
    padding:16px 12px!important;
    border-radius:16px!important;
  }

  .study-top{
    grid-template-columns:1fr!important;
    gap:12px!important;
  }

  .select-box,
  .select-box select,
  .date-field,
  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
  }

  .lecture-row{
    display:flex!important;
    gap:12px!important;
    overflow-x:auto!important;
    overflow-y:hidden!important;
    overscroll-behavior-x:contain;
    scroll-snap-type:x mandatory!important;
    scrollbar-width:none!important;
    padding:2px 2px 12px!important;
  }

  .lecture-row::-webkit-scrollbar{display:none}

  .lecture-card{
    width:min(78vw,292px)!important;
    min-width:min(78vw,292px)!important;
    min-height:244px!important;
    scroll-snap-align:start!important;
  }

  .teacher-img{
    height:130px!important;
    min-height:130px!important;
  }
}

@media(max-width:620px){
  .pw-back{
    font-size:13px!important;
  }

  .pw-greeting{
    display:none!important;
  }

  .pw-avatar-static{
    width:34px;
    height:34px;
    flex-basis:34px;
    border-radius:10px;
  }

  .section-title{
    font-size:16px!important;
  }

  .lecture-card{
    width:82vw!important;
    min-width:82vw!important;
    max-width:300px!important;
  }

  .community{
    padding:18px 14px!important;
    border-radius:16px!important;
  }
}

@media(max-width:390px){
  .pw-wrap{padding-inline:8px!important}
  .study-card{padding-inline:10px!important}
  .lecture-card{
    width:84vw!important;
    min-width:84vw!important;
  }
}


/* =========================================================
   PW MAX Study v33 — premium horizontal schedule
   ========================================================= */

/* Schedule shell */
.schedule-section{
  position:relative!important;
  margin-top:4px!important;
  padding:18px!important;
  border:1px solid #e3eaf4!important;
  border-radius:18px!important;
  background:
    linear-gradient(180deg,rgba(255,255,255,.98),rgba(248,250,252,.98))!important;
  box-shadow:0 8px 28px rgba(15,23,42,.045)!important;
}

.section-title{
  display:flex!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:12px!important;
  margin:0 0 14px!important;
  color:#0f172a!important;
  font-size:17px!important;
  line-height:1.25!important;
  font-weight:850!important;
  letter-spacing:-.015em!important;
}

/* All schedule cards stay in one horizontal line on every device. */
.lecture-row{
  width:100%!important;
  display:flex!important;
  flex-wrap:nowrap!important;
  gap:14px!important;
  overflow-x:auto!important;
  overflow-y:hidden!important;
  overscroll-behavior-x:contain!important;
  scroll-snap-type:x proximity!important;
  scroll-padding-inline:2px!important;
  scrollbar-width:thin!important;
  scrollbar-color:#cbd5e1 transparent!important;
  padding:3px 2px 12px!important;
}

.lecture-row::-webkit-scrollbar{
  height:6px!important;
}

.lecture-row::-webkit-scrollbar-track{
  background:transparent!important;
}

.lecture-row::-webkit-scrollbar-thumb{
  border-radius:999px!important;
  background:#cbd5e1!important;
}

.lecture-card{
  width:268px!important;
  min-width:268px!important;
  max-width:268px!important;
  min-height:260px!important;
  padding:9px!important;
  flex:0 0 268px!important;
  scroll-snap-align:start!important;
  border:1px solid #e1e8f1!important;
  border-radius:17px!important;
  background:#fff!important;
  box-shadow:0 6px 20px rgba(15,23,42,.055)!important;
  overflow:hidden!important;
  transition:
    transform .18s ease,
    box-shadow .18s ease,
    border-color .18s ease!important;
}

.lecture-card:hover{
  transform:translateY(-3px)!important;
  border-color:#c7d7ef!important;
  box-shadow:0 14px 34px rgba(37,99,235,.09)!important;
}

/* Teacher image gets a clean framed portrait area. */
.teacher-img{
  position:relative!important;
  width:100%!important;
  height:148px!important;
  min-height:148px!important;
  display:flex!important;
  align-items:flex-end!important;
  justify-content:center!important;
  overflow:hidden!important;
  border:1px solid #e5eaf1!important;
  border-radius:13px!important;
  background:
    radial-gradient(circle at 14% 20%,rgba(148,163,184,.18) 0 6px,transparent 7px),
    radial-gradient(circle at 84% 24%,rgba(148,163,184,.14) 0 8px,transparent 9px),
    linear-gradient(145deg,#f3f6fa,#e9eef5)!important;
}

.teacher-img img{
  width:100%!important;
  height:100%!important;
  display:block!important;
  object-fit:contain!important;
  object-position:center bottom!important;
}

/* Remove old black overlay/name plate completely. */
.teacher-name,
.teacher-name-clean{
  min-height:0!important;
  margin:10px 2px 0!important;
  padding:0!important;
  position:static!important;
  z-index:auto!important;
  display:block!important;
  overflow:hidden!important;
  border:0!important;
  border-radius:0!important;
  background:transparent!important;
  box-shadow:none!important;
  color:#0f172a!important;
  font-size:12px!important;
  line-height:16px!important;
  font-weight:850!important;
  text-align:left!important;
  white-space:nowrap!important;
  text-overflow:ellipsis!important;
}

.meta-row{
  min-height:32px!important;
  margin-top:7px!important;
  padding:0 2px 7px!important;
  border-bottom:1px solid #edf1f6!important;
}

.status-tag{
  border-radius:999px!important;
  box-shadow:none!important;
}

.lecture-card p{
  min-height:34px!important;
  margin:8px 2px 2px!important;
  color:#172033!important;
  font-size:11.5px!important;
  line-height:16px!important;
  font-weight:800!important;
}

/* Make top controls/card cleaner */
.study-top{
  padding:14px!important;
  border:1px solid #e6edf6!important;
  border-radius:16px!important;
  background:linear-gradient(135deg,#fbfdff,#f6f9fd)!important;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.8)!important;
}

.select-box label,
.date-field label{
  color:#64748b!important;
  font-size:10px!important;
  font-weight:850!important;
  letter-spacing:.02em!important;
}

.select-box select,
.date-card{
  border-color:#dce5f0!important;
  background:#fff!important;
  box-shadow:0 4px 14px rgba(15,23,42,.035)!important;
}

/* Empty/loading card polish */
.empty-schedule{
  min-height:116px!important;
  border:1px dashed #d7e0eb!important;
  border-radius:16px!important;
  background:
    linear-gradient(135deg,#fbfdff,#f6f9fc)!important;
  color:#64748b!important;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.9)!important;
}

.empty-schedule > div > div{
  color:#334155!important;
  font-size:14px!important;
  font-weight:800!important;
}

.empty-schedule small{
  display:block!important;
  margin-top:5px!important;
  color:#94a3b8!important;
  font-size:10.5px!important;
  line-height:1.4!important;
}

/* Dark mode */
html[data-pw-theme="dark"] .schedule-section,
html[data-pw-theme="dark"] .study-top,
html[data-pw-theme="dark"] .lecture-card{
  background:#0b1220!important;
  border-color:#243044!important;
}

html[data-pw-theme="dark"] .teacher-img{
  border-color:#243044!important;
  background:linear-gradient(145deg,#172033,#111827)!important;
}

html[data-pw-theme="dark"] .teacher-name,
html[data-pw-theme="dark"] .teacher-name-clean,
html[data-pw-theme="dark"] .lecture-card p,
html[data-pw-theme="dark"] .section-title{
  color:#e5e7eb!important;
}

/* Tablet */
@media(max-width:1100px){
  .lecture-card{
    width:252px!important;
    min-width:252px!important;
    max-width:252px!important;
    flex-basis:252px!important;
  }
}

/* Mobile */
@media(max-width:900px){
  .schedule-section{
    padding:14px 10px!important;
    border-radius:16px!important;
  }

  .lecture-row{
    gap:11px!important;
    scroll-snap-type:x mandatory!important;
    scrollbar-width:none!important;
    padding-bottom:10px!important;
  }

  .lecture-row::-webkit-scrollbar{
    display:none!important;
  }

  .lecture-card{
    width:min(82vw,286px)!important;
    min-width:min(82vw,286px)!important;
    max-width:min(82vw,286px)!important;
    flex-basis:min(82vw,286px)!important;
    min-height:254px!important;
  }

  .teacher-img{
    height:142px!important;
    min-height:142px!important;
  }

  .study-top{
    padding:12px!important;
  }
}

@media(max-width:420px){
  .lecture-card{
    width:84vw!important;
    min-width:84vw!important;
    max-width:84vw!important;
    flex-basis:84vw!important;
  }
}


/* =========================================================
   PW MAX Study v34 — extra round premium surfaces
   ========================================================= */
.study-card{
  border-radius:26px!important;
  padding:26px!important;
}

.study-top{
  border-radius:22px!important;
  padding:16px!important;
}

.schedule-section{
  border-radius:24px!important;
  padding:20px!important;
}

.lecture-card{
  border-radius:22px!important;
  padding:10px!important;
}

.teacher-img{
  border-radius:18px!important;
}

.select-box select{
  border-radius:16px!important;
}

.date-card{
  border-radius:18px!important;
}

.empty-schedule{
  border-radius:20px!important;
}

.community{
  border-radius:24px!important;
}

.status-tag{
  border-radius:999px!important;
}

@media(max-width:900px){
  .study-card{
    border-radius:20px!important;
    padding:15px 11px!important;
  }

  .study-top{
    border-radius:18px!important;
  }

  .schedule-section{
    border-radius:20px!important;
    padding:14px 10px!important;
  }

  .lecture-card{
    border-radius:20px!important;
  }

  .teacher-img{
    border-radius:16px!important;
  }

  .community{
    border-radius:20px!important;
  }
}


/* =========================================================
   PW MAX Study v35 — THOR inspired compact premium layout
   ========================================================= */

.pw-page{
  background:#f7f9fc!important;
}

/* THOR-like sidebar proportions */
.pw-side{
  width:222px!important;
  min-width:222px!important;
  border-right:1px solid #e3e8ef!important;
  background:#fff!important;
  box-shadow:none!important;
}

.pw-brand{
  height:64px!important;
  padding:0 18px!important;
  border-bottom:1px solid #edf1f5!important;
}

.pw-brand-name{
  font-size:16px!important;
  font-weight:900!important;
  letter-spacing:-.02em!important;
}

.pw-logo{
  width:34px!important;
  height:34px!important;
  border-radius:10px!important;
}

.pw-nav{
  padding:10px 7px!important;
  gap:3px!important;
}

.pw-nav a{
  min-height:40px!important;
  padding:0 13px!important;
  border-radius:8px!important;
  font-size:12.5px!important;
  font-weight:650!important;
  color:#111827!important;
  transform:none!important;
  box-shadow:none!important;
}

.pw-nav a:hover{
  background:#f3f4f6!important;
  color:#111827!important;
  transform:none!important;
}

.pw-nav a.active{
  background:#252a30!important;
  color:#fff!important;
  box-shadow:none!important;
}

/* Compact THOR-style header */
.pw-head{
  height:64px!important;
  padding:0 18px!important;
  border-bottom:1px solid #e5e9ef!important;
  background:rgba(255,255,255,.97)!important;
  box-shadow:0 2px 8px rgba(15,23,42,.025)!important;
  backdrop-filter:blur(10px)!important;
}

.pw-back{
  min-height:36px!important;
  padding:0 9px!important;
  border-radius:8px!important;
  font-size:13px!important;
}

.pw-head-right{
  gap:9px!important;
}

/* Cloudflare-like network pill */
.pw-network-status{
  min-height:30px;
  padding:0 10px;
  display:inline-flex;
  align-items:center;
  gap:6px;
  border:1px solid #dfe5ec;
  border-radius:999px;
  background:#fff;
  color:#475569;
  font-size:10px;
  font-weight:850;
  user-select:none;
}

.pw-network-status.online{
  border-color:#bbf7d0;
  background:#f0fdf4;
  color:#15803d;
}

.pw-network-status.offline{
  border-color:#fecaca;
  background:#fff7f7;
  color:#b91c1c;
}

.pw-network-dot{
  width:7px;
  height:7px;
  flex:0 0 7px;
  border-radius:999px;
  background:currentColor;
  box-shadow:0 0 0 3px rgba(100,116,139,.08);
}

.pw-network-status.online .pw-network-dot{
  box-shadow:0 0 0 3px rgba(34,197,94,.12);
}

.pw-network-status.offline .pw-network-dot{
  box-shadow:0 0 0 3px rgba(239,68,68,.10);
}

.pw-profile-static{
  min-height:36px!important;
  gap:8px!important;
}

.pw-avatar-static{
  width:34px!important;
  height:34px!important;
  flex-basis:34px!important;
  border-radius:10px!important;
  box-shadow:none!important;
}

.pw-greeting{
  max-width:150px!important;
  font-size:12px!important;
}

/* Content width/spacing close to THOR screenshot */
.pw-wrap{
  max-width:1180px!important;
  margin:0 auto!important;
  padding:20px 18px 32px!important;
}

/* Main card less bulbous, more THOR-like */
.study-card{
  padding:20px!important;
  border:1px solid #dde5ef!important;
  border-radius:10px!important;
  background:#fff!important;
  box-shadow:0 2px 9px rgba(15,23,42,.045)!important;
}

/* Top controls as plain row, not giant nested rounded panel */
.study-top{
  display:grid!important;
  grid-template-columns:minmax(180px,1fr) 216px!important;
  align-items:center!important;
  gap:18px!important;
  margin:0 0 18px!important;
  padding:0!important;
  border:0!important;
  border-radius:0!important;
  background:transparent!important;
  box-shadow:none!important;
}

.select-box select{
  width:100%!important;
  max-width:210px!important;
  height:42px!important;
  padding:0 13px!important;
  border:1px solid #d8e0ea!important;
  border-radius:7px!important;
  background:#fff!important;
  box-shadow:none!important;
  font-size:12px!important;
  font-weight:750!important;
}

.date-field,
.date-card{
  width:216px!important;
  min-width:216px!important;
}

.date-card{
  height:52px!important;
  padding:0 12px!important;
  border:1px solid #d8e0ea!important;
  border-radius:8px!important;
  background:#fff!important;
  box-shadow:none!important;
}

.date-card small{
  font-size:9px!important;
}

.date-card strong{
  font-size:12px!important;
}

/* Schedule itself, THOR clean */
.schedule-section{
  margin:0!important;
  padding:0!important;
  border:0!important;
  border-radius:0!important;
  background:transparent!important;
  box-shadow:none!important;
}

.section-title{
  margin:0 0 12px!important;
  font-size:14px!important;
  font-weight:850!important;
}

/* Empty card close to THOR */
.empty-schedule{
  min-height:86px!important;
  border:0!important;
  border-radius:7px!important;
  background:#ececec!important;
  color:#111827!important;
  box-shadow:none!important;
  font-size:13px!important;
  font-weight:650!important;
}

/* Horizontal lecture row stays compact */
.lecture-row{
  gap:12px!important;
  padding:2px 0 10px!important;
  scrollbar-width:thin!important;
}

.lecture-card{
  width:236px!important;
  min-width:236px!important;
  max-width:236px!important;
  flex-basis:236px!important;
  min-height:230px!important;
  padding:8px!important;
  border:1px solid #dde4ed!important;
  border-radius:8px!important;
  box-shadow:0 2px 8px rgba(15,23,42,.04)!important;
}

.lecture-card:hover{
  transform:translateY(-2px)!important;
  border-color:#cbd5e1!important;
  box-shadow:0 6px 16px rgba(15,23,42,.07)!important;
}

.teacher-img{
  height:126px!important;
  min-height:126px!important;
  border:0!important;
  border-radius:6px!important;
  background:#e8ebef!important;
}

.teacher-name,
.teacher-name-clean{
  margin:8px 2px 0!important;
  font-size:11px!important;
  line-height:15px!important;
  font-weight:800!important;
}

.meta-row{
  min-height:30px!important;
  margin-top:5px!important;
  padding-bottom:6px!important;
}

.status-tag{
  padding:4px 7px!important;
  font-size:8.5px!important;
}

.lecture-card p{
  min-height:30px!important;
  margin:6px 2px 1px!important;
  font-size:10.5px!important;
  line-height:14px!important;
}

/* THOR-like action button */
.view-all,
.view-all-btn,
.schedule-actions button{
  min-height:36px!important;
  padding:0 14px!important;
  border-radius:6px!important;
  background:#0f172a!important;
  color:#fff!important;
  font-size:11px!important;
  font-weight:800!important;
  box-shadow:none!important;
}

/* Community card less oversized */
.community{
  margin-top:16px!important;
  padding:18px 20px!important;
  border:1px solid #dde5ef!important;
  border-radius:10px!important;
  background:#fff!important;
  box-shadow:0 2px 9px rgba(15,23,42,.045)!important;
}

.community h2,
.community h3{
  margin:0 0 4px!important;
  font-size:16px!important;
}

.community p{
  font-size:12px!important;
}

.community a,
.community button{
  border-radius:6px!important;
}

/* Dark */
html[data-pw-theme="dark"] .pw-side,
html[data-pw-theme="dark"] .pw-head,
html[data-pw-theme="dark"] .study-card,
html[data-pw-theme="dark"] .community,
html[data-pw-theme="dark"] .lecture-card,
html[data-pw-theme="dark"] .select-box select,
html[data-pw-theme="dark"] .date-card{
  background:#0b1220!important;
  border-color:#263247!important;
}

html[data-pw-theme="dark"] .pw-nav a{
  color:#e5e7eb!important;
}

html[data-pw-theme="dark"] .pw-nav a:hover{
  background:#111827!important;
}

html[data-pw-theme="dark"] .empty-schedule{
  background:#1f2937!important;
  color:#e5e7eb!important;
}

/* Tablet/mobile */
@media(max-width:900px){
  .pw-side{
    width:min(270px,84vw)!important;
    min-width:min(270px,84vw)!important;
    border-radius:0!important;
  }

  .pw-head{
    height:58px!important;
    padding:0 10px!important;
  }

  .pw-wrap{
    padding:12px 10px 24px!important;
  }

  .study-card{
    padding:14px 11px!important;
    border-radius:9px!important;
  }

  .study-top{
    grid-template-columns:1fr!important;
    gap:10px!important;
  }

  .select-box select,
  .date-field,
  .date-card{
    width:100%!important;
    max-width:none!important;
    min-width:0!important;
  }

  .lecture-card{
    width:min(78vw,250px)!important;
    min-width:min(78vw,250px)!important;
    max-width:min(78vw,250px)!important;
    flex-basis:min(78vw,250px)!important;
  }

  .community{
    padding:15px 13px!important;
    border-radius:9px!important;
  }
}

@media(max-width:560px){
  .pw-network-text{
    display:none!important;
  }

  .pw-network-status{
    width:28px;
    min-width:28px;
    height:28px;
    min-height:28px;
    justify-content:center;
    padding:0;
  }

  .pw-greeting{
    display:none!important;
  }

  .lecture-card{
    width:82vw!important;
    min-width:82vw!important;
    max-width:260px!important;
    flex-basis:82vw!important;
  }
}


/* =========================================================
   PW MAX Study v37 — THOR selected-batch compact polish
   ========================================================= */

/* Match THOR's selected-batch density: compact, not oversized. */
.study-card{
  min-height:0!important;
  padding:20px!important;
  border-radius:9px!important;
}

/* Keep select/date row compact like THOR. */
.study-top{
  min-height:54px!important;
  margin-bottom:16px!important;
}

.select-box select{
  width:162px!important;
  max-width:162px!important;
  height:36px!important;
  padding:0 12px!important;
  border-radius:6px!important;
  font-size:11px!important;
}

.date-field,
.date-card{
  width:182px!important;
  min-width:182px!important;
}

.date-card{
  height:52px!important;
  border-radius:8px!important;
}

.section-title{
  margin:0 0 12px!important;
  font-size:14px!important;
  font-weight:850!important;
}

/* Selected-batch schedule row: exact compact THOR feel. */
.lecture-row{
  display:flex!important;
  flex-wrap:nowrap!important;
  align-items:stretch!important;
  gap:12px!important;
  overflow-x:auto!important;
  overflow-y:hidden!important;
  padding:0 0 10px!important;
  scroll-snap-type:x proximity!important;
  scrollbar-width:thin!important;
}

/* Smaller cards: close to THOR screenshot. */
.lecture-card{
  width:178px!important;
  min-width:178px!important;
  max-width:178px!important;
  flex:0 0 178px!important;
  min-height:168px!important;
  height:168px!important;
  padding:7px!important;
  border:1px solid #d9e1eb!important;
  border-radius:7px!important;
  background:#fff!important;
  box-shadow:0 2px 7px rgba(15,23,42,.035)!important;
  overflow:hidden!important;
}

.lecture-card:hover{
  transform:translateY(-2px)!important;
  border-color:#c8d2df!important;
  box-shadow:0 6px 14px rgba(15,23,42,.065)!important;
}

/* Teacher photo uses THOR proportions, but name stays below image
   (black overlay intentionally remains removed). */
.teacher-img{
  width:100%!important;
  height:88px!important;
  min-height:88px!important;
  border:0!important;
  border-radius:5px!important;
  background:#e9edf2!important;
}

.teacher-img img{
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
}

.teacher-name,
.teacher-name-clean{
  margin:5px 2px 0!important;
  padding:0!important;
  min-height:14px!important;
  color:#111827!important;
  background:transparent!important;
  font-size:9.5px!important;
  line-height:13px!important;
  font-weight:850!important;
  text-align:left!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.meta-row{
  min-height:23px!important;
  margin-top:4px!important;
  padding:0 0 4px!important;
  gap:5px!important;
  border-bottom:1px solid #e9edf2!important;
}

.status-tag{
  padding:4px 6px!important;
  border-radius:4px!important;
  font-size:8px!important;
  line-height:1!important;
  font-weight:900!important;
}

.lecture-card small{
  font-size:8.5px!important;
  white-space:nowrap!important;
}

.lecture-card p{
  height:25px!important;
  min-height:25px!important;
  margin:4px 1px 0!important;
  color:#111827!important;
  font-size:9.5px!important;
  line-height:12.5px!important;
  font-weight:850!important;
  display:-webkit-box!important;
  -webkit-box-orient:vertical!important;
  -webkit-line-clamp:2!important;
  overflow:hidden!important;
}

/* Don't leave a huge empty white area when only 1-2 classes exist. */
.schedule-section{
  min-height:0!important;
}

.center{
  margin-top:12px!important;
}

.dark-btn{
  min-height:34px!important;
  padding:0 14px!important;
  border-radius:5px!important;
  font-size:10.5px!important;
}

/* Community card also matches THOR's compact sizing. */
.community{
  margin-top:16px!important;
  padding:18px 20px!important;
  border-radius:9px!important;
}

.community h2{
  margin-bottom:4px!important;
  font-size:16px!important;
}

.community p{
  margin-bottom:14px!important;
  font-size:11.5px!important;
}

/* Tablet/mobile retain horizontal cards without changing proportions wildly. */
@media(max-width:900px){
  .study-card{
    padding:13px!important;
  }

  .select-box select,
  .date-field,
  .date-card{
    width:100%!important;
    max-width:none!important;
    min-width:0!important;
  }

  .lecture-row{
    gap:10px!important;
    scroll-snap-type:x mandatory!important;
    scrollbar-width:none!important;
  }

  .lecture-row::-webkit-scrollbar{
    display:none!important;
  }

  .lecture-card{
    width:174px!important;
    min-width:174px!important;
    max-width:174px!important;
    flex-basis:174px!important;
    height:168px!important;
    min-height:168px!important;
    scroll-snap-align:start!important;
  }

  .teacher-img{
    height:86px!important;
    min-height:86px!important;
  }
}

@media(max-width:480px){
  .lecture-card{
    width:168px!important;
    min-width:168px!important;
    max-width:168px!important;
    flex-basis:168px!important;
  }
}


/* =========================================================
   PW MAX Study v38 — based on actual PW THOR page structure
   ========================================================= */

/* Sidebar: actual THOR uses w-64 = 256px */
.pw-side{
  width:256px!important;
  min-width:256px!important;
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

/* Header: THOR p-2 sm:p-4, sticky, simple border/shadow */
.pw-head{
  min-height:64px!important;
  height:64px!important;
  padding:8px 16px!important;
  background:rgba(255,255,255,.88)!important;
  border-bottom:1px solid #e5e7eb!important;
  box-shadow:0 2px 8px rgba(15,23,42,.04)!important;
  backdrop-filter:blur(10px)!important;
}

.pw-back{
  min-height:40px!important;
  padding:0 8px!important;
  border-radius:8px!important;
  font-size:13px!important;
  font-weight:500!important;
}

.pw-head-right{
  gap:16px!important;
}

/* Main content: actual THOR max-w-[1400px], px-4 py-6 */
.pw-wrap{
  width:100%!important;
  max-width:1400px!important;
  margin:0 auto!important;
  padding:24px 16px!important;
}

/* Main schedule card */
.study-card{
  margin-bottom:24px!important;
  padding:24px!important;
  border:1px solid #e5e7eb!important;
  border-radius:8px!important;
  background:#fff!important;
  box-shadow:0 2px 10px rgba(15,23,42,.055)!important;
}

/* Actual THOR uses flex justify-between with gap-4 */
.study-top{
  display:flex!important;
  flex-wrap:wrap!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:16px!important;
  min-height:0!important;
  margin:0 0 16px!important;
  padding:0!important;
  border:0!important;
  background:transparent!important;
  box-shadow:none!important;
}

/* Batch button: h-10 px-4 py-2, rounded-md */
.select-box{
  width:auto!important;
}

.select-box select{
  width:auto!important;
  min-width:162px!important;
  max-width:240px!important;
  height:40px!important;
  padding:0 36px 0 14px!important;
  border:1px solid #d1d5db!important;
  border-radius:6px!important;
  background:#fff!important;
  color:#111827!important;
  font-size:12px!important;
  font-weight:500!important;
  box-shadow:none!important;
}

/* THOR date card: rounded-xl, ~14rem */
.date-field,
.date-card{
  width:224px!important;
  min-width:224px!important;
}

.date-card{
  height:58px!important;
  padding:0 14px!important;
  border:1px solid #d8dee8!important;
  border-radius:12px!important;
  background:linear-gradient(90deg,#fff,#f8fafc,#fff)!important;
  box-shadow:0 1px 3px rgba(15,23,42,.06)!important;
}

.date-card:hover{
  transform:translateY(-1px)!important;
  border-color:#cbd5e1!important;
  box-shadow:0 5px 12px rgba(15,23,42,.08)!important;
}

.date-icon{
  width:36px!important;
  height:36px!important;
  border-radius:8px!important;
  background:#f1f5f9!important;
  color:#111827!important;
}

.date-label{
  font-size:10px!important;
  font-weight:650!important;
  text-transform:uppercase!important;
  letter-spacing:.04em!important;
}

.date-value{
  font-size:12px!important;
  font-weight:650!important;
}

/* Weekly Schedule */
.schedule-section{
  margin:0 0 16px!important;
  padding:0!important;
  border:0!important;
  background:transparent!important;
  box-shadow:none!important;
}

.section-title{
  margin:0 0 8px!important;
  font-size:14px!important;
  font-weight:500!important;
}

/* THOR schedule container has inner rounded-lg p-3 */
.lecture-row{
  width:100%!important;
  display:flex!important;
  flex-wrap:nowrap!important;
  align-items:stretch!important;
  gap:16px!important;
  overflow-x:auto!important;
  overflow-y:hidden!important;
  padding:12px!important;
  border-radius:8px!important;
  scroll-behavior:smooth!important;
  scroll-snap-type:x proximity!important;
  background:transparent!important;
  scrollbar-width:thin!important;
}

/* Actual THOR-style teacher card: slightly roomier than v37 but still compact */
.lecture-card{
  width:180px!important;
  min-width:180px!important;
  max-width:180px!important;
  flex:0 0 180px!important;
  height:170px!important;
  min-height:170px!important;
  padding:7px!important;
  border:1px solid #d8dee8!important;
  border-radius:8px!important;
  background:#fff!important;
  box-shadow:0 1px 4px rgba(15,23,42,.045)!important;
  scroll-snap-align:start!important;
}

.lecture-card:hover{
  transform:translateY(-2px)!important;
  border-color:#cbd5e1!important;
  box-shadow:0 5px 12px rgba(15,23,42,.075)!important;
}

.teacher-img{
  width:100%!important;
  height:90px!important;
  min-height:90px!important;
  border-radius:6px!important;
  border:0!important;
  background:#eef1f5!important;
}

.teacher-img img{
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
}

/* User asked black name plate removed */
.teacher-name,
.teacher-name-clean{
  margin:5px 1px 0!important;
  padding:0!important;
  color:#111827!important;
  background:transparent!important;
  font-size:9.5px!important;
  line-height:12px!important;
  font-weight:700!important;
  text-align:left!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.meta-row{
  min-height:22px!important;
  margin-top:4px!important;
  padding:0 0 4px!important;
  border-bottom:1px solid #e5e7eb!important;
}

.status-tag{
  padding:4px 6px!important;
  border-radius:4px!important;
  font-size:8px!important;
  font-weight:800!important;
}

.lecture-card small{
  font-size:8.5px!important;
}

.lecture-card p{
  height:25px!important;
  min-height:25px!important;
  margin:4px 1px 0!important;
  font-size:9.5px!important;
  line-height:12px!important;
  font-weight:700!important;
  -webkit-line-clamp:2!important;
}

/* THOR empty schedule: full width neutral grey */
.empty-schedule{
  width:100%!important;
  min-height:72px!important;
  padding:24px 32px!important;
  border:0!important;
  border-radius:8px!important;
  background:rgba(126,126,126,.16)!important;
  color:#111827!important;
  font-size:12px!important;
  font-weight:500!important;
  box-shadow:none!important;
}

/* View all: THOR h-10 px-4 py-2 */
.center{
  margin-top:12px!important;
}

.dark-btn{
  min-height:40px!important;
  height:40px!important;
  padding:0 16px!important;
  border-radius:6px!important;
  background:#111827!important;
  font-size:11px!important;
  font-weight:500!important;
  box-shadow:none!important;
}

/* Community card: actual THOR p-4 sm:p-6 */
.community{
  margin-top:0!important;
  margin-bottom:24px!important;
  padding:24px!important;
  border:1px solid #e5e7eb!important;
  border-radius:8px!important;
  background:#fff!important;
  box-shadow:0 2px 10px rgba(15,23,42,.055)!important;
  text-align:left!important;
}

.community h2{
  margin:0 0 4px!important;
  font-size:20px!important;
  font-weight:600!important;
}

.community p{
  margin:0 0 20px!important;
  color:#64748b!important;
  font-size:12px!important;
  font-weight:400!important;
}

.community .center{
  display:flex!important;
  justify-content:center!important;
}

/* Network status stays, but visually quieter beside THOR header */
.pw-network-status{
  min-height:28px!important;
  padding:0 9px!important;
  font-size:9.5px!important;
}

/* Profile display-only */
.pw-profile-static{
  cursor:default!important;
}

/* Dark mode */
html[data-pw-theme="dark"] .pw-side,
html[data-pw-theme="dark"] .pw-brand,
html[data-pw-theme="dark"] .pw-head,
html[data-pw-theme="dark"] .study-card,
html[data-pw-theme="dark"] .community,
html[data-pw-theme="dark"] .lecture-card,
html[data-pw-theme="dark"] .select-box select,
html[data-pw-theme="dark"] .date-card{
  background:#0b1220!important;
  border-color:#293548!important;
}

html[data-pw-theme="dark"] .teacher-name,
html[data-pw-theme="dark"] .teacher-name-clean,
html[data-pw-theme="dark"] .lecture-card p,
html[data-pw-theme="dark"] .section-title{
  color:#e5e7eb!important;
}

/* Mobile = THOR drawer pattern */
@media(max-width:1279px){
  .pw-side{
    position:fixed!important;
    left:0!important;
    top:0!important;
    height:100vh!important;
    transform:translateX(-105%)!important;
    transition:transform .2s ease-in-out!important;
    z-index:90!important;
  }

  .pw-side.open{
    transform:translateX(0)!important;
  }
}

@media(max-width:900px){
  .pw-head{
    height:58px!important;
    min-height:58px!important;
    padding:8px 10px!important;
  }

  .pw-wrap{
    padding:16px 10px!important;
  }

  .study-card{
    padding:16px!important;
  }

  .study-top{
    flex-direction:column!important;
    align-items:stretch!important;
  }

  .select-box,
  .select-box select,
  .date-field,
  .date-card{
    width:100%!important;
    max-width:none!important;
    min-width:0!important;
  }

  .lecture-row{
    gap:12px!important;
    padding:10px 0!important;
    scroll-snap-type:x mandatory!important;
    scrollbar-width:none!important;
  }

  .lecture-row::-webkit-scrollbar{
    display:none!important;
  }

  .lecture-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }

  .community{
    padding:16px!important;
  }
}

@media(max-width:560px){
  .pw-wrap{
    padding:12px 8px!important;
  }

  .study-card{
    padding:14px!important;
  }

  .lecture-card{
    width:168px!important;
    min-width:168px!important;
    max-width:168px!important;
    flex-basis:168px!important;
  }

  .teacher-img{
    height:84px!important;
    min-height:84px!important;
  }

  .community h2{
    font-size:18px!important;
  }
}


/* =========================================================
   PW MAX Study v39 — teacher background + popup + card polish
   ========================================================= */

/* Teacher portrait: THOR-like soft studio/dot background. */
.teacher-img{
  position:relative!important;
  width:100%!important;
  height:96px!important;
  min-height:96px!important;
  overflow:hidden!important;
  border:1px solid #e4e8ee!important;
  border-radius:8px!important;
  background:
    radial-gradient(circle at 13% 18%, rgba(148,163,184,.26) 0 5px, transparent 5.5px),
    radial-gradient(circle at 31% 28%, rgba(148,163,184,.18) 0 4px, transparent 4.5px),
    radial-gradient(circle at 77% 20%, rgba(148,163,184,.20) 0 6px, transparent 6.5px),
    radial-gradient(circle at 91% 38%, rgba(148,163,184,.16) 0 4px, transparent 4.5px),
    linear-gradient(145deg,#f2f4f7,#e7ebf0)!important;
}

.teacher-img::after{
  content:"";
  position:absolute;
  inset:auto 0 0;
  height:26%;
  pointer-events:none;
  background:linear-gradient(180deg,transparent,rgba(15,23,42,.025));
}

.teacher-img img{
  position:relative!important;
  z-index:1!important;
  width:100%!important;
  height:100%!important;
  display:block!important;
  object-fit:contain!important;
  object-position:center bottom!important;
  filter:drop-shadow(0 3px 3px rgba(15,23,42,.08));
}

/* Card balance */
.lecture-card{
  width:190px!important;
  min-width:190px!important;
  max-width:190px!important;
  flex:0 0 190px!important;
  height:184px!important;
  min-height:184px!important;
  padding:8px!important;
  border:1px solid #dbe2ea!important;
  border-radius:10px!important;
  background:#fff!important;
  box-shadow:0 2px 7px rgba(15,23,42,.045)!important;
}

.lecture-card:hover{
  transform:translateY(-2px)!important;
  border-color:#cbd5e1!important;
  box-shadow:0 8px 20px rgba(15,23,42,.085)!important;
}

.teacher-name,
.teacher-name-clean{
  margin:6px 2px 0!important;
  min-height:14px!important;
  color:#111827!important;
  font-size:10px!important;
  line-height:13px!important;
  font-weight:800!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.meta-row{
  min-height:25px!important;
  margin-top:4px!important;
  padding:0 1px 5px!important;
  gap:6px!important;
}

.status-tag{
  padding:4px 7px!important;
  border-radius:999px!important;
  font-size:8px!important;
  line-height:1!important;
  font-weight:900!important;
}

.status-tag.upcoming{
  background:#8b35ea!important;
}

.status-tag.live{
  background:#ef4444!important;
}

.status-tag.ended{
  background:#64748b!important;
}

.lecture-card small{
  color:#64748b!important;
  font-size:8.5px!important;
  font-weight:650!important;
}

.lecture-card p{
  min-height:28px!important;
  height:28px!important;
  margin:5px 2px 0!important;
  color:#111827!important;
  font-size:9.5px!important;
  line-height:13px!important;
  font-weight:750!important;
  display:-webkit-box!important;
  -webkit-box-orient:vertical!important;
  -webkit-line-clamp:2!important;
  overflow:hidden!important;
}

/* Telegram popup follows the promo image instead of forcing a tall card. */
.tg-pop-overlay{
  padding:16px!important;
  background:rgba(15,23,42,.42)!important;
  backdrop-filter:blur(3px)!important;
}

.tg-pop{
  width:min(420px,calc(100vw - 28px))!important;
  max-height:min(92vh,720px)!important;
  display:flex!important;
  flex-direction:column!important;
  overflow:hidden!important;
  border:1px solid rgba(255,255,255,.7)!important;
  border-radius:20px!important;
  background:#fff!important;
  box-shadow:0 28px 80px rgba(15,23,42,.32)!important;
}

.tg-pop-x{
  right:10px!important;
  top:10px!important;
  width:32px!important;
  height:32px!important;
  display:grid!important;
  place-items:center!important;
  border:1px solid rgba(148,163,184,.20)!important;
  border-radius:999px!important;
  background:rgba(255,255,255,.94)!important;
  color:#111827!important;
  font-size:21px!important;
  box-shadow:0 5px 16px rgba(15,23,42,.14)!important;
}

.tg-pop-img{
  width:100%!important;
  height:auto!important;
  max-height:min(58vh,430px)!important;
  display:block!important;
  flex:0 1 auto!important;
  object-fit:contain!important;
  object-position:center!important;
  background:linear-gradient(145deg,#faf5ff,#f5f3ff)!important;
}

.tg-pop-body{
  flex:0 0 auto!important;
  padding:15px 18px 16px!important;
  border-top:1px solid #eeeaf8!important;
  background:#fff!important;
  text-align:center!important;
}

.tg-pop-body h2{
  margin:0 0 5px!important;
  color:#7c3aed!important;
  font-size:18px!important;
  line-height:1.2!important;
  font-weight:900!important;
}

.tg-pop-body p{
  margin:0 auto 12px!important;
  max-width:330px!important;
  color:#334155!important;
  font-size:11px!important;
  line-height:1.4!important;
  font-weight:700!important;
}

.tg-pop-btn{
  width:100%!important;
  height:42px!important;
  border-radius:999px!important;
  background:linear-gradient(90deg,#7c3aed,#9333ea)!important;
  box-shadow:0 9px 22px rgba(124,58,237,.24)!important;
  font-size:13px!important;
  font-weight:900!important;
}

.tg-pop-body small{
  margin-top:8px!important;
  color:#94a3b8!important;
  font-size:9px!important;
  font-weight:700!important;
}

/* Keep popup elegant on short/small phones. */
@media(max-width:560px){
  .lecture-card{
    width:178px!important;
    min-width:178px!important;
    max-width:178px!important;
    flex-basis:178px!important;
    height:178px!important;
    min-height:178px!important;
  }

  .teacher-img{
    height:90px!important;
    min-height:90px!important;
  }

  .tg-pop-overlay{
    padding:10px!important;
    align-items:center!important;
  }

  .tg-pop{
    width:min(390px,calc(100vw - 20px))!important;
    max-height:92svh!important;
    border-radius:18px!important;
  }

  .tg-pop-img{
    max-height:55svh!important;
  }

  .tg-pop-body{
    padding:12px 14px 13px!important;
  }

  .tg-pop-body h2{
    font-size:17px!important;
  }

  .tg-pop-body p{
    font-size:10.5px!important;
    margin-bottom:10px!important;
  }

  .tg-pop-btn{
    height:40px!important;
  }
}

html[data-pw-theme="dark"] .teacher-img{
  border-color:#293548!important;
  background:
    radial-gradient(circle at 13% 18%, rgba(148,163,184,.20) 0 5px, transparent 5.5px),
    radial-gradient(circle at 77% 20%, rgba(148,163,184,.15) 0 6px, transparent 6.5px),
    linear-gradient(145deg,#1f2937,#111827)!important;
}

html[data-pw-theme="dark"] .tg-pop,
html[data-pw-theme="dark"] .tg-pop-body{
  background:#0b1220!important;
  border-color:#293548!important;
}

html[data-pw-theme="dark"] .tg-pop-body p{
  color:#cbd5e1!important;
}


/* =========================================================
   PW MAX Study v40 — popup + teacher fallback final fix
   ========================================================= */

.teacher-img{
  isolation:isolate!important;
}

.teacher-fallback{
  position:absolute!important;
  left:50%!important;
  top:50%!important;
  z-index:0!important;
  width:42px!important;
  height:42px!important;
  margin:0!important;
  display:grid;
  place-items:center;
  transform:translate(-50%,-44%)!important;
  border-radius:999px!important;
  background:#111827!important;
  color:#fff!important;
  font-size:16px!important;
  line-height:1!important;
  font-weight:900!important;
  box-shadow:0 5px 14px rgba(15,23,42,.15)!important;
}

.teacher-img img{
  position:absolute!important;
  inset:0!important;
  z-index:2!important;
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
}

.teacher-name,
.teacher-name-clean{
  display:block!important;
  width:100%!important;
  min-height:14px!important;
  margin:6px 2px 0!important;
  padding:0!important;
  position:static!important;
  color:#111827!important;
  background:transparent!important;
  font-size:10px!important;
  line-height:14px!important;
  font-weight:800!important;
  text-align:left!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.tg-pop{
  width:min(390px,calc(100vw - 26px))!important;
  max-height:92vh!important;
  border-radius:20px!important;
}

.tg-pop-image-link{
  width:100%!important;
  display:block!important;
  overflow:hidden!important;
  border-radius:20px!important;
  background:#faf5ff!important;
  cursor:pointer!important;
  text-decoration:none!important;
}

.tg-pop-img{
  width:100%!important;
  height:auto!important;
  max-height:90vh!important;
  display:block!important;
  object-fit:contain!important;
  object-position:center!important;
  border:0!important;
  background:#faf5ff!important;
  transition:transform .16s ease, filter .16s ease!important;
}

.tg-pop-image-link:hover .tg-pop-img{
  transform:scale(1.003)!important;
  filter:brightness(1.01)!important;
}

.tg-pop-x{
  right:9px!important;
  top:9px!important;
  z-index:5!important;
}

@media(max-width:560px){
  .tg-pop{
    width:min(380px,calc(100vw - 18px))!important;
    max-height:94svh!important;
  }

  .tg-pop-img{
    max-height:92svh!important;
  }

  .teacher-fallback{
    width:38px!important;
    height:38px!important;
    font-size:14px!important;
  }
}

html[data-pw-theme="dark"] .teacher-name,
html[data-pw-theme="dark"] .teacher-name-clean{
  color:#e5e7eb!important;
}


/* =========================================================
   PW MAX Study v41 — clean teacher box + hidden scrollbar
   + THOR-like ENDED color
   ========================================================= */

/* Horizontal scrolling remains enabled, scrollbar UI is hidden. */
.lecture-row{
  overflow-x:auto!important;
  overflow-y:hidden!important;
  scroll-behavior:smooth!important;
  -webkit-overflow-scrolling:touch!important;
  scrollbar-width:none!important;
  -ms-overflow-style:none!important;
}

.lecture-row::-webkit-scrollbar{
  width:0!important;
  height:0!important;
  display:none!important;
}

/* THOR/video-like completed class status. */
.status-tag.ended{
  background:#16a34a!important;
  color:#fff!important;
  border-color:#16a34a!important;
  box-shadow:none!important;
}

/* No fallback name/initial inside teacher image area. */
.teacher-fallback{
  display:none!important;
}

.teacher-img{
  position:relative!important;
  overflow:hidden!important;
  background:
    radial-gradient(circle at 13% 18%,rgba(148,163,184,.22) 0 5px,transparent 5.5px),
    radial-gradient(circle at 31% 28%,rgba(148,163,184,.15) 0 4px,transparent 4.5px),
    radial-gradient(circle at 77% 20%,rgba(148,163,184,.18) 0 6px,transparent 6.5px),
    radial-gradient(circle at 91% 38%,rgba(148,163,184,.13) 0 4px,transparent 4.5px),
    linear-gradient(145deg,#f2f4f7,#e7ebf0)!important;
}

/* Name exists only outside/below portrait. */
.teacher-name,
.teacher-name-clean{
  position:static!important;
  display:block!important;
  background:transparent!important;
  color:#111827!important;
  margin:6px 2px 0!important;
  padding:0!important;
  border:0!important;
  box-shadow:none!important;
  text-align:left!important;
}

html[data-pw-theme="dark"] .teacher-name,
html[data-pw-theme="dark"] .teacher-name-clean{
  color:#e5e7eb!important;
}


/* =========================================================
   PW MAX Study v42 — popup 5 sec + mouse drag schedule
   ========================================================= */

.lecture-row{
  cursor:grab!important;
  user-select:none!important;
  touch-action:pan-y!important;
}

.lecture-row.is-dragging{
  cursor:grabbing!important;
  scroll-snap-type:none!important;
  scroll-behavior:auto!important;
}

.lecture-row.is-dragging .lecture-card{
  pointer-events:none!important;
}

@media (hover:none), (pointer:coarse){
  .lecture-row{
    cursor:auto!important;
    touch-action:pan-x pan-y!important;
  }
}


/* =========================================================
   PW MAX Study v43 — bold status/title + full batch + fast feel
   ========================================================= */

/* Selected batch shows more of its real/full name. */
.select-box{
  width:auto!important;
  max-width:min(420px,48vw)!important;
}

.select-box select{
  width:auto!important;
  min-width:220px!important;
  max-width:min(420px,48vw)!important;
  height:42px!important;
  padding:0 38px 0 14px!important;
  color:#111827!important;
  font-size:12px!important;
  line-height:42px!important;
  font-weight:800!important;
  white-space:nowrap!important;
  text-overflow:clip!important;
  overflow:visible!important;
}

/* Status is intentionally strong and easy to scan. */
.status-tag{
  min-height:20px!important;
  display:inline-flex!important;
  align-items:center!important;
  justify-content:center!important;
  padding:4px 8px!important;
  border-radius:999px!important;
  color:#fff!important;
  font-size:8.5px!important;
  line-height:1!important;
  font-weight:950!important;
  letter-spacing:.025em!important;
  text-transform:uppercase!important;
}

.status-tag.ended{
  background:#16a34a!important;
  border-color:#16a34a!important;
}

.status-tag.live{
  background:#ef4444!important;
  border-color:#ef4444!important;
}

.status-tag.upcoming{
  background:#8b35ea!important;
  border-color:#8b35ea!important;
}

/* Schedule/lecture title is bold but still clamps cleanly. */
.lecture-card p{
  color:#0f172a!important;
  font-size:9.7px!important;
  line-height:13px!important;
  font-weight:900!important;
  letter-spacing:-.005em!important;
  -webkit-line-clamp:2!important;
}

.section-title{
  color:#0f172a!important;
  font-weight:900!important;
}

/* Teacher box never shows fallback letters/names. */
.teacher-fallback{
  display:none!important;
}

/* Fresh schedule mode: no client schedule cache. */
.schedule-loading{
  transition:opacity .12s ease!important;
}

@media(max-width:900px){
  .select-box{
    width:100%!important;
    max-width:100%!important;
  }

  .select-box select{
    width:100%!important;
    min-width:0!important;
    max-width:100%!important;
    font-size:12px!important;
  }
}

html[data-pw-theme="dark"] .lecture-card p,
html[data-pw-theme="dark"] .section-title{
  color:#f8fafc!important;
}


/* =========================================================
   PW MAX Study v45 FINAL
   ========================================================= */

.select-box{
  width:auto!important;
  max-width:min(460px,52vw)!important;
}

.select-box select{
  width:auto!important;
  min-width:290px!important;
  max-width:min(460px,52vw)!important;
  height:42px!important;
  padding:0 38px 0 14px!important;
  border:1px solid #d6dde7!important;
  border-radius:7px!important;
  background:#fff!important;
  color:#0f172a!important;
  font-size:12px!important;
  font-weight:900!important;
  letter-spacing:-.005em!important;
}

.section-title{
  color:#0f172a!important;
  font-size:14px!important;
  font-weight:900!important;
}

.teacher-name,
.teacher-name-clean{
  color:#0f172a!important;
  font-size:10px!important;
  line-height:14px!important;
  font-weight:900!important;
}

.lecture-card p{
  color:#0f172a!important;
  font-size:9.8px!important;
  line-height:13px!important;
  font-weight:900!important;
}

.status-tag{
  font-weight:950!important;
  letter-spacing:.025em!important;
}

.status-tag.ended{background:#16a34a!important;color:#fff!important}
.status-tag.live{background:#ef2b2b!important;color:#fff!important}
.status-tag.upcoming{background:#8b35ea!important;color:#fff!important}

.schedule-section{
  position:relative!important;
  min-width:0!important;
}

.lecture-row{
  width:100%!important;
  max-width:100%!important;
  display:flex!important;
  flex-wrap:nowrap!important;
  gap:12px!important;
  overflow-x:auto!important;
  overflow-y:hidden!important;
  padding:4px 26px 10px 0!important;
  scroll-snap-type:x proximity!important;
  scroll-behavior:smooth!important;
  scrollbar-width:none!important;
  -ms-overflow-style:none!important;
  cursor:grab!important;
  user-select:none!important;
  -webkit-overflow-scrolling:touch!important;
  outline:none!important;
}

.lecture-row::-webkit-scrollbar{
  display:none!important;
  width:0!important;
  height:0!important;
}

.lecture-row:focus-visible{
  border-radius:10px!important;
  box-shadow:0 0 0 2px rgba(37,99,235,.16)!important;
}

.lecture-row.is-dragging{
  cursor:grabbing!important;
  scroll-behavior:auto!important;
  scroll-snap-type:none!important;
}

.lecture-row.is-dragging .lecture-card{
  pointer-events:none!important;
}

.lecture-card{
  width:178px!important;
  min-width:178px!important;
  max-width:178px!important;
  flex:0 0 178px!important;
  scroll-snap-align:start!important;
}

.schedule-section::after{
  content:"";
  position:absolute;
  right:-1px;
  top:26px;
  bottom:10px;
  width:24px;
  pointer-events:none;
  z-index:3;
  background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.94));
}

.pw-network-toast{
  position:fixed;
  top:74px;
  right:18px;
  z-index:150;
  min-width:220px;
  max-width:min(330px,calc(100vw - 28px));
  min-height:44px;
  padding:0 14px;
  display:flex;
  align-items:center;
  gap:9px;
  border:1px solid;
  border-radius:9px;
  box-shadow:0 8px 25px rgba(15,23,42,.14);
  font-size:12px;
  font-weight:850;
  animation:pwNetworkToastIn .18s ease-out;
}

.pw-network-toast.offline{
  border-color:#fecaca;
  background:#fff1f2;
  color:#dc2626;
}

.pw-network-toast.online{
  border-color:#bbf7d0;
  background:#f0fdf4;
  color:#15803d;
}

.pw-network-toast-icon{
  width:20px;
  height:20px;
  display:grid;
  place-items:center;
  flex:0 0 20px;
  border-radius:999px;
  background:currentColor;
  color:#fff;
  font-size:11px;
  font-weight:950;
}

@keyframes pwNetworkToastIn{
  from{opacity:0;transform:translateY(-7px)}
  to{opacity:1;transform:translateY(0)}
}

html[data-pw-theme="dark"] .schedule-section::after{
  background:linear-gradient(90deg,rgba(11,18,32,0),rgba(11,18,32,.94));
}

html[data-pw-theme="dark"] .select-box select{
  background:#0b1220!important;
  color:#f8fafc!important;
  border-color:#293548!important;
}

html[data-pw-theme="dark"] .teacher-name,
html[data-pw-theme="dark"] .teacher-name-clean,
html[data-pw-theme="dark"] .lecture-card p,
html[data-pw-theme="dark"] .section-title{
  color:#f8fafc!important;
}

@media(max-width:900px){
  .select-box,
  .select-box select{
    width:100%!important;
    min-width:0!important;
    max-width:100%!important;
  }

  .lecture-row{
    padding-right:18px!important;
    scroll-snap-type:x mandatory!important;
    cursor:auto!important;
    touch-action:pan-x pan-y!important;
  }

  .schedule-section::after{
    width:16px!important;
  }

  .pw-network-toast{
    top:66px;
    right:10px;
  }
}

@media(max-width:560px){
  .pw-network-toast{
    left:10px;
    right:10px;
    min-width:0;
    max-width:none;
  }
}


/* =========================================================
   PW MAX Study v46 — THOR screenshot exact-style pass
   ========================================================= */

.pw-wrap{
  max-width:1400px!important;
  padding:22px 16px 30px!important;
}

.study-card{
  padding:22px 20px 20px!important;
  border:1px solid #dfe5ec!important;
  border-radius:8px!important;
  box-shadow:0 2px 9px rgba(15,23,42,.05)!important;
}

.study-top{
  margin-bottom:20px!important;
}

.select-box select{
  min-width:180px!important;
  max-width:320px!important;
  height:38px!important;
  padding:0 34px 0 14px!important;
  border:1px solid #d8dee8!important;
  border-radius:6px!important;
  color:#111827!important;
  font-size:11px!important;
  font-weight:800!important;
}

.date-field,
.date-card{
  width:202px!important;
  min-width:202px!important;
}

.date-card{
  height:56px!important;
  padding:0 12px!important;
  border:1px solid #d9e0e8!important;
  border-radius:10px!important;
  background:#fff!important;
}

.date-label{
  font-size:9px!important;
  font-weight:800!important;
}

.date-value{
  font-size:11px!important;
  font-weight:800!important;
}

.section-title{
  margin-bottom:14px!important;
  color:#111827!important;
  font-size:14px!important;
  font-weight:800!important;
}

/* THOR-like schedule rail */
.lecture-row{
  gap:12px!important;
  padding:0 24px 10px 8px!important;
}

/* Match THOR card proportions from screenshot */
.lecture-card{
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

.lecture-card:hover{
  transform:translateY(-1px)!important;
  border-color:#cbd5e1!important;
  box-shadow:0 4px 12px rgba(15,23,42,.06)!important;
}

/* Image box + black teacher name strip like THOR */
.teacher-img{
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

.teacher-img img{
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
  filter:none!important;
}

/* Latest request: match THOR screenshot, so teacher name returns as black image-bottom strip */
.teacher-name,
.teacher-name-clean{
  position:relative!important;
  z-index:4!important;
  width:100%!important;
  min-height:25px!important;
  margin:-25px 0 0!important;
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
  box-shadow:none!important;
}

/* Status/time row */
.meta-row{
  min-height:34px!important;
  margin:0!important;
  padding:7px 0 6px!important;
  border-bottom:1px solid #dfe5ec!important;
}

.status-tag{
  min-height:20px!important;
  padding:4px 8px!important;
  border-radius:4px!important;
  font-size:8px!important;
  line-height:1!important;
  font-weight:900!important;
}

.status-tag.ended{
  background:#10b981!important;
}

.status-tag.live{
  background:#ef2b2b!important;
}

.status-tag.upcoming{
  background:#9b2be8!important;
}

.lecture-card small{
  color:#64748b!important;
  font-size:8.5px!important;
  font-weight:650!important;
}

/* Topic/title line like THOR */
.lecture-card p{
  min-height:29px!important;
  height:29px!important;
  margin:6px 0 0!important;
  padding:0!important;
  color:#111827!important;
  font-size:10px!important;
  line-height:13px!important;
  font-weight:900!important;
  -webkit-line-clamp:2!important;
}

/* Center action button */
.center{
  margin-top:12px!important;
}

.dark-btn{
  min-height:38px!important;
  height:38px!important;
  padding:0 15px!important;
  border-radius:5px!important;
  background:#111827!important;
  font-size:11px!important;
  font-weight:650!important;
}

/* Community card */
.community{
  margin-top:20px!important;
  padding:20px!important;
  border:1px solid #dfe5ec!important;
  border-radius:8px!important;
  box-shadow:0 2px 9px rgba(15,23,42,.045)!important;
}

.community h2{
  font-size:18px!important;
  font-weight:800!important;
}

.community p{
  font-size:12px!important;
}

/* Keep online/offline functionality but visually quiet */
.pw-network-status{
  min-height:26px!important;
  padding:0 8px!important;
  font-size:9px!important;
}

.pw-network-toast{
  top:72px!important;
}

/* Desktop rail remains draggable/scrollable with hidden scrollbar */
.lecture-row{
  overflow-x:auto!important;
  overflow-y:hidden!important;
  scrollbar-width:none!important;
  -ms-overflow-style:none!important;
}

.lecture-row::-webkit-scrollbar{
  display:none!important;
}

.schedule-section::after{
  width:18px!important;
}

/* Dark mode */
html[data-pw-theme="dark"] .teacher-name,
html[data-pw-theme="dark"] .teacher-name-clean{
  background:#020617!important;
  color:#fff!important;
}

@media(max-width:900px){
  .study-card{
    padding:15px 12px!important;
  }

  .select-box,
  .select-box select,
  .date-field,
  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:100%!important;
  }

  .lecture-row{
    gap:10px!important;
    padding-left:0!important;
    scroll-snap-type:x mandatory!important;
  }

  .lecture-card{
    width:182px!important;
    min-width:182px!important;
    max-width:182px!important;
    flex-basis:182px!important;
  }
}

@media(max-width:520px){
  .lecture-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }

  .teacher-img{
    height:96px!important;
    min-height:96px!important;
  }
}


/* =========================================================
   PW MAX Study v47 — final THOR teacher/topic/live-test match
   ========================================================= */

/* Card proportion: keep same compact THOR footprint. */
.lecture-card{
  width:178px!important;
  min-width:178px!important;
  max-width:178px!important;
  flex:0 0 178px!important;
  height:168px!important;
  min-height:168px!important;
  padding:6px!important;
  border:1px solid #d9e0e8!important;
  border-radius:6px!important;
  background:#fff!important;
  box-shadow:none!important;
  overflow:hidden!important;
}

/* Teacher portrait exact compact height. */
.teacher-img{
  position:relative!important;
  width:100%!important;
  height:92px!important;
  min-height:92px!important;
  overflow:hidden!important;
  border:0!important;
  border-radius:3px 3px 0 0!important;
  background:
    radial-gradient(circle at 12% 18%,rgba(148,163,184,.24) 0 5px,transparent 5.5px),
    radial-gradient(circle at 32% 28%,rgba(148,163,184,.17) 0 4px,transparent 4.5px),
    radial-gradient(circle at 79% 20%,rgba(148,163,184,.19) 0 6px,transparent 6.5px),
    linear-gradient(145deg,#ededed,#e5e7eb)!important;
}

.teacher-img img{
  position:absolute!important;
  inset:0!important;
  z-index:1!important;
  width:100%!important;
  height:100%!important;
  object-fit:contain!important;
  object-position:center bottom!important;
  filter:none!important;
}

/* REAL overlay — teacher name is literally inside image box now. */
.teacher-img .teacher-name{
  position:absolute!important;
  left:0!important;
  right:0!important;
  bottom:0!important;
  z-index:5!important;
  width:100%!important;
  height:23px!important;
  min-height:23px!important;
  margin:0!important;
  padding:4px 5px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  border:0!important;
  border-radius:0!important;
  background:#101820!important;
  color:#fff!important;
  font-size:9.5px!important;
  line-height:15px!important;
  font-weight:900!important;
  text-align:center!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  box-shadow:none!important;
}

/* Status/time follows immediately after image strip. */
.meta-row{
  min-height:29px!important;
  margin:0!important;
  padding:6px 0 5px!important;
  border-bottom:1px solid #e1e6ed!important;
}

.status-tag{
  min-height:19px!important;
  padding:4px 7px!important;
  border-radius:4px!important;
  font-size:7.8px!important;
  font-weight:900!important;
}

.lecture-card small{
  color:#64748b!important;
  font-size:8px!important;
  line-height:1!important;
  font-weight:650!important;
}

/* THOR-like SHORT topic: one bold line, cut cleanly. */
.lecture-card .lecture-topic{
  width:100%!important;
  min-height:20px!important;
  height:20px!important;
  margin:5px 0 0!important;
  padding:0!important;
  display:block!important;
  color:#111827!important;
  font-size:9.4px!important;
  line-height:14px!important;
  font-weight:900!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  -webkit-line-clamp:unset!important;
}

/* Rail gap same compact feel. */
.lecture-row{
  gap:12px!important;
}

/* Keep selected batch readable but not oversized. */
.select-box select{
  min-width:180px!important;
  max-width:340px!important;
  font-weight:900!important;
}

html[data-pw-theme="dark"] .teacher-img .teacher-name{
  background:#020617!important;
  color:#fff!important;
}

html[data-pw-theme="dark"] .lecture-card .lecture-topic{
  color:#f8fafc!important;
}

@media(max-width:900px){
  .lecture-card{
    width:176px!important;
    min-width:176px!important;
    max-width:176px!important;
    flex-basis:176px!important;
  }

  .teacher-img{
    height:90px!important;
    min-height:90px!important;
  }
}


/* =========================================================
   PW MAX Study v48 FINAL
   Short bold topic + fast teacher images + display-only profile
   ========================================================= */

/* THOR-like topic: one compact bold line only. */
.lecture-card .lecture-topic{
  width:100%!important;
  height:19px!important;
  min-height:19px!important;
  margin:5px 0 0!important;
  padding:0!important;
  display:block!important;
  color:#0f172a!important;
  font-size:9.7px!important;
  line-height:14px!important;
  font-weight:950!important;
  letter-spacing:-.01em!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  -webkit-line-clamp:unset!important;
}

/* Teacher name stays exactly THOR-like and strong. */
.teacher-img .teacher-name{
  font-weight:950!important;
  letter-spacing:-.005em!important;
}

/* Avoid image-area layout movement while image is decoding. */
.teacher-img{
  contain:layout paint!important;
}

.teacher-img img{
  will-change:auto!important;
  transform:translateZ(0)!important;
}

/* Profile is intentionally visual-only: no hover/click affordance. */
.pw-profile-static{
  pointer-events:none!important;
  cursor:default!important;
  user-select:none!important;
}

html[data-pw-theme="dark"] .lecture-card .lecture-topic{
  color:#f8fafc!important;
}


/* =========================================================
   PW MAX Study v49 FINAL POLISH
   ========================================================= */

.select-box select{
  color:#0f172a!important;
  font-weight:950!important;
  letter-spacing:-.01em!important;
}

.teacher-img .teacher-name{
  height:24px!important;
  min-height:24px!important;
  padding:4px 6px!important;
  background:#0f1720!important;
  color:#fff!important;
  font-size:9.8px!important;
  line-height:16px!important;
  font-weight:950!important;
  letter-spacing:-.008em!important;
}

.lecture-card small{
  color:#475569!important;
  font-size:8.4px!important;
  line-height:1!important;
  font-weight:900!important;
  letter-spacing:-.005em!important;
}

.lecture-card .lecture-topic{
  width:100%!important;
  height:19px!important;
  min-height:19px!important;
  margin:5px 0 0!important;
  padding:0!important;
  display:block!important;
  color:#0b1220!important;
  font-size:9.9px!important;
  line-height:14px!important;
  font-weight:950!important;
  letter-spacing:-.012em!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

.teacher-img{
  contain:layout paint!important;
  content-visibility:auto!important;
  contain-intrinsic-size:178px 92px!important;
}

.teacher-img img{
  backface-visibility:hidden!important;
  transform:translateZ(0)!important;
}

html[data-pw-theme="dark"] .select-box select{
  color:#f8fafc!important;
}

html[data-pw-theme="dark"] .lecture-card small{
  color:#cbd5e1!important;
}

html[data-pw-theme="dark"] .lecture-card .lecture-topic{
  color:#f8fafc!important;
}


/* PW MAX Study v50 — bigger readable schedule text */
.select-box select{
  font-size:12.5px!important;
  font-weight:950!important;
}

.teacher-img .teacher-name{
  font-size:11px!important;
  line-height:16px!important;
  font-weight:950!important;
}

.lecture-card small{
  font-size:9.3px!important;
  line-height:1.1!important;
  font-weight:900!important;
}

.lecture-card .lecture-topic{
  font-size:11px!important;
  line-height:15px!important;
  height:20px!important;
  min-height:20px!important;
  font-weight:950!important;
}

.status-tag{
  font-size:8.7px!important;
  font-weight:950!important;
}

.lecture-row + .view-all-btn,
.view-all-btn{
  font-size:11px!important;
}


/* =========================================================
   PW MAX Study v51 — MAKHAN final typography + mobile top row
   ========================================================= */

/* Selected batch */
.select-box select{
  font-size:13px!important;
  line-height:42px!important;
  font-weight:950!important;
  letter-spacing:-.012em!important;
}

/* Teacher name */
.teacher-img .teacher-name{
  font-size:11.6px!important;
  line-height:16px!important;
  font-weight:950!important;
  letter-spacing:-.01em!important;
}

/* LIVE / ENDED / UPCOMING */
.status-tag{
  min-height:21px!important;
  padding:4px 8px!important;
  font-size:9.3px!important;
  line-height:1!important;
  font-weight:950!important;
  letter-spacing:.015em!important;
}

/* Timing */
.lecture-card small{
  font-size:9.7px!important;
  line-height:1.1!important;
  font-weight:950!important;
  letter-spacing:-.008em!important;
}

/* Topic — short but clearly readable */
.lecture-card .lecture-topic{
  height:21px!important;
  min-height:21px!important;
  margin-top:5px!important;
  color:#0b1220!important;
  font-size:11.5px!important;
  line-height:15px!important;
  font-weight:950!important;
  letter-spacing:-.015em!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

/* Slightly more room so bigger text doesn't feel cramped */
.lecture-card{
  height:174px!important;
  min-height:174px!important;
}

/* Mobile: Batch/Class selector LEFT + Date selector RIGHT, same row */
@media(max-width:900px){
  .study-top{
    display:grid!important;
    grid-template-columns:minmax(0,1fr) minmax(145px,.72fr)!important;
    align-items:center!important;
    gap:9px!important;
    flex-direction:unset!important;
  }

  .select-box{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
  }

  .select-box select{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
    height:46px!important;
    padding-left:11px!important;
    padding-right:29px!important;
    font-size:12px!important;
  }

  .date-field{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
  }

  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
    height:46px!important;
    padding:0 8px!important;
  }

  .date-icon{
    width:30px!important;
    height:30px!important;
    flex:0 0 30px!important;
  }

  .date-label{
    font-size:7.8px!important;
    line-height:10px!important;
  }

  .date-value{
    font-size:10.5px!important;
    line-height:13px!important;
    font-weight:900!important;
    white-space:nowrap!important;
  }

  .teacher-img .teacher-name{
    font-size:11.2px!important;
  }

  .lecture-card small{
    font-size:9.3px!important;
  }

  .lecture-card .lecture-topic{
    font-size:11.2px!important;
  }
}

@media(max-width:480px){
  .study-top{
    grid-template-columns:minmax(0,1.08fr) minmax(128px,.92fr)!important;
    gap:7px!important;
  }

  .select-box select{
    height:44px!important;
    font-size:11.4px!important;
    padding-left:9px!important;
    padding-right:25px!important;
  }

  .date-card{
    height:44px!important;
    padding:0 6px!important;
    gap:6px!important;
  }

  .date-icon{
    width:28px!important;
    height:28px!important;
    flex-basis:28px!important;
  }

  .date-label{
    font-size:7px!important;
  }

  .date-value{
    font-size:9.7px!important;
  }

  .status-tag{
    font-size:9px!important;
  }
}

html[data-pw-theme="dark"] .lecture-card .lecture-topic{
  color:#f8fafc!important;
}


/* =========================================================
   PW MAX Study v52 — exact requested text sizes
   ========================================================= */

/* Selected batch name */
.select-box select{
  font-size:14px!important;
  font-weight:950!important;
  letter-spacing:-.012em!important;
}

/* Teacher name */
.teacher-img .teacher-name{
  font-size:12.5px!important;
  line-height:17px!important;
  font-weight:950!important;
  letter-spacing:-.01em!important;
}

/* LIVE / ENDED / UPCOMING */
.status-tag{
  min-height:22px!important;
  padding:5px 9px!important;
  font-size:10.2px!important;
  line-height:1!important;
  font-weight:950!important;
  letter-spacing:.015em!important;
}

/* Topic */
.lecture-card .lecture-topic{
  height:22px!important;
  min-height:22px!important;
  margin-top:5px!important;
  font-size:14px!important;
  line-height:17px!important;
  font-weight:950!important;
  letter-spacing:-.015em!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
}

/* Give the larger text a little breathing room without changing layout much */
.lecture-card{
  height:178px!important;
  min-height:178px!important;
}

@media(max-width:900px){
  .select-box select{
    font-size:13px!important;
  }

  .teacher-img .teacher-name{
    font-size:12px!important;
  }

  .status-tag{
    font-size:9.8px!important;
  }

  .lecture-card .lecture-topic{
    font-size:13px!important;
  }
}

@media(max-width:480px){
  .select-box select{
    font-size:12.5px!important;
  }

  .teacher-img .teacher-name{
    font-size:11.8px!important;
  }

  .status-tag{
    font-size:9.6px!important;
  }

  .lecture-card .lecture-topic{
    font-size:12.5px!important;
  }
}


/* =========================================================
   PW MAX Study v53 — +0.5px everywhere, no heavy bold
   ========================================================= */

.select-box select{
  font-size:14.5px!important;
  font-weight:500!important;
}

.teacher-img .teacher-name{
  font-size:13px!important;
  line-height:17.5px!important;
  font-weight:500!important;
}

.status-tag{
  font-size:10.7px!important;
  font-weight:500!important;
}

.lecture-card small{
  font-size:10.2px!important;
  font-weight:500!important;
}

.lecture-card .lecture-topic{
  font-size:14.5px!important;
  line-height:17.5px!important;
  font-weight:500!important;
}

/* Mobile +0.5px from v52 too */
@media(max-width:900px){
  .select-box select{
    font-size:13.5px!important;
    font-weight:500!important;
  }

  .teacher-img .teacher-name{
    font-size:12.5px!important;
    font-weight:500!important;
  }

  .status-tag{
    font-size:10.3px!important;
    font-weight:500!important;
  }

  .lecture-card small{
    font-size:9.8px!important;
    font-weight:500!important;
  }

  .lecture-card .lecture-topic{
    font-size:13.5px!important;
    font-weight:500!important;
  }
}

@media(max-width:480px){
  .select-box select{
    font-size:13px!important;
  }

  .teacher-img .teacher-name{
    font-size:12.3px!important;
  }

  .status-tag{
    font-size:10.1px!important;
  }

  .lecture-card .lecture-topic{
    font-size:13px!important;
  }
}


/* =========================================================
   PW MAX Study v54 — normal click + intentional drag
   + stronger theme selector icon
   ========================================================= */

/* Row can still be dragged on desktop, but lecture cards remain normal clicks
   until the pointer has actually moved beyond the drag threshold. */
.lecture-row{
  cursor:grab!important;
}

.lecture-card{
  cursor:pointer!important;
}

.lecture-row.is-dragging{
  cursor:grabbing!important;
}

.lecture-row.is-dragging .lecture-card{
  cursor:grabbing!important;
  pointer-events:none!important;
}

/* Theme selector: larger and darker for clearer visibility. */
.pw-theme{
  width:36px!important;
  height:36px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  border-radius:9px!important;
  color:#0f172a!important;
  font-size:27px!important;
  line-height:1!important;
  font-weight:900!important;
  opacity:1!important;
}

.pw-theme:hover{
  background:#eef2f7!important;
  color:#020617!important;
}

html[data-pw-theme="dark"] .pw-theme{
  color:#f8fafc!important;
}

html[data-pw-theme="dark"] .pw-theme:hover{
  background:#1e293b!important;
  color:#fff!important;
}

@media(max-width:560px){
  .pw-theme{
    width:32px!important;
    height:32px!important;
    font-size:24px!important;
  }
}


/* =========================================================
   PW MAX Study v56 — local batch id + low API + mobile date
   ========================================================= */

@media(max-width:560px){
  .study-top{
    display:grid!important;
    grid-template-columns:minmax(0,1fr) 132px!important;
    align-items:end!important;
    gap:8px!important;
  }

  .select-box{
    width:100%!important;
    min-width:0!important;
  }

  .select-box select{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
    height:42px!important;
  }

  .date-field,
  .date-card{
    width:132px!important;
    min-width:132px!important;
    max-width:132px!important;
  }

  .date-card{
    height:42px!important;
    padding:0 7px!important;
    gap:5px!important;
    border-radius:8px!important;
  }

  .date-left{
    gap:6px!important;
  }

  .date-icon{
    width:27px!important;
    height:27px!important;
    min-width:27px!important;
    flex:0 0 27px!important;
    border-radius:7px!important;
  }

  .date-icon svg{
    width:14px!important;
    height:14px!important;
  }

  .date-label{
    display:none!important;
  }

  .date-value{
    font-size:10.5px!important;
    line-height:1!important;
    font-weight:500!important;
  }

  .date-chevron{
    font-size:13px!important;
  }
}

@media(max-width:380px){
  .study-top{
    grid-template-columns:minmax(0,1fr) 124px!important;
    gap:6px!important;
  }

  .date-field,
  .date-card{
    width:124px!important;
    min-width:124px!important;
    max-width:124px!important;
  }

  .date-card{
    padding:0 6px!important;
  }

  .date-icon{
    width:25px!important;
    height:25px!important;
    min-width:25px!important;
    flex-basis:25px!important;
  }

  .date-value{
    font-size:10px!important;
  }
}


/* =========================================================
   PW MAX Study v59 — lecture attachment paperclip + panel
   ========================================================= */

.lecture-card{
  position:relative!important;
}

.attachment-trigger{
  position:absolute;
  top:8px;
  right:8px;
  z-index:8;
  width:34px;
  height:34px;
  display:flex;
  align-items:center;
  justify-content:center;
  padding:0;
  border:1px solid #dbe3f3;
  border-radius:9px;
  background:rgba(255,255,255,.94);
  color:#20242d;
  box-shadow:0 5px 14px rgba(37,99,235,.10);
  cursor:pointer;
  transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease;
}

.attachment-trigger:hover{
  transform:translateY(-1px);
  border-color:#c8d4ed;
  box-shadow:0 7px 18px rgba(37,99,235,.16);
}

.attachment-trigger:active{
  transform:scale(.96);
}

.attachment-trigger svg{
  width:17px;
  height:17px;
}

html[data-pw-theme="dark"] .attachment-trigger{
  background:rgba(20,25,34,.94);
  border-color:#354052;
  color:#eef3ff;
}

.attachment-overlay{
  position:fixed;
  inset:0;
  z-index:3000;
  display:flex;
  align-items:center;
  justify-content:center;
  padding:18px;
  background:rgba(15,23,42,.26);
  backdrop-filter:blur(2px);
}

.attachment-panel{
  width:min(360px,calc(100vw - 28px));
  max-height:min(520px,calc(100dvh - 42px));
  overflow:hidden;
  border:1px solid var(--border);
  border-radius:16px;
  background:var(--panel);
  color:var(--text);
  box-shadow:0 26px 80px rgba(15,23,42,.24);
}

.attachment-panel-head{
  min-height:68px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:12px;
  padding:14px 15px;
  border-bottom:1px solid var(--border);
}

.attachment-panel-head>div{
  min-width:0;
  display:grid;
  gap:4px;
}

.attachment-panel-head b{
  font-size:15px;
  line-height:1.2;
  font-weight:800;
}

.attachment-panel-head small{
  max-width:270px;
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
  color:var(--muted);
  font-size:11px;
}

.attachment-close{
  width:32px;
  height:32px;
  flex:0 0 32px;
  border:1px solid var(--border);
  border-radius:9px;
  background:var(--soft);
  color:var(--text);
  font-size:21px;
  line-height:1;
  cursor:pointer;
}

.attachment-panel-body{
  max-height:420px;
  overflow:auto;
  padding:10px;
}

.attachment-loading,
.attachment-empty{
  min-height:86px;
  display:flex;
  align-items:center;
  justify-content:center;
  gap:9px;
  padding:14px;
  text-align:center;
  color:var(--muted);
  font-size:12px;
}

.attachment-spinner{
  width:16px;
  height:16px;
  border:2px solid #dce5f5;
  border-top-color:#5b6ee1;
  border-radius:50%;
  animation:pwAttachmentSpin .7s linear infinite;
}

@keyframes pwAttachmentSpin{
  to{transform:rotate(360deg)}
}

.attachment-list{
  display:grid;
  gap:8px;
}

.attachment-item{
  width:100%;
  min-height:58px;
  display:grid;
  grid-template-columns:36px minmax(0,1fr) 20px;
  align-items:center;
  gap:10px;
  padding:9px 10px;
  border:1px solid var(--border);
  border-radius:12px;
  background:var(--panel);
  color:var(--text);
  text-align:left;
  cursor:pointer;
}

.attachment-item:hover{
  background:var(--soft);
}

.attachment-item-icon{
  width:34px;
  height:34px;
  display:flex;
  align-items:center;
  justify-content:center;
  border-radius:9px;
  background:var(--soft);
  border:1px solid var(--border);
  font-size:11px;
  font-weight:900;
}

.attachment-item-copy{
  min-width:0;
  display:grid;
  gap:3px;
}

.attachment-item-copy b{
  font-size:12px;
  font-weight:800;
}

.attachment-item-copy small{
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
  color:var(--muted);
  font-size:10.5px;
}

.attachment-item-arrow{
  justify-self:end;
  font-size:22px;
  color:var(--muted);
}

@media(max-width:560px){
  .attachment-trigger{
    width:32px;
    height:32px;
    top:7px;
    right:7px;
    border-radius:8px;
  }

  .attachment-trigger svg{
    width:16px;
    height:16px;
  }

  .attachment-overlay{
    align-items:flex-end;
    padding:10px;
  }

  .attachment-panel{
    width:100%;
    border-radius:16px 16px 12px 12px;
  }
}



/* v64 attachment polish */
.attachment-head-main{min-width:0;display:flex;align-items:center;gap:10px}
.attachment-head-icon{width:38px;height:38px;flex:0 0 38px;display:flex;align-items:center;justify-content:center;border:1px solid var(--border);border-radius:11px;background:var(--soft);font-size:16px}
.attachment-head-copy{min-width:0;display:grid;gap:4px}
.attachment-head-copy b{font-size:15px;font-weight:850}
.attachment-head-copy small{max-width:290px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:10.8px}
.attachment-panel-meta{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 2px 10px;color:var(--muted)}
.attachment-panel-meta span{font-size:11px;font-weight:750}
.attachment-panel-meta small{font-size:10px}
.attachment-item{min-height:68px!important;grid-template-columns:42px minmax(0,1fr) 24px!important;gap:10px!important;padding:10px 11px!important;border-radius:14px!important;transition:transform .15s ease,border-color .15s ease,box-shadow .15s ease,background .15s ease!important}
.attachment-item:hover{transform:translateY(-1px);box-shadow:0 8px 22px rgba(15,23,42,.07)}
.attachment-item-icon{width:40px!important;height:40px!important;border-radius:11px!important}
.attachment-item-icon svg{width:19px;height:19px}
.attachment-item-copy{min-width:0;display:grid;gap:5px}
.attachment-item-topline{min-width:0;display:flex;align-items:center;gap:8px}
.attachment-item-topline b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.2px;font-weight:850}
.attachment-item-topline em{flex:0 0 auto;margin-left:auto;padding:3px 6px;border:1px solid var(--border);border-radius:999px;background:var(--soft);color:var(--muted);font-size:8.8px;font-style:normal;font-weight:750;line-height:1}
.attachment-item-copy>small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:10.5px}
.attachment-item-dpp_pdf .attachment-item-icon{color:#7c3aed;background:color-mix(in srgb,#7c3aed 8%,var(--panel));border-color:color-mix(in srgb,#7c3aed 22%,var(--border))}
.attachment-item-dpp_test .attachment-item-icon{color:#059669;background:color-mix(in srgb,#059669 8%,var(--panel));border-color:color-mix(in srgb,#059669 22%,var(--border))}
.attachment-item-note .attachment-item-icon{color:#2563eb;background:color-mix(in srgb,#2563eb 8%,var(--panel));border-color:color-mix(in srgb,#2563eb 22%,var(--border))}
@media(max-width:560px){.attachment-head-copy small{max-width:210px}.attachment-item{min-height:64px!important}}


/* =========================================================
   PW MAX Study v30 — resource icon + attachment groups + equal controls
   ========================================================= */

/* Select Batch + Schedule Date stay together and use the same footprint. */
.study-top{
  justify-content:flex-start!important;
  align-items:flex-end!important;
  gap:12px!important;
}

.select-box{
  width:224px!important;
  min-width:224px!important;
}

.select-box select{
  width:224px!important;
  min-width:224px!important;
  max-width:224px!important;
  height:44px!important;
  border-radius:10px!important;
}

.date-field{
  width:224px!important;
  min-width:224px!important;
  max-width:224px!important;
  height:64px!important;
}

.date-card{
  width:224px!important;
  min-width:224px!important;
  max-width:224px!important;
  height:44px!important;
  border-radius:10px!important;
  padding:0 11px!important;
  box-shadow:none!important;
}

.date-icon{
  width:30px!important;
  height:30px!important;
  min-width:30px!important;
  flex:0 0 30px!important;
}

.date-label{
  font-size:9px!important;
}

.date-value{
  font-size:12px!important;
}

/* Standalone Notes / DPP / PDF schedule cards use the supplied blue note image. */
.resource-card-media{
  align-items:center!important;
  justify-content:center!important;
  background:linear-gradient(180deg,#f5fbff 0%,#eaf6ff 100%)!important;
}

.resource-card-icon-wrap{
  width:100%;
  height:100%;
  display:flex;
  align-items:center;
  justify-content:center;
  padding-bottom:20px;
}

.resource-card-media .resource-card-icon{
  width:70px!important;
  height:70px!important;
  max-width:70px!important;
  max-height:70px!important;
  object-fit:contain!important;
  object-position:center!important;
  display:block!important;
}

html[data-pw-theme="dark"] .resource-card-media{
  background:linear-gradient(180deg,#132238 0%,#0f1b2d 100%)!important;
}

/* Screenshot-style attachment dialog. */
.attachment-overlay{
  background:rgba(15,23,42,.38)!important;
  backdrop-filter:blur(1px)!important;
}

.attachment-panel{
  width:min(388px,calc(100vw - 18px))!important;
  max-height:min(560px,calc(100dvh - 22px))!important;
  border-radius:7px!important;
  border:1px solid #d5d9e0!important;
  box-shadow:0 18px 54px rgba(15,23,42,.28)!important;
}

.attachment-panel-head{
  min-height:39px!important;
  padding:0 12px!important;
  border-bottom:1px solid #d9dde4!important;
}

.attachment-panel-head>b{
  font-size:14px!important;
  font-weight:900!important;
}

.attachment-close{
  width:28px!important;
  height:28px!important;
  flex:0 0 28px!important;
  border:0!important;
  border-radius:6px!important;
  background:transparent!important;
  font-size:22px!important;
  font-weight:400!important;
}

.attachment-panel-body{
  max-height:500px!important;
  padding:9px 13px 13px!important;
}

.attachment-groups{
  display:grid;
  gap:8px;
}

.attachment-group{
  display:grid;
  gap:5px;
}

.attachment-group-head{
  height:32px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding:0 8px;
  color:var(--text);
}

.attachment-group-head b{
  font-size:12px;
  font-weight:900;
  letter-spacing:.01em;
}

.attachment-group-head span{
  font-size:15px;
  line-height:1;
  color:var(--text);
}

.attachment-group-list{
  display:grid;
  gap:6px;
}

.attachment-item{
  min-height:54px!important;
  grid-template-columns:22px minmax(0,1fr) 38px!important;
  gap:9px!important;
  padding:7px 9px!important;
  border-radius:6px!important;
  border:1px solid #dde2e9!important;
  background:var(--panel)!important;
  box-shadow:none!important;
  transform:none!important;
}

.attachment-item:hover{
  background:var(--soft)!important;
  box-shadow:none!important;
  transform:none!important;
}

.attachment-item-icon{
  width:20px!important;
  height:20px!important;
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
  min-width:0;
  display:-webkit-box;
  -webkit-line-clamp:2;
  -webkit-box-orient:vertical;
  overflow:hidden;
  white-space:normal!important;
  text-overflow:ellipsis;
  color:var(--text);
  font-size:10.8px!important;
  line-height:1.35!important;
  font-weight:600!important;
}

.attachment-item-copy>small{
  color:var(--muted)!important;
  font-size:9px!important;
  line-height:1!important;
}

.attachment-start{
  width:34px;
  display:grid;
  justify-items:center;
  gap:2px;
  color:#6978e8;
}

.attachment-start i{
  width:20px;
  height:20px;
  border-radius:50%;
  display:grid;
  place-items:center;
  background:#7786ee;
  color:#fff;
  font-style:normal;
  font-size:13px;
  line-height:1;
  font-weight:900;
}

.attachment-start small{
  font-size:8px;
  color:#6978e8;
  font-weight:700;
}

.attachment-download{
  width:32px;
  height:32px;
  display:grid;
  place-items:center;
  justify-self:end;
  color:#4b5563;
}

.attachment-download svg{
  width:18px;
  height:18px;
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
  .study-top{
    grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;
    align-items:end!important;
    gap:8px!important;
  }

  .select-box,
  .date-field,
  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
  }

  .select-box select,
  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
    height:42px!important;
  }

  .date-field{
    height:61px!important;
  }

  .date-left{
    gap:6px!important;
  }

  .date-icon{
    width:27px!important;
    height:27px!important;
    min-width:27px!important;
    flex:0 0 27px!important;
  }

  .date-label{
    display:none!important;
  }

  .date-value{
    font-size:10.5px!important;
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
}



/* =========================================================
   PW MAX Study v31 — FULL resource image + exact equal controls
   ========================================================= */

/* Batch and Date: identical control geometry, side-by-side. */
.study-top{
  display:flex!important;
  justify-content:flex-start!important;
  align-items:flex-start!important;
  gap:12px!important;
}

.select-box,
.date-field{
  width:224px!important;
  min-width:224px!important;
  max-width:224px!important;
  display:grid!important;
  grid-template-rows:auto 44px!important;
  gap:8px!important;
  height:auto!important;
  align-content:start!important;
}

.select-box label,
.date-field-label{
  display:block!important;
  margin:0!important;
  padding:0!important;
  color:var(--muted)!important;
  font-size:11px!important;
  font-weight:800!important;
  line-height:1.1!important;
  text-transform:uppercase!important;
  letter-spacing:.05em!important;
  white-space:nowrap!important;
}

.select-box select,
.date-card{
  width:224px!important;
  min-width:224px!important;
  max-width:224px!important;
  height:44px!important;
  min-height:44px!important;
  max-height:44px!important;
  box-sizing:border-box!important;
  border-radius:10px!important;
  margin:0!important;
}

.date-card{
  padding:0 11px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:space-between!important;
  gap:8px!important;
  box-shadow:none!important;
}

.date-left{
  min-width:0!important;
  display:flex!important;
  align-items:center!important;
  gap:8px!important;
}

.date-text{
  min-width:0!important;
  display:flex!important;
  align-items:center!important;
}

.date-value{
  min-width:0!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  white-space:nowrap!important;
  font-size:12px!important;
  line-height:1!important;
}

.date-icon{
  width:30px!important;
  height:30px!important;
  min-width:30px!important;
  flex:0 0 30px!important;
}

/* Resource card image: the supplied blue notes artwork fills the WHOLE media box. */
.resource-card-media{
  padding:0!important;
  overflow:hidden!important;
  background:#eaf6ff!important;
}

.resource-card-icon-wrap{
  position:absolute!important;
  inset:0!important;
  width:100%!important;
  height:100%!important;
  padding:0!important;
  margin:0!important;
  display:block!important;
}

.resource-card-media .resource-card-icon{
  position:absolute!important;
  inset:0!important;
  width:100%!important;
  height:100%!important;
  min-width:100%!important;
  min-height:100%!important;
  max-width:none!important;
  max-height:none!important;
  margin:0!important;
  padding:0!important;
  object-fit:fill!important;
  object-position:center!important;
  display:block!important;
}

/* Keep the existing bottom title strip above the full image. */
.resource-card-media .teacher-name{
  position:absolute!important;
  left:0!important;
  right:0!important;
  bottom:0!important;
  z-index:5!important;
  margin:0!important;
}

/* Mobile: exact 50/50 controls, same visual size. */
@media(max-width:560px){
  .study-top{
    display:grid!important;
    grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;
    gap:8px!important;
    align-items:start!important;
  }

  .select-box,
  .date-field{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
    grid-template-rows:auto 42px!important;
    gap:6px!important;
  }

  .select-box select,
  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
    height:42px!important;
    min-height:42px!important;
    max-height:42px!important;
  }

  .select-box label,
  .date-field-label{
    font-size:9.5px!important;
  }

  .date-icon{
    width:27px!important;
    height:27px!important;
    min-width:27px!important;
    flex:0 0 27px!important;
  }

  .date-value{
    font-size:10.5px!important;
  }
}



/* =========================================================
   PW MAX Study v32 — generated full-fill notes image
   ========================================================= */

.study-top{
  display:flex!important;
  justify-content:flex-start!important;
  align-items:flex-start!important;
  gap:10px!important;
}

.select-box,
.date-field{
  width:224px!important;
  min-width:224px!important;
  max-width:224px!important;
}

.select-box select,
.date-card{
  width:224px!important;
  height:44px!important;
  min-height:44px!important;
  max-height:44px!important;
}

/* Generated notes artwork fills every resource media box. */
.resource-card-media{
  overflow:hidden!important;
  padding:0!important;
}

.resource-card-icon-wrap{
  position:absolute!important;
  inset:0!important;
  width:100%!important;
  height:100%!important;
  padding:0!important;
  margin:0!important;
}

.resource-card-media .resource-card-icon{
  position:absolute!important;
  inset:0!important;
  width:100%!important;
  height:100%!important;
  min-width:100%!important;
  min-height:100%!important;
  max-width:none!important;
  max-height:none!important;
  object-fit:cover!important;
  object-position:center!important;
  display:block!important;
}

@media(max-width:560px){
  .study-top{
    display:grid!important;
    grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;
    gap:8px!important;
  }

  .select-box,
  .date-field,
  .select-box select,
  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
  }

  .select-box select,
  .date-card{
    height:42px!important;
    min-height:42px!important;
    max-height:42px!important;
  }
}


/* =========================================================
   PW MAX Study v33 — batch/date together + resource download
   ========================================================= */

.study-top{
  display:grid!important;
  grid-template-columns:200px 200px!important;
  width:max-content!important;
  max-width:100%!important;
  justify-content:start!important;
  justify-items:stretch!important;
  align-items:end!important;
  column-gap:10px!important;
  row-gap:0!important;
  margin-left:0!important;
  margin-right:auto!important;
}

.select-box,
.date-field{
  width:200px!important;
  min-width:200px!important;
  max-width:200px!important;
  margin:0!important;
  padding:0!important;
}

.select-box select,
.date-card{
  width:200px!important;
  min-width:200px!important;
  max-width:200px!important;
  height:42px!important;
  min-height:42px!important;
  max-height:42px!important;
  box-sizing:border-box!important;
  border-radius:9px!important;
  margin:0!important;
}

/* Keep both controls visually aligned on the same baseline. */
.select-box{
  display:grid!important;
  grid-template-rows:auto 42px!important;
  gap:6px!important;
}

.date-field{
  display:grid!important;
  grid-template-rows:auto 42px!important;
  gap:6px!important;
  height:auto!important;
  position:relative!important;
}

.select-box label,
.date-field-label{
  height:12px!important;
  line-height:12px!important;
  margin:0!important;
}

/* Standalone Notes/PDF download button. */
.resource-download-trigger{
  position:absolute!important;
  top:8px!important;
  right:8px!important;
  z-index:12!important;
  width:31px!important;
  height:31px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  padding:0!important;
  border:1px solid rgba(148,163,184,.42)!important;
  border-radius:9px!important;
  background:rgba(255,255,255,.92)!important;
  color:#475569!important;
  box-shadow:0 4px 12px rgba(15,23,42,.10)!important;
  cursor:pointer!important;
  backdrop-filter:blur(4px)!important;
}

.resource-download-trigger:hover{
  background:#fff!important;
  color:#2563eb!important;
  border-color:#93c5fd!important;
}

.resource-download-trigger svg{
  width:17px!important;
  height:17px!important;
  display:block!important;
}

html[data-pw-theme="dark"] .resource-download-trigger{
  background:rgba(15,23,42,.88)!important;
  color:#cbd5e1!important;
  border-color:rgba(148,163,184,.32)!important;
}

/* Tablet/mobile: still side by side and exactly equal. */
@media(max-width:560px){
  .study-top{
    grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;
    width:100%!important;
    max-width:100%!important;
    column-gap:8px!important;
  }

  .select-box,
  .date-field,
  .select-box select,
  .date-card{
    width:100%!important;
    min-width:0!important;
    max-width:none!important;
  }

  .select-box,
  .date-field{
    grid-template-rows:auto 40px!important;
    gap:5px!important;
  }

  .select-box select,
  .date-card{
    height:40px!important;
    min-height:40px!important;
    max-height:40px!important;
  }

  .resource-download-trigger{
    top:6px!important;
    right:6px!important;
    width:29px!important;
    height:29px!important;
  }
}


/* PW MAX Study FINAL — THOR cards + dark parity + one-file offline session */
.lecture-row{
  gap:16px!important;
  padding:10px 8px 12px!important;
}

.lecture-card{
  width:220px!important;
  min-width:220px!important;
  max-width:220px!important;
  flex:0 0 220px!important;
  height:207px!important;
  min-height:207px!important;
  padding:8px!important;
  border:1px solid #d8dee8!important;
  border-radius:6px!important;
  background:#fff!important;
  box-shadow:none!important;
  overflow:hidden!important;
}

.lecture-card:hover{
  transform:translateY(-1px)!important;
  border-color:#c7d0dc!important;
  box-shadow:0 5px 14px rgba(15,23,42,.07)!important;
}

.teacher-img{
  position:relative!important;
  width:100%!important;
  height:112px!important;
  min-height:112px!important;
  overflow:hidden!important;
  border:0!important;
  border-radius:2px 2px 0 0!important;
  background:
    radial-gradient(circle at 12% 18%,rgba(148,163,184,.25) 0 6px,transparent 6.5px),
    radial-gradient(circle at 31% 28%,rgba(148,163,184,.17) 0 5px,transparent 5.5px),
    radial-gradient(circle at 78% 20%,rgba(148,163,184,.18) 0 7px,transparent 7.5px),
    radial-gradient(circle at 92% 38%,rgba(148,163,184,.14) 0 5px,transparent 5.5px),
    linear-gradient(145deg,#eeeeee,#e5e7eb)!important;
}

.teacher-img img{
  position:absolute!important;
  inset:0!important;
  z-index:1!important;
  width:100%!important;
  height:100%!important;
  display:block!important;
  object-fit:contain!important;
  object-position:center bottom!important;
  filter:none!important;
}

.teacher-img .teacher-name,
.teacher-name,
.teacher-name-clean{
  position:absolute!important;
  left:0!important;
  right:0!important;
  bottom:0!important;
  z-index:5!important;
  width:100%!important;
  height:28px!important;
  min-height:28px!important;
  margin:0!important;
  padding:5px 8px!important;
  display:flex!important;
  align-items:center!important;
  justify-content:center!important;
  border:0!important;
  border-radius:0!important;
  background:#101820!important;
  color:#fff!important;
  font-size:13px!important;
  line-height:18px!important;
  font-weight:500!important;
  text-align:center!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  box-shadow:none!important;
}

.meta-row{
  min-height:36px!important;
  height:36px!important;
  margin:0!important;
  padding:7px 0 6px!important;
  gap:8px!important;
  border-bottom:1px solid #dfe5ec!important;
}

.status-tag{
  min-height:24px!important;
  padding:5px 9px!important;
  border-radius:5px!important;
  font-size:11px!important;
  line-height:1!important;
  font-weight:600!important;
}

.lecture-card small{
  color:#64748b!important;
  font-size:10.5px!important;
  font-weight:500!important;
  white-space:nowrap!important;
}

.lecture-card .lecture-topic{
  width:100%!important;
  height:31px!important;
  min-height:31px!important;
  margin:6px 0 0!important;
  padding:0!important;
  display:block!important;
  color:#111827!important;
  font-size:13.5px!important;
  line-height:19px!important;
  font-weight:600!important;
  white-space:nowrap!important;
  overflow:hidden!important;
  text-overflow:ellipsis!important;
  -webkit-line-clamp:unset!important;
}

.attachment-trigger{
  top:8px!important;
  right:8px!important;
  width:32px!important;
  height:32px!important;
  border-radius:9px!important;
  background:rgba(255,255,255,.92)!important;
  color:#111827!important;
  box-shadow:0 3px 10px rgba(15,23,42,.09)!important;
}

/* THOR dark screenshot: dark card body, but teacher-name plate turns white. */
html[data-pw-theme="dark"] .lecture-card{
  background:#0c121a!important;
  border-color:#34404d!important;
}

html[data-pw-theme="dark"] .teacher-img{
  background:
    radial-gradient(circle at 12% 18%,rgba(107,114,128,.24) 0 6px,transparent 6.5px),
    radial-gradient(circle at 31% 28%,rgba(107,114,128,.17) 0 5px,transparent 5.5px),
    radial-gradient(circle at 78% 20%,rgba(107,114,128,.18) 0 7px,transparent 7.5px),
    linear-gradient(145deg,#e8e8e8,#dfe3e7)!important;
}

html[data-pw-theme="dark"] .teacher-img .teacher-name,
html[data-pw-theme="dark"] .teacher-name,
html[data-pw-theme="dark"] .teacher-name-clean{
  background:#f8fafc!important;
  color:#020617!important;
}

html[data-pw-theme="dark"] .meta-row{
  border-bottom-color:#34404d!important;
}

html[data-pw-theme="dark"] .lecture-card small{
  color:#9db0c6!important;
}

html[data-pw-theme="dark"] .lecture-card .lecture-topic{
  color:#f8fafc!important;
}

html[data-pw-theme="dark"] .attachment-trigger{
  background:rgba(248,250,252,.94)!important;
  border-color:#d7dde5!important;
  color:#111827!important;
}

/* Desktop profile + online/offline */
.pw-greeting{
  max-width:220px!important;
}

.pw-greeting-prefix{
  color:#64748b;
  font-weight:500;
}

html[data-pw-theme="dark"] .pw-greeting-prefix{
  color:#94a3b8;
}

.pw-mobile-session{
  display:none;
}

/* Mobile drawer gets its own Welcome back + live network state. */
@media(max-width:1279px){
  .pw-mobile-session{
    display:flex;
    align-items:center;
    justify-content:space-between;
    gap:10px;
    margin:8px 8px 4px;
    padding:10px 11px;
    border:1px solid #e2e8f0;
    border-radius:10px;
    background:#f8fafc;
  }

  .pw-mobile-welcome{
    min-width:0;
    display:grid;
    gap:2px;
    color:#64748b;
    font-size:10px;
    line-height:1.15;
  }

  .pw-mobile-welcome b{
    max-width:118px;
    overflow:hidden;
    color:#0f172a;
    font-size:12px;
    font-weight:700;
    white-space:nowrap;
    text-overflow:ellipsis;
  }

  .pw-mobile-network{
    min-height:27px;
    padding:0 8px;
    display:inline-flex;
    align-items:center;
    gap:6px;
    flex:0 0 auto;
    border:1px solid;
    border-radius:999px;
    font-size:9.5px;
    font-weight:800;
  }

  .pw-mobile-network.online{
    border-color:#bbf7d0;
    background:#f0fdf4;
    color:#15803d;
  }

  .pw-mobile-network.offline{
    border-color:#fecaca;
    background:#fff1f2;
    color:#b91c1c;
  }

  html[data-pw-theme="dark"] .pw-mobile-session{
    border-color:#293548;
    background:#101826;
  }

  html[data-pw-theme="dark"] .pw-mobile-welcome{
    color:#94a3b8;
  }

  html[data-pw-theme="dark"] .pw-mobile-welcome b{
    color:#f8fafc;
  }
}

@media(max-width:900px){
  .lecture-card{
    width:200px!important;
    min-width:200px!important;
    max-width:200px!important;
    flex-basis:200px!important;
    height:198px!important;
    min-height:198px!important;
  }

  .teacher-img{
    height:106px!important;
    min-height:106px!important;
  }

  .teacher-img .teacher-name,
  .teacher-name,
  .teacher-name-clean{
    height:27px!important;
    min-height:27px!important;
    font-size:12.5px!important;
  }

  .pw-greeting-prefix{
    display:none;
  }
}

@media(max-width:560px){
  .lecture-card{
    width:188px!important;
    min-width:188px!important;
    max-width:188px!important;
    flex-basis:188px!important;
    height:194px!important;
    min-height:194px!important;
  }

  .teacher-img{
    height:102px!important;
    min-height:102px!important;
  }

  .pw-head .pw-network-status{
    min-width:28px!important;
    padding:0 7px!important;
  }

  .pw-head .pw-network-text{
    display:none!important;
  }

  .pw-head .pw-greeting{
    display:none!important;
  }
}


/* Mobile navigation icon + LIVE-priority polish */
.pw-mobile-menu svg{
  width:20px!important;
  height:20px!important;
  display:block!important;
  color:currentColor!important;
  pointer-events:none!important;
}

@media(max-width:900px){
  .pw-mobile-menu{
    border:1px solid #e2e8f0!important;
    background:#f8fafc!important;
    color:#0f172a!important;
    box-shadow:0 1px 2px rgba(15,23,42,.04)!important;
  }

  html[data-pw-theme="dark"] .pw-mobile-menu{
    border-color:#334155!important;
    background:#111827!important;
    color:#f8fafc!important;
    box-shadow:none!important;
  }

  html[data-pw-theme="dark"] .pw-mobile-menu:hover,
  html[data-pw-theme="dark"] .pw-mobile-menu:focus-visible{
    background:#172033!important;
    border-color:#475569!important;
  }
}

/* ================= FINAL CLEAN HEADER / NO-LINE POLISH ================= */

/* Rounded floating header: no straight separator line across the page. */
.pw-head{
  width:calc(100% - 24px)!important;
  height:60px!important;
  min-height:60px!important;
  margin:10px 12px 0!important;
  padding:8px 14px!important;
  top:10px!important;
  border:0!important;
  border-bottom:0!important;
  border-radius:16px!important;
  background:rgba(255,255,255,.94)!important;
  box-shadow:0 8px 28px rgba(15,23,42,.075)!important;
  overflow:visible!important;
}

/* Remove the thin structural separator lines the old theme kept showing. */
.pw-side{
  border-right:0!important;
}

.pw-brand{
  border-bottom:0!important;
}

.meta-row{
  border-bottom:0!important;
}

/* Cards stay visually separated with soft shadow/background, not hard lines. */
.study-card,
.community{
  border-color:transparent!important;
}

.lecture-card{
  border-color:transparent!important;
}

.select-box select,
.date-card{
  border-color:transparent!important;
}

/* Keep interactive controls readable without creating full-width page lines. */
.pw-back,
.pw-theme,
.pw-mobile-menu,
.pw-network-status{
  border-color:rgba(148,163,184,.22)!important;
}

/* Dark mode floating header */
html[data-pw-theme="dark"] .pw-head{
  background:rgba(11,18,32,.94)!important;
  border:0!important;
  border-bottom:0!important;
  box-shadow:0 10px 30px rgba(0,0,0,.24)!important;
}

/* Mobile: same rounded header, tighter outer spacing. */
@media(max-width:900px){
  .pw-head{
    width:calc(100% - 16px)!important;
    height:56px!important;
    min-height:56px!important;
    margin:8px 8px 0!important;
    padding:7px 9px!important;
    top:8px!important;
    border-radius:14px!important;
  }
}

/* Study announcement quick drawer */
.study-announcement-button{height:44px;display:inline-flex;align-items:center;gap:7px;padding:0 12px;border:1px solid #dbe3ee;border-radius:10px;background:#fff;color:#111827;font-size:11px;font-weight:850;cursor:pointer}.study-announcement-button svg{width:17px;height:17px}.study-announcement-button:hover{background:#f8fafc}
.study-announcement-overlay{position:fixed;inset:0;z-index:3500;background:rgba(15,23,42,.26);display:flex;justify-content:flex-end;backdrop-filter:blur(1px)}
.study-announcement-drawer{width:min(760px,96vw);height:100%;display:flex;flex-direction:column;background:#fff;color:#111827;box-shadow:-18px 0 55px rgba(15,23,42,.24)}
.study-announcement-head{height:58px;flex:0 0 58px;display:flex;align-items:center;justify-content:space-between;padding:0 18px;border-bottom:1px solid #e5e7eb}.study-announcement-head>b{font-size:15px;font-weight:850}.study-announcement-head>button{width:34px;height:34px;border:0;background:transparent;color:#111827;font-size:24px;cursor:pointer}
.study-announcement-tools{height:64px;flex:0 0 64px;padding:11px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #eef2f7}.study-announcement-tools select{min-width:150px;max-width:260px;height:36px;padding:0 30px 0 12px;border:1.5px solid #8b5cf6;border-radius:10px;background:#fff;color:#374151;font-size:10px;font-weight:750}.study-announcement-tools button{height:34px;padding:0 12px;border:1px solid #e5e7eb;border-radius:7px;background:#fff;color:#374151;font-size:9px;font-weight:750;cursor:pointer}
.study-announcement-section-label{padding:9px 18px 7px;background:#fafafa;color:#6b7280;font-size:9px;font-weight:750;border-bottom:1px solid #f0f1f4}
.study-announcement-body{padding:0;overflow:auto;display:block;background:#fafafa}
.study-announcement-row{width:100%;min-height:76px;padding:10px 18px;border:0;border-bottom:1px solid #edf0f4;background:#fff;color:#111827;display:grid;grid-template-columns:36px minmax(0,1fr) auto;align-items:center;gap:10px;text-align:left;cursor:pointer;transition:background .12s}.study-announcement-row:hover{background:#fafbff}.study-announcement-row.unread{background:#fff}
.study-announcement-row-icon{width:32px;height:32px;border-radius:8px;background:#fff1e8;color:#f97316;display:grid;place-items:center}.study-announcement-row-icon svg{width:18px;height:18px}
.study-announcement-row-copy{min-width:0;display:grid;gap:4px}.study-announcement-row-title{display:flex;align-items:center;gap:5px;min-width:0}.study-announcement-row-title i{width:6px;height:6px;border-radius:50%;background:#ef4444;flex:0 0 auto}.study-announcement-row-title b{font-size:10px;font-weight:850;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.study-announcement-row-copy>small{font-size:8px;line-height:1.35;color:#6b7280;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.study-announcement-row-date{align-self:start;padding-top:3px;color:#6b7280;font-size:7px;white-space:nowrap}
.study-announcement-empty{min-height:160px;display:grid;place-items:center;text-align:center;color:#6b7280;font-size:10px;background:#fff}.study-announcement-scroll-status{min-height:44px;display:flex;align-items:center;justify-content:center;gap:8px;color:#6b7280;background:#fff;font-size:8px}.study-announcement-scroll-status.end{opacity:.7}.study-announcement-loadmore-wrap{padding:14px 16px 20px;background:#fff;border-top:1px solid #edf0f4;display:grid;place-items:center}.study-announcement-loadmore{min-width:150px;height:38px;padding:0 16px;border:1px solid #d8d5ff;border-radius:9px;background:#f7f5ff;color:#6d28d9;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:9px;font-weight:850;cursor:pointer}.study-announcement-loadmore:hover{background:#eeeaff}.study-announcement-loadmore:disabled{opacity:.65;cursor:wait}.study-announcement-loadmore-spin{width:13px;height:13px;border:2px solid #ddd6fe;border-top-color:#6d28d9;border-radius:50%;animation:studyAnnouncementSpin .8s linear infinite}@keyframes studyAnnouncementSpin{to{transform:rotate(360deg)}}
.study-announcement-detail-layer{position:absolute;inset:0;z-index:5;display:grid;place-items:center;padding:20px;background:rgba(0,0,0,.72)}
.study-announcement-detail{width:min(620px,94vw);max-height:88dvh;display:flex;flex-direction:column;border-radius:8px;background:#fff;color:#111827;overflow:hidden;box-shadow:0 28px 80px rgba(0,0,0,.42)}
.study-announcement-detail-head{min-height:54px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border-bottom:1px solid #e5e7eb}.study-announcement-detail-head>div{min-width:0;display:grid;gap:3px}.study-announcement-detail-head b{font-size:12px;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.study-announcement-detail-head small{font-size:7px;color:#6b7280}.study-announcement-detail-head>button{width:30px;height:30px;border:0;background:transparent;color:#374151;font-size:22px;cursor:pointer}
.study-announcement-detail-body{overflow:auto;padding:12px 14px 14px}.study-announcement-detail-message{margin-bottom:12px;color:#374151;font-size:10px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
.study-announcement-detail-images{display:grid;gap:9px}.study-announcement-detail-images a{display:block;border-radius:4px;overflow:hidden;background:#f3f4f6}.study-announcement-detail-images img{display:block;width:100%;max-height:64dvh;object-fit:contain;background:#f3f4f6}
.study-announcement-detail-resources{display:flex;flex-wrap:wrap;gap:7px;margin-top:10px}.study-announcement-detail-resources a{padding:7px 9px;border-radius:7px;background:#f4f3ff;color:#6941c6;text-decoration:none;font-size:8px;font-weight:800}
@media(max-width:700px){.study-announcement-drawer{width:100vw}.study-announcement-tools{padding-inline:12px}.study-announcement-tools select{min-width:0;max-width:58vw}.study-announcement-row{padding-inline:12px}.study-announcement-detail-layer{padding:10px}.study-announcement-detail{width:100%;max-height:90dvh}}
html[data-pw-theme="dark"] .study-announcement-button{background:#111827;border-color:#334155;color:#f8fafc}@media(max-width:900px){.study-announcement-button{width:100%;justify-content:center}}


`;

function Logo() {
  const [src, setSrc] = useState(r2("logos/logo.png"));
  return <img src={src} onError={() => setSrc("/logo.png")} alt="PW MAX" className="pw-logo" />;
}

type StudyNavIcon =
  | "study"
  | "tracker"
  | "batches"
  | "mybatches"
  | "telegram"
  | "donate"
  | "books"
  | "tests"
  | "contact";

function StudyNavSvg({
  type,
  size = 19,
}: {
  type: StudyNavIcon;
  size?: number;
}) {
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

  if (type === "study") {
    return (
      <svg {...common}>
        <path d="M12 7v14" />
        <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
      </svg>
    );
  }

  if (type === "tracker") {
    return (
      <svg {...common}>
        <path d="M4 19V9" />
        <path d="M10 19V5" />
        <path d="M16 19v-7" />
        <path d="M22 19H2" />
        <path d="m4 6 4-3 4 3 4-3 4 3" />
      </svg>
    );
  }

  if (type === "batches") {
    return (
      <svg {...common}>
        <path d="M2 3h20" />
        <path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3" />
        <path d="m7 21 5-5 5 5" />
      </svg>
    );
  }

  if (type === "mybatches") {
    return (
      <svg {...common}>
        <path d="M21.4 9.1 12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8Z" />
        <path d="M22 10v6" />
        <path d="M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5" />
      </svg>
    );
  }

  if (type === "telegram") {
    return (
      <svg {...common}>
        <path d="m22 2-7 20-4-9-9-4Z" />
        <path d="M22 2 11 13" />
      </svg>
    );
  }

  if (type === "donate") {
    return (
      <svg {...common}>
        <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21.3l7.8-7.8 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
      </svg>
    );
  }

  if (type === "books") {
    return (
      <svg {...common}>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5z" />
        <path d="M4 6v13.5" />
        <path d="M8 8h8M8 12h6" />
      </svg>
    );
  }

  if (type === "tests") {
    return (
      <svg {...common}>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M9 4.5V3h6v1.5M9 11l2 2 4-4" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M9 5V3h6v2M8 16c.7-1.5 2-2.3 4-2.3s3.3.8 4 2.3" />
      <circle cx="12" cy="10" r="2" />
    </svg>
  );
}

function NavItem({
  href,
  icon,
  label,
  active,
  external,
}: {
  href: string;
  icon: StudyNavIcon;
  label: string;
  active?: boolean;
  external?: boolean;
}) {
  const body = (
    <>
      <span className="pw-nav-icon">
        <StudyNavSvg type={icon} />
      </span>
      <span>{label}</span>
    </>
  );

  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={active ? "active" : ""}
      >
        {body}
      </a>
    );
  }

  return (
    <Link
      href={href}
      prefetch={false}
      scroll={false}
      className={active ? "active" : ""}
    >
      {body}
    </Link>
  );
}


const LAUNCH_UI_CSS = `
.pw-xp-pill{height:34px;display:inline-flex;align-items:center;gap:6px;padding:0 10px;border-radius:11px;border:1px solid #fde68a;background:linear-gradient(135deg,#fff9df,#fff1b8);color:#92400e;text-decoration:none;font-size:11px;font-weight:900;white-space:nowrap;box-shadow:0 3px 10px rgba(146,64,14,.08)}
.pw-xp-pill svg{width:16px;height:16px;color:#d97706}.pw-xp-pill b{font-size:13px;color:#78350f}.pw-profile-static{text-decoration:none!important;color:inherit;pointer-events:auto!important;cursor:pointer!important;border:0;background:transparent;padding:0;display:flex;align-items:center;gap:8px;font:inherit}.pw-profile-menu-wrap{position:relative;display:flex;align-items:center}.pw-profile-dropdown{position:absolute;right:0;top:44px;z-index:190;width:180px;padding:6px;border:1px solid var(--border);border-radius:11px;background:var(--panel);box-shadow:0 18px 42px rgba(15,23,42,.18)}.pw-profile-dropdown a,.pw-profile-dropdown button{width:100%;min-height:40px;padding:0 11px;border:0;border-radius:8px;background:transparent;color:var(--text);display:flex;align-items:center;text-decoration:none;text-align:left;font-size:12px;font-weight:750;cursor:pointer}.pw-profile-dropdown a:hover,.pw-profile-dropdown button:hover{background:var(--soft)}.pw-profile-dropdown .logout{color:#dc2626}.pw-profile-dropdown button:disabled{opacity:.6;cursor:wait}
.study-offerings{margin:18px 0 22px}.study-offerings-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:11px}.study-offerings-head h3{margin:0;font-size:16px;font-weight:900}.study-offerings-head span{font-size:11px;color:var(--muted)}
.study-offerings-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px}.study-offer{min-height:76px;border:1px solid var(--border);border-radius:13px;background:var(--panel);color:var(--text);display:flex;align-items:center;gap:12px;padding:12px;text-decoration:none;text-align:left;cursor:pointer;box-shadow:0 4px 16px rgba(15,23,42,.04);transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease}.study-offer:hover{transform:translateY(-1px);box-shadow:0 8px 22px rgba(15,23,42,.08);border-color:#c7d2fe}.study-offer-icon{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;flex:0 0 auto}.study-offer-icon svg{width:23px;height:23px}.study-offer-copy{min-width:0;display:grid;gap:3px}.study-offer-copy b{font-size:12.5px;font-weight:900}.study-offer-copy small{font-size:9.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.offer-purple{background:#ede9fe;color:#6d28d9}.offer-blue{background:#dbeafe;color:#2563eb}.offer-cyan{background:#cffafe;color:#0891b2}.offer-green{background:#dcfce7;color:#15803d}.offer-amber{background:#fef3c7;color:#d97706}.offer-rose{background:#ffe4e6;color:#e11d48}.offer-tracker{background:#ecfccb;color:#4d7c0f}
.study-announcement-overlay{justify-content:flex-end!important;padding:0!important}.study-announcement-drawer{height:100dvh!important;max-height:none!important;width:min(760px,calc(100vw - 24px))!important;border-radius:0!important;box-shadow:-18px 0 55px rgba(15,23,42,.24)!important}.study-announcement-head{padding:0 18px!important;background:#fff!important}.study-announcement-button{border-radius:11px!important}
html[data-pw-theme="dark"] .pw-xp-pill{background:#2b2412;border-color:#5b4611;color:#fde68a}html[data-pw-theme="dark"] .pw-xp-pill b{color:#fef3c7}
@media(max-width:760px){.study-offerings-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.pw-xp-pill span{display:none}.pw-xp-pill{padding:0 8px}}
@media(max-width:430px){.study-offer{min-height:70px;padding:10px;gap:9px}.study-offer-icon{width:38px;height:38px}.study-offer-copy b{font-size:11.5px}.study-offer-copy small{font-size:9px}}
`;

function StudyOfferingIcon({ type }: { type: "classes" | "tests" | "batches" | "my" | "bell" | "series" | "tracker" | "books" }) {
  const common = { viewBox:"0 0 24 24", fill:"none", stroke:"currentColor", strokeWidth:1.9, strokeLinecap:"round" as const, strokeLinejoin:"round" as const, "aria-hidden":true };
  if(type==="classes") return <svg {...common}><rect x="3" y="4" width="18" height="13" rx="2"/><path d="m10 9 5 3-5 3z"/><path d="M8 21h8M12 17v4"/></svg>;
  if(type==="tests") return <svg {...common}><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3.5h6M8 9l1.5 1.5L12 8M14 9h2M8 15l1.5 1.5L12 14M14 15h2"/></svg>;
  if(type==="batches") return <svg {...common}><path d="m3 8 9-5 9 5-9 5z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/></svg>;
  if(type==="my") return <svg {...common}><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="m8 15 2 2 5-5"/></svg>;
  if(type==="bell") return <svg {...common}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>;
  if(type==="tracker") return <svg {...common}><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/><path d="m4 6 4-3 4 3 4-3 4 3"/></svg>;
  if(type==="books") return <svg {...common}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5z"/><path d="M4 6v13.5M8 8h8M8 12h6"/></svg>;
  return <svg {...common}><path d="M4 19V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14"/><path d="M8 8h8M8 12h8M8 16h5"/><path d="M2 19h20"/></svg>;
}

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [isOnline, setIsOnline] = useState(true);
  const [networkToast, setNetworkToast] = useState<"online" | "offline" | null>(null);
  const networkReadyRef = useRef(false);
  const networkToastTimerRef = useRef<number | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [themeMenu, setThemeMenu] = useState(false);
  const [profileMenu, setProfileMenu] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [theme, setTheme] = useState("system");
  const [profileName, setProfileName] = useState("PW MAX User");
  const [xpTotal, setXpTotal] = useState(0);

  useEffect(() => {
    const cached = readXpSnapshot();
    setXpTotal(cached.total);
    return subscribeXp((snapshot) => setXpTotal(snapshot.total));
  }, []);

  useEffect(() => {
    const clearTimer = () => {
      if (networkToastTimerRef.current !== null) {
        window.clearTimeout(networkToastTimerRef.current);
        networkToastTimerRef.current = null;
      }
    };

    const showToast = (status: "online" | "offline") => {
      clearTimer();
      setNetworkToast(status);
      networkToastTimerRef.current = window.setTimeout(() => {
        setNetworkToast(null);
        networkToastTimerRef.current = null;
      }, status === "offline" ? 4200 : 2200);
    };

    const syncNetworkStatus = () => {
      const nextOnline =
        typeof navigator === "undefined" ? true : navigator.onLine;
      setIsOnline(nextOnline);

      if (networkReadyRef.current) {
        showToast(nextOnline ? "online" : "offline");
      } else {
        networkReadyRef.current = true;
      }
    };

    syncNetworkStatus();
    window.addEventListener("online", syncNetworkStatus);
    window.addEventListener("offline", syncNetworkStatus);

    return () => {
      clearTimer();
      window.removeEventListener("online", syncNetworkStatus);
      window.removeEventListener("offline", syncNetworkStatus);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let cancelled = false;
    let cachedName = "";
    let cachedAt = 0;

    try {
      cachedName = safeString(localStorage.getItem(PROFILE_NAME_CACHE_KEY));
      cachedAt = Number(localStorage.getItem(PROFILE_NAME_CACHE_AT_KEY) || 0);
      if (cachedName) setProfileName(cachedName);
    } catch {}

    const syncXpProfile = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;

      // Recorded-video minutes are accumulated locally and flushed as one
      // low-write XP award. The Worker stores the resulting total on this
      // logged-in user's profiles row in D1.
      if (pendingWatchXp() > 0) {
        await flushXpQueue().catch(() => 0);
      }

      const snapshot = readXpSnapshot();
      const profileCacheFresh =
        Boolean(cachedName) &&
        Number.isFinite(cachedAt) &&
        cachedAt > 0 &&
        Date.now() - cachedAt < PRESENT_CACHE_TTL_MS;
      const xpCacheFresh =
        snapshot.at > 0 && Date.now() - snapshot.at < PRESENT_CACHE_TTL_MS;

      // If both pieces are fresh, the XP event emitted by flushXpQueue above
      // already refreshed the header. No extra Worker request is needed.
      if (profileCacheFresh && xpCacheFresh) return;

      try {
        const res = await fetch(apiUrl("/api/xp/profile"), {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || data?.success === false || cancelled) return;

        const nextName = safeString(data?.profile?.name || cachedName || "PW MAX User");
        const rawXp = data?.profile?.xp;
        const nextXp = Number(rawXp);
        if (rawXp !== undefined && rawXp !== null && Number.isFinite(nextXp) && nextXp >= 0) {
          const snap = syncXpSnapshot(nextXp, nextName);
          setXpTotal(snap.total);
        }
        if (nextName) {
          setProfileName(nextName);
          cachedName = nextName;
          cachedAt = Date.now();
          try {
            localStorage.setItem(PROFILE_NAME_CACHE_KEY, nextName);
            localStorage.setItem(PROFILE_NAME_CACHE_AT_KEY, String(cachedAt));
          } catch {}
        }
      } catch {}
    };

    void syncXpProfile();
    const onOnlineOrFocus = () => void syncXpProfile();
    window.addEventListener("online", onOnlineOrFocus);
    window.addEventListener("focus", onOnlineOrFocus);

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnlineOrFocus);
      window.removeEventListener("focus", onOnlineOrFocus);
    };
  }, []);

  useEffect(() => {
    const saved =
      localStorage.getItem(THEME_KEY) ||
      localStorage.getItem(LEGACY_THEME_KEY) ||
      "system";

    setTheme(saved);
    applyTheme(saved);
  }, []);

  function chooseTheme(t: string) {
    setTheme(t);
    localStorage.setItem(THEME_KEY, t);
    localStorage.setItem(LEGACY_THEME_KEY, t);
    applyTheme(t);
    setThemeMenu(false);
  }

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await logoutAndClearPwmax();
  }

  return (
    <div className="pw-page" data-pw-version="study-v33-batch-date-download">
      <style>{CSS}</style>
      <style>{LAUNCH_UI_CSS}</style>
      <style>{STUDY_ANNOUNCEMENT_POLISH_CSS}</style>

      <div className={sideOpen ? "pw-mobile-overlay show" : "pw-mobile-overlay"} onClick={() => setSideOpen(false)} />

      <aside className={sideOpen ? "pw-side open" : "pw-side"} onClick={(e) => e.stopPropagation()}>
        <div className="pw-brand">
          <Logo />
          <span>PW MAX</span>
          <span>🎓</span>
        </div>


        <nav className="pw-nav" onClick={() => setSideOpen(false)}>
          <NavItem href="/study" icon="study" label="Study" active />
          <NavItem href="/tracker" icon="tracker" label="Tracker" />
          <NavItem href="/study/batches" icon="batches" label="Batches" />
          <NavItem href="/study/mybatches" icon="mybatches" label="My Batches" />
          <NavItem href={TELEGRAM_LINK} icon="telegram" label="Join Telegram" external />
          <NavItem href="/study/donate-batch" icon="donate" label="Donate Batch" />
          <NavItem href="/study/books" icon="books" label="Digital Books" />
          <NavItem href="/study/test-series" icon="tests" label="Test Series" />
          <NavItem href="/contact" icon="contact" label="Contact Us" />
        </nav>
      </aside>

      <div className="pw-main" onClick={() => { setThemeMenu(false); setProfileMenu(false); }}>
        <header className="pw-head">
          <div className="pw-head-left">
            <button className="pw-mobile-menu" onClick={() => setSideOpen(true)} aria-label="Open navigation menu" title="Menu">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M5 7h14" />
                <path d="M5 12h14" />
                <path d="M5 17h14" />
              </svg>
            </button>
            <button className="pw-back" onClick={() => router.back()}><span style={{ fontSize: 22 }}>‹</span> Back</button>
          </div>

          <div className="pw-right" onClick={(e) => e.stopPropagation()}>
            <button className="pw-theme" onClick={() => { setProfileMenu(false); setThemeMenu((v) => !v); }}>
              {getThemeIcon(theme)}
            </button>

            {themeMenu && (
              <div className="pw-menu theme">
                <button onClick={() => chooseTheme("light")}>☼ &nbsp; Light</button>
                <button onClick={() => chooseTheme("dark")}>☾ &nbsp; Dark</button>
                <button onClick={() => chooseTheme("system")}>▤ &nbsp; System</button>
              </div>
            )}

            <div
              className={`pw-network-status ${isOnline ? "online" : "offline"}`}
              title={isOnline ? "Internet connected" : "You are offline"}
              aria-live="polite"
            >
              <span className="pw-network-dot" />
              <span className="pw-network-text">{isOnline ? "Online" : "Offline"}</span>
            </div>

            <Link href="/profile" className="pw-xp-pill" aria-label={`${xpTotal} XP`} title="Your XP">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 4.5 13H11l-1 9L19.5 11H13V2Z"/></svg>
              <b>{xpTotal.toLocaleString()}</b><span>XP</span>
            </Link>
            <div className="pw-profile-menu-wrap">
              <button
                type="button"
                className="pw-profile-static"
                aria-label="Open PW MAX profile menu"
                aria-haspopup="menu"
                aria-expanded={profileMenu}
                onClick={() => { setThemeMenu(false); setProfileMenu((open) => !open); }}
              >
                <span className="pw-greeting">
                  <span className="pw-greeting-prefix">Welcome back, </span>
                  {profileName}
                </span>
                <span className="pw-avatar-static" aria-hidden="true">
                  {profileName
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase())
                    .join("") || "PW"}
                </span>
              </button>
              {profileMenu ? (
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

        {networkToast ? (
          <div
            className={`pw-network-toast ${networkToast}`}
            role="status"
            aria-live="polite"
          >
            <span className="pw-network-toast-icon" aria-hidden="true">
              {networkToast === "offline" ? "!" : "✓"}
            </span>
            <span>
              {networkToast === "offline" ? "Offline mode — saved classes stay available" : "Welcome back online"}
            </span>
          </div>
        ) : null}

        {children}
      </div>
    </div>
  );
}

export default function StudyPage() {
  const router = useRouter();
  const [ready] = useState(true);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [showBatchDetail, setShowBatchDetail] = useState(false);
  const [batchFocus, setBatchFocus] = useState<"subjects" | "tests">("subjects");
  const [date, setDate] = useState(() => localToday());
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [scheduleClock, setScheduleClock] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [scheduleMessage, setScheduleMessage] = useState("");
  const [attachmentPanel, setAttachmentPanel] =
    useState<AttachmentPanelState | null>(null);
  const [announcementPanel, setAnnouncementPanel] = useState<StudyAnnouncementPanel>({ open: false, loading: false, loadingMore: false, items: [], visibleCount: 20, error: "", page: 1, hasMore: false });
  const [announcementBatchId, setAnnouncementBatchId] = useState("");
  const [announcementDetail, setAnnouncementDetail] = useState<StudyAnnouncement | null>(null);
  const [announcementReadIds, setAnnouncementReadIds] = useState<string[]>([]);
  const [announcementBadgeCount, setAnnouncementBadgeCount] = useState(0);
  const [toast, setToast] = useState("");
  const [tgPopup, setTgPopup] = useState(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const popupStartedRef = useRef(false);
  const scheduleRequestRef = useRef(0);
  const dateManuallySelectedRef = useRef(false);

  const scheduleDragRef = useRef<HTMLDivElement | null>(null);
  const scheduleDragState = useRef({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    moved: false,
  });

  const beginScheduleDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;

    const row = scheduleDragRef.current;
    if (!row) return;

    // Do NOT capture the pointer or disable card clicks yet.
    // A normal mouse click must open the lecture immediately.
    scheduleDragState.current = {
      active: true,
      startX: event.clientX,
      startScrollLeft: row.scrollLeft,
      moved: false,
    };
  };

  const moveScheduleDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    if (!scheduleDragState.current.active) return;

    const row = scheduleDragRef.current;
    if (!row) return;

    const delta = event.clientX - scheduleDragState.current.startX;

    // Small mouse movement is still treated as a normal lecture click.
    // Drag mode starts only after a clear horizontal gesture.
    if (!scheduleDragState.current.moved && Math.abs(delta) > 6) {
      scheduleDragState.current.moved = true;
      row.classList.add("is-dragging");

      try {
        row.setPointerCapture?.(event.pointerId);
      } catch {}
    }

    if (!scheduleDragState.current.moved) return;

    row.scrollLeft =
      scheduleDragState.current.startScrollLeft - delta;

    event.preventDefault();
  };

  const endScheduleDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;

    const row = scheduleDragRef.current;
    const wasDragging = scheduleDragState.current.moved;

    scheduleDragState.current.active = false;

    if (row) {
      row.classList.remove("is-dragging");

      if (wasDragging) {
        try {
          row.releasePointerCapture?.(event.pointerId);
        } catch {}
      }
    }

    // Keep moved=true through the immediate click event so a completed
    // drag cannot accidentally open a lecture, then reset for next click.
    if (wasDragging) {
      window.setTimeout(() => {
        scheduleDragState.current.moved = false;
      }, 0);
    }
  };

  const blockClickAfterDrag = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!scheduleDragState.current.moved) return;

    event.preventDefault();
    event.stopPropagation();
    scheduleDragState.current.moved = false;
  };


  const selectedBatch = useMemo(
    () => batches.find((b) => String(b.id) === String(selectedId)),
    [batches, selectedId]
  );

  useEffect(() => {
    const close = () => {
      setShowBatchDetail(false);
      try { sessionStorage.removeItem(BATCH_FOCUS_KEY); } catch {}
    };
    window.addEventListener("pwmax_close_batch_detail", close);
    return () => window.removeEventListener("pwmax_close_batch_detail", close);
  }, []);

  useEffect(() => {
    // Migration cleanup: schedule payloads are no longer persisted client-side.
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i) || "";
        if (key.startsWith(`${LEGACY_OFFLINE_SCHEDULE_CACHE_PREFIX}:`)) {
          localStorage.removeItem(key);
        }
      }
    } catch {}

    if (typeof window !== "undefined" && "caches" in window) {
      void caches.delete(LEGACY_PAGE_RUNTIME_CACHE).catch(() => false);
    }
  }, []);

  useEffect(() => {
    const refreshScheduleClock = () => setScheduleClock(Date.now());
    refreshScheduleClock();
    const timer = window.setInterval(refreshScheduleClock, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const displayLectures = useMemo(() => {
    // scheduleClock intentionally forces a fresh status calculation while the page stays open.
    void scheduleClock;

    const indexed = lectures.map((lecture, index) => ({
      lecture,
      index,
      isLiveClass:
        lectureResourceKind(lecture) === "video" && lectureStatus(lecture) === "live",
    }));

    const hasLiveClass = indexed.some((item) => item.isLiveClass);

    // No LIVE class = return the exact API/original order.
    // This also restores every card to its own place after all LIVE classes end.
    if (!hasLiveClass) return lectures;

    // While anything is LIVE, only LIVE classes move to the front.
    // Everything else keeps its original relative order.
    return [...indexed]
      .sort((a, b) => {
        if (a.isLiveClass !== b.isLiveClass) return a.isLiveClass ? -1 : 1;
        return a.index - b.index;
      })
      .map((item) => item.lecture);
  }, [lectures, scheduleClock]);

  useEffect(() => {
    if (!ready || popupStartedRef.current) return;
    popupStartedRef.current = true;

    let openTimer: number | undefined;
    let closeTimer: number | undefined;

    openTimer = window.setTimeout(() => {
      setTgPopup(true);

      closeTimer = window.setTimeout(() => {
        setTgPopup(false);
      }, 5000);
    }, 2000);

    return () => {
      if (openTimer) window.clearTimeout(openTimer);
      if (closeTimer) window.clearTimeout(closeTimer);
    };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;

    function syncBatchesFromLocalStorage() {
      const localBatches = readEnrolled();
      setBatches(localBatches);

      if (!localBatches.length) {
        setSelectedId("");
        setLectures([]);
        setScheduleMessage("");
        clearSelectedLocal();
        return;
      }

      const savedValue = readSelectedValue();
      const selected =
        localBatches.find((batch) => batchMatchesSelected(batch, savedValue)) ||
        localBatches[0];

      setSelectedId(String(selected.id));
      writeSelected(selected);
    }

    syncBatchesFromLocalStorage();

    const watchedKeys = new Set([
      SELECTED_BATCH_ID_KEY,
      ENROLLED_BATCHES_KEY,
      ENROLLED_BATCH_IDS_KEY,
      LEGACY_ENROLLED_BATCHES_KEY,
      LEGACY_UNDERSCORE_ENROLLED_KEY,
      SELECTED_KEY,
      SELECTED_OBJECT_KEY,
      LEGACY_SELECTED_KEY,
      LEGACY_SELECTED_OBJECT_KEY,
    ]);

    const onStorage = (event: StorageEvent) => {
      if (!event.key || watchedKeys.has(event.key)) syncBatchesFromLocalStorage();
    };

    const onFocus = () => syncBatchesFromLocalStorage();

    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
    };
  }, [ready]);

  useEffect(() => {
    const syncToday = () => {
      if (dateManuallySelectedRef.current) return;
      const today = localToday();
      setDate((current) => (current === today ? current : today));
    };

    syncToday();
    window.addEventListener("focus", syncToday);
    window.addEventListener("pageshow", syncToday);

    return () => {
      window.removeEventListener("focus", syncToday);
      window.removeEventListener("pageshow", syncToday);
    };
  }, []);

  useEffect(() => {
    const batchId = scheduleId(selectedBatch);
    if (!batchId) {
      setAnnouncementBadgeCount(0);
      return;
    }

    let cancelled = false;
    let lastCheck = 0;

    const updateFromItems = (items: StudyAnnouncement[]) => {
      if (cancelled) return;
      const latestId = safeString(items?.[0]?.id);
      const seenHead = readStudyAnnouncementSeenHead(batchId);
      setAnnouncementBadgeCount(latestId && latestId !== seenHead ? 1 : 0);
    };

    const cached = (readStudyAnnouncementCache(batchId) || []) as StudyAnnouncement[];
    updateFromItems(cached);

    const refreshHead = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheck < 5 * 60 * 1000) return;
      lastCheck = now;
      try {
        const url = `${PUBLIC_SCHEDULE_API_BASE}/api/batch-announcements?batchId=${encodeURIComponent(batchId)}&page=1&limit=1&_ts=${now}`;
        const response = await fetch(url, { method: "GET", credentials: "omit", cache: "no-store", headers: { accept: "application/json" } });
        if (!response.ok || cancelled) return;
        const payload = await response.json().catch(() => null);
        updateFromItems(normalizeStudyAnnouncements(payload));
      } catch {}
    };

    void refreshHead(true);
    const onFocus = () => void refreshHead(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
    };
  }, [selectedBatch]);

  useEffect(() => {
    if (!selectedBatch) return;

    const controller = new AbortController();
    const requestId = ++scheduleRequestRef.current;

    async function loadSchedule() {
      const batchId = scheduleId(selectedBatch);

      setLoading(true);
      setScheduleMessage("");
      // Keep previous cards until fresh response arrives to avoid UI flash.


      if (!batchId) {
        setScheduleMessage("Batch ID is missing.");
        setLoading(false);
        return;
      }

      try {
        // LOW-API mode: selected batch already stores the schedule/API id.
        // Skip the extra /api/db-batch preflight request.
        const resolvedBatchId = batchId;

        const requestDate = String(date || localToday()).slice(0, 10);

        const path =
          `/api/weekly-schedules?batchId=${encodeURIComponent(resolvedBatchId)}` +
          `&batchSubjectId=&startDate=${encodeURIComponent(requestDate)}` +
          `&endDate=${encodeURIComponent(requestDate)}` +
          `&date=${encodeURIComponent(requestDate)}&page=1&all=1`;

        const { res, data } = await fastJson(path, controller.signal);

        if (requestId !== scheduleRequestRef.current) return;

        if (!res.ok || !data?.success) {
          setLectures([]);
          setScheduleMessage(
            String(data?.message || data?.detail || "Schedule API failed")
          );
          return;
        }

        // No semantic type filter: keep every schedule row returned by the Worker.
        // Only duplicate copies of the exact same row are collapsed for stable React cards.
        const items = cleanScheduleItems(itemsFromSchedulePayload(data));

        const nextMessage = !items.length
          ? String(data?.message || "Classes are not available yet.")
          : "";

        setLectures(items);
        setScheduleMessage(nextMessage);
        preloadTeacherImages(items);
      } catch (error: any) {
        if (
          error?.name !== "AbortError" &&
          requestId === scheduleRequestRef.current
        ) {
          setLectures([]);
          setScheduleMessage("Schedule fetch failed");
        }
      } finally {
        if (requestId === scheduleRequestRef.current) {
          setLoading(false);
        }
      }
    }

    void loadSchedule();

    return () => controller.abort();
  }, [selectedBatch, date]);

  function selectBatch(id: string) {
    setSelectedId(id);
    const batch = batches.find((b) => String(b.id) === String(id));
    if (batch) writeSelected(batch);

    // Never keep a mounted BatchDetail instance from the previous batch.
    // Its tab/loading state is batch-specific and must be rebuilt.
    setShowBatchDetail(false);
    try { sessionStorage.removeItem(BATCH_FOCUS_KEY); } catch {}
  }



  async function openStudyAnnouncementsForBatch(batchId: string) {
    const cleanBatchId = safeString(batchId);
    if (!cleanBatchId) { showToast("Select a batch first."); return; }

    setAnnouncementBatchId(cleanBatchId);
    setAnnouncementDetail(null);
    const readIds = readStudyAnnouncementReadIds(cleanBatchId);
    setAnnouncementReadIds(readIds);

    const cached = readStudyAnnouncementCache(cleanBatchId) as StudyAnnouncement[] | null;
    // Opening Notifications counts as "seen" for the bell. Individual row
    // unread dots are still kept until the user opens a row or taps Mark All Read.
    setAnnouncementBadgeCount(0);
    if (cached?.[0]?.id) writeStudyAnnouncementSeenHead(cleanBatchId, cached[0].id);
    setAnnouncementPanel({
      open: true,
      loading: !cached,
      loadingMore: false,
      items: cached || [],
      visibleCount: Math.min(20, cached?.length || 0),
      error: "",
      page: 1,
      hasMore: Boolean(cached?.length),
    });

    try {
      const url = `${PUBLIC_SCHEDULE_API_BASE}/api/batch-announcements?batchId=${encodeURIComponent(cleanBatchId)}&page=1&limit=80&_ts=${Date.now()}`;
      const response = await fetch(url, { method: "GET", credentials: "omit", cache: "no-store", headers: { accept: "application/json" } });
      const payload = await response.json().catch(() => null);
      const fresh = response.ok ? normalizeStudyAnnouncements(payload) : [];
      const items = fresh.length ? fresh : (cached || []);
      if (response.ok && fresh.length) writeStudyAnnouncementCache(cleanBatchId, fresh);
      if (items[0]?.id) writeStudyAnnouncementSeenHead(cleanBatchId, items[0].id);
      setAnnouncementBadgeCount(0);
      setAnnouncementPanel({
        open: true,
        loading: false,
        loadingMore: false,
        items,
        visibleCount: Math.min(20, items.length),
        error: items.length ? "" : safeString(payload?.message || payload?.error) || "No notifications yet.",
        page: Number(payload?.page || 1),
        hasMore: studyAnnouncementHasMore(payload, fresh.length),
      });
    } catch {
      setAnnouncementPanel((current) => ({
        ...current,
        open: true,
        loading: false,
        error: current.items.length ? "" : "Notifications could not be loaded.",
      }));
    }
  }

  async function openStudyAnnouncements() {
    const batch = selectedBatch || batches[0];
    const batchId = scheduleId(batch);
    if (!batchId) { showToast("Select a batch first."); return; }
    await openStudyAnnouncementsForBatch(batchId);
  }

  async function loadMoreStudyAnnouncements() {
    const batchId = announcementBatchId || scheduleId(selectedBatch || batches[0]);
    if (!batchId || announcementPanel.loading || announcementPanel.loadingMore) return;

    // First reveal already-fetched announcements in chunks of 20.
    if (announcementPanel.visibleCount < announcementPanel.items.length) {
      setAnnouncementPanel((current) => ({
        ...current,
        visibleCount: Math.min(current.items.length, current.visibleCount + 20),
      }));
      return;
    }

    // Only hit the API again after the current 80-item page is exhausted.
    if (!announcementPanel.hasMore) return;

    const nextPage = announcementPanel.page + 1;
    setAnnouncementPanel((current) => ({ ...current, loadingMore: true }));

    try {
      const url = `${PUBLIC_SCHEDULE_API_BASE}/api/batch-announcements?batchId=${encodeURIComponent(batchId)}&page=${nextPage}&limit=80`;
      const response = await fetch(url, { method: "GET", credentials: "omit", cache: "no-cache", headers: { accept: "application/json" } });
      const payload = await response.json().catch(() => null);
      const incoming = response.ok ? normalizeStudyAnnouncements(payload) : [];

      setAnnouncementPanel((current) => {
        const seen = new Set(current.items.map((item) => item.id));
        const added = incoming.filter((item) => !seen.has(item.id));
        const items = [...current.items, ...added];
        if (response.ok) writeStudyAnnouncementCache(batchId, items);
        return {
          ...current,
          loadingMore: false,
          items,
          visibleCount: Math.min(items.length, current.visibleCount + 20),
          page: Number(payload?.page || nextPage),
          hasMore: studyAnnouncementHasMore(payload, incoming.length),
          error: response.ok ? current.error : safeString(payload?.message || payload?.error) || "Older notifications could not be loaded.",
        };
      });
    } catch {
      setAnnouncementPanel((current) => ({ ...current, loadingMore: false, error: current.items.length ? current.error : "Notifications could not be loaded." }));
    }
  }

  function markStudyAnnouncementRead(item: StudyAnnouncement) {
    const batchId = announcementBatchId || scheduleId(selectedBatch || batches[0]);
    if (!batchId || !item.id) return;
    setAnnouncementReadIds((current) => {
      if (current.includes(item.id)) return current;
      const next = [...current, item.id];
      writeStudyAnnouncementReadIds(batchId, next);
      setAnnouncementBadgeCount((count) => Math.max(0, count - 1));
      return next;
    });
  }

  function markAllStudyAnnouncementsRead() {
    const batchId = announcementBatchId || scheduleId(selectedBatch || batches[0]);
    if (!batchId) return;
    const next = announcementPanel.items.map((item) => item.id).filter(Boolean);
    setAnnouncementReadIds(next);
    setAnnouncementBadgeCount(0);
    writeStudyAnnouncementReadIds(batchId, next);
    if (announcementPanel.items[0]?.id) writeStudyAnnouncementSeenHead(batchId, announcementPanel.items[0].id);
  }

  function closeStudyAnnouncements() {
    setAnnouncementDetail(null);
    setAnnouncementPanel((current) => ({ ...current, open: false }));
  }

  function openDatePicker() {
    const el = dateInputRef.current;
    if (!el) return;

    if (typeof el.showPicker === "function") {
      el.showPicker();
      return;
    }

    el.click();
    el.focus();
  }

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 4200);
  }

  function openDirectUrl(url: string) {
    if (!url) {
      showToast("File link not available yet.");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function openLecture(lecture: Lecture) {
    const kind = lectureResourceKind(lecture);
    const sid = scheduleId(selectedBatch);
    const batchId = lecture.batchId || sid;

    if (kind === "note" || kind === "dpp_pdf" || kind === "file") {
      openDirectUrl(lectureDirectUrl(lecture));
      return;
    }

    if (kind === "dpp_test") {
      const testId = lectureTestId(lecture);
      if (!testId) {
        showToast("DPP/Test ID not available.");
        return;
      }
      router.push(
        `/study/tests/${encodeURIComponent(testId)}?batchId=${encodeURIComponent(
          batchId
        )}&testId=${encodeURIComponent(testId)}`,
        { scroll: false }
      );
      return;
    }

    const status = lectureStatus(lecture);

    if (status === "upcoming") {
      showToast(`Class Will be live after ${liveAfterText(lecture.startTime)}`);
      return;
    }

    const subjectId = lecture.subjectId || "";
    const childId = lecture.childId || lecture.id || "";

    const params = new URLSearchParams({
      batchId,
      SubjectId: subjectId,
      subjectId,
      ChildId: childId,
      childId,
      parentId: batchId,
      scheduleId: childId,
      startTime: lecture.startTime || "",
      Type: "penpencilvdo",
      type: "penpencilvdo",
      vType: "BATCHES",
      isLocked: String(Boolean(lecture.isLocked)),
    });

    router.push(`/watch?${params.toString()}`, { scroll: false });
  }

  function openAttachmentItem(item: LectureAttachment, panel: AttachmentPanelState) {
    const batchId = panel.batchId;
    const kind = attachmentResolvedKind(item);

    // Notes PDF / DPP PDF / normal PDF => direct open.
    // A file URL has priority over an old/mistaken dpp_test classification.
    if (kind === "note" || kind === "dpp_pdf" || kind === "file") {
      if (!item.url) {
        showToast(
          kind === "note"
            ? "Notes PDF link not available."
            : kind === "dpp_pdf"
            ? "DPP PDF link not available."
            : "Attachment link not available."
        );
        return;
      }

      openDirectUrl(item.url);
      return;
    }

    // DPP Quiz/Test => existing test page.
    if (kind === "dpp_test") {
      const testId = safeString(item.testId || item.dppId);

      if (!testId) {
        showToast("DPP/Test ID not available.");
        return;
      }

      const testParams = new URLSearchParams({
        batchId,
        testId,
        exerciseId: safeString(item.dppId || testId),
        batchScheduleId: safeString(panel.scheduleId),
      });
      if (panel.subjectId) testParams.set("subjectId", panel.subjectId);

      setAttachmentPanel(null);
      router.push(
        `/study/tests/${encodeURIComponent(testId)}?${testParams.toString()}`,
        { scroll: false }
      );
      return;
    }

    if (item.url) {
      openDirectUrl(item.url);
      return;
    }

    showToast("Attachment link not available yet.");
  }

  async function openLectureAttachments(
    event: React.MouseEvent<HTMLButtonElement>,
    lecture: Lecture
  ) {
    event.preventDefault();
    event.stopPropagation();

    const sid = scheduleId(selectedBatch);
    const batchId = safeString(lecture.batchId || sid);
    const scheduleRowId = safeString(
      (lecture as any).scheduleId || lecture.id || lecture.childId
    );

    if (!batchId || !scheduleRowId) {
      showToast("Attachment details ID missing.");
      return;
    }

    const key = `${batchId}|${scheduleRowId}`;

    if (attachmentPanel?.key === key) {
      setAttachmentPanel(null);
      return;
    }

    // Fast path: derive Notes/DPP/PDF/Test from weekly-schedules?all=1.
    const combinedItems = scheduleAttachmentsForLecture(lecture, lectures);

    if (combinedItems.length) {
      setAttachmentPanel({
        key,
        lectureTitle: lecture.title,
        batchId,
        scheduleId: scheduleRowId,
        subjectId: safeString(lecture.subjectId),
        loading: false,
        items: combinedItems,
        error: "",
      });
      return;
    }

    // Fallback only when combined schedule has none; cached for 2 hours.
    setAttachmentPanel({
      key,
      lectureTitle: lecture.title,
      batchId,
      scheduleId: scheduleRowId,
      subjectId: safeString(lecture.subjectId),
      loading: true,
      items: [],
      error: "",
    });

    try {
      const params = new URLSearchParams({
        batchId,
        scheduleId: scheduleRowId,
        id: scheduleRowId,
        title: safeString(lecture.title),
      });
      if (lecture.subjectId) params.set("subjectId", safeString(lecture.subjectId));
      const { res, data } = await fastJson(`/api/schedule-details?${params.toString()}`);
      const fallbackItems = res.ok ? normalizeAttachmentRows(data) : [];
      const items = mergeAttachmentItems(combinedItems, fallbackItems);
      setAttachmentPanel((current) => current?.key === key ? {
        ...current,
        loading: false,
        items,
        error: items.length ? "" : safeString(data?.message || data?.detail) || "No attachment is available for this class yet.",
      } : current);
    } catch {
      setAttachmentPanel((current) => current?.key === key ? {
        ...current,
        loading: false,
        error: "No attachment is available for this class yet.",
      } : current);
    }
  }


  function openBatchFocus(focus: "subjects" | "tests") {
    const batch = selectedBatch || batches[0];

    if (!batch) {
      showToast("wait redirecting you to batches page enroll some first!!");

      window.setTimeout(() => {
        router.push("/study/batches", { scroll: false });
      }, 900);

      return;
    }

    const batchId = scheduleId(batch);

    if (!batchId) {
      showToast("wait redirecting you to batches page enroll some first!!");

      window.setTimeout(() => {
        router.push("/study/batches", { scroll: false });
      }, 900);

      return;
    }

    writeSelected(batch);
    setBatchFocus(focus);
    try { sessionStorage.setItem(BATCH_FOCUS_KEY, focus); } catch {}
    setShowBatchDetail(true);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function openAllBatchClasses() {
    openBatchFocus("subjects");
  }

  function openAllBatchTests() {
    openBatchFocus("tests");
  }

  if (showBatchDetail) {
    const detailBatchKey = scheduleId(selectedBatch || batches[0]) || selectedId || "none";
    return (
      <EmbeddedBatchProvider batchId={detailBatchKey === "none" ? "" : detailBatchKey}>
        <BatchDetailPage key={`${batchFocus}:${detailBatchKey}`} />
      </EmbeddedBatchProvider>
    );
  }

  return (
    <Shell>
      {toast && (
        <div className="pw-toast">
          <span>{toast}</span>
          <button onClick={() => setToast("")}>×</button>
        </div>
      )}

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
            onClick={(event) => event.stopPropagation()}
          >
            <div className="attachment-panel-head">
              <b>Attachments</b>
              <button
                type="button"
                className="attachment-close"
                onClick={() => setAttachmentPanel(null)}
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
                  {(["note", "dpp_test", "dpp_pdf", "file"] as const).map(
                    (groupKind) => {
                      const groupItems = attachmentPanel.items.filter(
                        (item) => attachmentResolvedKind(item) === groupKind
                      );

                      if (!groupItems.length) return null;

                      return (
                        <section
                          className={`attachment-group attachment-group-${groupKind}`}
                          key={groupKind}
                        >
                          <div className="attachment-group-head">
                            <b>{attachmentGroupTitle(groupKind)}</b>
                            <span aria-hidden="true">⌃</span>
                          </div>

                          <div className="attachment-group-list">
                            {groupItems.map((item) => {
                              const resolvedKind = attachmentResolvedKind(item);
                              const isTest = resolvedKind === "dpp_test";

                              return (
                                <button
                                  type="button"
                                  className={`attachment-item attachment-item-${resolvedKind}`}
                                  key={item.id}
                                  onClick={() =>
                                    openAttachmentItem(item, attachmentPanel)
                                  }
                                >
                                  <span className="attachment-item-icon">
                                    <AttachmentKindIcon item={item} />
                                  </span>

                                  <span className="attachment-item-copy">
                                    <b title={item.title}>{item.title}</b>
                                    <small>
                                      {isTest
                                        ? "Quiz / Test"
                                        : attachmentKindLabel(item)}
                                    </small>
                                  </span>

                                  {isTest ? (
                                    <span className="attachment-start" aria-hidden="true">
                                      <i>→</i>
                                      <small>Start</small>
                                    </span>
                                  ) : (
                                    <span className="attachment-download" aria-hidden="true">
                                      <svg
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="1.8"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                      >
                                        <path d="M12 3v12" />
                                        <path d="m7 10 5 5 5-5" />
                                        <path d="M5 20h14" />
                                      </svg>
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </section>
                      );
                    }
                  )}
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

      {tgPopup && (
        <div className="tg-pop-overlay" onClick={() => setTgPopup(false)}>
          <div className="tg-pop" onClick={(e) => e.stopPropagation()}>
            <button className="tg-pop-x" type="button" onClick={() => setTgPopup(false)}>×</button>

            <a
              href={TELEGRAM_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className="tg-pop-image-link"
              aria-label="Join PW MAX Telegram Community"
              onClick={() => setTgPopup(false)}
            >
              <img
                className="tg-pop-img"
                src={r2("telegram/popup.png")}
                alt="Telegram Community — Join Now"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = "none";
                }}
              />
            </a>
          </div>
        </div>
      )}
      {announcementPanel.open ? (
        <div className="study-announcement-overlay" onClick={closeStudyAnnouncements}>
          <aside className="study-announcement-drawer" role="dialog" aria-modal="true" aria-label="Batch notifications" onClick={(event) => event.stopPropagation()}>
            <div className="study-announcement-head">
              <b>Notifications</b>
              <button type="button" onClick={closeStudyAnnouncements} aria-label="Close notifications">×</button>
            </div>

            <div className="study-announcement-tools">
              <select
                value={announcementBatchId || scheduleId(selectedBatch || batches[0])}
                aria-label="Notification batch"
                onChange={(event) => void openStudyAnnouncementsForBatch(event.target.value)}
              >
                {batches.map((batch) => {
                  const value = scheduleId(batch);
                  return <option key={batch.id} value={value}>{batchName(batch)}</option>;
                })}
              </select>
              <button type="button" onClick={markAllStudyAnnouncementsRead}>Mark All Read</button>
            </div>

            <div className="study-announcement-section-label">Older</div>

            <div className="study-announcement-body">
              {announcementPanel.loading ? (
                <div className="study-announcement-empty">Loading notifications…</div>
              ) : announcementPanel.items.length ? announcementPanel.items.slice(0, announcementPanel.visibleCount).map((item) => {
                const unread = !announcementReadIds.includes(item.id);
                const dateLabel = item.createdAt
                  ? new Date(item.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short" })
                  : "";
                return (
                  <button
                    type="button"
                    className={unread ? "study-announcement-row unread" : "study-announcement-row"}
                    key={item.id}
                    onClick={() => {
                      markStudyAnnouncementRead(item);
                      setAnnouncementDetail(item);
                    }}
                  >
                    <span className="study-announcement-row-icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 11v2l10 4V7L3 11Z" />
                        <path d="M13 9c4 0 6-2 8-4v14c-2-2-4-4-8-4" />
                        <path d="m6 14 1.5 5h3L9 15" />
                      </svg>
                    </span>
                    <span className="study-announcement-row-copy">
                      <span className="study-announcement-row-title">{unread ? <i /> : null}<b>{item.title}</b>{item.imageUrls.length ? <em title="Image attached">▧</em> : null}</span>
                      <small>{item.message || (item.imageUrls.length ? "Tap to view announcement image" : "Open notification")}</small>
                    </span>
                    <span className="study-announcement-row-date">{dateLabel}</span>
                  </button>
                );
              }) : (
                <div className="study-announcement-empty">{announcementPanel.error || "No notifications yet."}</div>
              )}
              {!announcementPanel.loading && announcementPanel.items.length ? (
                <div className="study-announcement-loadmore-wrap">
                  {announcementPanel.visibleCount < announcementPanel.items.length || announcementPanel.hasMore ? (
                    <button
                      type="button"
                      className="study-announcement-loadmore"
                      disabled={announcementPanel.loadingMore}
                      onClick={() => void loadMoreStudyAnnouncements()}
                    >
                      {announcementPanel.loadingMore ? <><span className="study-announcement-loadmore-spin" /> Loading older…</> : <>Load More <span>↓</span></>}
                    </button>
                  ) : (
                    <div className="study-announcement-scroll-status end">You’re all caught up.</div>
                  )}
                </div>
              ) : null}
            </div>
          </aside>

          {announcementDetail ? (
            <div className="study-announcement-detail-layer" onClick={() => setAnnouncementDetail(null)}>
              <article className="study-announcement-detail" role="dialog" aria-modal="true" aria-label={announcementDetail.title} onClick={(event) => event.stopPropagation()}>
                <div className="study-announcement-detail-head">
                  <div className="study-announcement-detail-heading">
                    <span className="study-announcement-detail-alert">●</span>
                    <div>
                      <b>{announcementDetail.title}</b>
                      {announcementDetail.createdAt ? <small>{new Date(announcementDetail.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</small> : null}
                    </div>
                  </div>
                  <button type="button" onClick={() => setAnnouncementDetail(null)} aria-label="Close notification">×</button>
                </div>
                <div className="study-announcement-detail-body">
                  {announcementDetail.message ? <div className="study-announcement-detail-message">{announcementDetail.message}</div> : null}
                  {announcementDetail.imageUrls.length ? (
                    <div className="study-announcement-detail-images">
                      {announcementDetail.imageUrls.slice(0, 6).map((url, index) => (
                        <a href={url} target="_blank" rel="noopener noreferrer" key={url}>
                          <img
                            src={url}
                            alt={`${announcementDetail.title} image ${index + 1}`}
                            loading={index === 0 ? "eager" : "lazy"}
                            decoding="async"
                            onError={(event) => { event.currentTarget.parentElement?.remove(); }}
                          />
                        </a>
                      ))}
                    </div>
                  ) : null}
                  {announcementDetail.resources.length ? (
                    <div className="study-announcement-detail-resources">
                      {announcementDetail.resources.map((resource) => <a key={resource.url} href={resource.url} target="_blank" rel="noopener noreferrer">↗ {resource.label}</a>)}
                    </div>
                  ) : null}
                </div>
              </article>
            </div>
          ) : null}
        </div>
      ) : null}

      <main className="pw-wrap">
        <section className="pw-card study-card">
              <div className="study-top">
                <div className="select-box">
                  <label>Select Batch</label>
                  <select
                    value={selectedId}
                    title={selectedBatch ? batchName(selectedBatch) : "Select Batch"}
                    aria-label={
                      selectedBatch
                        ? `Selected batch: ${batchName(selectedBatch)}`
                        : "Select Batch"
                    }
                    onChange={(e) => selectBatch(e.target.value)}
                    disabled={batches.length === 0}
                  >
                    {batches.length === 0 ? (
                      <option value="">Select Batch</option>
                    ) : (
                      batches.map((batch) => (
                        <option key={batch.id} value={batch.id}>
                          {batchName(batch)}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Schedule Date + Notifications — one compact row */}
                <div className="date-notification-row">
                  <div className="date-field">
                    <label className="date-field-label">Schedule Date</label>
                    <div
                      className="date-card"
                      aria-label={`Select schedule date, currently ${formatDate(date)}`}
                      role="button"
                      tabIndex={0}
                      onClick={openDatePicker}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") openDatePicker();
                      }}
                    >
                      <span className="date-left">
                        <span className="date-icon">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M8 2v4" />
                            <path d="M16 2v4" />
                            <rect width="18" height="18" x="3" y="4" rx="2" />
                            <path d="M3 10h18" />
                            <path d="M8 14h.01" />
                            <path d="M12 14h.01" />
                            <path d="M16 14h.01" />
                          </svg>
                        </span>
                        <span className="date-text">
                          <span className="date-value">{formatDate(date)}</span>
                        </span>
                      </span>
                      <span className="date-chevron">⌄</span>
                    </div>

                    <input
                      ref={dateInputRef}
                      className="date-picker"
                      aria-label="Select schedule date"
                      title={formatDate(date)}
                      type="date"
                      value={date}
                      onChange={(e) => {
                        dateManuallySelectedRef.current = true;
                        setDate(e.target.value);
                      }}
                    />
                  </div>

                  <button type="button" className="study-announcement-button" onClick={() => void openStudyAnnouncements()} aria-label="Open batch notifications" title="Notifications">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
                    <span className={announcementBadgeCount > 0 ? "study-announcement-dot show" : "study-announcement-dot"} />
                    {announcementBadgeCount > 0 ? <span className="sr-only">{announcementBadgeCount} unread notifications</span> : null}
                  </button>
                </div>
              </div>

              <section className="study-offerings" aria-label="Batch offerings">
                <div className="study-offerings-head"><h3>Batch Offerings</h3><span>Quick access</span></div>
                <div className="study-offerings-grid">
                  <button type="button" className="study-offer" onPointerEnter={() => void import("./batches/[batchId]/page")} onFocus={() => void import("./batches/[batchId]/page")} onClick={openAllBatchClasses}><span className="study-offer-icon offer-purple"><StudyOfferingIcon type="classes" /></span><span className="study-offer-copy"><b>Subjects</b><small>Open batch subjects</small></span></button>
                  <button type="button" className="study-offer" onPointerEnter={() => void import("./batches/[batchId]/page")} onFocus={() => void import("./batches/[batchId]/page")} onClick={openAllBatchTests}><span className="study-offer-icon offer-blue"><StudyOfferingIcon type="tests" /></span><span className="study-offer-copy"><b>All Tests</b><small>Only batch tests</small></span></button>
                  <Link className="study-offer" href="/study/batches"><span className="study-offer-icon offer-cyan"><StudyOfferingIcon type="batches" /></span><span className="study-offer-copy"><b>Batches</b><small>Find your batch</small></span></Link>
                  <Link className="study-offer" href="/study/mybatches"><span className="study-offer-icon offer-green"><StudyOfferingIcon type="my" /></span><span className="study-offer-copy"><b>My Batches</b><small>Saved enrollments</small></span></Link>
                  <Link className="study-offer" href="/tracker"><span className="study-offer-icon offer-tracker"><StudyOfferingIcon type="tracker" /></span><span className="study-offer-copy"><b>PWMAX Tracker</b><small>Plan · timer · backlog</small></span></Link>
                  <button type="button" className="study-offer" onClick={() => void openStudyAnnouncements()}><span className="study-offer-icon offer-amber"><StudyOfferingIcon type="bell" /></span><span className="study-offer-copy"><b>Announcements</b><small>30 min smart cache</small></span></button>
                  <Link className="study-offer" href="/study/test-series"><span className="study-offer-icon offer-rose"><StudyOfferingIcon type="series" /></span><span className="study-offer-copy"><b>Test Series</b><small>Practice & earn XP</small></span></Link>
                  <Link className="study-offer" href="/study/books"><span className="study-offer-icon offer-blue"><StudyOfferingIcon type="books" /></span><span className="study-offer-copy"><b>Digital Books</b><small>Open book library</small></span></Link>
                </div>
              </section>

              <h3 className="section-title">Weekly Schedule</h3>

              {!ready || loading ? (
                <div className="empty-schedule schedule-loading"><span className="loading-dot" /> Loading video classes…</div>
              ) : lectures.length === 0 ? (
                <div className="empty-schedule">
                  <div>
                    <div>Classes not Scheduled yet</div>
                    {batches.length > 0 && scheduleMessage ? (
                      <small>{scheduleMessage}</small>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div
                    className="lecture-row"
                    ref={scheduleDragRef}
                    role="region"
                    aria-label="Weekly schedule. Drag or scroll horizontally to view more classes."
                    tabIndex={0}
                    onPointerDown={beginScheduleDrag}
                    onPointerMove={moveScheduleDrag}
                    onPointerUp={endScheduleDrag}
                    onPointerCancel={endScheduleDrag}
                    onPointerLeave={(event) => {
                      if (scheduleDragState.current.active) {
                        endScheduleDrag(event);
                      }
                    }}
                    onClickCapture={blockClickAfterDrag}
                  >
                  {displayLectures.map((lecture, index) => {
                    const resourceKind = lectureResourceKind(lecture);
                    const showAttachments = resourceKind === "video";
                    return (
                    <div
                      className="lecture-card"
                      key={lectureReactKey(lecture, index)}
                      role="button"
                      tabIndex={0}
                      onClick={() => openLecture(lecture)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openLecture(lecture);
                        }
                      }}
                    >
                      {showAttachments ? (
                        <button
                          type="button"
                          className="attachment-trigger"
                          aria-label={`Attachments for ${lecture.title}`}
                          title="Attachments"
                          onClick={(event) => void openLectureAttachments(event, lecture)}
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
                      ) : resourceKind === "note" ||
                        resourceKind === "dpp_pdf" ||
                        resourceKind === "file" ? (
                        <button
                          type="button"
                          className="resource-download-trigger"
                          aria-label={`Download ${lecture.title}`}
                          title="Download"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            openDirectUrl(lectureDirectUrl(lecture));
                          }}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M12 3v11" />
                            <path d="m7.5 10 4.5 4.5 4.5-4.5" />
                            <path d="M5 20h14" />
                          </svg>
                        </button>
                      ) : null}
                      <div
                        className={`teacher-img ${
                          resourceKind !== "video"
                            ? `resource-card-media resource-card-media-${resourceKind}`
                            : ""
                        }`}
                      >
                        {resourceKind !== "video" ? (
                          <div className="resource-card-icon-wrap" aria-hidden="true">
                            <img
                              className="resource-card-icon"
                              src={STUDY_RESOURCE_NOTE_ICON}
                              alt=""
                            />
                          </div>
                        ) : lectureCardImageSrc(lecture) ? (
                          <img
                            src={lectureCardImageSrc(lecture)}
                            alt={lecture.teacherName || "PW Faculty"}
                            loading="eager"
                            decoding="async"
                            fetchPriority={index < 8 ? "high" : "auto"}
                            onError={(event) => {
                              const image = event.currentTarget;
                              const fallback = lectureCardFallbackSrc(lecture);
                              const schedule = scheduleImageSrc(lecture);

                              if (
                                fallback &&
                                image.dataset.avatarFallbackUsed !== "1"
                              ) {
                                image.dataset.avatarFallbackUsed = "1";
                                image.src = fallback;
                                return;
                              }

                              if (
                                schedule &&
                                image.dataset.scheduleFallbackUsed !== "1"
                              ) {
                                image.dataset.scheduleFallbackUsed = "1";
                                image.src = schedule;
                                return;
                              }

                              image.style.display = "none";
                            }}
                          />
                        ) : null}

                        <b
                          className="teacher-name"
                          title={
                            resourceKind === "video"
                              ? lecture.teacherName || "PW Faculty"
                              : resourceCardLabel(resourceKind)
                          }
                        >
                          {resourceKind === "video"
                            ? lecture.teacherName || "PW Faculty"
                            : resourceCardLabel(resourceKind)}
                        </b>
                      </div>
                      <div className="meta-row">
                        <span className={`status-tag ${lectureStatus(lecture)}`}>
                          {statusText(lecture)}
                        </span>
                        <small>◷ {scheduleTimeText(lecture)}</small>
                      </div>
                      <p className="lecture-topic" title={lecture.title}>{lecture.title}</p>
                    </div>
                    );
                  })}
                </div>
              )}

              <div className="center">
                <button
                  type="button"
                  className="dark-btn view-all-classes-button"
                  onClick={openAllBatchClasses}
                >
                  View All Subjects <span>⌄</span>
                </button>
              </div>
            </section>

        <section className="pw-card community">
          <h2>Join Our Community 🚀</h2>
          <p>Join our Telegram channel to receive the latest updates 📢 and batch information 📚</p>
          <a href={TELEGRAM_LINK} target="_blank" rel="noopener noreferrer" className="dark-btn">
            Join Telegram Channel ›
          </a>
        </section>
      </main>
    </Shell>
  );
}


const STUDY_ANNOUNCEMENT_POLISH_CSS = `
.pw-mobile-session{display:none!important}
.study-top{align-items:end!important}
.date-notification-row{
  width:286px!important;
  min-width:286px!important;
  display:grid!important;
  grid-template-columns:minmax(0,1fr) 46px!important;
  gap:9px!important;
  align-items:end!important;
}
.date-notification-row .date-field{width:100%!important;min-width:0!important}
.date-notification-row .date-card{width:100%!important;min-width:0!important}
.study-announcement-button{
  width:46px!important;
  min-width:46px!important;
  height:46px!important;
  padding:0!important;
  justify-content:center!important;
  align-self:end!important;
  border-radius:12px!important;
  border:1px solid #dbe3ee!important;
  background:#fff!important;
  color:#111827!important;
  box-shadow:0 4px 12px rgba(15,23,42,.06)!important;
}
.study-announcement-button{position:relative!important}
.study-announcement-button svg{width:18px!important;height:18px!important}
.study-announcement-button-label{display:none!important}
.study-announcement-dot{
  position:absolute!important;
  top:8px!important;
  right:8px!important;
  width:7px!important;
  height:7px!important;
  border-radius:50%!important;
  background:#ef4444!important;
  border:2px solid #fff!important;
  opacity:0!important;
  transform:scale(.65)!important;
  transition:.15s ease!important;
}
.study-announcement-dot.show{opacity:1!important;transform:scale(1)!important}
html[data-pw-theme="dark"] .study-announcement-dot{border-color:#111827!important}
.sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
.study-announcement-row{
  min-height:64px!important;
  padding:8px 12px!important;
  grid-template-columns:34px minmax(0,1fr) auto!important;
  gap:9px!important;
}
.study-announcement-row-icon{
  width:31px!important;height:31px!important;border-radius:8px!important;
  background:#fff0e5!important;color:#f97316!important;
}
.study-announcement-row-title b{font-size:10px!important}.study-announcement-row-title em{font-style:normal;color:#7c3aed;font-size:9px;flex:0 0 auto}
.study-announcement-row-copy>small{font-size:8px!important;line-height:1.35!important}
.study-announcement-row-date{font-size:7px!important;padding-top:2px!important}
.study-announcement-detail{width:min(620px,calc(100vw - 24px))!important;border-radius:9px!important}
.study-announcement-detail-heading{min-width:0;display:flex;align-items:flex-start;gap:8px}.study-announcement-detail-heading>div{min-width:0;display:grid;gap:3px}.study-announcement-detail-alert{color:#ef4444;font-size:9px;line-height:18px}.study-announcement-detail-body{padding:12px 14px 15px!important}
.study-announcement-detail-message{font-size:10px!important;margin-bottom:10px!important}
.study-announcement-detail-images img{width:100%!important;max-height:66dvh!important;object-fit:contain!important}
@media(max-width:900px){
  .study-top{display:grid!important;grid-template-columns:1fr!important;gap:10px!important}
  .select-box{width:100%!important}
  .select-box select{width:100%!important;max-width:none!important}
  .date-notification-row{width:100%!important;min-width:0!important;grid-template-columns:minmax(0,1fr) 46px!important}
  .date-field{min-width:0!important;width:100%!important}
  .date-card{width:100%!important;min-width:0!important}
}
html[data-pw-theme="dark"] .study-announcement-button{background:#111827!important;border-color:#334155!important;color:#f8fafc!important}
`;
