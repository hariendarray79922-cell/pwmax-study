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

export function readStudyScheduleAttachmentMetadata(batchId: string, subjectId: string, scheduleId: string, signal?: AbortSignal) {
  return readAttachmentMetadata(batchId, subjectId, scheduleId, signal, true);
}

async function readAttachmentMetadata(batchId: string, subjectId: string, scheduleId: string, signal: AbortSignal | undefined, useSchedulePolicy: boolean) {
  if (![batchId, subjectId, scheduleId].every(id)) throw new Error("Attachment IDs unavailable");
  const target = new URL(`/v1/batches/${batchId}/subject/${subjectId}/schedule/${scheduleId}/schedule-details`, STUDY_METADATA_ORIGIN);
  target.search = new URLSearchParams({ batchId, subjectId, scheduleId }).toString();
  const response = await fetch(target.href, {
    credentials: "omit", redirect: "error", cache: "default", signal,
    headers: { accept: "application/json" },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || response.headers.get("X-PWMAX-Public-Metadata") !== "1" ||
    payload?.success !== true || payload.batchId !== batchId ||
    payload.subjectId !== subjectId || payload.scheduleId !== scheduleId ||
    !Array.isArray(payload.items)) throw new Error("Attachment metadata unavailable");
  // Batch Details retains exact-resource review. The Study schedule relies on
  // the VPS's explicit public-resource authorization contract.
  const items = payload.items.filter((row: any) => ["note","dpp_test","dpp_pdf"].includes(row?.kind) && row.available !== false)
    .map((row: any) => ({
      kind: row.kind, title: typeof row.title === "string" ? row.title : "",
      totalQuestions: row.totalQuestions, totalMarks: row.totalMarks,
      durationMinutes: row.durationMinutes,
      ...(payload.metadataOnly === false
        ? (useSchedulePolicy ? schedulePublicAction(row) : approvedPublicAction(row, batchId, subjectId, scheduleId))
        : {}),
    }));
  return { success: true, batchId, subjectId, scheduleId, items, count: items.length,
    metadataOnly: !items.some((row: any) => row.url || row.testId) };
}
