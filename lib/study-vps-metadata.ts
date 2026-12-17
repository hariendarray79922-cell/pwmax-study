// Shared, bounded in-memory cache for the reviewed batch description metadata.
// Both Study and BatchDetail reuse this cache; HTTP/CDN caching handles reloads.
export const vpsBatchMetadata = new Map<string, { at: number; payload: any }>();
export const STUDY_METADATA_ORIGIN = "https://api-v2.pwmax.live";

const id = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{24}$/.test(value);
const name = (value: unknown): string => typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";
const first = (...values: unknown[]): string => values.find(v => typeof v === "string" && v.trim()) as string || "";

export function studyMetadataImage(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      ["static.pw.live", "d2bps9p1kiy4ka.cloudfront.net"].includes(url.hostname) &&
      !url.username && !url.password && !url.search && !url.hash &&
      /\.(png|jpe?g|webp)$/i.test(url.pathname) ? url.href : "";
  } catch { return ""; }
}

export async function readStudyBatchMetadata(batchId: string, signal?: AbortSignal) {
  if (!id(batchId)) throw new Error("Invalid batch ID");
  const saved = vpsBatchMetadata.get(batchId);
  if (saved && Date.now() - saved.at < 60000) return saved.payload;
  const target = new URL("/api/batch-details", STUDY_METADATA_ORIGIN);
  target.searchParams.set("batchId", batchId);
  const response = await fetch(target.href, {
    credentials: "omit", redirect: "error", cache: "default", signal,
    headers: { accept: "application/json" },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || response.headers.get("X-PWMAX-Public-Metadata") !== "1" ||
      payload?.success !== true || payload?.data?._id !== batchId ||
      !Array.isArray(payload?.data?.subjects)) throw new Error("Batch metadata unavailable");
  const data = payload.data;
  const banner = studyMetadataImage(data.bannerUrl) || studyMetadataImage(data.imageUrl);
  const subjects = data.subjects.map((subject: any) => ({ ...subject,
    imageUrl: [subject?.imageUrl, subject?.image?.url, subject?.image, subject?.subjectImage?.url, subject?.subjectImage].map(studyMetadataImage).find(Boolean) || "",
  }));
  const normalized = { ...payload, data: { ...data, subjects, imageUrl: banner, image_url: banner, bannerUrl: banner } };
  if (vpsBatchMetadata.size >= 32) {
    const oldest = vpsBatchMetadata.keys().next().value;
    if (oldest !== undefined) vpsBatchMetadata.delete(oldest);
  }
  vpsBatchMetadata.set(batchId, { at: Date.now(), payload: normalized });
  return normalized;
}

export function studySubjectId(lecture: any, subjects: any[]): string {
  const raw = lecture?.raw || lecture || {};
  const detail = raw?.data || raw?.schedule || raw?.scheduleDetails || raw;
  const explicit = [raw?.batchSubjectId, detail?.batchSubjectId, lecture?.batchSubjectId].find(id);
  if (explicit) return explicit;
  const sourceId = [lecture?.subjectId, raw?.subjectId, detail?.subjectId, raw?.subject?._id, detail?.subject?._id].find(id);
  const sourceName = name(first(lecture?.subjectName, raw?.subjectName, detail?.subjectName, raw?.subject?.name, detail?.subject?.name));
  const entries = (Array.isArray(subjects) ? subjects : []).map((row: any) => ({
    id: [row?.batchSubjectId, row?._id, row?.id, row?.subjectId].find(id),
    aliases: [row?.batchSubjectId, row?._id, row?.id, row?.subjectId, row?.subject?._id],
    name: name(first(row?.name, row?.subjectName, row?.subject?.name, row?.title)),
  }));
  const matches = entries.filter(row => row.id && (sourceId ? row.aliases.includes(sourceId) : !!sourceName && row.name === sourceName));
  const ids = [...new Set(matches.map(row => row.id).filter(id))];
  return ids.length === 1 ? ids[0] : "";
}

// Schedule cards share one batch-scoped image resolver. Keep attachment
// subject-ID validation separate: image fallback must not change access IDs.
export function studyTeacherImage(lecture: any, subjects: any[]): string {
  const raw = lecture?.raw || lecture || {};
  const detail = raw?.data || raw?.schedule || raw?.scheduleDetails || raw?.raw || raw;
  const rows = [lecture, raw, detail];
  const metadata = Array.isArray(subjects) ? subjects : [];
  const values = (keys: string[]) => rows.flatMap(row => keys.map(key => row?.[key]));
  const subjectIds = [...values(["batchSubjectId", "subjectId", "subject_id"]), ...rows.map(row => row?.subject?._id)].filter(id);
  const subjectNames = [...values(["subjectName", "subject"]), ...rows.map(row => row?.subject?.name)].map(name).filter(Boolean);
  const teacherName = name(first(...values(["teacherName", "facultyName"])));
  const subjectLabel = (s: any) => name(first(s?.name, s?.subjectName, s?.subject?.name, s?.subject, s?.title));
  const idMatches = metadata.filter(s => [s?._id, s?.batchSubjectId, s?.subjectId, s?.id, s?.subject?._id].some(v => subjectIds.includes(v)));
  const nameMatches = metadata.filter(s => subjectNames.includes(subjectLabel(s)) || (!!teacherName && subjectLabel(s) === teacherName));
  const scoped = idMatches.length === 1 ? idMatches : idMatches.length > 1 ? idMatches.filter(s => nameMatches.includes(s)) : nameMatches;
  const subject = scoped.length === 1 ? scoped[0] : undefined;

  const teacherObjects = rows.flatMap(row => [row?.teacher, row?.faculty, row?.teacherDetails, row?.facultyDetails,
    ...(Array.isArray(row?.teachers) ? row.teachers : []), ...(Array.isArray(row?.faculties) ? row.faculties : []),
    ...(Array.isArray(row?.teacherIds) ? row.teacherIds : []), ...(Array.isArray(row?.facultyIds) ? row.facultyIds : [])]);
  const teacherIds = [...values(["teacherId", "teacher_id", "facultyId", "faculty_id"]),
    ...teacherObjects.flatMap(t => typeof t === "string" ? [t] : [t?._id, t?.id, t?.profileId, t?.teacherId, t?.facultyId])].filter(id);
  const teachers = (subjects: any[]) => subjects.flatMap(s => Array.isArray(s?.teacherIds) ? s.teacherIds : []);
  const picture = (t: any) => [t?.imageUrl,t?.image_url,t?.image?.url,t?.image,t?.profilePic].map(studyMetadataImage).find(Boolean) || "";
  const teacherLabel = (t: any) => name(first(t?.name, [t?.firstName,t?.lastName].filter(Boolean).join(" ")));
  const uniqueImage = (entries: any[]) => {
    const urls = [...new Set(entries.map(picture).filter(Boolean))];
    return urls.length === 1 ? urls[0] : "";
  };
  const idMatch = (entries: any[]) => uniqueImage(entries.filter(t => [t?._id,t?.profileId,t?.id].some(v => teacherIds.includes(v))));
  const nameMatch = (entries: any[]) => teacherName && teacherName !== "pw faculty" ? uniqueImage(entries.filter(t => teacherLabel(t) === teacherName)) : "";
  const localTeachers = subject ? teachers([subject]) : [];
  const allTeachers = teachers(metadata);
  const exact = idMatch(localTeachers) || idMatch(allTeachers) || nameMatch(localTeachers) || nameMatch(allTeachers);
  if (exact) return exact;
  // A subject label can contain the faculty's full name while teacherIds
  // contains an abbreviated name. Only use its single faculty image if
  // there is no contradictory explicit teacher ID.
  if (!teacherIds.length) {
    if (subject && localTeachers.length === 1 &&
        (!teacherName || teacherName === "pw faculty" || subjectLabel(subject).endsWith(" by " + teacherName))) {
      const image = picture(localTeachers[0]);
      if (image) return image;
    }
    // The same faculty can appear in multiple subjects with an identical photo.
    // Full name in a subject label is a safe alias only if all matching
    // single-faculty subjects resolve to one unique image.
    const aliasSubjects = (subject ? [subject] : scoped.length ? scoped : metadata)
      .filter(s => teacherName && subjectLabel(s).endsWith(" by " + teacherName) && teachers([s]).length === 1);
    const aliasImage = uniqueImage(teachers(aliasSubjects));
    if (aliasImage) return aliasImage;
  }
  const direct = [...values(["teacherImageUrl","teacher_image_url","facultyImageUrl","facultyImage"]),
    ...teacherObjects.map(picture)].map(studyMetadataImage).find(Boolean);
  if (direct) return direct;
  // Notices/resources have no faculty. Their own subject artwork is valid.
  const subjectImage = [subject?.imageUrl,subject?.image?.url,subject?.image].map(studyMetadataImage).find(Boolean);
  if (subjectImage) return subjectImage;
  return values(["scheduleImageUrl","thumbnailUrl","imageUrl","image"]).map(studyMetadataImage).find(Boolean) || "";
}

// Exact resource approvals are reviewed separately from the anonymous VPS response.
// The list is intentionally empty until public distribution rights are verified.
type PublicAttachmentApproval = {
  batchId: string;
  subjectId: string;
  scheduleId: string;
} & (
  { kind: "note" | "dpp_pdf"; url: string } |
  { kind: "dpp_test"; testId: string; dppId: string }
);
const reviewedPublicAttachments: readonly PublicAttachmentApproval[] = [];

function publicPdfUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      !url.search && !url.hash && /\.pdf$/i.test(url.pathname) ? url.href : "";
  } catch { return ""; }
}

function approvedPublicAction(row: any, batchId: string, subjectId: string, scheduleId: string):
  { url?: string; testId?: string; dppId?: string } {
  const approvals = reviewedPublicAttachments.filter(a =>
    a.batchId === batchId && a.subjectId === subjectId &&
    a.scheduleId === scheduleId && a.kind === row.kind);
  if (row.kind === "note" || row.kind === "dpp_pdf") {
    const url = publicPdfUrl(row.url);
    return url && approvals.some(a => "url" in a && publicPdfUrl(a.url) === url)
      ? { url } : {};
  }
  if (row.kind === "dpp_test" && id(row.testId) && id(row.dppId)) {
    return approvals.some(a => "testId" in a && a.testId === row.testId && a.dppId === row.dppId)
      ? { testId: row.testId, dppId: row.dppId } : {};
  }
  return {};
}

// The schedule endpoint must return metadataOnly:false and available:true only
// for resources that the VPS has authorized for public distribution. This
// anonymous response must never contain private or entitlement-only resources.
function schedulePublicAction(row: any): { url?: string; testId?: string; dppId?: string } {
  if (row.available !== true) return {};
  if (row.kind === "note" || row.kind === "dpp_pdf") {
    const url = publicPdfUrl(row.url);
    if (!url || new URL(url).hostname !== "static.pw.live") return {};
    return { url };
  }
  if (row.kind === "dpp_test" && id(row.testId) && id(row.dppId)) {
    return { testId: row.testId, dppId: row.dppId };
  }
  return {};
}

export function readStudyAttachmentMetadata(batchId: string, subjectId: string, scheduleId: string, signal?: AbortSignal) {
  return readAttachmentMetadata(batchId, subjectId, scheduleId, signal, false);
}

// The anonymous metadata endpoint does not grant access to a protected file.
// When necessary, use the same authenticated schedule-details route as Watch.
// Study landing page uses the VPS endpoint exclusively. Private attachments
// without an explicit access grant remain unavailable rather than falling back.
export function readStudyVpsScheduleAttachments(batchId: string, subjectId: string, scheduleId: string, signal?: AbortSignal) {
  return readAttachmentMetadata(batchId, subjectId, scheduleId, signal, true, true);
}

export async function readStudyScheduleAttachmentMetadata(batchId: string, subjectId: string, scheduleId: string, signal?: AbortSignal) {
  if (![batchId, subjectId, scheduleId].every(id)) throw new Error("Attachment IDs unavailable");
  const scope = { batchId, subjectId, scheduleId };
  const publicData = await readStudyVpsScheduleAttachments(batchId, subjectId, scheduleId, signal).catch(() => null);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (publicData?.items.length && publicData.items.every((row: any) => row.url || row.testId)) return publicData;

  // Credentials stay on the existing same-origin private route. Never
  // reconstruct a protected link from anonymous metadata or cached rows.
  try {
    const query = new URLSearchParams(scope);
    const response = await fetch("/api/schedule-details?" + query.toString(), {
      credentials: "include", redirect: "error", cache: "no-store", signal,
      headers: { accept: "application/json" },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success !== true || payload?.metadataOnly === true ||
        payload?.authorized === false || payload?.entitled === false ||
        Object.entries(scope).some(([key, value]) => payload[key] != null && payload[key] !== value) ||
        (payload.returnedScheduleId != null && payload.returnedScheduleId !== scheduleId) ||
        payload.restrictedSchedule === true || payload.platformRestricted === true) {
      throw new Error("Authorized attachment details unavailable");
    }

    // The private backend can return normalized items or the original
    // schedule data. Never accept a different lecture's nested attachments.
    const detail = payload.data;
    const scopedDetail = detail && detail._id === scheduleId &&
      detail.batchId === batchId && detail.batchSubjectId === subjectId &&
      detail.authorized !== false && detail.entitled !== false &&
      detail.metadataOnly !== true && detail.restrictedSchedule !== true && detail.platformRestricted !== true;
    const scopedEnvelope = Object.entries(scope).every(([key, value]) => payload[key] === value);
    if (!scopedDetail && !scopedEnvelope) throw new Error("Attachment response scope is unverified");
    if (detail && (detail.authorized === false || detail.entitled === false || detail.metadataOnly === true ||
        detail.restrictedSchedule === true || detail.platformRestricted === true)) throw new Error("Attachment access denied");
    const rows: any[] = scopedEnvelope && Array.isArray(payload.items) ? [...payload.items] : [];
    if (scopedDetail) {
      const context = {
        chapterId: detail.chapterId,
        batchSubjectId: detail.batchSubjectId,
        subjectId: detail.subject?._id,
      };
      const authorized = payload.authorized === true || payload.entitled === true ||
        detail.authorized === true || detail.entitled === true;
      for (const homework of Array.isArray(detail.homeworkIds) ? detail.homeworkIds : []) {
        if (!homework || typeof homework !== "object" ||
            (homework.batchSubjectId && homework.batchSubjectId !== subjectId) ||
            homework.status !== "Active" || homework.authorized === false ||
            homework.entitled === false || homework.metadataOnly === true || homework.available === false ||
            homework.restricted === true || homework.platformRestricted === true) continue;
        const actions = Array.isArray(homework.actions) ? homework.actions : [];
        const canOpen = actions.includes("Open") && actions.includes("Download");
        for (const file of Array.isArray(homework.attachmentIds) ? homework.attachmentIds : []) {
          if (!file || file.status !== "Active" || file.authorized === false || file.entitled === false ||
              file.metadataOnly === true || file.available === false || file.restricted === true || file.platformRestricted === true) continue;
          const base = first(file.baseUrl);
          const key = first(file.key);
          let url = "";
          if (base && key && !/^[a-z]+:/i.test(key) && !key.startsWith("//")) {
            try {
              const parsed = new URL(key, base.endsWith("/") ? base : base + "/");
              if (parsed.protocol === "https:" && parsed.hostname === "static.pw.live" &&
                  !parsed.username && !parsed.password && /\.pdf$/i.test(parsed.pathname)) url = parsed.href;
            } catch {}
          }
          rows.push({
            ...context,
            kind: detail.isDPPNotes === true || homework.isDPPNotes === true ? "dpp_pdf" : "note",
            title: first(file.name, homework.topic, homework.note, detail.topic),
            url, authorized: canOpen && (authorized || homework.authorized === true || homework.entitled === true),
          });
        }
      }
      // Only explicit quiz identifiers and an actual access grant are used;
      // the schedule ID and content ID are not interchangeable.
      for (const exercise of [...(Array.isArray(detail.exerciseIds) ? detail.exerciseIds : []),
        ...(Array.isArray(detail.exercises) ? detail.exercises : [])]) {
        if (!exercise || typeof exercise !== "object" || exercise.authorized === false || exercise.entitled === false) continue;
        const quiz = exercise.dppQuizDetails || exercise;
        rows.push({
          ...context, kind: "dpp_test",
          title: first(quiz.test?.name, quiz.title, quiz.topic, detail.topic),
          testId: [quiz.test?._id, quiz.testId, quiz.dppTestId].find(id),
          dppId: [quiz.contentId, quiz.dppId, quiz.exerciseId].find(id),
          totalQuestions: quiz.test?.totalQuestions,
          totalMarks: quiz.test?.totalMarks,
          durationMinutes: quiz.test?.maxDuration,
          authorized: authorized || exercise.authorized === true || exercise.entitled === true,
        });
      }
    }
    type AttachmentRow = { kind: string; title: string; url?: string; testId?: string; dppId?: string; chapterId?: string; batchSubjectId?: string; sourceSubjectId?: string; totalQuestions?: number; totalMarks?: number; durationMinutes?: number };
    const items = rows.flatMap<AttachmentRow>((row: any): AttachmentRow[] => {
      const kind = String(row?.kind || row?.type || "").toLowerCase();
      const normalizedKind = kind === "notes" || kind === "class_notes" ? "note" :
        kind === "dpp_quiz" ? "dpp_test" : kind;
      if (!["note", "dpp_pdf", "dpp_test"].includes(normalizedKind) ||
          row.available === false || row.authorized === false || row.entitled === false ||
          row.metadataOnly === true || row.restricted === true || row.platformRestricted === true ||
          row.restrictedSchedule === true ||
          (row.batchId != null && row.batchId !== batchId) ||
          (row.batchSubjectId != null && row.batchSubjectId !== subjectId) ||
          (row.scheduleId != null && row.scheduleId !== scheduleId)) return [];
      // Require an explicit action grant from the authenticated backend.
      const allowed = row.authorized === true || row.entitled === true ||
        payload.authorized === true || payload.entitled === true ||
        (payload.metadataOnly === false && row.available === true);
      if (!allowed) return [];
      const title = first(row.title, row.topic, row.name) ||
        (normalizedKind === "note" ? "Class Notes" : normalizedKind === "dpp_pdf" ? "DPP PDF" : "DPP Quiz");
      const resource = {
        kind: normalizedKind, title, totalQuestions: row.totalQuestions, totalMarks: row.totalMarks,
        durationMinutes: row.durationMinutes,
        chapterId: [row.chapterId, row.tagId, row.batchTagId, row.chapter?._id, payload.chapterId].find(id),
        batchSubjectId: [row.batchSubjectId, payload.batchSubjectId, subjectId].find(id),
        sourceSubjectId: [row.subjectId, payload.sourceSubjectId].find(id),
        url: undefined as string | undefined, testId: undefined as string | undefined, dppId: undefined as string | undefined,
      };
      if (normalizedKind === "dpp_test") {
        const testId = [row.testId, row.dppTestId, row.test?._id].find(id);
        const dppId = [row.dppId, row.contentId, row.exerciseId].find(id);
        return testId && dppId ? [{ ...resource, testId, dppId }] : [];
      }
      const rawUrl = first(row.url, row.pdfUrl, row.fileUrl, row.downloadUrl);
      try {
        const url = new URL(rawUrl);
        if (url.protocol !== "https:" || url.username || url.password ||
            !["static.pw.live", "d2bps9p1kiy4ka.cloudfront.net", "api-v2.pwmax.live", "study.pwmax.live"].includes(url.hostname)) return [];
        return [{ ...resource, url: url.href }];
      } catch { return []; }
    });
    if (items.length) {
      const unresolved = (publicData?.items || []).filter((row: any) => {
        if (!row.url && !row.testId && !row.dppId) {
          // Generic placeholders are replaced once that resource category has
          // actual authorized entries. Do not display a fake duplicate.
          return !items.some((next: any) => next.kind === row.kind);
        }
        return !items.some((next: any) => next.kind === row.kind &&
          (row.url ? next.url === row.url : row.testId ? next.testId === row.testId : next.dppId === row.dppId));
      });
      const seen = new Set<string>();
      const merged = [...items, ...unresolved].filter(row => {
        const key = row.kind + "|" + (row.url || row.dppId || row.testId || row.title);
        if (seen.has(key)) return false;
        seen.add(key); return true;
      });
      return { success: true, ...scope, items: merged, count: merged.length, metadataOnly: false };
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  if (publicData) return publicData;
  throw new Error("Attachment details unavailable. Open the lecture in your authorized account.");
}

// Raw schedule responses are not an access grant: the current VPS may return
// upstream account data without the reviewed publication envelope. Recognize
// empty schedules and resource categories. Only explicitly reviewed public
// resources can become actionable; never copy private links or answer data.
function rawScheduleAttachmentMetadata(payload: any, batchId: string, subjectId: string, scheduleId: string, publicMarker: boolean) {
  const detail = payload?.data;
  // A cold Watch link can carry the source subject ID instead of the batch subject.
  const batchSubjectId = detail?.batchSubjectId;
  if (payload?.success !== true || !detail || detail._id !== scheduleId ||
      detail.batchId !== batchId || !id(batchSubjectId) ||
      (batchSubjectId !== subjectId && detail.subject?._id !== subjectId) ||
      (payload.batchId != null && payload.batchId !== batchId) ||
      (payload.subjectId != null && payload.subjectId !== subjectId && payload.subjectId !== batchSubjectId) ||
      (payload.scheduleId != null && payload.scheduleId !== scheduleId) ||
      payload.authorized === false || payload.entitled === false ||
      detail.authorized === false || detail.entitled === false ||
      detail.restrictedSchedule === true || detail.platformRestricted === true) {
    throw new Error("Attachment schedule unavailable or restricted.");
  }
  type RawKind = "note" | "dpp_pdf" | "dpp_test";
  type RawItem = {
    kind: RawKind; title: string; url?: string; testId?: string; dppId?: string;
    chapterId?: string; batchSubjectId?: string; sourceSubjectId?: string;
    totalQuestions?: number; totalMarks?: number; durationMinutes?: number;
  };
  const kinds = new Set<RawKind>();
  const publicMetadataCounts = new Map<RawKind, number>();
  const items: RawItem[] = [];
  // The raw schema can contain account-only material. Only a reviewed public
  // envelope and permitted file actions or a quiz grant can enable a link.
  const publicEnvelope = publicMarker &&
    (payload.metadataOnly === false || detail.metadataOnly === false) &&
    payload.metadataOnly !== true && detail.metadataOnly !== true;
  const denied = (row: any) => row?.authorized === false || row?.entitled === false ||
    row?.available === false || row?.metadataOnly === true || row?.restricted === true || row?.restrictContent === true ||
    row?.restrictedSchedule === true || row?.platformRestricted === true;
  const context = {
    chapterId: [detail.chapterId, detail.chapter?._id].find(id),
    batchSubjectId,
    sourceSubjectId: [detail.subject?._id, detail.subjectId].find(id),
  };
  const dpp = !denied(detail.dpp) && (!detail.dpp?.batchSubjectId || detail.dpp.batchSubjectId === batchSubjectId) &&
    (!detail.dpp?.batchId || detail.dpp.batchId === batchId) ? detail.dpp : null;
  const rows = (value: unknown): any[] => Array.isArray(value) ? value : [];
  const dppHomework = rows(dpp?.homeworkIds);
  for (const homework of [...rows(detail.homeworkIds), ...dppHomework]) {
    if (!homework || typeof homework !== "object" || homework.status !== "Active" ||
        (homework.batchSubjectId != null && homework.batchSubjectId !== batchSubjectId)) continue;
    for (const file of Array.isArray(homework.attachmentIds) ? homework.attachmentIds : []) {
      if (!file || typeof file !== "object" || file.status !== "Active") continue;
      const label = [homework.type, homework.contentType, homework.topic, homework.name, homework.note, file.name].join(" ").replace(/\bno\s+dpp\b/gi, "");
      const kind: RawKind = dppHomework.includes(homework) || detail.isDPPNotes === true || homework.isDPPNotes === true ||
        /\bdpp\b|dpp[_-]?pdf/i.test(label) ? "dpp_pdf" : "note";
      kinds.add(kind);
      if (publicMarker && (payload.metadataOnly === true || detail.metadataOnly === true) &&
          !denied(homework) && file.authorized !== false && file.entitled !== false &&
          file.restricted !== true && file.platformRestricted !== true) {
        publicMetadataCounts.set(kind, (publicMetadataCounts.get(kind) || 0) + 1);
      }
      if (!publicEnvelope || denied(detail) || denied(payload) || denied(homework) || denied(file)) continue;
      // Legacy active documents advertise permitted actions on the parent homework.
      // An explicit denial always wins over those actions.
      const legacyDocument = file.available == null && (file.type === "document" || file.type === "ADMIN") &&
        homework.batchSubjectId === batchSubjectId && file.baseUrl && file.key;
      if (file.available !== true && !legacyDocument) continue;
      const actions = Array.isArray(homework.actions) ? homework.actions : [];
      if (!actions.includes("Open") || !actions.includes("Download")) continue;
      let candidate = file.available === true ? first(file.url, file.pdfUrl, file.fileUrl) : "";
      const base = first(file.baseUrl), key = first(file.key);
      if (!candidate && base && key && !/^[a-z]+:/i.test(key) && !key.startsWith("//")) {
        try { candidate = new URL(key, base.endsWith("/") ? base : base + "/").href; } catch {}
      }
      const action = schedulePublicAction({ kind, available: true, url: candidate });
      if (action.url) items.push({
        ...context, kind, title: first(file.name, homework.topic, homework.note) ||
          (kind === "note" ? "Class Notes" : "DPP PDF"),
        url: action.url,
      });
    }
  }
  const exercises = [...rows(detail.exerciseIds), ...rows(detail.exercises),
    ...rows(dpp?.exerciseIds), ...rows(dpp?.exercises), dpp];
  for (const exercise of exercises) {
    if (!exercise || typeof exercise !== "object") continue;
    const entries = rows(exercise.content).filter(part => part?.exerciseId && typeof part.exerciseId === "object");
    for (const part of entries.length ? entries : [null]) {
      const quiz = part?.dppQuizDetails || exercise.dppQuizDetails || exercise;
      const test = part?.exerciseId || quiz.test;
      const testId = [test?._id, quiz.testId, quiz.dppTestId].find(id);
      // Schedule Exercise._id is the content identifier. The embedded
      // exerciseId._id identifies the test; content[]._id is just the row ID.
      const scheduleExercise = exercise.type === "Exercise" && exercise.status === "Active" &&
        id(exercise._id) && id(part?.exerciseId?._id);
      const dppId = [part?.dppId, part?.contentId, quiz.contentId, quiz.dppId, quiz.exerciseId,
        exercise.dppId, exercise.contentId, scheduleExercise ? exercise._id : undefined].find(id);
      if (testId || /^(dpp_quiz|dpp_test)$/i.test(first(quiz.type, quiz.kind))) kinds.add("dpp_test");
      const chain = [exercise, part, quiz, test].filter(Boolean);
      if (!publicEnvelope || denied(payload) || denied(detail) || chain.some(denied) ||
          chain.some(row => (row.batchId != null && row.batchId !== batchId) ||
            (row.batchSubjectId != null && row.batchSubjectId !== batchSubjectId) ||
            (row.scheduleId != null && row.scheduleId !== scheduleId) ||
            (row.status && /^(inactive|deleted|disabled)$/i.test(row.status)))) continue;
      const canOpenExercise = scheduleExercise && exercise.restrictContent === false &&
        rows(exercise.actions).includes("Open");
      const canStart = canOpenExercise || chain.some(row => row.available === true || row.authorized === true ||
        row.entitled === true || rows(row.actions).includes("Start"));
      const chapterId = [quiz.chapterId, exercise.chapterId, context.chapterId].find(id);
      const sourceSubjectId = [context.sourceSubjectId, quiz.subjectId, exercise.subjectId].find(id);
      if (!canStart || !testId || !dppId || !chapterId || !sourceSubjectId) continue;
      items.push({ batchSubjectId, chapterId, sourceSubjectId, kind: "dpp_test",
        title: first(test?.name, quiz.title, exercise.title, quiz.topic) || "DPP Quiz",
        testId, dppId, totalQuestions: test?.totalQuestions,
        totalMarks: test?.totalMarks, durationMinutes: test?.maxDuration });
    }
  }
  // Unapproved rows are generic only; never turn raw account metadata into
  // executable PDF links or quiz identifiers without publication authorization.
  for (const kind of kinds) {
    if (items.some(row => row.kind === kind)) continue;
    const label = kind === "note" ? "Class Notes" : kind === "dpp_pdf" ? "DPP PDF" : "DPP Quiz";
    const count = publicMetadataCounts.get(kind) || 1;
    for (let index = 0; index < count; index++) {
      items.push({ kind, title: label + (count > 1 ? " " + (index + 1) : "") + " — authorized access required" });
    }
  }
  const seen = new Set<string>();
  const unique = items.filter(row => {
    const key = row.kind + "|" + (row.url || row.dppId || row.title);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { success: true, batchId, subjectId, scheduleId, items: unique, count: unique.length,
    metadataOnly: !unique.some(row => row.url || (row.testId && row.dppId)) };
}

async function readAttachmentMetadata(batchId: string, subjectId: string, scheduleId: string, signal: AbortSignal | undefined, useSchedulePolicy: boolean, allowRawSchedule = false) {
  if (![batchId, subjectId, scheduleId].every(id)) throw new Error("Attachment IDs unavailable");
  const target = new URL(`/v1/batches/${batchId}/subject/${subjectId}/schedule/${scheduleId}/schedule-details`, STUDY_METADATA_ORIGIN);
  target.search = new URLSearchParams({ batchId, subjectId, scheduleId }).toString();
  const headers = new Headers({ accept: "application/json" });
  // The server-side Watch download runs on the Study origin. Match the
  // Study proxy's public metadata request without forwarding user headers.
  if (typeof window === "undefined") {
    headers.set("origin", "https://study.pwmax.live");
    headers.set("referer", "https://study.pwmax.live/watch");
  }
  const response = await fetch(target.href, {
    // Workers support manual redirects. Reject 3xx below instead of
    // following an unreviewed location, including on the server.
    credentials: "omit", redirect: typeof window === "undefined" ? "manual" : "error", signal, headers,
  });
  let payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success !== true) {
    throw Object.assign(new Error("Attachment metadata unavailable"), { status: response.status });
  }
  const publicMarker = response.headers.get("X-PWMAX-Public-Metadata") === "1";
  if (allowRawSchedule && !Array.isArray(payload.items) && payload.data) {
    const detail = payload.data;
    // A nested reviewed envelope is also accepted, but only with the same
    // explicit public grant and exact schedule scope as the normalized format.
    if (publicMarker && Array.isArray(detail.items) && detail._id === scheduleId &&
        detail.batchId === batchId && detail.batchSubjectId === subjectId &&
        (payload.batchId == null || payload.batchId === batchId) &&
        (payload.subjectId == null || payload.subjectId === subjectId) &&
        (payload.scheduleId == null || payload.scheduleId === scheduleId) &&
        payload.authorized !== false && payload.entitled !== false &&
        detail.authorized !== false && detail.entitled !== false &&
        detail.restrictedSchedule !== true && detail.platformRestricted !== true) {
      payload = { ...payload, batchId, subjectId, scheduleId, items: detail.items,
        metadataOnly: payload.metadataOnly === true || detail.metadataOnly === true
          ? true : payload.metadataOnly === false || detail.metadataOnly === false ? false : true,
        chapterId: detail.chapterId, batchSubjectId: detail.batchSubjectId,
        sourceSubjectId: detail.subject?._id };
    } else {
      return rawScheduleAttachmentMetadata(payload, batchId, subjectId, scheduleId, publicMarker);
    }
  }
  if (!publicMarker || payload.batchId !== batchId ||
    payload.subjectId !== subjectId || payload.scheduleId !== scheduleId ||
    payload.authorized === false || payload.entitled === false ||
    !Array.isArray(payload.items)) throw new Error("Attachment metadata unavailable");
  // Batch Details retains exact-resource review. The Study schedule relies on
  // the VPS's explicit public-resource authorization contract.
  const items = payload.items.filter((row: any) => ["note","dpp_test","dpp_pdf"].includes(row?.kind) &&
      row.available !== false && row.authorized !== false && row.entitled !== false)
    .map((row: any) => ({
      kind: row.kind, title: typeof row.title === "string" ? row.title : "",
      totalQuestions: row.totalQuestions, totalMarks: row.totalMarks,
      durationMinutes: row.durationMinutes,
      chapterId: [row.chapterId, row.tagId, row.batchTagId, payload.chapterId].find(id),
      batchSubjectId: [row.batchSubjectId, payload.batchSubjectId, subjectId].find(id),
      sourceSubjectId: [row.subjectId, payload.sourceSubjectId].find(id),
      ...(payload.metadataOnly === false && row.metadataOnly !== true
        ? (useSchedulePolicy ? schedulePublicAction(row) : approvedPublicAction(row, batchId, subjectId, scheduleId))
        : {}),
    }));
  return { success: true, batchId, subjectId, scheduleId, items, count: items.length,
    metadataOnly: !items.some((row: any) => row.url || row.testId) };
}
