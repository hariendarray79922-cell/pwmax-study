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
      "x-pwmax-client": "universal-test-player-v1",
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
  const upper = rawStatus.toUpperCase();
  const inProgress = /IN.?PROGRESS|ONGOING|STARTED|PAUSED|RESUME/.test(upper);
  const attempted = Boolean(
    direct?.attempted ||
      row?.isAttempted ||
      row?.attempted ||
      /COMPLETED|SUBMITTED|ATTEMPTED|FINISHED/.test(upper)
  );
  return { statusText: rawStatus, inProgress, attempted };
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
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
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
  });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!testId) {
        setError("Test ID missing.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");

      try {
        const requests: Promise<ApiResult>[] = [
          apiGet(
            `/api/test-instructions?testId=${encodeURIComponent(testId)}${
              batchId ? `&batchId=${encodeURIComponent(batchId)}` : ""
            }`
          ),
          apiGet(
            `/api/test-questions?testId=${encodeURIComponent(testId)}${
              batchId ? `&batchId=${encodeURIComponent(batchId)}` : ""
            }&source=${isDpp ? "dpp" : "test"}`
          ),
          apiGet(`/api/dpp-status?testId=${encodeURIComponent(testId)}`),
        ];

        if (batchId) {
          requests.push(apiGet(`/api/batch-details?batchId=${encodeURIComponent(batchId)}`));
        }

        const results = await Promise.all(requests);
        if (cancelled) return;

        const instructions = results[0]?.data || null;
        const questionsPayload = results[1]?.data || null;
        const statusPayload = results[2]?.data || null;
        const batchPayload = batchId ? results[3]?.data || null : null;

        const st = statusInfo(statusPayload, testId);
        const cohortId =
          queryCohortId ||
          deepFindString(batchPayload, ["cohortId", "cohort_id", "cohortID", "cohort"]);

        let mappingId = queryMappingId || findMappingId(statusPayload, testId);
        let preview: any = null;

        if (mappingId) {
          const previewPath = isDpp ? "/api/dpp-preview" : "/api/test-preview";
          const previewResult = await apiGet(
            `${previewPath}?mappingId=${encodeURIComponent(mappingId)}`
          );
          preview = previewResult.data;
        }

        if (cancelled) return;

        const q1 = normalizeQuestions(questionsPayload);
        const q2 = normalizeQuestions(preview);
        const merged = mergeQuestions(q1, q2);

        const instructionsHtml =
          s(instructions?.instructionsHtml) ||
          htmlValue(instructions?.data?.instructionsHtml) ||
          deepFindString(instructions, ["instructionsHtml", "instructions", "generalInstructions"]);
        const syllabusHtml =
          s(instructions?.syllabusHtml) ||
          htmlValue(instructions?.data?.syllabusHtml) ||
          deepFindString(instructions, ["syllabusHtml", "syllabus", "testSyllabus"]);

        setState({
          title: titleFromPayload(preview, questionsPayload?.raw, instructions?.data, instructions) || (isDpp ? "DPP Quiz" : "Test"),
          instructionsHtml,
          syllabusHtml,
          questions: merged,
          mappingId,
          cohortId,
          statusText: st.statusText,
          attempted: st.attempted,
          inProgress: st.inProgress,
        });
      } catch (e: any) {
        if (!cancelled) setError(s(e?.message) || "Test details could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [testId, batchId, isDpp, queryCohortId, queryMappingId]);

  async function loadPreview(mappingId: string) {
    if (!mappingId) return null;
    const path = isDpp ? "/api/dpp-preview" : "/api/test-preview";
    const result = await apiGet(`${path}?mappingId=${encodeURIComponent(mappingId)}`);
    return result.data;
  }

  async function startOrResume() {
    if (!testId) return;
    if (!batchId) {
      setError("batchId missing. Open this test from PW MAX Study/Test Series.");
      return;
    }
    if (!state.cohortId) {
      setError("Cohort ID could not be resolved from this batch.");
      return;
    }

    if (isDpp && (!batchScheduleId || !subjectId)) {
      setError("DPP context missing: batchScheduleId or subjectId is not available. Open the DPP from its lecture attachment.");
      return;
    }

    setStarting(true);
    setError("");

    try {
      let path = "";
      const qs = new URLSearchParams();
      qs.set("testId", testId);
      qs.set("batchId", batchId);
      qs.set("cohortId", state.cohortId);

      if (isDpp) {
        qs.set("exerciseId", exerciseId || testId);
        qs.set("batchScheduleId", batchScheduleId);
        qs.set("subjectId", subjectId);
        path = state.inProgress ? "/api/dpp-resume" : "/api/dpp-start";
      } else {
        qs.set("testSource", "BATCH_TEST_SERIES");
        path = state.attempted ? "/api/test-reattempt" : "/api/test-start";
      }

      const action = await apiGet(`${path}?${qs.toString()}`);
      if (!action.res.ok || !action.data?.success) {
        throw new Error(
          s(action.data?.message || action.data?.detail) ||
            `Unable to ${state.inProgress ? "resume" : "start"} test.`
        );
      }

      let mappingId = state.mappingId || findMappingId(action.data, testId);
      let preview: any = null;
      if (mappingId) preview = await loadPreview(mappingId);

      const freshQuestionsResult = await apiGet(
        `/api/test-questions?testId=${encodeURIComponent(testId)}&batchId=${encodeURIComponent(
          batchId
        )}&source=${isDpp ? "dpp" : "test"}`
      );

      const freshQuestions = normalizeQuestions(freshQuestionsResult.data);
      const previewQuestions = normalizeQuestions(preview);
      const actionQuestions = normalizeQuestions(action.data);
      const questions = mergeQuestions(
        state.questions,
        freshQuestions,
        previewQuestions,
        actionQuestions
      );

      setState((old) => ({
        ...old,
        title: titleFromPayload(preview, action.data, freshQuestionsResult.data?.raw) || old.title,
        questions,
        mappingId,
        inProgress: isDpp ? true : old.inProgress,
      }));
      setCurrent(0);
      setStarted(true);
    } catch (e: any) {
      setError(s(e?.message) || "Test could not be started.");
    } finally {
      setStarting(false);
    }
  }

  const question = state.questions[current];
  const answeredCount = Object.keys(answers).length;
  const progress = state.questions.length
    ? Math.round((answeredCount / state.questions.length) * 100)
    : 0;

  const actionLabel = isDpp
    ? state.inProgress
      ? "Resume DPP"
      : "Start DPP"
    : state.attempted
    ? "Reattempt Test"
    : "Start Test";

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
          <span>{isDpp ? "DPP Quiz" : "Test Player"}</span>
        </div>
        <div className={`type-pill ${isDpp ? "dpp" : "test"}`}>{isDpp ? "DPP" : "TEST"}</div>
      </header>

      {!started ? (
        <section className="intro-wrap">
          <div className="intro-card">
            <div className="eyebrow">{isDpp ? "Daily Practice Problem" : "Online Test"}</div>
            <h1>{state.title}</h1>

            <div className="meta-grid">
              <div><span>Questions</span><b>{state.questions.length || "—"}</b></div>
              <div><span>Status</span><b>{state.statusText || (state.attempted ? "Attempted" : "Ready")}</b></div>
              <div><span>Mode</span><b>{isDpp ? "DPP Quiz" : "Test Series"}</b></div>
            </div>

            {error ? <div className="error-box">{error}</div> : null}

            {state.instructionsHtml ? (
              <div className="info-box">
                <h3>Instructions</h3>
                <HtmlBlock html={state.instructionsHtml} className="rich" />
              </div>
            ) : null}

            {state.syllabusHtml ? (
              <div className="info-box">
                <h3>Syllabus</h3>
                <HtmlBlock html={state.syllabusHtml} className="rich" />
              </div>
            ) : null}

            <button className="primary" type="button" onClick={startOrResume} disabled={starting}>
              {starting ? "Please wait…" : actionLabel}
            </button>

            {!state.questions.length ? (
              <p className="hint">Questions will be loaded again after the attempt starts.</p>
            ) : (
              <p className="hint">Questions are ready. Start to enter the test player.</p>
            )}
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
                  <div className="marks">+{question.positiveMarks} / -{question.negativeMarks}</div>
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
  .question-card{background:#fff;border:1px solid #e2e9f2;border-radius:20px;min-height:520px;padding:28px;box-shadow:0 12px 40px rgba(36,52,87,.06)}.question-top{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;border-bottom:1px solid #edf1f5;padding-bottom:16px;margin-bottom:22px}.question-top>div:first-child{display:flex;flex-direction:column}.question-top span{font-size:12px;color:#78869a}.question-top b{font-size:12px;margin-top:4px;color:#5265c8}.marks{font-size:12px;font-weight:800;background:#f4f7fc;border-radius:999px;padding:7px 11px;color:#60708a;white-space:nowrap}
  .question-text{font-size:17px;line-height:1.75;font-weight:600;color:#1d2b42;margin-bottom:18px}.question-text :global(p){margin:8px 0}.question-text :global(img){max-width:100%;height:auto}.question-image{max-width:100%;max-height:340px;object-fit:contain;border-radius:12px;margin:0 0 18px}.options{display:grid;gap:12px}.option{width:100%;display:flex;align-items:flex-start;gap:12px;text-align:left;padding:14px;border-radius:14px;border:1px solid #dde5ef;background:#fff;color:#25344c;cursor:pointer;transition:.15s ease}.option:hover{border-color:#aebcec;background:#fafbff}.option.selected{border-color:#5269df;background:#f0f3ff;box-shadow:0 0 0 1px #5269df inset}.letter{width:32px;height:32px;border-radius:50%;border:1px solid #dce4ef;display:flex;align-items:center;justify-content:center;flex:0 0 auto;font-weight:800;font-size:12px;background:#f8fafc}.selected .letter{background:#5269df;color:#fff;border-color:#5269df}.option-body{min-width:0;flex:1}.option-text{font-size:14px;line-height:1.55}.option-text :global(p){margin:4px 0}.option-body img{display:block;max-width:100%;max-height:220px;margin-top:8px;border-radius:8px}
  .question-actions{display:flex;align-items:center;gap:10px;margin-top:26px;border-top:1px solid #edf1f5;padding-top:18px}.question-actions .primary{margin-left:auto}.clear-btn{border:0;background:transparent;color:#6f7f96;font-size:12px;font-weight:700;cursor:pointer;padding:9px}.empty-player{text-align:center;padding:90px 20px}.empty-player h2{margin:0 0 10px}.empty-player p{color:#7c899c;font-size:13px}.empty-player .secondary{margin-top:12px}
  .modal-backdrop{position:fixed;inset:0;background:rgba(15,25,45,.48);display:flex;align-items:center;justify-content:center;padding:20px;z-index:50}.review-modal{width:min(620px,100%);max-height:82vh;overflow:auto;background:#fff;border-radius:20px;box-shadow:0 28px 80px rgba(0,0,0,.2);padding:22px}.review-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.review-head>div{display:flex;flex-direction:column}.review-head span{font-size:11px;color:#7e8da2;margin-top:4px}.review-head button{border:0;background:#f1f4f8;width:34px;height:34px;border-radius:10px;font-size:20px;cursor:pointer}.review-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:9px}.review-grid button{border:1px solid #e1e7f0;background:#f9fafc;border-radius:11px;padding:10px 8px;font-weight:800;color:#607089;cursor:pointer}.review-grid button.done{background:#e8f9f4;border-color:#b8eadc;color:#137f6c}.review-grid small{display:block;font-size:9px;font-weight:600;margin-top:4px;opacity:.8}.submit-note{font-size:11px;line-height:1.55;color:#7a889d;background:#f7f9fc;border-radius:11px;padding:10px 12px;margin:16px 0 0}
  @media(max-width:760px){.topbar{height:62px;padding:0 14px}.intro-wrap{padding:22px 12px 40px}.intro-card{padding:20px;border-radius:18px}.intro-card h1{font-size:23px}.meta-grid{grid-template-columns:1fr}.player-layout{display:block;padding:14px 10px 40px}.navigator{position:static;margin-bottom:12px}.palette{grid-template-columns:repeat(8,1fr)}.question-card{padding:18px;border-radius:16px}.question-text{font-size:15px}.question-actions{flex-wrap:wrap}.question-actions .primary{margin-left:auto}.review-grid{grid-template-columns:repeat(3,1fr)}}
  @media(max-width:430px){.palette{grid-template-columns:repeat(6,1fr)}.question-top{flex-direction:column}.question-actions .primary{width:100%;margin-top:4px}.question-actions .secondary{flex:1}.review-grid{grid-template-columns:repeat(2,1fr)}}
`;
