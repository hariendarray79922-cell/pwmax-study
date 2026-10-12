import { tryPublicBatchSubjectsPilot } from "./public-subjects-pilot";
import { tryPublicTopicsPilot } from "./public-topics-pilot";
import { tryPublicBatchTestsR2 } from "./public-test-list-r2";

export const TRACKER_API = "https://api.pwmax.live";
export const TRACKER_SNAPSHOT_PREFIX = "pwmax:tracker360:snapshot:v3:";
export const TRACKER_PLAN_PREFIX = "pwmax:tracker360:plan:v3:";
export const TRACKER_PROFILE_SYNC_KEY = "pwmax:tracker360:profile-sync:v3";
export const TRACKER_WORKSPACE_KEY = "pwmax:tracker360:workspace:v4";

export type TrackerBatch = {
  id?: string;
  _id?: string;
  batchId?: string;
  batch_id?: string;
  scheduleBatchId?: string;
  externalId?: string;
  name?: string;
  title?: string;
  batchName?: string;
  batch_name?: string;
  subtitle?: string;
  description?: string;
  exam?: string;
  category?: string;
  language?: string;
  image?: unknown;
  imageUrl?: unknown;
  image_url?: unknown;
  thumbnail?: unknown;
  thumbnailUrl?: unknown;
  banner?: unknown;
  bannerUrl?: unknown;
};

export type TrackerLecture = {
  id: string;
  title: string;
  teacher: string;
  durationMinutes: number;
};

export type TrackerChapter = {
  id: string;
  title: string;
  lectureTotal: number;
  lectureMinutes: number;
  dppTotal: number;
  teachers: string[];
  lectures: TrackerLecture[];
};

export type TrackerSubject = {
  id: string;
  name: string;
  slug: string;
  teachers: string[];
  chapters: TrackerChapter[];
};

export type TrackerSnapshot = {
  v: 3;
  batchId: string;
  batchName: string;
  syncedAt: number;
  subjects: TrackerSubject[];
  testsTotal: number;
  testsLoaded: boolean;
  totalLectures: number;
  totalLectureMinutes: number;
  totalDpp: number;
  totalChapters: number;
};

export type TrackerPlan = {
  v: 3;
  batchId: string;
  batchName: string;
  startedAt: string;
  planDays: 90 | 120;
  style: "rotation" | "focus";
  playbackSpeed: number;
  dailyCeilingMinutes: number;
  selectedSubjects: string[];
  teacherBySubject: Record<string, string>;
  chaptersBySubject: Record<string, string[]>;
  completedIds: string[];
  completedAt: Record<string, number>;
  lastOpenedDay?: string;
};

export type TrackerSyncProgress = {
  done: number;
  total: number;
  label: string;
};

export function firstTrackerText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function objectImage(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object") return "";
  const item = value as Record<string, unknown>;
  return firstTrackerText(
    item.url,
    item.imageUrl,
    item.image_url,
    item.secureUrl,
    item.fileUrl,
    item.src,
  );
}

export function trackerBatchId(batch: TrackerBatch) {
  return firstTrackerText(
    batch.scheduleBatchId,
    batch.batchId,
    batch.batch_id,
    batch.externalId,
    batch.id,
    batch._id,
  );
}

export function trackerBatchName(batch: TrackerBatch) {
  return firstTrackerText(batch.name, batch.title, batch.batchName, batch.batch_name) || "Enrolled Batch";
}

export function trackerBatchSubtitle(batch: TrackerBatch) {
  return firstTrackerText(batch.subtitle, batch.exam, batch.category, batch.description, batch.language) || "PW MAX enrolled batch";
}

export function trackerBatchImage(batch: TrackerBatch) {
  for (const value of [
    batch.image_url,
    batch.imageUrl,
    batch.image,
    batch.thumbnailUrl,
    batch.thumbnail,
    batch.bannerUrl,
    batch.banner,
  ]) {
    const image = objectImage(value);
    if (image) return image;
  }
  return "";
}

function uniqueBatches(items: TrackerBatch[]) {
  const seen = new Set<string>();
  return items.filter((batch) => {
    const id = trackerBatchId(batch);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function parseStoredBatches(raw: string | null): TrackerBatch[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (typeof item === "string") return { id: item, batchId: item, name: "Enrolled Batch" } as TrackerBatch;
        return item && typeof item === "object" ? item as TrackerBatch : null;
      })
      .filter((item): item is TrackerBatch => Boolean(item && trackerBatchId(item)));
  } catch {
    return [];
  }
}

export function readTrackerEnrolledBatches(): TrackerBatch[] {
  if (typeof window === "undefined") return [];
  for (const key of ["pwmax:enrolled-batches", "enrolled_batches", "pwmax_enrolled_batches"]) {
    const rows = parseStoredBatches(localStorage.getItem(key));
    if (rows.length) return uniqueBatches(rows);
  }
  try {
    const ids = JSON.parse(localStorage.getItem("pwmax:enrolled-batch-ids") || "[]");
    if (Array.isArray(ids)) {
      return uniqueBatches(ids.map((id) => ({ id: String(id), batchId: String(id), name: "Enrolled Batch" })));
    }
  } catch {}
  return [];
}

export function trackerToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function trackerIndiaHour() {
  return Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(new Date())) || 0;
}

export function trackerAddDays(day: string, amount: number) {
  const date = new Date(`${day}T06:30:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function trackerDurationMinutes(value: unknown) {
  if (value == null || value === "") return 0;
  if (typeof value === "string" && value.includes(":")) {
    const parts = value.split(":").map(Number);
    if (parts.some(Number.isNaN)) return 0;
    if (parts.length === 3) return Math.max(0, parts[0] * 60 + parts[1] + parts[2] / 60);
    if (parts.length === 2) return Math.max(0, parts[0] + parts[1] / 60);
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  if (number > 1000) return number / 60;
  if (number <= 240) return number;
  return 0;
}

function extractArray(payload: any, keys: string[] = []) {
  if (Array.isArray(payload)) return payload;
  for (const candidate of [
    ...keys.map((key) => payload?.[key]),
    payload?.items,
    payload?.data,
    payload?.results,
    payload?.data?.items,
    payload?.data?.data,
    payload?.data?.results,
  ]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

// Tracker scans shared public metadata, not private student state. Use the
// same answer-free, schema-verified R2 snapshots as the Study pages. A missing
// or incomplete R2 object falls back to the existing API, never an empty list.
async function trackerPublicSnapshot(path: string, signal?: AbortSignal): Promise<any | null> {
  if (signal?.aborted) return null;
  const url = new URL(path, "https://pwmax.invalid");
  const batchId = url.searchParams.get("batchId") || "";
  if (!/^[a-f0-9]{24}$/.test(batchId)) return null;
  if (url.pathname === "/api/batch-subjects") {
    return tryPublicBatchSubjectsPilot(batchId, signal);
  }
  if (url.pathname === "/api/subject-topics") {
    return tryPublicTopicsPilot(path, signal);
  }
  if (url.pathname === "/api/batch-tests") {
    return tryPublicBatchTestsR2(batchId, signal);
  }
  // /api/topic-contents contains lecture URLs and potentially protected data.
  // Do NOT republish it to public R2, even to save Worker requests.
  return null;
}

async function getJson(path: string, signal?: AbortSignal) {
  const publicSnapshot = await trackerPublicSnapshot(path, signal);
  if (publicSnapshot) return publicSnapshot;
  const response = await fetch(`${TRACKER_API}${path}`, {
    credentials: "omit",
    cache: "no-cache",
    headers: { accept: "application/json" },
    signal,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(firstTrackerText(payload?.message, payload?.error, `HTTP ${response.status}`));
  return payload;
}

function subjectId(raw: any) {
  return firstTrackerText(raw?.batchSubjectId, raw?.subjectId, raw?._id, raw?.id, raw?.slug);
}

function subjectName(raw: any, index: number) {
  return firstTrackerText(raw?.name, raw?.subject, raw?.title, raw?.subjectName, raw?.displayName, `Subject ${index + 1}`);
}

function subjectSlug(raw: any) {
  return firstTrackerText(raw?.slug, raw?.subjectSlug, raw?.subject_slug, subjectId(raw));
}

function rawTeacherNames(raw: any) {
  const out = new Set<string>();
  const add = (value: any) => {
    if (Array.isArray(value)) return value.forEach(add);
    if (value && typeof value === "object") {
      const name = firstTrackerText(value?.name, value?.teacherName, value?.facultyName, value?.displayName);
      if (name) out.add(name);
      return;
    }
    const name = firstTrackerText(value);
    if (name && !/^[a-f0-9]{18,32}$/i.test(name)) out.add(name);
  };
  add(raw?.teachers);
  add(raw?.faculties);
  add(raw?.faculty);
  return [...out];
}

function topicId(raw: any, index: number) {
  return firstTrackerText(raw?._id, raw?.id, raw?.tagId, raw?.topicId, raw?.chapterId, raw?.slug, `topic-${index + 1}`);
}

function topicName(raw: any, index: number) {
  return firstTrackerText(
    raw?.name,
    raw?.title,
    raw?.topic,
    raw?.tagName,
    raw?.topicName,
    raw?.chapterName,
    raw?.displayName,
    raw?.label,
    `Chapter ${index + 1}`,
  );
}

function numericCount(value: any) {
  if (Array.isArray(value)) return value.length;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.floor(value);
  if (typeof value === "string" && /^\s*\d+(?:\.\d+)?\s*$/.test(value)) return Math.max(0, Math.floor(Number(value)));
  if (value && typeof value === "object") {
    return numericCount(value.count ?? value.total ?? value.value ?? value.length);
  }
  return 0;
}

function topicDppTotal(raw: any) {
  let best = 0;
  const seen = new Set<any>();
  const walk = (value: any, depth = 0) => {
    if (value == null || depth > 6) return;
    if (Array.isArray(value)) {
      let rows = 0;
      for (const item of value) {
        const kind = String(item?.contentType ?? item?.type ?? item?.content_type ?? item?.category ?? "").toLowerCase();
        if (/dpp|exercise|quiz/.test(kind)) rows += 1;
        walk(item, depth + 1);
      }
      best = Math.max(best, rows);
      return;
    }
    if (typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]+/g, "");
      if (/duration|time|timestamp|date/.test(normalized)) {
        if (child && typeof child === "object") walk(child, depth + 1);
        continue;
      }
      if (/(dpp|exercise|quiz)/.test(normalized) && !/(done|complete|watched|attempted|progress)/.test(normalized)) {
        best = Math.max(best, numericCount(child));
      }
      if (child && typeof child === "object") walk(child, depth + 1);
    }
  };
  walk(raw);
  for (const source of [raw, raw?.counts, raw?.stats, raw?.statistics, raw?.contentCounts, raw?.meta].filter(Boolean)) {
    best = Math.max(
      best,
      numericCount(source?.dppCount),
      numericCount(source?.dppsCount),
      numericCount(source?.dppTotal),
      numericCount(source?.totalDpp),
      numericCount(source?.totalDPP),
      numericCount(source?.totalDpps),
      numericCount(source?.exerciseCount),
      numericCount(source?.exercisesCount),
      numericCount(source?.totalExercises),
    );
  }
  return best;
}

async function allTopics(batchId: string, rawSubject: any, signal?: AbortSignal) {
  const output: any[] = [];
  for (let page = 1; page <= 4; page += 1) {
    const query = new URLSearchParams({
      batchId,
      batchSubjectId: subjectId(rawSubject),
      subjectId: subjectId(rawSubject),
      batchTagType: "UNITS",
      page: String(page),
      limit: "100",
    });
    const payload = await getJson(`/api/subject-topics?${query.toString()}`, signal);
    const rows = extractArray(payload, ["topics", "chapters"]);
    output.push(...rows);
    const next = payload?.nextPage ?? payload?.pagination?.nextPage ?? payload?.data?.nextPage;
    if (!next && rows.length < 100) break;
  }
  return output;
}

async function lecturesFor(batchId: string, rawSubject: any, rawTopic: any, signal?: AbortSignal) {
  const output: any[] = [];
  for (let page = 1; page <= 6; page += 1) {
    const query = new URLSearchParams({
      batchId,
      batchSubjectId: subjectId(rawSubject),
      subjectId: subjectId(rawSubject),
      tagId: topicId(rawTopic, 0),
      topicId: topicId(rawTopic, 0),
      contentType: "LECTURES",
      page: String(page),
      limit: "50",
    });
    const payload = await getJson(`/api/topic-contents?${query.toString()}`, signal);
    const rows = extractArray(payload, ["lectures", "content"]);
    output.push(...rows);
    const next = payload?.nextPage ?? payload?.pagination?.nextPage ?? payload?.data?.nextPage;
    if (!next && rows.length < 50) break;
  }
  return output;
}

async function pool<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>, progress?: (done: number) => void) {
  const results = new Array<R>(items.length);
  let cursor = 0;
  let done = 0;
  async function run() {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
      done += 1;
      progress?.(done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, run));
  return results;
}

export async function syncTrackerSnapshot(
  batch: TrackerBatch,
  onProgress?: (progress: TrackerSyncProgress) => void,
  signal?: AbortSignal,
): Promise<TrackerSnapshot> {
  const batchId = trackerBatchId(batch);
  if (!batchId) throw new Error("Batch ID missing");

  onProgress?.({ done: 0, total: 1, label: "Loading batch subjects…" });
  const [subjectsPayload, testsResult] = await Promise.all([
    getJson(`/api/batch-subjects?batchId=${encodeURIComponent(batchId)}`, signal),
    getJson(`/api/batch-tests?batchId=${encodeURIComponent(batchId)}`, signal)
      .then((payload) => ({ ok: true, payload }))
      .catch(() => ({ ok: false, payload: null })),
  ]);

  const rawSubjects = extractArray(subjectsPayload, ["subjects"]);
  const subjectTopics = await pool(
    rawSubjects,
    3,
    async (rawSubject) => ({ rawSubject, topics: await allTopics(batchId, rawSubject, signal) }),
    (done) => onProgress?.({ done, total: Math.max(1, rawSubjects.length), label: `Loading chapters ${done}/${rawSubjects.length}` }),
  );

  const jobs = subjectTopics.flatMap(({ rawSubject, topics }) =>
    topics.map((rawTopic: any, topicIndex: number) => ({ rawSubject, rawTopic, topicIndex }))
  );

  const chapterRows = await pool(
    jobs,
    4,
    async ({ rawSubject, rawTopic, topicIndex }) => {
      const lectureRows = await lecturesFor(batchId, rawSubject, rawTopic, signal);
      const teachers = new Set<string>();
      const lectures: TrackerLecture[] = lectureRows.map((lecture: any, lectureIndex: number) => {
        const teacher = firstTrackerText(
          lecture?.teacherName,
          lecture?.facultyName,
          lecture?.teacher?.name,
          lecture?.faculty?.name,
          lecture?.raw?.teacherName,
        );
        if (teacher) teachers.add(teacher);
        const durationMinutes = trackerDurationMinutes(
          lecture?.duration ??
          lecture?.videoDuration ??
          lecture?.durationInSeconds ??
          lecture?.durationSeconds ??
          lecture?.raw?.duration
        );
        return {
          id: firstTrackerText(
            lecture?.childId,
            lecture?.scheduleId,
            lecture?.batchScheduleId,
            lecture?._id,
            lecture?.id,
            lecture?.videoId,
            `${topicId(rawTopic, topicIndex)}:lecture:${lectureIndex + 1}`,
          ),
          title: firstTrackerText(lecture?.title, lecture?.topic, lecture?.name, `Lecture ${lectureIndex + 1}`),
          teacher,
          durationMinutes,
        };
      });

      return {
        subjectId: subjectId(rawSubject),
        chapter: {
          id: topicId(rawTopic, topicIndex),
          title: topicName(rawTopic, topicIndex),
          lectureTotal: lectures.length,
          lectureMinutes: lectures.reduce((sum, lecture) => sum + lecture.durationMinutes, 0),
          dppTotal: topicDppTotal(rawTopic),
          teachers: [...teachers],
          lectures,
        } satisfies TrackerChapter,
      };
    },
    (done) => onProgress?.({ done, total: Math.max(1, jobs.length), label: `Counting lectures ${done}/${jobs.length}` }),
  );

  const chaptersBySubject = new Map<string, TrackerChapter[]>();
  for (const row of chapterRows) {
    const list = chaptersBySubject.get(row.subjectId) || [];
    list.push(row.chapter);
    chaptersBySubject.set(row.subjectId, list);
  }

  const subjects: TrackerSubject[] = rawSubjects.map((rawSubject: any, index: number) => {
    const id = subjectId(rawSubject) || `subject-${index + 1}`;
    const chapters = chaptersBySubject.get(id) || [];
    const teacherSet = new Set<string>(rawTeacherNames(rawSubject));
    for (const chapter of chapters) for (const teacher of chapter.teachers) teacherSet.add(teacher);
    return {
      id,
      name: subjectName(rawSubject, index),
      slug: subjectSlug(rawSubject),
      teachers: [...teacherSet],
      chapters,
    };
  });

  const tests = testsResult.ok ? extractArray(testsResult.payload, ["tests"]) : [];
  const explicitTestTotal = Number(
    testsResult.ok
      ? testsResult.payload?.total ??
        testsResult.payload?.pagination?.total ??
        testsResult.payload?.data?.total ??
        tests.length
      : 0
  );
  const snapshot: TrackerSnapshot = {
    v: 3,
    batchId,
    batchName: trackerBatchName(batch),
    syncedAt: Date.now(),
    subjects,
    testsTotal: Number.isFinite(explicitTestTotal) && explicitTestTotal >= 0 ? Math.floor(explicitTestTotal) : tests.length,
    testsLoaded: testsResult.ok,
    totalLectures: subjects.reduce((sum, subject) => sum + subject.chapters.reduce((value, chapter) => value + chapter.lectureTotal, 0), 0),
    totalLectureMinutes: subjects.reduce((sum, subject) => sum + subject.chapters.reduce((value, chapter) => value + chapter.lectureMinutes, 0), 0),
    totalDpp: subjects.reduce((sum, subject) => sum + subject.chapters.reduce((value, chapter) => value + chapter.dppTotal, 0), 0),
    totalChapters: subjects.reduce((sum, subject) => sum + subject.chapters.length, 0),
  };

  try {
    localStorage.setItem(`${TRACKER_SNAPSHOT_PREFIX}${batchId}`, JSON.stringify(snapshot));
  } catch {}
  onProgress?.({ done: 1, total: 1, label: "Tracker content ready" });
  return snapshot;
}

export function readTrackerSnapshot(batchId: string): TrackerSnapshot | null {
  if (typeof window === "undefined" || !batchId) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(`${TRACKER_SNAPSHOT_PREFIX}${batchId}`) || "null");
    return parsed?.v === 3 && parsed?.batchId ? parsed as TrackerSnapshot : null;
  } catch {
    return null;
  }
}

export function writeTrackerPlan(plan: TrackerPlan) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(`${TRACKER_PLAN_PREFIX}${plan.batchId}`, JSON.stringify(plan)); } catch {}
}

export function readTrackerPlan(batchId: string): TrackerPlan | null {
  if (typeof window === "undefined" || !batchId) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(`${TRACKER_PLAN_PREFIX}${batchId}`) || "null");
    return parsed?.v === 3 && parsed?.batchId ? parsed as TrackerPlan : null;
  } catch {
    return null;
  }
}

export function trackerSelectedSummary(snapshot: TrackerSnapshot, plan: TrackerPlan) {
  const selectedSubjects = snapshot.subjects.filter((subject) => plan.selectedSubjects.includes(subject.id));
  let chapters = 0;
  let lectures = 0;
  let detectedLectureMinutes = 0;
  let unknownDurationLectures = 0;
  let dpp = 0;

  for (const subject of selectedSubjects) {
    const selectedChapterIds = new Set(plan.chaptersBySubject[subject.id] || []);
    const selectedChapters = subject.chapters.filter((chapter) => selectedChapterIds.has(chapter.id));
    const selectedTeacher = plan.teacherBySubject[subject.id] || "";
    const teacherHasMatches = Boolean(
      selectedTeacher &&
      selectedChapters.some((chapter) => chapter.lectures.some((lecture) => lecture.teacher === selectedTeacher))
    );

    chapters += selectedChapters.length;
    for (const chapter of selectedChapters) {
      const rows = teacherHasMatches && selectedTeacher
        ? chapter.lectures.filter((lecture) => lecture.teacher === selectedTeacher)
        : chapter.lectures;
      lectures += rows.length;
      detectedLectureMinutes += rows.reduce((sum, lecture) => sum + lecture.durationMinutes, 0);
      unknownDurationLectures += rows.filter((lecture) => !lecture.durationMinutes).length;
      dpp += chapter.dppTotal;
    }
  }

  const adjustedDetectedMinutes = detectedLectureMinutes / Math.max(0.5, plan.playbackSpeed || 1);
  const estimatedUnknownMinutes = unknownDurationLectures * (90 / Math.max(0.5, plan.playbackSpeed || 1));
  const dppMinutes = dpp * 25;
  const totalPlanningMinutes = adjustedDetectedMinutes + estimatedUnknownMinutes + dppMinutes;
  const recommendedPerDay = Math.max(30, Math.ceil(totalPlanningMinutes / Math.max(1, plan.planDays) / 30) * 30);

  return {
    subjects: selectedSubjects.length,
    chapters,
    lectures,
    detectedLectureMinutes,
    unknownDurationLectures,
    adjustedDetectedMinutes,
    dpp,
    tests: snapshot.testsTotal,
    testsLoaded: snapshot.testsLoaded,
    totalPlanningMinutes,
    recommendedPerDay,
    lecturesPerDay: lectures ? Math.max(1, Math.ceil(lectures / plan.planDays)) : 0,
    dppPerDay: dpp ? Math.max(1, Math.ceil(dpp / plan.planDays)) : 0,
  };
}

export type DerivedTrackerItem = {
  id: string;
  kind: "lecture" | "dpp";
  batchId: string;
  childId: string;
  subjectId: string;
  subjectName: string;
  chapterId: string;
  chapterName: string;
  title: string;
  teacher: string;
  minutes: number;
};

export function trackerSelectedItems(snapshot: TrackerSnapshot, plan: TrackerPlan) {
  const queues = new Map<string, DerivedTrackerItem[]>();
  for (const subject of snapshot.subjects.filter((row) => plan.selectedSubjects.includes(row.id))) {
    const chapterIds = new Set(plan.chaptersBySubject[subject.id] || []);
    const chapters = subject.chapters.filter((chapter) => chapterIds.has(chapter.id));
    const teacher = plan.teacherBySubject[subject.id] || "";
    const teacherHasMatches = Boolean(teacher && chapters.some((chapter) => chapter.lectures.some((lecture) => lecture.teacher === teacher)));
    const items: DerivedTrackerItem[] = [];
    for (const chapter of chapters) {
      const lectures = teacherHasMatches && teacher
        ? chapter.lectures.filter((lecture) => lecture.teacher === teacher)
        : chapter.lectures;
      for (const lecture of lectures) {
        items.push({
          id: `lec:${snapshot.batchId}:${subject.id}:${chapter.id}:${lecture.id}`,
          kind: "lecture",
          batchId: snapshot.batchId,
          childId: lecture.id,
          subjectId: subject.id,
          subjectName: subject.name,
          chapterId: chapter.id,
          chapterName: chapter.title,
          title: lecture.title,
          teacher: lecture.teacher || teacher,
          minutes: Math.max(20, Math.round((lecture.durationMinutes || 90) / Math.max(0.5, plan.playbackSpeed || 1))),
        });
      }
      for (let index = 0; index < chapter.dppTotal; index += 1) {
        items.push({
          id: `dpp:${snapshot.batchId}:${subject.id}:${chapter.id}:${index + 1}`,
          kind: "dpp",
          batchId: snapshot.batchId,
          childId: "",
          subjectId: subject.id,
          subjectName: subject.name,
          chapterId: chapter.id,
          chapterName: chapter.title,
          title: `${chapter.title} · DPP ${index + 1}`,
          teacher,
          minutes: 25,
        });
      }
    }
    queues.set(subject.id, items);
  }

  if (plan.style === "focus") {
    return plan.selectedSubjects.flatMap((subjectId) => queues.get(subjectId) || []);
  }

  const output: DerivedTrackerItem[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const subjectId of plan.selectedSubjects) {
      const queue = queues.get(subjectId);
      if (queue?.length) {
        output.push(queue.shift()!);
        added = true;
      }
    }
  }
  return output;
}

export function trackerDayItems(snapshot: TrackerSnapshot, plan: TrackerPlan, day: string) {
  const all = trackerSelectedItems(snapshot, plan);
  const dayIndex = Math.max(0, Math.floor((new Date(`${day}T12:00:00`).getTime() - new Date(`${plan.startedAt}T12:00:00`).getTime()) / 86400000));
  if (dayIndex >= plan.planDays) return [];

  const budget = Math.max(30, Number(plan.dailyCeilingMinutes) || 360);
  let currentDay = 0;
  let usedToday = 0;
  const selected: DerivedTrackerItem[] = [];

  for (const item of all) {
    if (currentDay > dayIndex) break;

    // A goal always belongs to exactly one day. If the next goal would exceed
    // the daily ceiling and the day already has work, move it to tomorrow.
    if (usedToday > 0 && usedToday + item.minutes > budget) {
      currentDay += 1;
      usedToday = 0;
      if (currentDay > dayIndex) break;
    }

    if (currentDay === dayIndex) selected.push(item);
    usedToday += item.minutes;

    // A single long lecture may itself cross the ceiling; keep it intact and
    // start the next goal on the following day instead of duplicating it.
    if (usedToday >= budget) {
      currentDay += 1;
      usedToday = 0;
    }
  }

  return selected;
}

export function trackerBacklogItems(snapshot: TrackerSnapshot, plan: TrackerPlan, today = trackerToday()) {
  const start = new Date(`${plan.startedAt}T12:00:00`).getTime();
  const end = new Date(`${today}T12:00:00`).getTime();
  const elapsed = Math.max(0, Math.floor((end - start) / 86400000));
  const completed = new Set(plan.completedIds);
  const output: Array<DerivedTrackerItem & { day: string }> = [];
  for (let index = 0; index < Math.min(elapsed, plan.planDays); index += 1) {
    const day = trackerAddDays(plan.startedAt, index);
    for (const item of trackerDayItems(snapshot, plan, day)) {
      if (!completed.has(item.id)) output.push({ ...item, day });
    }
  }
  return output;
}

function compactPlanForProfile(plan: TrackerPlan) {
  return {
    v: 3,
    batchId: plan.batchId,
    batchName: plan.batchName.slice(0, 120),
    startedAt: plan.startedAt,
    planDays: plan.planDays,
    style: plan.style,
    playbackSpeed: plan.playbackSpeed,
    dailyCeilingMinutes: plan.dailyCeilingMinutes,
    selectedSubjects: plan.selectedSubjects.slice(0, 12),
    teacherBySubject: Object.fromEntries(Object.entries(plan.teacherBySubject).slice(0, 12).map(([key, value]) => [key.slice(0, 80), String(value).slice(0, 100)])),
    chaptersBySubject: Object.fromEntries(Object.entries(plan.chaptersBySubject).slice(0, 12).map(([key, value]) => [key.slice(0, 80), (value || []).slice(0, 160).map(String)])),
    completedIds: plan.completedIds.slice(-700),
    completedAt: Object.fromEntries(Object.entries(plan.completedAt || {}).slice(-700)),
  };
}

export function collectCompactTrackerProfile() {
  if (typeof window === "undefined") return {};
  const batches: Record<string, unknown> = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index) || "";
    if (!key.startsWith(TRACKER_PLAN_PREFIX)) continue;
    try {
      const plan = JSON.parse(localStorage.getItem(key) || "null") as TrackerPlan | null;
      if (!plan?.batchId || plan.v !== 3) continue;
      batches[plan.batchId] = compactPlanForProfile(plan);
      if (Object.keys(batches).length >= 6) break;
    } catch {}
  }

  let workspace: unknown = null;
  try {
    const raw = JSON.parse(localStorage.getItem(TRACKER_WORKSPACE_KEY) || "null");
    if (raw && typeof raw === "object") {
      workspace = {
        v: 4,
        selectedBatchIds: Array.isArray(raw.selectedBatchIds)
          ? raw.selectedBatchIds.map(String).filter(Boolean).slice(0, 6)
          : [],
        planDays: Number(raw.planDays) === 120 ? 120 : 90,
        style: raw.style === "focus" ? "focus" : "rotation",
        playbackSpeed: Math.max(0.5, Math.min(3, Number(raw.playbackSpeed) || 1.25)),
        dailyCeilingMinutes: Math.max(30, Math.min(900, Number(raw.dailyCeilingMinutes) || 360)),
        extraMinutes: {
          notes: Math.max(0, Math.min(300, Number(raw.extraMinutes?.notes) || 0)),
          revision: Math.max(0, Math.min(300, Number(raw.extraMinutes?.revision) || 0)),
          module: Math.max(0, Math.min(300, Number(raw.extraMinutes?.module) || 0)),
        },
        customCompletedIds: Array.isArray(raw.customCompletedIds)
          ? raw.customCompletedIds.map(String).filter(Boolean).slice(-700)
          : [],
      };
    }
  } catch {}

  return { v: 4, batches, workspace };
}

export async function maybeSyncTrackerProfile(force = false) {
  if (typeof window === "undefined" || !navigator.onLine) return false;
  const day = trackerToday();
  if (!force && trackerIndiaHour() < 18) return false;
  try {
    const marker = JSON.parse(localStorage.getItem(TRACKER_PROFILE_SYNC_KEY) || "null");
    if (!force && marker?.day === day) return false;
  } catch {}

  const compact = collectCompactTrackerProfile();
  if (!Object.keys((compact as any).batches || {}).length) return false;

  try {
    const response = await fetch(`${TRACKER_API}/api/tracker/sync`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ day, tracker: compact }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success === false) return false;
    localStorage.setItem(TRACKER_PROFILE_SYNC_KEY, JSON.stringify({ day, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}
