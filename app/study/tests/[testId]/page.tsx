"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";

type TestOption = {
  id: string;
  text: string;
  imageUrl?: string;
};

type TestQuestion = {
  id: string;
  text: string;
  imageUrl?: string;
  options: TestOption[];
  positiveMarks: number;
  negativeMarks: number;
  subject?: string;
};

type ApiResult = {
  res: Response;
  data: any;
};

type LoadState = {
  title: string;
  instructionsHtml: string;
  syllabusHtml: string;
  questions: TestQuestion[];
  mappingId: string;
  cohortId: string;
  statusText: string;
  attempted: boolean;
  inProgress: boolean;
  completed: boolean;
  durationSeconds: number;
  endAt: number;
  actionMode: "start" | "resume" | "completed" | "";
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "";

function apiUrl(path: string) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (!API_BASE) return clean;
  return `${API_BASE.replace(/\/+$/, "")}${clean}`;
}

async function apiGet(path: string): Promise<ApiResult> {
  const res = await fetch(apiUrl(path), {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    headers: {
      accept: "application/json, text/plain, */*",
      "x-pwmax-client": "universal-test-player-v2-auto-resume",
    },
  });
  const data = await res.json().catch(() => null);
  return { res, data };
}

function s(value: any) {
  return String(value ?? "").trim();
}

function htmlValue(value: any): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (typeof value === "object") {
    for (const key of ["en", "hi", "text", "html", "value", "title", "name", "description", "content"]) {
      if (value?.[key] != null) {
        const found = htmlValue(value[key]);
        if (found) return found;
      }
    }
  }
  return "";
}

function imageValue(value: any): string {
  if (!value) return "";
  if (typeof value === "string") {
    const x = value.trim();
    if (/^https?:\/\//i.test(x)) return x;
    if (x.startsWith("//")) return `https:${x}`;
    return "";
  }
  if (typeof value !== "object") return "";
  for (const key of ["url", "imageUrl", "image_url", "src", "fileUrl", "file_url", "baseUrl"]) {
    const found = imageValue(value?.[key]);
    if (found) return found;
  }
  return "";
}

function deepFindString(root: any, wantedKeys: string[], maxDepth = 8): string {
  if (!root) return "";
  const wanted = new Set(wantedKeys.map((x) => x.toLowerCase()));
  const queue: Array<{ value: any; depth: number }> = [{ value: root, depth: 0 }];
  const seen = new Set<any>();

  while (queue.length) {
    const current = queue.shift()!;
    const value = current.value;
    if (value == null || current.depth > maxDepth) continue;
    if (typeof value !== "object") continue;
    if (seen.has(value)) continue;
    seen.add(value);

    for (const [key, child] of Object.entries(value)) {
      if (wanted.has(key.toLowerCase())) {
        if (typeof child === "string" || typeof child === "number") {
          const found = s(child);
          if (found) return found;
        }
        if (child && typeof child === "object") {
          const nested = s((child as any)._id || (child as any).id || (child as any).value);
          if (nested) return nested;
        }
      }
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") {
        queue.push({ value: child, depth: current.depth + 1 });
      }
    }
  }

  return "";
}

function rowTestId(row: any) {
  return s(
    row?.testId ||
      row?.test_id ||
      row?.exerciseId ||
      row?.exercise_id ||
      row?.test?._id ||
      row?.test?.id
  );
}

function mappingIdFromRow(row: any): string {
  if (!row || typeof row !== "object") return "";
  for (const key of [
    "mappingId",
    "mapping_id",
    "testMappingId",
    "test_mapping_id",
    "studentTestMappingId",
    "student_test_mapping_id",
    "testStudentMappingId",
    "test_student_mapping_id",
    "userTestStudentMappingId",
    "user_test_student_mapping_id",
  ]) {
    const value = s(row?.[key]);
    if (value) return value;
  }

  for (const key of ["mapping", "testMapping", "studentMapping", "userTestStudentMapping"]) {
    const obj = row?.[key];
    const value = s(obj?._id || obj?.id || obj?.mappingId);
    if (value) return value;
  }

  return "";
}

function findMappingId(root: any, testId: string): string {
  const direct = mappingIdFromRow(root);
  if (direct) return direct;

  const queue: any[] = [root];
  const seen = new Set<any>();
  let fallback = "";

  while (queue.length) {
    const value = queue.shift();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    if (!Array.isArray(value)) {
      const tid = rowTestId(value);
      const map = mappingIdFromRow(value);
      if (map && tid && tid === testId) return map;

      // Mapping-list rows often use their own _id as the mapping id.
      if (tid && tid === testId) {
        const own = s(value?._id || value?.id);
        if (own && own !== testId) return own;
      }

      if (!fallback && map) fallback = map;
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push(child);
    }
  }

  return fallback;
}

function looksLikeQuestion(value: any) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const hasText = Boolean(
    value.question || value.questionText || value.text || value.title || value.description || value.name
  );
  const options = value.options || value.option || value.answers || value.answerOptions || value.choices || value.mcqOptions;
  return hasText && Array.isArray(options);
}

function rawQuestionArray(root: any): any[] {
  if (!root) return [];
  const queue: any[] = [root];
  const seen = new Set<any>();

  while (queue.length) {
    const value = queue.shift();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    if (Array.isArray(value)) {
      if (value.some(looksLikeQuestion)) return value.filter(looksLikeQuestion);
      for (const child of value) if (child && typeof child === "object") queue.push(child);
      continue;
    }

    for (const key of ["questions", "questionList", "testQuestions", "items", "data", "result", "results", "sections", "subjects", "children"]) {
      const child = value?.[key];
      if (child && typeof child === "object") queue.unshift(child);
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") queue.push(child);
    }
  }

  return [];
}

function normalizeQuestions(root: any): TestQuestion[] {
  const direct = Array.isArray(root?.questions)
    ? root.questions
    : Array.isArray(root?.data) && root.data.every((x: any) => x && typeof x === "object")
    ? root.data
    : rawQuestionArray(root);

  const rows = Array.isArray(direct) ? direct : [];
  const out: TestQuestion[] = [];
  const seen = new Set<string>();

  rows.forEach((q: any, index: number) => {
    if (!q || typeof q !== "object") return;
    const rawOptions = q.options || q.option || q.answers || q.answerOptions || q.choices || q.mcqOptions || [];
    const options: TestOption[] = Array.isArray(rawOptions)
      ? rawOptions.map((o: any, i: number) => ({
          id: s(o?._id || o?.id || o?.optionId || o?.key || i),
          text: htmlValue(o?.text ?? o?.option ?? o?.value ?? o?.title ?? o?.name ?? o),
          imageUrl: imageValue(o?.imageUrl || o?.image || o?.file || o?.media),
        }))
      : [];

    const text = htmlValue(q.question ?? q.questionText ?? q.text ?? q.title ?? q.description ?? q.name);
    if (!text && !options.length) return;

    const id = s(q._id || q.id || q.questionId || `q-${index + 1}`);
    if (seen.has(id)) return;
    seen.add(id);

    out.push({
      id,
      text,
      imageUrl: imageValue(q.imageUrl || q.image || q.file || q.media || q.attachment),
      options,
      positiveMarks: Number(q.positiveMarks || q.marks || q.mark || q.correctMarks || 4) || 4,
      negativeMarks: Number(q.negativeMarks || q.negativeMark || q.incorrectMarks || 1) || 0,
      subject: s(q.subject || q.subjectName || q.section || q.sectionName),
    });
  });

  return out;
}

function mergeQuestions(...lists: TestQuestion[][]) {
  const map = new Map<string, TestQuestion>();
  for (const list of lists) {
    for (const q of list) {
      if (!map.has(q.id)) map.set(q.id, q);
    }
  }
  return Array.from(map.values());
}

function titleFromPayload(...roots: any[]) {
  for (const root of roots) {
    const found = deepFindString(root, [
      "testName",
      "test_name",
      "testTitle",
      "test_title",
      "title",
      "name",
      "quizName",
      "quiz_name",
    ]);
    if (found) return found;
  }
  return "PW MAX Test";
}

function statusInfo(statusPayload: any, testId: string) {
  const direct = statusPayload?.data?.[testId] || {};
  const rows = Array.isArray(statusPayload?.items) ? statusPayload.items : [];
  const row = rows.find((x: any) => rowTestId(x) === testId) || {};

  const rawStatus = s(
    direct?.status ||
      row?.status ||
      row?.testActivityStatus ||
      row?.attemptStatus ||
      row?.activityStatus
  );

  const upper = rawStatus.toUpperCase().replace(/[\s-]+/g, "_");
  const mappingId =
    s(direct?.mappingId) ||
    mappingIdFromRow(row) ||
    findMappingId(statusPayload, testId);

  const completed = Boolean(
    direct?.completed ||
      /COMPLETED|SUBMITTED|FINISHED|RESULT_DECLARED/.test(upper)
  );

  const explicitlyNotStarted =
    /NOT_STARTED|NOT_ATTEMPTED|UNATTEMPTED|NEW/.test(upper);

  // A student-test mapping is the strongest signal that an attempt already exists.
  // Unknown/non-terminal statuses with a mapping are treated as resumable.
  const inProgress = Boolean(
    !completed &&
      !explicitlyNotStarted &&
      (
        direct?.inProgress ||
        /IN_PROGRESS|ONGOING|STARTED|PAUSED|RESUME|RESUMED/.test(upper) ||
        mappingId ||
        row?.startedAt ||
        row?.startTime
      )
  );

  const attempted = Boolean(
    direct?.attempted ||
      direct?.started ||
      inProgress ||
      completed ||
      (!explicitlyNotStarted && mappingId)
  );

  return {
    statusText: rawStatus,
    inProgress,
    attempted,
    completed,
    mappingId,
  };
}


function deepFindPrimitive(root: any, wantedKeys: string[], maxDepth = 8): any {
  if (!root) return null;
  const wanted = new Set(wantedKeys.map((x) => x.toLowerCase()));
  const queue: Array<{ value: any; depth: number }> = [{ value: root, depth: 0 }];
  const seen = new Set<any>();

  while (queue.length) {
    const current = queue.shift()!;
    const value = current.value;
    if (value == null || current.depth > maxDepth) continue;
    if (typeof value !== "object") continue;
    if (seen.has(value)) continue;
    seen.add(value);

    for (const [key, child] of Object.entries(value)) {
      if (wanted.has(key.toLowerCase()) && child != null && typeof child !== "object") {
        return child;
      }
    }

    for (const child of Object.values(value)) {
      if (child && typeof child === "object") {
        queue.push({ value: child, depth: current.depth + 1 });
      }
    }
  }

  return null;
}

function parseEpochMs(value: any): number {
  if (value == null || value === "") return 0;
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value > 1e12) return value;
    if (value > 1e9) return value * 1000;
  }
  const raw = s(value);
  if (!raw) return 0;
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric > 1e9) {
    return numeric > 1e12 ? numeric : numeric * 1000;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function numericSeconds(value: any, unit: "seconds" | "minutes" | "auto" = "auto"): number {
  if (value == null || value === "") return 0;
  const raw = s(value).toLowerCase();
  const n = Number(String(value).replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (unit === "seconds") return Math.round(n);
  if (unit === "minutes") return Math.round(n * 60);
  if (/hour|hr/.test(raw)) return Math.round(n * 3600);
  if (/min/.test(raw)) return Math.round(n * 60);
  if (/sec/.test(raw)) return Math.round(n);
  // PW test duration values are commonly minute counts (30/60/90/180).
  // Avoid guessing for very large generic values: those are treated as seconds.
  return n <= 600 ? Math.round(n * 60) : Math.round(n);
}

function timingInfo(actionMode: "start" | "resume" | "completed" | "", ...roots: any[]) {
  let explicitRemaining = 0;
  let durationSeconds = 0;
  let startAt = 0;
  let endAt = 0;

  for (const root of roots) {
    if (!root) continue;

    if (!explicitRemaining) {
      explicitRemaining = numericSeconds(
        deepFindPrimitive(root, [
          "remainingSeconds",
          "remaining_seconds",
          "timeLeftInSeconds",
          "time_left_in_seconds",
          "remainingTimeInSeconds",
          "remaining_time_in_seconds",
        ]),
        "seconds"
      );
    }

    if (!durationSeconds) {
      durationSeconds =
        numericSeconds(
          deepFindPrimitive(root, [
            "durationInSeconds",
            "duration_in_seconds",
            "testDurationInSeconds",
            "test_duration_in_seconds",
          ]),
          "seconds"
        ) ||
        numericSeconds(
          deepFindPrimitive(root, [
            "durationInMinutes",
            "duration_in_minutes",
            "testDurationInMinutes",
            "test_duration_in_minutes",
            "timeInMinutes",
            "time_in_minutes",
          ]),
          "minutes"
        ) ||
        numericSeconds(
          deepFindPrimitive(root, ["testDuration", "test_duration", "duration"]),
          "auto"
        );
    }

    if (!startAt) {
      startAt = parseEpochMs(
        deepFindPrimitive(root, [
          "studentStartTime",
          "student_start_time",
          "startedAt",
          "started_at",
          "testStartTime",
          "test_start_time",
          "attemptStartTime",
          "attempt_start_time",
        ])
      );
    }

    if (!endAt) {
      endAt = parseEpochMs(
        deepFindPrimitive(root, [
          "studentEndTime",
          "student_end_time",
          "endsAt",
          "ends_at",
          "testEndTime",
          "test_end_time",
          "attemptEndTime",
          "attempt_end_time",
          "expiresAt",
          "expires_at",
        ])
      );
    }
  }

  const now = Date.now();
  if (!endAt && explicitRemaining > 0) endAt = now + explicitRemaining * 1000;
  if (!endAt && startAt && durationSeconds) endAt = startAt + durationSeconds * 1000;
  // Only a genuinely new Start may safely anchor a duration-only countdown at now.
  if (!endAt && actionMode === "start" && durationSeconds) endAt = now + durationSeconds * 1000;

  return { durationSeconds, endAt };
}

function formatClock(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h > 0
    ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function HtmlBlock({ html, className = "" }: { html: string; className?: string }) {
  if (!html) return null;
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function UniversalTestPage() {
  const router = useRouter();
  const params = useParams<{ testId: string }>();
  const search = useSearchParams();

  const testId = s(params?.testId || search.get("testId"));
  const batchId = s(search.get("batchId"));
  const exerciseId = s(search.get("exerciseId")) || testId;
  const batchScheduleId = s(search.get("batchScheduleId") || search.get("scheduleId"));
  const subjectId = s(search.get("subjectId"));
  const queryCohortId = s(search.get("cohortId"));
  const queryMappingId = s(search.get("mappingId"));
  const source = s(search.get("testSource") || search.get("source"));

  const isDpp = useMemo(() => {
    return (
      source.toUpperCase() === "BATCH_QUIZ" ||
      Boolean(batchScheduleId) ||
      Boolean(subjectId) ||
      Boolean(search.get("exerciseId")) ||
      s(search.get("mode")).toLowerCase() === "dpp"
    );
  }, [source, batchScheduleId, subjectId, search]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [state, setState] = useState<LoadState>({
    title: isDpp ? "DPP Quiz" : "Test",
    instructionsHtml: "",
    syllabusHtml: "",
    questions: [],
    mappingId: queryMappingId,
    cohortId: queryCohortId,
    statusText: "",
    attempted: false,
    inProgress: false,
    completed: false,
    durationSeconds: 0,
    endAt: 0,
    actionMode: "",
  });

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      if (!testId) {
        setError("Test ID missing.");
        setLoading(false);
        return;
      }

      if (!batchId) {
        setError("batchId missing. Open this test from PW MAX Study/Test Series.");
        setLoading(false);
        return;
      }

      if (isDpp && (!batchScheduleId || !subjectId)) {
        setError(
          "DPP context missing: batchScheduleId or subjectId is not available. Open the DPP from its lecture attachment."
        );
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");

      try {
        // 1) Silent fresh status check. No button/click-time check is required.
        const initialRequests: Promise<ApiResult>[] = [
          apiGet(`/api/dpp-status?testId=${encodeURIComponent(testId)}&_=${Date.now()}`),
          apiGet(`/api/batch-details?batchId=${encodeURIComponent(batchId)}`),
          apiGet(
            `/api/test-instructions?testId=${encodeURIComponent(testId)}&batchId=${encodeURIComponent(batchId)}`
          ),
        ];

        const [statusResult, batchResult, instructionsResult] = await Promise.all(initialRequests);
        if (cancelled) return;

        const statusPayload = statusResult.data || null;
        const batchPayload = batchResult.data || null;
        const instructions = instructionsResult.data || null;
        const st = statusInfo(statusPayload, testId);

        const cohortId =
          queryCohortId ||
          deepFindString(batchPayload, ["cohortId", "cohort_id", "cohortID", "cohort"]);

        if (!cohortId) {
          throw new Error("Cohort ID could not be resolved from this batch.");
        }

        let mappingId = queryMappingId || st.mappingId || findMappingId(statusPayload, testId);
        let actionMode: "start" | "resume" | "completed" | "" = "";
        let actionData: any = null;

        // A completed attempt is never silently reattempted. It is loaded read-only from
        // mapping preview/questions. Any new reattempt should be an explicit future action.
        if (st.completed) {
          actionMode = "completed";
        } else {
          // Mapping/started signals mean the test already exists upstream: Resume only.
          // If no attempt exists, Start exactly once.
          const shouldResume = Boolean(st.inProgress || st.attempted || mappingId);
          actionMode = shouldResume ? "resume" : "start";

          const qs = new URLSearchParams({
            testId,
            batchId,
            cohortId,
          });

          let actionPath = "";

          if (isDpp) {
            qs.set("exerciseId", exerciseId || testId);
            qs.set("batchScheduleId", batchScheduleId);
            qs.set("subjectId", subjectId);
            actionPath = shouldResume ? "/api/dpp-resume" : "/api/dpp-start";
          } else {
            qs.set("testSource", "BATCH_TEST_SERIES");
            actionPath = shouldResume ? "/api/test-resume" : "/api/test-start";
          }

          const action = await apiGet(`${actionPath}?${qs.toString()}&_=${Date.now()}`);
          actionData = action.data || null;

          if (!action.res.ok || !action.data?.success) {
            // IMPORTANT: never fall back Resume -> Start. If status said an attempt exists,
            // a failed Resume is surfaced instead of accidentally creating/restarting one.
            throw new Error(
              s(action.data?.message || action.data?.detail) ||
                `Unable to ${shouldResume ? "resume" : "start"} ${isDpp ? "DPP" : "test"}.`
            );
          }

          mappingId = mappingId || findMappingId(actionData, testId);
        }

        // 2) If the action response did not expose mapping id, refresh status once.
        let finalStatusPayload = statusPayload;
        if (!mappingId && !st.completed) {
          const refreshed = await apiGet(
            `/api/dpp-status?testId=${encodeURIComponent(testId)}&_=${Date.now()}`
          );
          finalStatusPayload = refreshed.data || statusPayload;
          mappingId = findMappingId(finalStatusPayload, testId);
        }

        if (cancelled) return;

        // 3) Fetch only the data the player needs: questions + mapping preview/meta.
        const questionPromise = apiGet(
          `/api/test-questions?testId=${encodeURIComponent(testId)}&batchId=${encodeURIComponent(
            batchId
          )}&source=${isDpp ? "dpp" : "test"}&_=${Date.now()}`
        );

        const previewPromise = mappingId
          ? apiGet(
              `${isDpp ? "/api/dpp-preview" : "/api/test-preview"}?mappingId=${encodeURIComponent(
                mappingId
              )}&_=${Date.now()}`
            )
          : Promise.resolve({ res: new Response(null, { status: 204 }), data: null } as ApiResult);

        const [questionsResult, previewResult] = await Promise.all([
          questionPromise,
          previewPromise,
        ]);

        if (cancelled) return;

        const preview = previewResult.data || null;
        const questionsPayload = questionsResult.data || null;
        const questions = mergeQuestions(
          normalizeQuestions(questionsPayload),
          normalizeQuestions(preview),
          normalizeQuestions(actionData)
        );

        const instructionsHtml =
          s(instructions?.instructionsHtml) ||
          htmlValue(instructions?.data?.instructionsHtml) ||
          deepFindString(instructions, [
            "instructionsHtml",
            "instructions",
            "generalInstructions",
          ]);
        const syllabusHtml =
          s(instructions?.syllabusHtml) ||
          htmlValue(instructions?.data?.syllabusHtml) ||
          deepFindString(instructions, ["syllabusHtml", "syllabus", "testSyllabus"]);

        const timing = timingInfo(
          actionMode,
          actionData,
          preview,
          finalStatusPayload,
          questionsPayload?.raw,
          instructions
        );

        setState({
          title:
            titleFromPayload(preview, actionData, questionsPayload?.raw, instructions?.data, instructions) ||
            (isDpp ? "DPP Quiz" : "Test"),
          instructionsHtml,
          syllabusHtml,
          questions,
          mappingId,
          cohortId,
          statusText:
            actionMode === "resume"
              ? "IN_PROGRESS"
              : actionMode === "start"
              ? "STARTED"
              : st.statusText || "COMPLETED",
          attempted: actionMode !== "start" ? st.attempted : true,
          inProgress: actionMode === "start" || actionMode === "resume",
          completed: st.completed,
          durationSeconds: timing.durationSeconds,
          endAt: timing.endAt,
          actionMode,
        });

        if (timing.endAt > Date.now()) {
          setRemainingSeconds(Math.max(0, Math.ceil((timing.endAt - Date.now()) / 1000)));
        } else {
          setRemainingSeconds(0);
        }

        setCurrent(0);
        setStarted(true);
      } catch (e: any) {
        if (!cancelled) {
          setError(s(e?.message) || "Test could not be prepared.");
          setStarted(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [
    testId,
    batchId,
    isDpp,
    exerciseId,
    batchScheduleId,
    subjectId,
    queryCohortId,
    queryMappingId,
  ]);

  useEffect(() => {
    if (!started || !state.endAt) return;

    const sync = () => {
      setRemainingSeconds(Math.max(0, Math.ceil((state.endAt - Date.now()) / 1000)));
    };

    sync();
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [started, state.endAt]);

  const question = state.questions[current];
  const answeredCount = Object.keys(answers).length;
  const progress = state.questions.length
    ? Math.round((answeredCount / state.questions.length) * 100)
    : 0;

  if (loading) {
    return (
      <main className="test-shell loading-shell">
        <style jsx>{styles}</style>
        <div className="loader" />
        <b>Loading {isDpp ? "DPP" : "test"}…</b>
      </main>
    );
  }

  return (
    <main className="test-shell">
      <style jsx>{styles}</style>

      <header className="topbar">
        <button className="back" type="button" onClick={() => router.back()} aria-label="Go back">
          ←
        </button>
        <div className="brand">
          <strong>PW MAX</strong>
          <span>{isDpp ? "DPP Quiz" : "Test Player"}{state.actionMode === "resume" ? " • Resumed" : state.actionMode === "start" ? " • Started" : ""}</span>
        </div>
        <div className={`type-pill ${isDpp ? "dpp" : "test"}`}>{isDpp ? "DPP" : "TEST"}</div>
      </header>

      {!started ? (
        <section className="intro-wrap">
          <div className="intro-card">
            <div className="eyebrow">{isDpp ? "Daily Practice Problem" : "Online Test"}</div>
            <h1>Unable to prepare {isDpp ? "DPP" : "test"}</h1>
            {error ? <div className="error-box">{error}</div> : null}
            <p className="hint">Status was checked in the background. The page will never fall back from Resume to Start when an existing attempt is detected.</p>
            <div className="question-actions">
              <button type="button" className="secondary" onClick={() => router.back()}>Back</button>
              <button type="button" className="primary compact" onClick={() => window.location.reload()}>Retry</button>
            </div>
          </div>
        </section>
      ) : (
        <section className="player-layout">
          <aside className="navigator">
            <div className="nav-head">
              <b>Questions</b>
              <span>{answeredCount}/{state.questions.length} answered</span>
            </div>
            <div className="progress"><i style={{ width: `${progress}%` }} /></div>
            <div className="palette">
              {state.questions.map((q, index) => {
                const done = Boolean(answers[q.id]);
                return (
                  <button
                    type="button"
                    key={q.id}
                    className={`${index === current ? "active" : ""} ${done ? "done" : ""}`}
                    onClick={() => setCurrent(index)}
                  >
                    {index + 1}
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="question-card">
            {!question ? (
              <div className="empty-player">
                <h2>Questions not available yet</h2>
                <p>The attempt started successfully, but the question payload is empty.</p>
                <button type="button" className="secondary" onClick={() => setStarted(false)}>Back to details</button>
              </div>
            ) : (
              <>
                <div className="question-top">
                  <div>
                    <span>Question {current + 1} of {state.questions.length}</span>
                    {question.subject ? <b>{question.subject}</b> : null}
                  </div>
                  <div className="question-side-meta">
                    {remainingSeconds > 0 ? (
                      <div className="timer-pill" title="Time remaining">⏱ {formatClock(remainingSeconds)}</div>
                    ) : state.durationSeconds > 0 ? (
                      <div className="timer-pill muted" title="Test duration">⏱ {formatClock(state.durationSeconds)}</div>
                    ) : null}
                    <div className="marks">+{question.positiveMarks} / -{question.negativeMarks}</div>
                  </div>
                </div>

                <HtmlBlock html={question.text} className="question-text" />
                {question.imageUrl ? <img className="question-image" src={question.imageUrl} alt="Question" /> : null}

                <div className="options">
                  {question.options.map((option, index) => {
                    const selected = answers[question.id] === option.id;
                    return (
                      <button
                        type="button"
                        key={option.id}
                        className={`option ${selected ? "selected" : ""}`}
                        onClick={() => setAnswers((old) => ({ ...old, [question.id]: option.id }))}
                      >
                        <span className="letter">{String.fromCharCode(65 + index)}</span>
                        <span className="option-body">
                          <HtmlBlock html={option.text} className="option-text" />
                          {option.imageUrl ? <img src={option.imageUrl} alt={`Option ${index + 1}`} /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="question-actions">
                  <button
                    type="button"
                    className="secondary"
                    disabled={current === 0}
                    onClick={() => setCurrent((x) => Math.max(0, x - 1))}
                  >
                    Previous
                  </button>

                  {answers[question.id] ? (
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={() =>
                        setAnswers((old) => {
                          const next = { ...old };
                          delete next[question.id];
                          return next;
                        })
                      }
                    >
                      Clear
                    </button>
                  ) : null}

                  {current < state.questions.length - 1 ? (
                    <button type="button" className="primary compact" onClick={() => setCurrent((x) => x + 1)}>
                      Save & Next
                    </button>
                  ) : (
                    <button type="button" className="primary compact" onClick={() => setReviewOpen(true)}>
                      Review Answers
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {reviewOpen ? (
        <div className="modal-backdrop" onClick={() => setReviewOpen(false)}>
          <div className="review-modal" onClick={(e) => e.stopPropagation()}>
            <div className="review-head">
              <div><b>Answer Review</b><span>{answeredCount}/{state.questions.length} answered</span></div>
              <button type="button" onClick={() => setReviewOpen(false)}>×</button>
            </div>
            <div className="review-grid">
              {state.questions.map((q, index) => (
                <button
                  type="button"
                  key={q.id}
                  className={answers[q.id] ? "done" : ""}
                  onClick={() => {
                    setCurrent(index);
                    setReviewOpen(false);
                  }}
                >
                  Q{index + 1}<small>{answers[q.id] ? "Answered" : "Not answered"}</small>
                </button>
              ))}
            </div>
            <p className="submit-note">Answer selection is ready. Final PW submission can be connected when its submit endpoint is added to the Worker.</p>
          </div>
        </div>
      ) : null}
    </main>
  );
}

const styles = `
  :global(*){box-sizing:border-box}
  :global(body){margin:0;background:#f4f7fb;color:#152238;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
  :global(button){font:inherit}
  .test-shell{min-height:100vh;background:linear-gradient(180deg,#f7f9fd 0,#eef3f9 100%)}
  .loading-shell{display:flex;align-items:center;justify-content:center;gap:14px;flex-direction:column}
  .loader{width:38px;height:38px;border:4px solid #d9e3f2;border-top-color:#4f67df;border-radius:50%;animation:spin .75s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  .topbar{height:72px;background:#fff;border-bottom:1px solid #e4eaf3;display:flex;align-items:center;padding:0 26px;gap:16px;position:sticky;top:0;z-index:20}
  .back{width:40px;height:40px;border:1px solid #dbe4f0;background:#f7f9fc;border-radius:12px;font-size:22px;cursor:pointer;color:#263858}
  .brand{display:flex;flex-direction:column;line-height:1.1}.brand strong{font-size:16px}.brand span{font-size:12px;color:#71809b;margin-top:5px}
  .type-pill{margin-left:auto;font-size:11px;font-weight:800;padding:7px 12px;border-radius:999px;letter-spacing:.08em;background:#edf1ff;color:#4a5fcf}.type-pill.dpp{background:#e7faf6;color:#0d8f74}
  .intro-wrap{max-width:920px;margin:0 auto;padding:44px 20px 70px}.intro-card{background:#fff;border:1px solid #e2e9f2;border-radius:24px;padding:32px;box-shadow:0 18px 50px rgba(36,52,87,.08)}
  .eyebrow{font-size:12px;font-weight:800;color:#5d70d9;text-transform:uppercase;letter-spacing:.1em}.intro-card h1{font-size:30px;line-height:1.25;margin:10px 0 24px}
  .meta-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:22px}.meta-grid>div{background:#f7f9fc;border:1px solid #e6ebf3;border-radius:15px;padding:14px}.meta-grid span{display:block;font-size:11px;color:#7b899f}.meta-grid b{display:block;margin-top:5px;font-size:14px}
  .info-box{border:1px solid #e4eaf2;background:#fbfcfe;border-radius:16px;padding:18px;margin:14px 0}.info-box h3{margin:0 0 10px;font-size:14px}.rich{font-size:13px;line-height:1.7;color:#53637b;overflow-wrap:anywhere}.rich :global(p){margin:6px 0}.rich :global(ul),.rich :global(ol){padding-left:20px}
  .primary{width:100%;border:0;background:#5068df;color:white;padding:14px 18px;border-radius:14px;font-weight:800;cursor:pointer;margin-top:16px}.primary:disabled{opacity:.55;cursor:not-allowed}.primary.compact{width:auto;margin:0;padding:11px 18px}
  .secondary{border:1px solid #d9e2ef;background:#fff;color:#34445f;padding:10px 16px;border-radius:12px;font-weight:700;cursor:pointer}.secondary:disabled{opacity:.4;cursor:not-allowed}.hint{font-size:12px;color:#8592a6;text-align:center;margin:12px 0 0}.error-box{background:#fff1f1;border:1px solid #ffd2d2;color:#b33131;padding:12px 14px;border-radius:12px;margin:12px 0;font-size:13px}
  .player-layout{display:grid;grid-template-columns:260px minmax(0,900px);gap:22px;max-width:1210px;margin:0 auto;padding:28px 20px 60px;align-items:start}
  .navigator{background:#fff;border:1px solid #e2e9f2;border-radius:18px;padding:18px;position:sticky;top:94px;box-shadow:0 10px 30px rgba(36,52,87,.05)}.nav-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.nav-head b{font-size:14px}.nav-head span{font-size:11px;color:#7d8a9e}.progress{height:6px;border-radius:999px;background:#edf1f7;margin:14px 0 16px;overflow:hidden}.progress i{display:block;height:100%;background:#4f68df;border-radius:999px;transition:width .2s ease}.palette{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.palette button{height:36px;border-radius:9px;border:1px solid #dce4ef;background:#f8fafc;color:#65758c;font-size:12px;font-weight:700;cursor:pointer}.palette button.done{background:#e8f9f4;border-color:#b8eadc;color:#13816d}.palette button.active{outline:2px solid #556ce1;outline-offset:1px;color:#3349bf}
  .question-card{background:#fff;border:1px solid #e2e9f2;border-radius:20px;min-height:520px;padding:28px;box-shadow:0 12px 40px rgba(36,52,87,.06)}.question-top{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;border-bottom:1px solid #edf1f5;padding-bottom:16px;margin-bottom:22px}.question-top>div:first-child{display:flex;flex-direction:column}.question-top span{font-size:12px;color:#78869a}.question-top b{font-size:12px;margin-top:4px;color:#5265c8}.question-side-meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end}
  .timer-pill{font-weight:800;font-size:14px;padding:8px 11px;border-radius:999px;background:#111827;color:#fff;white-space:nowrap;font-variant-numeric:tabular-nums}
  .timer-pill.muted{background:#eef2ff;color:#3547a8}
  .marks{font-size:12px;font-weight:800;background:#f4f7fc;border-radius:999px;padding:7px 11px;color:#60708a;white-space:nowrap}
  .question-text{font-size:17px;line-height:1.75;font-weight:600;color:#1d2b42;margin-bottom:18px}.question-text :global(p){margin:8px 0}.question-text :global(img){max-width:100%;height:auto}.question-image{max-width:100%;max-height:340px;object-fit:contain;border-radius:12px;margin:0 0 18px}.options{display:grid;gap:12px}.option{width:100%;display:flex;align-items:flex-start;gap:12px;text-align:left;padding:14px;border-radius:14px;border:1px solid #dde5ef;background:#fff;color:#25344c;cursor:pointer;transition:.15s ease}.option:hover{border-color:#aebcec;background:#fafbff}.option.selected{border-color:#5269df;background:#f0f3ff;box-shadow:0 0 0 1px #5269df inset}.letter{width:32px;height:32px;border-radius:50%;border:1px solid #dce4ef;display:flex;align-items:center;justify-content:center;flex:0 0 auto;font-weight:800;font-size:12px;background:#f8fafc}.selected .letter{background:#5269df;color:#fff;border-color:#5269df}.option-body{min-width:0;flex:1}.option-text{font-size:14px;line-height:1.55}.option-text :global(p){margin:4px 0}.option-body img{display:block;max-width:100%;max-height:220px;margin-top:8px;border-radius:8px}
  .question-actions{display:flex;align-items:center;gap:10px;margin-top:26px;border-top:1px solid #edf1f5;padding-top:18px}.question-actions .primary{margin-left:auto}.clear-btn{border:0;background:transparent;color:#6f7f96;font-size:12px;font-weight:700;cursor:pointer;padding:9px}.empty-player{text-align:center;padding:90px 20px}.empty-player h2{margin:0 0 10px}.empty-player p{color:#7c899c;font-size:13px}.empty-player .secondary{margin-top:12px}
  .modal-backdrop{position:fixed;inset:0;background:rgba(15,25,45,.48);display:flex;align-items:center;justify-content:center;padding:20px;z-index:50}.review-modal{width:min(620px,100%);max-height:82vh;overflow:auto;background:#fff;border-radius:20px;box-shadow:0 28px 80px rgba(0,0,0,.2);padding:22px}.review-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.review-head>div{display:flex;flex-direction:column}.review-head span{font-size:11px;color:#7e8da2;margin-top:4px}.review-head button{border:0;background:#f1f4f8;width:34px;height:34px;border-radius:10px;font-size:20px;cursor:pointer}.review-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:9px}.review-grid button{border:1px solid #e1e7f0;background:#f9fafc;border-radius:11px;padding:10px 8px;font-weight:800;color:#607089;cursor:pointer}.review-grid button.done{background:#e8f9f4;border-color:#b8eadc;color:#137f6c}.review-grid small{display:block;font-size:9px;font-weight:600;margin-top:4px;opacity:.8}.submit-note{font-size:11px;line-height:1.55;color:#7a889d;background:#f7f9fc;border-radius:11px;padding:10px 12px;margin:16px 0 0}
  @media(max-width:760px){.topbar{height:62px;padding:0 14px}.intro-wrap{padding:22px 12px 40px}.intro-card{padding:20px;border-radius:18px}.intro-card h1{font-size:23px}.meta-grid{grid-template-columns:1fr}.player-layout{display:block;padding:14px 10px 40px}.navigator{position:static;margin-bottom:12px}.palette{grid-template-columns:repeat(8,1fr)}.question-card{padding:18px;border-radius:16px}.question-text{font-size:15px}.question-actions{flex-wrap:wrap}.question-actions .primary{margin-left:auto}.review-grid{grid-template-columns:repeat(3,1fr)}}
  @media(max-width:430px){.palette{grid-template-columns:repeat(6,1fr)}.question-top{flex-direction:column}.question-actions .primary{width:100%;margin-top:4px}.question-actions .secondary{flex:1}.review-grid{grid-template-columns:repeat(2,1fr)}}
`;
